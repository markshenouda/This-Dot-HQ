import {
  WATER_COOLDOWN_MS,
  WATER_DRINK_MS,
  EMOTE_MS,
  EMOTES,
  GROUND_FLOOR,
  MAX_NET_SPEED,
  PLAYER_RADIUS,
  DIRECTIONS,
  isFloorId,
  isPreset,
  type Direction,
  type EmoteId,
} from "../../shared/constants";
import {
  ELEVATOR,
  SEAT_RADIUS,
  SPAWNS,
  distance,
  isWalkable,
  seatById,
  stationById,
  type SeatDef,
  type StationDef,
} from "../../shared/world";
import { BOARD_CAPACITY, BOARD_NOTE_LIMIT } from "../../shared/activities";
import { OFFSITE_GAMES, type OffsiteCommand } from "../../shared/offsite";
import { SOLO_GAMES, isSoloGame } from "../../shared/soloGames";
import {
  ACTIVE_MS,
  RECONNECT_MS,
  HEARTBEAT_TIMEOUT_MS,
  EVENT_NAME,
  type EventStats,
} from "../../shared/event";
import type {
  BoardNotePayload,
  ComputerPayload,
  ElevatorPayload,
  EmotePayload,
  InteractPayload,
  JoinOptions,
  MovePayload,
  OfficeView,
  ToastTone,
} from "../../shared/protocol";
import { OfficeState, PlayerState } from "./state";
import { readAppearance } from "../../shared/avatar";
import { Offsite } from "./rooms/Offsite";

export interface Client {
  sessionId: string;
  send(type: string, payload: unknown): void;
}
interface Presence {
  joinedAt: number;
  lastActiveAt: number;
  lastSeenAt: number;
  disconnectAt: number;
  activity: string;
}
export interface EventTransport {
  send(id: string, type: string, payload: unknown): void;
  broadcast(type: string, payload: unknown): void;
}
const PHONE_LINES = [
  "Pizza Friday Shuffleboard is ready in the break room.",
  "The conference room is open for event games.",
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
  return typeof value === "string"
    ? value
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, BOARD_NOTE_LIMIT)
    : "";
}
function isDirection(value: unknown): value is Direction {
  return (
    typeof value === "string" &&
    (DIRECTIONS as readonly string[]).includes(value)
  );
}
function isEmote(value: unknown): value is EmoteId {
  return (
    typeof value === "string" && (EMOTES as readonly string[]).includes(value)
  );
}

/** The single event's authoritative gameplay and attendance state. */
export class EventEngine {
  readonly state = new OfficeState();
  readonly offsite = new Offsite();
  private sessions = new Map<string, string>();
  private presence = new Map<string, Presence>();
  private peak = 0;
  private lastEmoteAt = new Map<string, number>();
  private lastWaterAt = new Map<string, number>();
  private waterUntil = new Map<string, number>();
  private lastMove = new Map<string, { x: number; y: number; at: number }>();
  private chairApproaches = new Map<string, { x: number; y: number }>();
  private lastBoardAt = new Map<string, number>();
  private lastOffsiteAward = 0;

  constructor(
    readonly capacity: number,
    private transport: EventTransport,
  ) {
    this.offsite.hostId = "event-admin";
  }
  private client(id: string): Client {
    return {
      sessionId: id,
      send: (type, payload) => this.transport.send(id, type, payload),
    };
  }
  private broadcast(type: string, payload: unknown) {
    this.transport.broadcast(type, payload);
  }

  join(token: string | null, options: JoinOptions) {
    let id = token ? this.sessions.get(token) : undefined;
    if (!id || !this.state.players.has(id)) {
      if (this.state.players.size >= this.capacity)
        throw new Error("The event is full. Please try again shortly.");
      id ??= crypto.randomUUID();
      if (!token || !this.sessions.has(token)) token = crypto.randomUUID();
      this.sessions.set(token!, id);
      const player = new PlayerState();
      player.name = this.uniqueName(cleanName(options?.name));
      player.preset = isPreset(options?.preset) ? options.preset : "custom";
      player.appearance = readAppearance(options?.appearance);
      const spawn = SPAWNS[this.state.players.size % SPAWNS.length];
      player.x = spawn.x;
      player.y = spawn.z;
      this.state.players.set(id, player);
      const now = Date.now();
      this.presence.set(id, {
        joinedAt: now,
        lastActiveAt: now,
        lastSeenAt: now,
        disconnectAt: now + RECONNECT_MS,
        activity: "Exploring",
      });
    }
    return { id, token: token! };
  }
  session(token: string | null): string | undefined {
    return token ? this.sessions.get(token) : undefined;
  }
  connect(id: string) {
    const player = this.state.players.get(id);
    const presence = this.presence.get(id);
    if (!player || !presence) return false;
    player.connected = true;
    presence.lastSeenAt = Date.now();
    presence.disconnectAt = 0;
    this.lastMove.set(id, { x: player.x, y: player.y, at: Date.now() });
    this.peak = Math.max(
      this.peak,
      [...this.state.players.values()].filter((p) => p.connected).length,
    );
    this.transport.send(id, "welcome", { selfId: id });
    this.transport.send(id, "snapshot", this.view());
    this.transport.send(id, "offsite:state", this.offsite.viewFor(id));
    return true;
  }
  disconnect(id: string, leave = false) {
    const player = this.state.players.get(id);
    const presence = this.presence.get(id);
    if (!player || !presence) return;
    player.connected = false;
    player.moving = false;
    player.drinking = false;
    this.standUp(id, player);
    presence.disconnectAt = Date.now() + RECONNECT_MS;
    if (leave) this.removePlayer(id);
  }
  reconcileConnections(ids: Set<string>) {
    for (const [id, player] of this.state.players) {
      if (ids.has(id)) player.connected = true;
      else if (player.connected) this.disconnect(id);
    }
  }
  private removePlayer(id: string) {
    this.state.players.delete(id);
    this.presence.delete(id);
    this.lastMove.delete(id);
    this.lastWaterAt.delete(id);
    this.waterUntil.delete(id);
    this.lastEmoteAt.delete(id);
    this.chairApproaches.delete(id);
    this.lastBoardAt.delete(id);
  }
  handle(id: string, type: string, payload: any) {
    const player = this.state.players.get(id);
    const presence = this.presence.get(id);
    if (!player?.connected || !presence) return;
    presence.lastSeenAt = Date.now();
    const client = this.client(id);
    if (type === "ping") {
      client.send("pong", {});
      return;
    }
    if (type === "activity") {
      const activity = payload?.activity;
      presence.activity = isSoloGame(activity)
        ? SOLO_GAMES[activity].title
        : activity === "basketball"
          ? "Basketball"
          : activity === "offsite"
            ? "Event games"
            : activity === "computer"
              ? "Computer"
              : "Exploring";
      if (payload?.input === true) presence.lastActiveAt = Date.now();
      return;
    }
    if (type !== "move" || payload?.moving === true)
      presence.lastActiveAt = Date.now();
    switch (type) {
      case "move":
        this.handleMove(client, payload);
        break;
      case "emote":
        this.handleEmote(client, payload);
        break;
      case "interact":
        this.handleInteract(client, payload);
        break;
      case "elevator":
        this.handleElevator(client, payload);
        break;
      case "computer":
        this.handleComputer(client, payload);
        break;
      case "board:write":
        this.writeBoard(client, payload);
        break;
      case "offsite:command":
        if (payload?.action === "sync")
          client.send("offsite:state", this.offsite.viewFor(id));
        else if (
          payload &&
          this.offsite.handle(id, payload, this.participants(), Date.now())
        )
          this.publishOffsite();
        break;
    }
  }
  private participants() {
    return [...this.state.players.entries()]
      .filter(([, p]) => p.connected)
      .map(([id, p]) => ({ id, name: p.name }));
  }
  adminCommand(command: OffsiteCommand): boolean {
    if (!command || !["start", "advance"].includes(command.action))
      return false;
    if (command.action === "start" && this.participants().length < 2)
      return false;
    if (
      !this.offsite.handle(
        this.offsite.hostId,
        command,
        this.participants(),
        Date.now(),
      )
    )
      return false;
    this.publishOffsite();
    return true;
  }
  private publishOffsite() {
    const host = this.offsite.viewFor(this.offsite.hostId);
    if (host.game && host.results && this.lastOffsiteAward !== host.gameId) {
      this.lastOffsiteAward = host.gameId;
      const winners = host.results.scores.filter((s) => s.winner);
      if (winners.length) {
        if (this.state.dots.length >= 12) this.state.dots.shift();
        this.state.dots.push({
          title: OFFSITE_GAMES[host.game].name,
          winner: winners
            .map(({ team, members }) => `${team} (${members.join(", ")})`)
            .join(" · "),
          detail: winners[0].detail,
        });
      }
    }
    for (const [id, player] of this.state.players)
      if (player.connected)
        this.transport.send(id, "offsite:state", this.offsite.viewFor(id));
  }
  tick(now = Date.now()) {
    for (const [id, presence] of this.presence) {
      const player = this.state.players.get(id)!;
      if (player.connected && now - presence.lastSeenAt >= HEARTBEAT_TIMEOUT_MS)
        this.disconnect(id);
      if (
        !player.connected &&
        presence.disconnectAt &&
        now >= presence.disconnectAt
      )
        this.removePlayer(id);
    }
    for (const [id, until] of this.waterUntil)
      if (now >= until) {
        const player = this.state.players.get(id);
        if (player) {
          player.drinking = false;
          this.lastMove.set(id, { x: player.x, y: player.y, at: now });
        }
        this.waterUntil.delete(id);
      }
    if (this.offsite.tick(now)) this.publishOffsite();
  }
  get nextDeadline(): number | null {
    const deadlines = [
      this.offsite.deadline,
      ...this.waterUntil.values(),
      ...[...this.presence.values()].map(
        (p) => p.disconnectAt || p.lastSeenAt + HEARTBEAT_TIMEOUT_MS,
      ),
    ].filter((n) => n > 0);
    return deadlines.length
      ? Math.max(Date.now() + 10, Math.min(...deadlines))
      : null;
  }
  view(): OfficeView {
    return {
      players: [...this.state.players].map(([id, p]) => ({ id, ...p })),
      board: this.state.board,
      dots: this.state.dots,
    };
  }
  stats(): EventStats {
    const now = Date.now();
    const players = [...this.state.players].map(([id, p]) => {
      const presence = this.presence.get(id)!;
      const status = !p.connected
        ? ("reconnecting" as const)
        : now - presence.lastActiveAt < ACTIVE_MS
          ? ("active" as const)
          : ("idle" as const);
      return {
        id,
        name: p.name,
        floor: p.floor,
        activity: presence.activity,
        status,
        joinedAt: presence.joinedAt,
        lastActiveAt: presence.lastActiveAt,
      };
    });
    return {
      name: EVENT_NAME,
      capacity: this.capacity,
      online: players.filter((p) => p.status !== "reconnecting").length,
      active: players.filter((p) => p.status === "active").length,
      reconnecting: players.filter((p) => p.status === "reconnecting").length,
      peak: this.peak,
      players,
      game: this.offsite.viewFor(this.offsite.hostId),
      updatedAt: now,
    };
  }
  serialize() {
    return {
      players: this.state.players,
      board: this.state.board,
      dots: this.state.dots,
      sessions: this.sessions,
      presence: this.presence,
      peak: this.peak,
      offsite: this.offsite.serialize(),
      lastOffsiteAward: this.lastOffsiteAward,
      chairApproaches: this.chairApproaches,
      waterUntil: this.waterUntil,
      lastWaterAt: this.lastWaterAt,
      lastEmoteAt: this.lastEmoteAt,
      lastBoardAt: this.lastBoardAt,
    };
  }
  restore(saved: ReturnType<EventEngine["serialize"]>) {
    this.state.players = saved.players;
    this.state.board = saved.board;
    this.state.dots = saved.dots;
    this.sessions = saved.sessions;
    this.presence = saved.presence;
    this.peak = saved.peak;
    this.offsite.restore(saved.offsite);
    this.lastOffsiteAward = saved.lastOffsiteAward;
    this.chairApproaches = saved.chairApproaches;
    this.waterUntil = saved.waterUntil;
    this.lastWaterAt = saved.lastWaterAt;
    this.lastEmoteAt = saved.lastEmoteAt;
    this.lastBoardAt = saved.lastBoardAt;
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

    if (
      moved > allowed ||
      !isWalkable(payload.x, payload.y, PLAYER_RADIUS, payload.floor)
    ) {
      client.send("correction", {
        floor: payload.floor,
        x: player.x,
        y: player.y,
      });
      this.lastMove.set(client.sessionId, {
        x: player.x,
        y: player.y,
        at: now,
      });
      return;
    }

    player.x = payload.x;
    player.y = payload.y;
    player.dir = payload.dir;
    player.moving = payload.moving === true;
    this.lastMove.set(client.sessionId, {
      x: payload.x,
      y: payload.y,
      at: now,
    });
  }

  private handleEmote(client: Client, payload: EmotePayload) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    if (!isEmote(payload?.emote)) return;
    const now = Date.now();
    if (now - (this.lastEmoteAt.get(client.sessionId) ?? 0) < EMOTE_MS / 2)
      return;
    this.lastEmoteAt.set(client.sessionId, now);
    this.broadcast("emote", { id: client.sessionId, emote: payload.emote });
  }

  private handleInteract(client: Client, payload: InteractPayload) {
    const player = this.state.players.get(client.sessionId);
    if (
      !player?.connected ||
      !isFloorId(player.floor) ||
      typeof payload?.stationId !== "string"
    )
      return;
    if (player.drinking) return;
    const station = stationById(payload.stationId, player.floor);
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

    if (station.id === "water") {
      this.drinkWater(client, player, station);
    } else if (this.nearStation(player, station)) {
      const messages: Record<string, string> = {
        "reception-phone":
          PHONE_LINES[Math.floor(Math.random() * PHONE_LINES.length)],
        "desk-phone":
          PHONE_LINES[Math.floor(Math.random() * PHONE_LINES.length)],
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

  private sitDown(client: Client, player: PlayerState, seat: SeatDef) {
    if (distance(player.x, player.y, seat.x, seat.z) > SEAT_RADIUS + 0.24)
      return;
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

  private standUp(sessionId: string, player: PlayerState) {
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
    if (!player?.connected || !payload) return;
    if (payload.action === "close") {
      player.usingComputer = false;
      return;
    }
    if (
      !isFloorId(player.floor) ||
      !seatById(player.seatId, player.floor)?.computer
    )
      return;
    if (payload.action === "open") player.usingComputer = true;
  }

  private drinkWater(client: Client, player: PlayerState, station: StationDef) {
    if (
      distance(player.x, player.y, station.x, station.z) >
      station.radius + 0.4
    ) {
      this.toast(client, "Step closer to the water cooler.", "warn");
      return;
    }
    const now = Date.now();
    if (
      now - (this.lastWaterAt.get(client.sessionId) ?? 0) <
      WATER_COOLDOWN_MS
    ) {
      this.toast(client, "Give the cooler a moment.");
      return;
    }

    this.lastWaterAt.set(client.sessionId, now);
    player.moving = false;
    player.drinking = true;
    this.toast(client, "You take a drink.");
    this.waterUntil.set(client.sessionId, now + WATER_DRINK_MS);
  }

  private handleElevator(client: Client, payload: ElevatorPayload) {
    const player = this.state.players.get(client.sessionId);
    if (
      !player?.connected ||
      player.seatId ||
      player.drinking ||
      !isFloorId(payload?.from) ||
      !isFloorId(payload.to)
    )
      return;
    if (player.floor !== payload.from || payload.from === payload.to) return;
    const station = stationById("elevator", player.floor);
    if (
      !station ||
      distance(player.x, player.y, station.x, station.z) > station.radius + 0.4
    ) {
      this.toast(client, "Step closer to the elevator.", "warn");
      return;
    }
    if (!isWalkable(ELEVATOR.landingX, ELEVATOR.z, PLAYER_RADIUS, payload.to))
      return;

    player.floor = payload.to;
    player.x = ELEVATOR.landingX;
    player.y = ELEVATOR.z;
    player.dir = "left";
    player.moving = false;
    this.lastMove.set(client.sessionId, {
      x: player.x,
      y: player.y,
      at: Date.now(),
    });
  }

  private nearStation(player: PlayerState, station: StationDef): boolean {
    return (
      distance(player.x, player.y, station.x, station.z) <= station.radius + 0.4
    );
  }

  private writeBoard(client: Client, payload: BoardNotePayload) {
    const player = this.state.players.get(client.sessionId);
    if (
      !player?.connected ||
      player.seatId ||
      player.drinking ||
      !isFloorId(player.floor)
    )
      return;
    const station = stationById("whiteboard", player.floor);
    const text = cleanBoardNote(payload?.text);
    const now = Date.now();
    if (
      !text ||
      !station ||
      !this.nearStation(player, station) ||
      now - (this.lastBoardAt.get(client.sessionId) ?? 0) < 900
    )
      return;
    const note = { id: crypto.randomUUID(), author: player.name, text };
    this.lastBoardAt.set(client.sessionId, now);
    if (this.state.board.length >= BOARD_CAPACITY) this.state.board.shift();
    this.state.board.push(note);
  }

  private uniqueName(base: string): string {
    const names = new Set(
      [...this.state.players.values()].map((player) => player.name),
    );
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
}
