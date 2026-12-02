import { Client } from "@colyseus/sdk";
import type {
  ChatMessage,
  CorrectionPayload,
  DayStartPayload,
  ElevatorPayload,
  EmoteEventPayload,
  FxPayload,
  JoinOptions,
  MovePayload,
  OfficeView,
  PaydaySummary,
  PlayerView,
  TaskCancelledPayload,
  TaskDonePayload,
  TaskStartedPayload,
  ToastPayload,
  WelcomePayload,
} from "@shared/protocol";
import { GROUND_FLOOR, isFloorId, type Direction, type EmoteId, type PresetId } from "@shared/constants";
import { bus } from "./bus";

type JoinMode = "public" | "private" | "code";

const ENDPOINT =
  (import.meta.env.VITE_SERVER_URL as string | undefined)?.replace(/\/$/, "") ||
  (import.meta.env.DEV ? "http://localhost:2567" : window.location.origin);

function mapState(state: any): OfficeView {
  const players: PlayerView[] = [];
  state.players?.forEach((player: any, id: string) => {
    players.push({
      id,
      name: player.name ?? "Coworker",
      preset: (player.preset ?? "manager") as PresetId,
      floor: isFloorId(player.floor) ? player.floor : GROUND_FLOOR,
      x: Number(player.x) || 0,
      y: Number(player.y) || 0,
      dir: (player.dir ?? "down") as Direction,
      moving: player.moving === true,
      connected: player.connected !== false,
      energy: Number(player.energy) || 0,
      earned: Number(player.earned) || 0,
      tasksDone: Number(player.tasksDone) || 0,
      taskId: player.taskId ?? "",
    });
  });

  const task = state.task;
  return {
    players,
    task:
      task && task.id
        ? {
            id: task.id,
            status: task.status,
            claimedBy: task.claimedBy ?? "",
            claimedByName: task.claimedByName ?? "",
            progress: Number(task.progress) || 0,
            x: Number(task.x) || 0,
            y: Number(task.y) || 0,
          }
        : null,
    minutes: Number(state.minutes) || 540,
    day: Number(state.day) || 1,
    quota: Number(state.quota) || 0,
    quotaGoal: Number(state.quotaGoal) || 6,
    phase: state.phase === "payday" ? "payday" : "work",
  };
}

class NetClient {
  private client: Client | null = null;
  private room: any = null;
  private intentionalLeave = false;

  selfId = "";
  latest: OfficeView | null = null;
  isPrivate = false;

  get connected(): boolean {
    return this.room !== null;
  }

  get roomId(): string | null {
    return this.room?.roomId ?? null;
  }

  async connect(
    mode: JoinMode,
    options: JoinOptions,
    roomId?: string,
  ): Promise<{ roomId: string; isPrivate: boolean }> {
    if (this.room) {
      this.intentionalLeave = true;
      try {
        await this.room.leave();
      } catch {
        // already gone
      }
    }
    this.reset();
    this.intentionalLeave = false;
    const client = new Client(ENDPOINT);
    this.client = client;

    let room: any;
    if (mode === "private") {
      room = await client.create("office-private", {
        name: options.name,
        preset: options.preset,
      });
    } else if (mode === "code" && roomId) {
      room = await client.joinById(roomId, {
        name: options.name,
        preset: options.preset,
      });
    } else {
      room = await client.joinOrCreate("office", {
        name: options.name,
        preset: options.preset,
      });
    }

    this.room = room;
    this.selfId = room.sessionId;
    this.isPrivate = room.name === "office-private";
    this.bindHandlers();

    // The SDK resolves the join after the initial state has arrived.
    if (room.state) this.handleState(room.state);

    return { roomId: room.roomId, isPrivate: this.isPrivate };
  }

  private bindHandlers() {
    const room = this.room;
    if (!room) return;

    room.onStateChange((state: any) => this.handleState(state));

    const on = (type: string, callback: (payload: any) => void) => {
      try {
        room.onMessage(type, callback);
      } catch (error) {
        console.warn(`[net] could not subscribe to ${type}`, error);
      }
    };

    on("welcome", (payload: WelcomePayload) => {
      this.isPrivate = payload.isPrivate;
      bus.emit("welcome", payload);
    });
    on("chat", (payload: ChatMessage) => bus.emit("chat", payload));
    on("toast", (payload: ToastPayload) => bus.emit("toast", payload));
    on("emote", (payload: EmoteEventPayload) => bus.emit("emote", payload));
    on("fx", (payload: FxPayload) => bus.emit("fx", payload));
    on("correction", (payload: CorrectionPayload) => bus.emit("correction", payload));
    on("task:started", (payload: TaskStartedPayload) => bus.emit("taskStarted", payload));
    on("task:done", (payload: TaskDonePayload) => bus.emit("taskDone", payload));
    on("task:cancelled", (payload: TaskCancelledPayload) =>
      bus.emit("taskCancelled", payload),
    );
    on("payday", (payload: PaydaySummary) => bus.emit("payday", payload));
    on("day:start", (payload: DayStartPayload) => bus.emit("dayStart", payload));

    room.onError((code: number, message?: string) => {
      console.error("[net] room error", code, message);
      bus.emit("toast", { text: "The office line went dead. Try reconnecting.", tone: "warn" });
    });

    room.onDrop(() => {
      if (this.intentionalLeave) return;
      bus.emit("toast", {
        text: "Connection dropped. The office is holding your seat…",
        tone: "warn",
      });
    });

    room.onReconnect(() => {
      bus.emit("toast", { text: "Back online. Nobody noticed.", tone: "success" });
    });

    room.onLeave((code: number) => {
      if (this.intentionalLeave) return;
      bus.emit("left", { code });
    });
  }

  private handleState(state: any) {
    try {
      const view = mapState(state);
      this.latest = view;
      bus.emit("snapshot", view);
    } catch (error) {
      console.error("[net] bad state", error);
    }
  }

  sendMove(payload: MovePayload): void {
    this.room?.send("move", payload);
  }

  sendChat(text: string): void {
    this.room?.send("chat", { text });
  }

  sendEmote(emote: EmoteId): void {
    this.room?.send("emote", { emote });
  }

  interact(stationId: string): void {
    this.room?.send("interact", { stationId });
  }

  takeElevator(payload: ElevatorPayload): void {
    this.room?.send("elevator", payload);
  }

  completeTask(taskId: string): void {
    this.room?.send("task:complete", { taskId });
  }

  cancelTask(taskId: string): void {
    this.room?.send("task:cancel", { taskId });
  }

  async leave(): Promise<void> {
    this.intentionalLeave = true;
    try {
      await this.room?.leave();
    } catch {
      // already gone
    }
    this.reset();
  }

  private reset() {
    this.room = null;
    this.client = null;
    this.latest = null;
    this.selfId = "";
    this.isPrivate = false;
  }
}

export const net = new NetClient();
export type { JoinMode };
