import { Client } from "@colyseus/sdk";
import type { OffsiteCommand, OffsiteView } from "@shared/offsite";
import { readAppearance } from "@shared/avatar";
import type {
  BoardNote,
  ComputerPayload,
  CorrectionPayload,
  DotAward,
  ElevatorPayload,
  EmoteEventPayload,
  FxPayload,
  JoinOptions,
  MovePayload,
  OfficeView,
  PlayerView,
  ToastPayload,
  WelcomePayload,
} from "@shared/protocol";
import { GROUND_FLOOR, isFloorId, type Direction, type EmoteId, type PresetId } from "@shared/constants";
import { bus } from "./bus";

type JoinMode = "public" | "private" | "code" | "offsite";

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
      appearance: readAppearance(player.appearance),
      floor: isFloorId(player.floor) ? player.floor : GROUND_FLOOR,
      x: Number(player.x) || 0,
      y: Number(player.y) || 0,
      dir: (player.dir ?? "down") as Direction,
      moving: player.moving === true,
      seatId: player.seatId ?? "",
      usingComputer: player.usingComputer === true,
      drinking: player.drinking === true,
      connected: player.connected !== false,
    });
  });

  return {
    players,
    board: Array.from<BoardNote, BoardNote>(state.board ?? [], ({ id, author, text }) => ({ id, author, text })),
    dots: Array.from<DotAward, DotAward>(state.dots ?? [], ({ title, winner, detail }) => ({ title, winner, detail })),
  };
}

class NetClient {
  private client: Client | null = null;
  private room: any = null;
  private intentionalLeave = false;

  selfId = "";
  latest: OfficeView | null = null;
  isPrivate = false;
  isOffsite = false;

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
  ): Promise<{ roomId: string; isPrivate: boolean; isOffsite: boolean }> {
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
    if (mode === "private" || mode === "offsite") {
      room = await client.create(mode === "offsite" ? "office-offsite" : "office-private", options);
    } else if (mode === "code" && roomId) {
      room = await client.joinById(roomId, options);
    } else {
      room = await client.joinOrCreate("office", options);
    }

    this.room = room;
    this.selfId = room.sessionId;
    this.isOffsite = room.name === "office-offsite";
    this.isPrivate = this.isOffsite || room.name === "office-private";
    this.bindHandlers();

    // The SDK resolves the join after the initial state has arrived.
    if (room.state) this.handleState(room.state);
    if (this.isOffsite) this.offsite({ action: "sync" });

    return { roomId: room.roomId, isPrivate: this.isPrivate, isOffsite: this.isOffsite };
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
    on("toast", (payload: ToastPayload) => bus.emit("toast", payload));
    on("emote", (payload: EmoteEventPayload) => bus.emit("emote", payload));
    on("fx", (payload: FxPayload) => bus.emit("fx", payload));
    on("correction", (payload: CorrectionPayload) => bus.emit("correction", payload));
    if (this.isOffsite) on("offsite:state", (payload: OffsiteView) => bus.emit("offsite", payload));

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
      if (this.isOffsite) this.offsite({ action: "sync" });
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

  sendEmote(emote: EmoteId): void {
    this.room?.send("emote", { emote });
  }

  interact(stationId: string): void {
    this.room?.send("interact", { stationId });
  }

  writeBoard(text: string): void {
    this.room?.send("board:write", { text });
  }

  computer(payload: ComputerPayload): void {
    this.room?.send("computer", payload);
  }

  offsite(command: OffsiteCommand): void {
    this.room?.send("offsite:command", command);
  }

  takeElevator(payload: ElevatorPayload): void {
    this.room?.send("elevator", payload);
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
    this.isOffsite = false;
  }
}

export const net = new NetClient();
export type { JoinMode };
