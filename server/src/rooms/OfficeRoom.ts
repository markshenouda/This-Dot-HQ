import { Client, Room } from "colyseus";
import { randomUUID } from "node:crypto";
import {
  COFFEE_COOLDOWN_MS,
  WATER_COOLDOWN_MS,
  WATER_DRINK_MS,
  EMOTE_MS,
  EMOTES,
  GROUND_FLOOR,
  MAX_NET_SPEED,
  MAX_PLAYERS,
  PLAYER_RADIUS,
  DIRECTIONS,
  isFloorId,
  isPreset,
  type Direction,
  type EmoteId,
} from "../../../shared/constants";
import { ELEVATOR, SEAT_RADIUS, SPAWNS, distance, isWalkable, seatById, stationById, type SeatDef, type StationDef } from "../../../shared/world";
import { BOARD_CAPACITY, BOARD_NOTE_LIMIT } from "../../../shared/activities";
import { OFFSITE_CAPACITY, OFFSITE_GAMES, type OffsiteCommand } from "../../../shared/offsite";
import type {
  BoardNotePayload,
  ComputerPayload,
  ElevatorPayload,
  EmotePayload,
  InteractPayload,
  MovePayload,
  ToastTone,
} from "../../../shared/protocol";
import type { PresetId } from "../../../shared/constants";
import { AvatarAppearanceState, BoardNoteState, DotAwardState, OfficeState, PlayerState, type PlayerState as PlayerStateInstance } from "../schema/OfficeState";
import { readAppearance } from "../../../shared/avatar";
import { Offsite } from "./Offsite";

const COFFEE_STATION = stationById("coffee")!;
const PHONE_LINES = [
  "Pizza Friday Shuffleboard is ready in the break room.",
  "Morgan is setting up a demo upstairs. The conference room is open.",
  "Try Find the Bug in the QA lab on Floor 2.",
];

function cleanName(value: unknown): string {
  if (typeof value !== "string") return "New Hire";
  const name = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 18);
  return name.length >= 2 ? name : "New Hire";
}

function cleanBoardNote(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, BOARD_NOTE_LIMIT);
}

function isDirection(value: unknown): value is Direction {
  return typeof value === "string" && (DIRECTIONS as readonly string[]).includes(value);
}

function isEmote(value: unknown): value is EmoteId {
  return typeof value === "string" && (EMOTES as readonly string[]).includes(value);
}

/**
 * One office room. Public and private rooms share this class; private rooms
 * are exposed under a separate room name so public matchmaking never fills
 * them.
 */
export class OfficeRoom extends Room<{ state: OfficeState }> {
  maxClients = MAX_PLAYERS;
  autoDispose = true;

  private isPrivate = false;
  private lastEmoteAt = new Map<string, number>();
  private lastCoffeeAt = new Map<string, number>();
  private lastWaterAt = new Map<string, number>();
  private lastMove = new Map<string, { x: number; y: number; at: number }>();
  private chairApproaches = new Map<string, { x: number; y: number }>();
  private lastBoardAt = new Map<string, number>();
  private offsite: Offsite | null = null;
  private lastOffsiteAward = 0;

  onCreate(options: { private?: boolean } = {}) {
    this.isPrivate = options.private === true;
    if (this.roomName === "office-offsite") {
      this.isPrivate = true;
      this.maxClients = OFFSITE_CAPACITY;
      this.offsite = new Offsite();
      void this.setPrivate(true);
    }
    this.setState(new OfficeState());
    this.setPatchRate(66);
    if (this.offsite) this.setTimestep(() => this.tick(), 50);

    this.onMessage<MovePayload>("move", (client, payload) => this.handleMove(client, payload));
    this.onMessage<EmotePayload>("emote", (client, payload) => this.handleEmote(client, payload));
    this.onMessage<InteractPayload>("interact", (client, payload) =>
      this.handleInteract(client, payload),
    );
    this.onMessage<ElevatorPayload>("elevator", (client, payload) => this.handleElevator(client, payload));
    this.onMessage<BoardNotePayload>("board:write", (client, payload) => this.writeBoard(client, payload));
    this.onMessage<ComputerPayload>("computer", (client, payload) => this.handleComputer(client, payload));
    if (this.offsite) {
      this.onMessage<OffsiteCommand>("offsite:command", (client, payload) => this.handleOffsite(client, payload));
    }
    console.log(`[office] room ${this.roomId} created (${this.isPrivate ? "private" : "public"})`);
  }

  onJoin(client: Client, options: { name?: string; preset?: PresetId; appearance?: unknown } = {}) {
    const existing = this.state.players.get(client.sessionId);
    if (existing) {
      existing.connected = true;
      client.send("welcome", { roomId: this.roomId, isPrivate: this.isPrivate });
      return;
    }

    const player = new PlayerState();
    player.name = this.uniqueName(cleanName(options.name));
    player.preset = isPreset(options.preset) ? options.preset : "manager";
    const appearance = readAppearance(options.appearance);
    if (appearance) {
      player.appearance = new AvatarAppearanceState();
      Object.assign(player.appearance, appearance);
    }
    player.floor = GROUND_FLOOR;
    player.connected = true;
    player.dir = "up";
    player.moving = false;
    player.seatId = "";
    player.usingComputer = false;
    player.drinking = false;

    const spawnIndex = this.state.players.size % SPAWNS.length;
    const spawn = SPAWNS[spawnIndex];
    player.x = spawn.x;
    player.y = spawn.z;

    this.state.players.set(client.sessionId, player);
    this.lastMove.set(client.sessionId, { x: player.x, y: player.y, at: Date.now() });

    client.send("welcome", { roomId: this.roomId, isPrivate: this.isPrivate });
    if (this.offsite && !this.offsite.hostId) this.offsite.hostId = client.sessionId;
    client.send("toast", { text: "Welcome to This Dot HQ.", tone: "info" });

    console.log(`[office] ${player.name} joined ${this.roomId}`);
  }

  async onDrop(client: Client, code?: number) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;

    player.connected = false;
    player.moving = false;
    player.drinking = false;
    this.standUp(client.sessionId, player);

    try {
      await this.allowReconnection(client, 20);
    } catch {
      this.removePlayer(client.sessionId);
    }
    void code;
  }

  onReconnect(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    player.connected = true;
    this.lastMove.set(client.sessionId, { x: player.x, y: player.y, at: Date.now() });
    client.send("toast", { text: this.offsite ? "Welcome back to the offsite." : "Welcome back to This Dot HQ.", tone: "info" });
  }

  onLeave(client: Client, code?: number) {
    this.removePlayer(client.sessionId);
    void code;
  }

  private removePlayer(sessionId: string) {
    const player = this.state.players.get(sessionId);
    if (!player) return;
    this.state.players.delete(sessionId);
    this.lastMove.delete(sessionId);
    this.lastCoffeeAt.delete(sessionId);
    this.lastWaterAt.delete(sessionId);
    this.lastEmoteAt.delete(sessionId);
    this.chairApproaches.delete(sessionId);
    this.lastBoardAt.delete(sessionId);
    if (this.offsite?.hostId === sessionId) {
      const remaining = [...this.state.players.entries()];
      this.offsite.hostId = (remaining.find(([, member]) => member.connected) ?? remaining[0])?.[0] ?? "";
      this.publishOffsite();
    }
  }

  private handleOffsite(client: Client, command: OffsiteCommand) {
    if (!this.offsite || !this.state.players.get(client.sessionId)?.connected || !command) return;
    if (command.action === "sync") {
      client.send("offsite:state", this.offsite.viewFor(client.sessionId));
      return;
    }
    const participants = [...this.state.players.entries()]
      .filter(([, player]) => player.connected)
      .map(([id, { name }]) => ({ id, name }));
    if (this.offsite.handle(client.sessionId, command, participants, Date.now())) this.publishOffsite();
  }

  private publishOffsite() {
    const offsite = this.offsite;
    if (!offsite) return;
    const host = offsite.viewFor(offsite.hostId);
    if (host.game && host.results && this.lastOffsiteAward !== host.gameId) {
      this.lastOffsiteAward = host.gameId;
      const winners = host.results.scores.filter((score) => score.winner);
      if (winners.length) {
        const award = new DotAwardState();
        award.title = OFFSITE_GAMES[host.game].name;
        award.winner = winners.map(({ team, members }) => `${team} (${members.join(", ")})`).join(" · ");
        award.detail = winners[0].detail;
        if (this.state.dots.length >= 12) this.state.dots.shift();
        this.state.dots.push(award);
      }
    }
    for (const client of this.clients) client.send("offsite:state", offsite.viewFor(client.sessionId));
  }

  private tick() {
    if (this.offsite?.tick(Date.now())) this.publishOffsite();
  }

  private handleMove(client: Client, payload: MovePayload) {
    const player = this.state.players.get(client.sessionId);
    if (!player?.connected || player.seatId || player.drinking) return;
    if (
      !payload ||
      !isFloorId(payload.floor) ||
      payload.floor !== player.floor ||
      !Number.isFinite(payload.x) ||
      !Number.isFinite(payload.y) ||
      !isDirection(payload.dir)
    ) {
      return;
    }

    const now = Date.now();
    const prev = this.lastMove.get(client.sessionId) ?? {
      x: player.x,
      y: player.y,
      at: now,
    };
    const dtSeconds = Math.max(0.01, (now - prev.at) / 1000);
    const moved = distance(prev.x, prev.y, payload.x, payload.y);
    const allowed = MAX_NET_SPEED * Math.min(dtSeconds, 0.5) + 0.75;

    if (moved > allowed || !isWalkable(payload.x, payload.y, PLAYER_RADIUS, payload.floor)) {
      client.send("correction", { floor: payload.floor, x: player.x, y: player.y });
      this.lastMove.set(client.sessionId, { x: player.x, y: player.y, at: now });
      return;
    }

    player.x = payload.x;
    player.y = payload.y;
    player.dir = payload.dir;
    player.moving = payload.moving === true;
    this.lastMove.set(client.sessionId, { x: payload.x, y: payload.y, at: now });
  }

  private handleEmote(client: Client, payload: EmotePayload) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    if (!isEmote(payload?.emote)) return;
    const now = Date.now();
    if (now - (this.lastEmoteAt.get(client.sessionId) ?? 0) < EMOTE_MS / 2) return;
    this.lastEmoteAt.set(client.sessionId, now);
    this.broadcast("emote", { id: client.sessionId, emote: payload.emote });
  }

  private handleInteract(client: Client, payload: InteractPayload) {
    const player = this.state.players.get(client.sessionId);
    if (!player?.connected || !isFloorId(player.floor) || typeof payload?.stationId !== "string") return;
    if (player.drinking) return;
    const station = stationById(payload.stationId, player.floor);
    if (this.offsite && station?.id !== "coffee" && station?.id !== "water" &&
        !seatById(payload.stationId, player.floor) && payload.stationId !== "stand") return;
    if (player.seatId) {
      if (payload.stationId === "stand") this.standUp(client.sessionId, player);
      return;
    }
    const seat = seatById(payload.stationId, player.floor);
    if (seat) {
      this.sitDown(client, player, seat);
      return;
    }
    if (!station?.network) return;

    if (station.id === "coffee") {
      this.handleCoffee(client, player);
    } else if (station.id === "water") {
      this.drinkWater(client, player, station);
    } else if (this.nearStation(player, station)) {
      const messages: Record<string, string> = {
        "reception-phone": PHONE_LINES[Math.floor(Math.random() * PHONE_LINES.length)],
        "desk-phone": PHONE_LINES[Math.floor(Math.random() * PHONE_LINES.length)],
        vending: "You grab a snack.",
        microwave: "Lunch is ready.",
        "qa-bench": "The QA devices are ready. Try Find the Bug nearby.",
        "demo-desk": "The demo setup is ready to use.",
        "server-console": "All racks are online.",
      };
      const message = messages[station.id];
      if (message) this.toast(client, message);
    }
  }

  private sitDown(client: Client, player: PlayerStateInstance, seat: SeatDef) {
    if (distance(player.x, player.y, seat.x, seat.z) > SEAT_RADIUS + 0.24) return;
    for (const coworker of this.state.players.values()) {
      if (coworker.floor === player.floor && coworker.seatId === seat.id) {
        this.toast(client, "Someone is already sitting there.");
        return;
      }
    }
    this.chairApproaches.set(client.sessionId, { x: player.x, y: player.y });
    player.seatId = seat.id;
    player.x = seat.x;
    player.y = seat.z;
    player.moving = false;
  }

  private standUp(sessionId: string, player: PlayerStateInstance) {
    const approach = this.chairApproaches.get(sessionId);
    if (!approach) return;
    this.chairApproaches.delete(sessionId);
    player.seatId = "";
    player.usingComputer = false;
    player.x = approach.x;
    player.y = approach.y;
    player.moving = false;
    this.lastMove.set(sessionId, { ...approach, at: Date.now() });
  }

  private handleComputer(client: Client, payload: ComputerPayload) {
    const player = this.state.players.get(client.sessionId);
    if (this.offsite || !player?.connected || !payload) return;
    if (payload.action === "close") {
      player.usingComputer = false;
      return;
    }
    if (!isFloorId(player.floor) || !seatById(player.seatId, player.floor)?.computer) return;
    if (payload.action === "open") player.usingComputer = true;
  }

  private drinkWater(client: Client, player: PlayerStateInstance, station: StationDef) {
    if (distance(player.x, player.y, station.x, station.z) > station.radius + 0.4) {
      this.toast(client, "Step closer to the water cooler.", "warn");
      return;
    }
    const now = Date.now();
    if (now - (this.lastWaterAt.get(client.sessionId) ?? 0) < WATER_COOLDOWN_MS) {
      this.toast(client, "Give the cooler a moment.");
      return;
    }

    this.lastWaterAt.set(client.sessionId, now);
    player.moving = false;
    player.drinking = true;
    this.toast(client, "You take a drink.");
    this.clock.setTimeout(() => {
      if (this.state.players.get(client.sessionId) !== player) return;
      player.drinking = false;
      this.lastMove.set(client.sessionId, { x: player.x, y: player.y, at: Date.now() });
    }, WATER_DRINK_MS);
  }

  private handleElevator(client: Client, payload: ElevatorPayload) {
    const player = this.state.players.get(client.sessionId);
    if (!player?.connected || player.seatId || player.drinking || !isFloorId(payload?.from) || !isFloorId(payload.to)) return;
    if (player.floor !== payload.from || payload.from === payload.to) return;
    const station = stationById("elevator", player.floor);
    if (!station || distance(player.x, player.y, station.x, station.z) > station.radius + 0.4) {
      this.toast(client, "Step closer to the elevator.", "warn");
      return;
    }
    if (!isWalkable(ELEVATOR.landingX, ELEVATOR.z, PLAYER_RADIUS, payload.to)) return;

    player.floor = payload.to;
    player.x = ELEVATOR.landingX;
    player.y = ELEVATOR.z;
    player.dir = "left";
    player.moving = false;
    this.lastMove.set(client.sessionId, { x: player.x, y: player.y, at: Date.now() });
  }

  private nearStation(player: PlayerStateInstance, station: StationDef): boolean {
    return distance(player.x, player.y, station.x, station.z) <= station.radius + 0.4;
  }

  private writeBoard(client: Client, payload: BoardNotePayload) {
    const player = this.state.players.get(client.sessionId);
    if (!player?.connected || player.seatId || player.drinking || !isFloorId(player.floor)) return;
    const station = stationById("whiteboard", player.floor);
    const text = cleanBoardNote(payload?.text);
    const now = Date.now();
    if (!text || !station || !this.nearStation(player, station) || now - (this.lastBoardAt.get(client.sessionId) ?? 0) < 900) return;
    const note = new BoardNoteState();
    note.id = randomUUID();
    note.author = player.name;
    note.text = text;
    this.lastBoardAt.set(client.sessionId, now);
    if (this.state.board.length >= BOARD_CAPACITY) this.state.board.shift();
    this.state.board.push(note);
  }

  private handleCoffee(client: Client, player: PlayerStateInstance) {
    if (
      distance(player.x, player.y, COFFEE_STATION.x, COFFEE_STATION.z) >
      COFFEE_STATION.radius + 0.5
    ) {
      this.toast(client, "Get a little closer to the coffee cart.", "warn");
      return;
    }
    const now = Date.now();
    if (now - (this.lastCoffeeAt.get(client.sessionId) ?? 0) < COFFEE_COOLDOWN_MS) {
      this.toast(client, "Give the pot a minute.", "info");
      return;
    }
    this.lastCoffeeAt.set(client.sessionId, now);
    this.toast(client, "You pour a coffee.");
    this.broadcast("fx", { kind: "coffee", floor: GROUND_FLOOR, x: COFFEE_STATION.x, y: COFFEE_STATION.z, playerId: client.sessionId });
  }

  private uniqueName(base: string): string {
    const names = new Set([...this.state.players.values()].map((player) => player.name));
    if (!names.has(base)) return base;
    for (let i = 2; i < 100; i += 1) {
      const candidate = `${base} ${i}`;
      if (!names.has(candidate)) return candidate;
    }
    return `${base} ${Math.floor(Math.random() * 900) + 100}`;
  }

  private toast(client: Client, text: string, tone: ToastTone = "info") {
    client.send("toast", { text, tone });
  }

  onDispose() {
    console.log(`[office] room ${this.roomId} disposed`);
  }
}
