import { Client, Room } from "colyseus";
import { randomUUID } from "node:crypto";
import {
  CHAT_COOLDOWN_MS,
  CHAT_MAX_LENGTH,
  COFFEE_COOLDOWN_MS,
  COFFEE_ENERGY,
  DAILY_QUOTA,
  DAY_END_MINUTES,
  DAY_LENGTH_MS,
  DAY_START_MINUTES,
  EMOTE_MS,
  EMOTES,
  GROUND_FLOOR,
  MAX_ENERGY,
  MAX_NET_SPEED,
  MAX_PLAYERS,
  PLAYER_RADIUS,
  START_ENERGY,
  TASK_COOLDOWN_MS,
  TASK_DURATION_MS,
  TASK_ENERGY_COST,
  TASK_REWARD,
  DIRECTIONS,
  isFloorId,
  isPreset,
  type Direction,
  type EmoteId,
} from "../../../shared/constants";
import { ELEVATOR, SPAWNS, isWalkable, distance, stationById, type StationDef } from "../../../shared/world";
import type {
  ChatPayload,
  ChatMessage,
  ElevatorPayload,
  EmotePayload,
  InteractPayload,
  MovePayload,
  PaydayRow,
  PaydaySummary,
  TaskCompletePayload,
  ToastTone,
} from "../../../shared/protocol";
import type { PresetId } from "../../../shared/constants";
import { OfficeState, TaskState, PlayerState, type PlayerState as PlayerStateInstance } from "../schema/OfficeState";

const COPY_STATION = stationById("copier")!;
const COFFEE_STATION = stationById("coffee")!;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function cleanName(value: unknown): string {
  if (typeof value !== "string") return "New Hire";
  const name = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 18);
  return name.length >= 2 ? name : "New Hire";
}

function cleanChat(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, CHAT_MAX_LENGTH);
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
  private dayStartedAt = Date.now();
  private taskStartedAt = 0;
  private taskReadyAt = 0;
  private lastPayday: PaydaySummary | null = null;
  private lastChatAt = new Map<string, number>();
  private lastEmoteAt = new Map<string, number>();
  private lastCoffeeAt = new Map<string, number>();
  private lastMove = new Map<string, { x: number; y: number; at: number }>();
  private completedJobs = new Map<string, Set<string>>();

  onCreate(options: { private?: boolean } = {}) {
    this.isPrivate = options.private === true;
    this.setState(new OfficeState());
    this.state.task = new TaskState();
    this.state.minutes = DAY_START_MINUTES;
    this.state.day = 1;
    this.state.quota = 0;
    this.state.quotaGoal = DAILY_QUOTA;
    this.state.phase = "work";
    this.resetTask();
    this.dayStartedAt = Date.now();

    this.setPatchRate(66);
    this.setTimestep(() => this.tick(), 50);

    this.onMessage<MovePayload>("move", (client, payload) => this.handleMove(client, payload));
    this.onMessage<ChatPayload>("chat", (client, payload) => this.handleChat(client, payload));
    this.onMessage<EmotePayload>("emote", (client, payload) => this.handleEmote(client, payload));
    this.onMessage<InteractPayload>("interact", (client, payload) =>
      this.handleInteract(client, payload),
    );
    this.onMessage<ElevatorPayload>("elevator", (client, payload) => this.handleElevator(client, payload));
    this.onMessage<TaskCompletePayload>("task:complete", (client) =>
      this.handleTaskComplete(client),
    );
    this.onMessage<TaskCompletePayload>("task:cancel", (client, payload) =>
      this.handleTaskCancel(client, payload),
    );

    console.log(`[office] room ${this.roomId} created (${this.isPrivate ? "private" : "public"})`);
  }

  onJoin(client: Client, options: { name?: string; preset?: PresetId } = {}) {
    const existing = this.state.players.get(client.sessionId);
    if (existing) {
      existing.connected = true;
      client.send("welcome", { roomId: this.roomId, isPrivate: this.isPrivate, day: this.state.day });
      if (this.state.phase === "payday" && this.lastPayday) client.send("payday", this.lastPayday);
      return;
    }

    const player = new PlayerState();
    player.name = this.uniqueName(cleanName(options.name));
    player.preset = isPreset(options.preset) ? options.preset : "manager";
    player.floor = GROUND_FLOOR;
    player.connected = true;
    player.energy = START_ENERGY;
    player.earned = 0;
    player.tasksDone = 0;
    player.taskId = "";
    player.dir = "up";
    player.moving = false;

    const spawnIndex = this.state.players.size % SPAWNS.length;
    const spawn = SPAWNS[spawnIndex];
    player.x = spawn.x;
    player.y = spawn.z;

    this.state.players.set(client.sessionId, player);
    this.lastMove.set(client.sessionId, { x: player.x, y: player.y, at: Date.now() });

    client.send("welcome", { roomId: this.roomId, isPrivate: this.isPrivate, day: this.state.day });
    if (this.state.phase === "payday" && this.lastPayday) client.send("payday", this.lastPayday);
    client.send("toast", { text: "Welcome to the Scranton branch. Try not to break the copier.", tone: "info" });

    this.systemChat(`${player.name} clocked in.`);
    console.log(`[office] ${player.name} joined ${this.roomId}`);
  }

  async onDrop(client: Client, code?: number) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;

    player.connected = false;
    player.moving = false;
    if (this.state.task.status === "active" && this.state.task.claimedBy === client.sessionId) {
      this.cancelTask("The copier was abandoned.");
    }
    player.taskId = "";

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
    client.send("toast", { text: "Welcome back. The copier noticed you were gone.", tone: "info" });
  }

  onLeave(client: Client, code?: number) {
    this.removePlayer(client.sessionId);
    void code;
  }

  private removePlayer(sessionId: string) {
    const player = this.state.players.get(sessionId);
    if (!player) return;
    if (this.state.task.status === "active" && this.state.task.claimedBy === sessionId) {
      this.cancelTask("The copier was abandoned.");
    }
    this.state.players.delete(sessionId);
    this.lastMove.delete(sessionId);
    this.lastChatAt.delete(sessionId);
    this.lastCoffeeAt.delete(sessionId);
    this.lastEmoteAt.delete(sessionId);
    this.completedJobs.delete(sessionId);
    this.systemChat(`${player.name} clocked out.`);
  }

  private tick() {
    const now = Date.now();
    if (this.state.phase !== "work") return;

    const elapsed = now - this.dayStartedAt;
    if (elapsed >= DAY_LENGTH_MS) {
      this.startPayday();
      return;
    }

    const progress = elapsed / DAY_LENGTH_MS;
    const minutes = Math.floor(
      DAY_START_MINUTES + progress * (DAY_END_MINUTES - DAY_START_MINUTES),
    );
    if (minutes !== this.state.minutes) this.state.minutes = minutes;

    const task = this.state.task;
    if (task.status === "active") {
      const pct = clamp((now - this.taskStartedAt) / TASK_DURATION_MS, 0, 1);
      const rounded = Math.round(pct * 100) / 100;
      if (rounded !== task.progress) task.progress = rounded;

      const claimer = this.state.players.get(task.claimedBy);
      if (!claimer) {
        this.cancelTask("The copier was abandoned.");
      } else {
        const near = claimer.floor === GROUND_FLOOR &&
          distance(claimer.x, claimer.y, COPY_STATION.x, COPY_STATION.z) <=
          COPY_STATION.radius + 1.2;
        if (!near) {
          this.cancelTask("You walked away from the copier.");
        } else if (now - this.taskStartedAt > TASK_DURATION_MS + 20_000) {
          this.cancelTask("The copier gave up waiting.");
        }
      }
    } else if (task.status === "done" && this.taskReadyAt > 0 && now >= this.taskReadyAt) {
      this.resetTask();
    }
  }

  private handleMove(client: Client, payload: MovePayload) {
    const player = this.state.players.get(client.sessionId);
    if (!player || !player.connected) return;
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

  private handleChat(client: Client, payload: ChatPayload) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    const now = Date.now();
    if (now - (this.lastChatAt.get(client.sessionId) ?? 0) < CHAT_COOLDOWN_MS) return;
    const text = cleanChat(payload?.text);
    if (!text) return;
    this.lastChatAt.set(client.sessionId, now);
    const message: ChatMessage = {
      id: randomUUID(),
      sessionId: client.sessionId,
      name: player.name,
      preset: player.preset as PresetId,
      text,
      ts: now,
      officeMinutes: this.state.minutes,
    };
    this.broadcast("chat", message);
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
    const station = stationById(payload.stationId, player.floor);
    if (!station?.network) return;

    if (station.id === "copier") {
      this.handleCopierInteract(client, player);
    } else if (station.id === "coffee") {
      this.handleCoffee(client, player);
    } else {
      this.handleOperationsJob(client, player, station);
    }
  }

  private handleElevator(client: Client, payload: ElevatorPayload) {
    const player = this.state.players.get(client.sessionId);
    if (!player?.connected || !isFloorId(payload?.from) || !isFloorId(payload.to)) return;
    if (player.floor !== payload.from || payload.from === payload.to) return;
    const station = stationById("elevator", player.floor);
    if (!station || distance(player.x, player.y, station.x, station.z) > station.radius + 0.4) {
      this.toast(client, "Step closer to the elevator.", "warn");
      return;
    }
    if (this.state.phase !== "work" || player.taskId) {
      this.toast(client, "Finish up here before changing floors.", "warn");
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

  private handleOperationsJob(client: Client, player: PlayerStateInstance, station: StationDef) {
    if (!station.job || this.state.phase !== "work") return;
    if (distance(player.x, player.y, station.x, station.z) > station.radius + 0.4) {
      this.toast(client, "Get a little closer to the work station.", "warn");
      return;
    }
    const completed = this.completedJobs.get(client.sessionId) ?? new Set<string>();
    if (completed.has(station.id)) {
      this.toast(client, "You already finished this job today.");
      return;
    }
    completed.add(station.id);
    this.completedJobs.set(client.sessionId, completed);
    player.earned += station.job.reward;
    player.tasksDone += 1;
    this.toast(client, `${station.job.completed} +$${station.job.reward} commission.`, "success");
  }

  private handleCopierInteract(client: Client, player: PlayerStateInstance) {
    if (
      distance(player.x, player.y, COPY_STATION.x, COPY_STATION.z) >
      COPY_STATION.radius + 0.5
    ) {
      this.toast(client, "Get a little closer to the copier.", "warn");
      return;
    }
    if (this.state.phase !== "work") {
      this.toast(client, "The office is closed for the day.", "warn");
      return;
    }
    if (this.state.task.status === "active") {
      this.toast(
        client,
        this.state.task.claimedByName
          ? `${this.state.task.claimedByName} is already on it.`
          : "Someone is already on it.",
        "info",
      );
      return;
    }
    if (this.state.task.status === "done") {
      this.toast(client, "The copier is fixed. Give it a minute.", "info");
      return;
    }
    if (player.energy < TASK_ENERGY_COST) {
      this.toast(client, "You need coffee before you can tackle that.", "warn");
      return;
    }

    const now = Date.now();
    this.state.task.status = "active";
    this.state.task.claimedBy = client.sessionId;
    this.state.task.claimedByName = player.name;
    this.state.task.progress = 0;
    this.taskStartedAt = now;
    this.taskReadyAt = 0;
    player.taskId = this.state.task.id;
    player.moving = false;

    if (process.env.NODE_ENV !== "production") {
      console.log(`[task] started by ${player.name}`);
    }
    this.broadcast("task:started", {
      taskId: this.state.task.id,
      byId: client.sessionId,
      byName: player.name,
      endsAt: now + TASK_DURATION_MS,
      duration: TASK_DURATION_MS,
    });
    this.broadcast("fx", { kind: "fix", floor: GROUND_FLOOR, x: COPY_STATION.x, y: COPY_STATION.z });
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
    if (player.energy >= MAX_ENERGY) {
      this.toast(client, "You are already fully caffeinated.", "info");
      return;
    }
    const gained = Math.min(COFFEE_ENERGY, MAX_ENERGY - player.energy);
    player.energy = Math.min(MAX_ENERGY, player.energy + COFFEE_ENERGY);
    this.lastCoffeeAt.set(client.sessionId, now);
    client.send("toast", { text: `+${gained} energy.`, tone: "success" });
    this.broadcast("fx", { kind: "coffee", floor: GROUND_FLOOR, x: COFFEE_STATION.x, y: COFFEE_STATION.z, playerId: client.sessionId });
    this.systemChat(`${player.name} grabbed a coffee.`);
  }

  private handleTaskComplete(client: Client) {
    const player = this.state.players.get(client.sessionId);
    const task = this.state.task;
    if (!player || player.floor !== GROUND_FLOOR) return;
    if (this.state.phase !== "work") return;
    if (task.status !== "active") return;
    if (task.claimedBy !== client.sessionId) {
      this.toast(client, "Someone else is on the copier.", "warn");
      return;
    }
    if (Date.now() - this.taskStartedAt < TASK_DURATION_MS - 900) {
      this.toast(client, "Give it a second — the pages are still warm.", "warn");
      return;
    }
    if (
      distance(player.x, player.y, COPY_STATION.x, COPY_STATION.z) >
      COPY_STATION.radius + 0.6
    ) {
      this.cancelTask("You walked away from the copier.");
      return;
    }
    if (process.env.NODE_ENV !== "production") {
      console.log(`[task] accepted by ${player.name}`);
    }

    const reward = TASK_REWARD;
    player.energy = Math.max(0, player.energy - TASK_ENERGY_COST);
    player.earned += reward;
    player.tasksDone += 1;
    player.taskId = "";
    this.state.quota += 1;
    task.status = "done";
    task.progress = 1;
    task.claimedBy = "";
    task.claimedByName = "";
    this.taskReadyAt = Date.now() + TASK_COOLDOWN_MS;
    this.taskStartedAt = 0;

    this.broadcast("task:done", {
      taskId: task.id,
      byName: player.name,
      reward,
      quota: this.state.quota,
      quotaGoal: this.state.quotaGoal,
    });
    this.broadcast("fx", { kind: "confetti", floor: GROUND_FLOOR, x: COPY_STATION.x, y: COPY_STATION.z });
    this.systemChat(
      `${player.name} cleared the copier jam. +$${reward}. Quota ${this.state.quota}/${this.state.quotaGoal}.`,
    );
  }

  private handleTaskCancel(client: Client, _payload?: TaskCompletePayload) {
    if (this.state.task.status === "active" && this.state.task.claimedBy === client.sessionId) {
      this.cancelTask("You stepped away from the copier.");
    }
  }

  private cancelTask(reason: string) {
    if (this.state.task.status !== "active") return;
    const claimer = this.state.players.get(this.state.task.claimedBy);
    if (claimer) claimer.taskId = "";
    this.state.task.status = "open";
    this.state.task.claimedBy = "";
    this.state.task.claimedByName = "";
    this.state.task.progress = 0;
    this.taskStartedAt = 0;
    this.taskReadyAt = Date.now() + 1500;
    this.broadcast("task:cancelled", { taskId: this.state.task.id, reason });
  }

  private resetTask() {
    this.state.task = new TaskState();
    this.state.task.id = "copier-task";
    this.state.task.status = "open";
    this.state.task.claimedBy = "";
    this.state.task.claimedByName = "";
    this.state.task.progress = 0;
    this.state.task.x = COPY_STATION.x;
    this.state.task.y = COPY_STATION.z;
    this.taskReadyAt = 0;
    this.taskStartedAt = 0;
  }

  private startPayday() {
    if (this.state.phase !== "work") return;
    if (this.state.task.status === "active") this.cancelTask("The workday is over.");
    this.state.phase = "payday";
    this.state.minutes = DAY_END_MINUTES;

    const players = [...this.state.players.entries()];
    const rows: PaydayRow[] = players
      .map(([id, p]) => ({
        id,
        name: p.name,
        preset: p.preset as PresetId,
        earned: p.earned,
        tasks: p.tasksDone,
        top: false,
      }))
      .sort((a, b) => b.earned - a.earned || b.tasks - a.tasks);
    const top = rows.find((row) => row.earned > 0);
    if (top) top.top = true;
    const total = rows.reduce((sum, row) => sum + row.earned, 0);
    const summary: PaydaySummary = {
      day: this.state.day,
      total,
      topName: top?.name ?? "",
      rows,
    };
    this.lastPayday = summary;

    this.broadcast("payday", summary);
    this.systemChat("Five o'clock. The workday is over.");
    this.clock.setTimeout(() => this.startNewDay(), 19000);
  }

  private startNewDay() {
    this.state.day += 1;
    this.state.minutes = DAY_START_MINUTES;
    this.state.quota = 0;
    this.state.phase = "work";
    this.completedJobs.clear();
    for (const player of this.state.players.values()) {
      player.energy = START_ENERGY;
      player.earned = 0;
      player.tasksDone = 0;
      player.taskId = "";
      player.moving = false;
    }
    this.resetTask();
    this.dayStartedAt = Date.now();
    this.lastPayday = null;
    this.broadcast("day:start", { day: this.state.day });
    this.systemChat(`Day ${this.state.day}. Clock in.`);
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

  private systemChat(text: string) {
    const message: ChatMessage = {
      id: randomUUID(),
      sessionId: "system",
      name: "Office",
      preset: "manager",
      text,
      ts: Date.now(),
      officeMinutes: this.state.minutes,
      system: true,
    };
    this.broadcast("chat", message);
  }

  private toast(client: Client, text: string, tone: ToastTone = "info") {
    client.send("toast", { text, tone });
  }

  onDispose() {
    console.log(`[office] room ${this.roomId} disposed`);
  }
}
