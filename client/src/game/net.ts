import type {
  ComputerPayload,
  ElevatorPayload,
  EmployeeActivationProfile,
  JoinOptions,
  MovePayload,
  OfficeDelta,
  OfficeView,
  PlayerView,
  PingPayload,
  PongPayload,
} from "@shared/protocol";
import type { EmoteId } from "@shared/constants";
import type { FoodPayload } from "@shared/food";
import type { MaintenancePayload } from "@shared/maintenance";
import type { DotCommand } from "@shared/dotOS";
import type { DotId } from "@shared/dots";
import type { BlackoutInput } from "@shared/blackout";
import type { CardGameAction } from "@shared/cardGames";
import type { PaperPlaneThrowPayload } from "@shared/paperPlanes";
import type { DanceOffAction } from "@shared/danceOff";
import type { PhotoBoothAction } from "@shared/photoBooth";
import { applyRcFrame, type GroupRcAction } from "@shared/rcRace";
import { SHOOTOUT_ID, type ShootoutAction } from "@shared/basketball";
import { GROUP_SWAG_PANEL, type GroupSwagAction } from "@shared/swagSprint";
import { GROUP_GOLF_PANEL, type GroupGolfAction } from "@shared/deskGolf";
import type { PersonalMountAction, PersonalMountKind } from "@shared/personalMounts";
import { bus } from "./bus";

class NetClient {
  private socket: WebSocket | null = null;
  private connection = 0;
  private readyConnection = 0;
  private intentionalLeave = false;
  private generation = 0;
  private heartbeat: number | undefined;
  private clockTimer: number | undefined;
  private retry: number | undefined;
  private reconnectSince = 0;
  private retryCount = 0;
  private suspended = false;
  private quietResume = false;
  private lastInputAt = 0;
  private currentActivity: string | null = null;
  /** serverEpochMs - localEpochMs, slewed toward clockTarget so it never jumps. */
  private clockOffset = 0;
  private clockTarget = 0;
  private clockStarted = false;
  private pingSeq = 0;
  private readonly pendingPings = new Map<number, number>();
  private clockSamples: Array<{ offset: number; rtt: number; at: number }> = [];
  private measuredRtt = 0;
  private players = new Map<string, PlayerView>();
  selfId = "";
  latest: OfficeView | null = null;

  get connected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN && this.readyConnection === this.connection;
  }
  /** Changes only after the new socket has its authoritative baseline. */
  get sessionVersion(): number {
    return this.readyConnection;
  }
  private get canSendMotion(): boolean {
    // The animation loop retries the latest state, including a release.
    // Never build a queue of old positions or steering commands.
    return this.connected && this.socket!.bufferedAmount < 1024;
  }
  /** Smoothed round-trip estimate from ping/pong samples. */
  get roundTripMs(): number {
    return this.measuredRtt;
  }
  private localEpoch(): number {
    return performance.timeOrigin + performance.now();
  }
  serverNow(): number {
    return this.localEpoch() + this.clockOffset;
  }

  async activate(activationCode: string): Promise<EmployeeActivationProfile> {
    const response = await fetch("/api/activate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activationCode }),
    });
    const result = await response.json().catch(() => null);
    if (!result)
      throw new Error("Can’t reach the event server. Please try again.");
    if (!response.ok)
      throw new Error(result.error ?? "Could not check your access code.");
    return result.employee;
  }

  async resume(): Promise<boolean> {
    const response = await fetch("/api/session");
    if (response.status === 204) return false;
    if (!response.ok)
      throw new Error("Could not restore the event connection.");
    const result = await response.json();
    this.intentionalLeave = false;
    this.suspended = false;
    this.quietResume = true;
    this.selfId = result.selfId;
    await this.open(this.generation);
    return true;
  }

  async connect(options: JoinOptions): Promise<void> {
    await this.leave();
    this.intentionalLeave = false;
    this.suspended = false;
    this.quietResume = true;
    const generation = this.generation;
    const response = await fetch("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(options),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error ?? "Could not join the event.");
    this.selfId = result.selfId;
    await this.open(generation);
  }
  private open(generation: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const connection = ++this.connection;
      let settled = false;
      let hasSnapshot = false;
      const url = new URL("/api/play", window.location.href);
      // Cookies are shared by tabs; a reconnect must keep this tab's identity.
      url.searchParams.set("selfId", this.selfId);
      url.searchParams.set("updates", "delta");
      url.searchParams.set("rc", "1");
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(url);
      this.socket = socket;
      const timeout = window.setTimeout(() => {
        if (connection !== this.connection) return;
        if (!settled) {
          settled = true;
          reject(new Error("Connection timed out. Please try again."));
          socket.close();
        }
      }, 10_000);
      socket.onopen = () => {
        if (generation !== this.generation || connection !== this.connection) {
          socket.close();
          return;
        }
        window.clearInterval(this.heartbeat);
        this.startClock();
        this.pendingPings.clear();
      };
      socket.onmessage = (event) => {
        if (generation !== this.generation || connection !== this.connection) return;
        const { type, payload } = JSON.parse(event.data);
        if (type === "snapshot") {
          this.seedClock(payload.serverTime);
          hasSnapshot = true;
          this.latest = payload;
          this.players = new Map((payload as OfficeView).players.map((player) => [player.id, player]));
          this.readyConnection = connection;
          bus.emit("snapshot", payload);
          if (!settled) {
            settled = true;
            window.clearTimeout(timeout);
            if (this.reconnectSince && !this.quietResume)
              bus.emit("toast", {
                text: "Back online. Welcome back!",
                tone: "success",
              });
            this.reconnectSince = 0;
            this.retryCount = 0;
            this.quietResume = false;
            this.sendPing();
            this.heartbeat = window.setInterval(this.sendPing, 4_000);
            this.activity(this.currentActivity);
            resolve();
          }
        } else if (type === "office:delta") {
          if (hasSnapshot) this.applyDelta(payload);
        } else if (type === "pong") {
          this.handlePong(payload);
        } else if (type === "welcome") {
          this.selfId = payload.selfId;
          bus.emit("welcome", payload);
        } else if (type === "toast") bus.emit("toast", payload);
        else if (type === "dot-os:reply") bus.emit("dot-os:reply", payload);
        else if (type === "b1:access") bus.emit("b1:access", payload);
        else if (type === "elevator:rejected") bus.emit("elevator:rejected", payload);
        else if (type === "board:reply") bus.emit("board:reply", payload);
        else if (type === "cards:state") bus.emit("cards:state", payload);
        else if (type === "photo-booth:photo") bus.emit("photo-booth:photo", payload);
        else if (type === "emote") bus.emit("emote", payload);
        else if (type === "fx") bus.emit("fx", payload);
        else if (type === "correction") bus.emit("correction", payload);
        else if (type === "interact:rejected") bus.emit("interact:rejected", payload);
        else if (type === "plane:launched") {
          // Show even a short throw immediately, before the next office snapshot.
          if (this.latest) this.latest = { ...this.latest, paperPlanes: [...(this.latest.paperPlanes ?? []).filter((plane) => plane.id !== payload.id), payload] };
          bus.emit("plane:launched", payload);
        } else if (type === "plane:impact") {
          if (this.latest) this.latest = { ...this.latest, paperPlanes: (this.latest.paperPlanes ?? []).filter((plane) => plane.id !== payload.id) };
          bus.emit("plane:impact", payload);
        }
      };
      socket.onerror = () => {
        /* onclose handles retries and initial failure. */
      };
      socket.onclose = (event) => {
        window.clearTimeout(timeout);
        if (connection !== this.connection) return;
        if (generation !== this.generation || this.intentionalLeave) return;
        window.clearInterval(this.heartbeat);
        if (this.socket === socket) this.socket = null;
        if (!hasSnapshot) {
          if (!settled) {
            settled = true;
            reject(new Error("Could not connect to the event server."));
          }
          return;
        }
        if ([4008, 4009].includes(event.code)) {
          bus.emit("left", { code: event.code });
          return;
        }
        // A hidden tab is deliberately away. Keep the last view and wait for
        // the tab to become visible again instead of showing a reconnect loop.
        if (this.suspended || document.visibilityState === "hidden") return;
        if (!this.reconnectSince) {
          this.reconnectSince = Date.now();
          if (!this.quietResume)
            bus.emit("toast", {
              text: "Connection dropped. Reconnecting to the event…",
              tone: "warn",
            });
        }
        this.reconnect(generation);
      };
    });
  }
  /** A coarse offset for the first frames until a round-trip sample arrives. */
  private seedClock(serverTime: number): void {
    if (!Number.isFinite(serverTime) || this.clockStarted) return;
    this.clockOffset = this.clockTarget = serverTime - this.localEpoch();
  }
  private startClock(): void {
    if (this.clockTimer !== undefined) return;
    this.clockTimer = window.setInterval(() => {
      const diff = this.clockTarget - this.clockOffset;
      // A discontinuous clock (resume from sleep, reconnect to a different
      // server) should snap rather than slew for minutes.
      if (Math.abs(diff) > 250) {
        this.clockOffset = this.clockTarget;
        return;
      }
      if (Math.abs(diff) < 0.05) {
        this.clockOffset = this.clockTarget;
        return;
      }
      // Correct drift gradually. A jump would make dancers, the disco lights
      // and the music scheduler snap mid-beat.
      this.clockOffset += Math.min(2, Math.max(-2, diff * 0.05));
    }, 50);
  }
  private sendPing = (): void => {
    if (!this.connected) return;
    if (this.pendingPings.size >= 3) {
      // Wi-Fi can disappear without a close event. A closing TCP socket may
      // linger, so start recovery without waiting for its close handshake.
      window.clearInterval(this.heartbeat);
      this.connection++;
      this.socket?.close(4000, "Heartbeat timeout");
      this.socket = null;
      this.reconnectSince = Date.now();
      bus.emit("toast", { text: "Connection stalled. Reconnecting to the event…", tone: "warn" });
      this.reconnect(this.generation);
      return;
    }
    const seq = ++this.pingSeq;
    this.pendingPings.set(seq, performance.now());
    const payload: PingPayload = { seq, at: Date.now() };
    this.send("ping", payload);
  };
  private handlePong(payload: PongPayload): void {
    if (!Number.isFinite(payload?.serverTime)) return;
    const seq = typeof payload.seq === "number" ? payload.seq : undefined;
    const sentAt = seq === undefined ? undefined : this.pendingPings.get(seq);
    // A pong on an ordered socket also proves the earlier pings made it through.
    if (seq !== undefined) for (const key of this.pendingPings.keys()) if (key <= seq) this.pendingPings.delete(key);
    const now = performance.now();
    if (sentAt === undefined) {
      if (!this.clockStarted)
        this.clockOffset = this.clockTarget = payload.serverTime - this.localEpoch();
      return;
    }
    const rtt = Math.max(0, now - sentAt);
    // The server timestamps the ping when it receives it. Assuming a roughly
    // symmetric path, the midpoint of the round trip is the best local anchor.
    const midpoint = performance.timeOrigin + (sentAt + now) / 2;
    const offset = payload.serverTime - midpoint;
    this.measuredRtt = this.measuredRtt ? this.measuredRtt + (rtt - this.measuredRtt) * 0.25 : rtt;
    const at = Date.now();
    this.clockSamples = this.clockSamples.filter((sample) => at - sample.at < 60_000);
    this.clockSamples.push({ offset, rtt, at });
    if (this.clockSamples.length > 12) this.clockSamples.shift();
    // The lowest-RTT sample carries the least one-way delay, so it is the most
    // trustworthy anchor. Other samples only contribute through smoothing.
    const best = this.clockSamples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
    if (!this.clockStarted) {
      this.clockStarted = true;
      this.clockOffset = this.clockTarget = best.offset;
      return;
    }
    this.clockTarget = best.offset;
  }
  private applyDelta(delta: OfficeDelta): void {
    if (!this.latest) return;
    this.seedClock(delta.serverTime);
    let players = this.latest.players;
    if (delta.players || delta.removed || delta.motion) {
      for (const id of delta.removed ?? []) this.players.delete(id);
      for (const player of delta.players ?? []) this.players.set(player.id, player);
      for (const motion of delta.motion ?? []) {
        const player = this.players.get(motion.id);
        if (player) this.players.set(player.id, { ...player, ...motion });
      }
      players = [...this.players.values()];
    }
    this.latest = { ...this.latest, ...delta.world, players, serverTime: delta.serverTime };
    if (delta.rcFrame && this.latest.rcRace) this.latest.rcRace = applyRcFrame(this.latest.rcRace, delta.rcFrame);
    bus.emit(delta.players || delta.removed || delta.world || delta.rcFrame ? "snapshot" : "motion", this.latest);
  }

  private canReconnect(generation: number) {
    return generation === this.generation && !this.intentionalLeave && !this.suspended &&
      document.visibilityState !== "hidden" && !this.openingOrOpen;
  }
  private reconnect(generation: number) {
    if (!this.canReconnect(generation)) return;
    const delay = Math.min(5_000, 750 * 2 ** Math.min(this.retryCount, 3)) + Math.random() * 250;
    this.retryCount++;
    this.retry = window.setTimeout(() => {
      void this.tryReconnect(generation);
    }, delay);
  }
  private get openingOrOpen(): boolean {
    return this.socket?.readyState === WebSocket.CONNECTING || this.socket?.readyState === WebSocket.OPEN;
  }
  private async tryReconnect(generation: number) {
    if (!this.canReconnect(generation)) return;
    if (this.retryCount >= 2 && this.quietResume) {
      this.quietResume = false;
      bus.emit("toast", { text: "Reconnecting to your place in the office…", tone: "warn" });
    }
    if (this.retryCount >= 2) {
      const response = await fetch("/api/session", { cache: "no-store", signal: AbortSignal.timeout(5000) }).catch(() => null);
      if (!this.canReconnect(generation)) return;
      if (response?.status === 204) {
        bus.emit("left", {});
        return;
      }
    }
    try {
      await this.open(generation);
    } catch {
      this.reconnect(generation);
    }
  }
  private send(type: string, payload: unknown) {
    if (this.connected) this.socket!.send(JSON.stringify({ type, payload }));
  }
  sendMove(payload: MovePayload): boolean {
    if (!this.canSendMotion) return false;
    this.send("move", payload);
    return true;
  }
  answerTraining(startedAt: number, question: number, answer: number) {
    this.send("training", { startedAt, question, answer });
  }
  sendEmote(emote: EmoteId) {
    this.send("emote", { emote });
  }
  interact(stationId: string) {
    this.send("interact", { stationId });
  }
  throwPlane(payload: PaperPlaneThrowPayload) {
    this.send("plane:throw", payload);
  }
  danceOff(payload: DanceOffAction) {
    if (!this.connected) {
      bus.emit("toast", { text: "Reconnecting. Wait a moment before joining the dance-off.", tone: "warn" });
      return;
    }
    this.send("dance-off", payload);
  }
  food(payload: FoodPayload) {
    this.send("food", payload);
  }
  photoBooth(payload: PhotoBoothAction) {
    this.send("photo-booth", payload);
  }
  rcRace(payload: GroupRcAction): boolean {
    if (!this.canSendMotion) return false;
    this.send("rc-race", payload);
    return true;
  }
  shootout(payload: ShootoutAction): boolean {
    if (!this.connected) {
      bus.emit("toast", { text: "Reconnecting to the shootout…", tone: "warn" });
      return false;
    }
    this.send(SHOOTOUT_ID, payload);
    return true;
  }
  swagSprint(payload: GroupSwagAction): boolean {
    if (!this.connected) {
      bus.emit("toast", { text: "Reconnecting to Swag Box Sprint…", tone: "warn" });
      return false;
    }
    this.send(GROUP_SWAG_PANEL, payload);
    return true;
  }
  groupGolf(payload: GroupGolfAction): boolean {
    if (!this.connected) {
      bus.emit("toast", { text: "Reconnecting to Desk Golf…", tone: "warn" });
      return false;
    }
    this.send(GROUP_GOLF_PANEL, payload);
    return true;
  }
  personalMount(payload: PersonalMountAction) {
    if (!this.connected) {
      bus.emit("toast", { text: "Reconnecting. Your mount will be ready in a moment.", tone: "warn" });
      return;
    }
    this.send("personal-mount", payload);
  }
  claimCamel(score: number, crossings: number) {
    this.personalMount({ action: "claim", kind: "camel", score, crossings });
  }
  callMount(kind: PersonalMountKind) {
    this.personalMount({ action: "call", kind });
  }
  callCamel() {
    this.callMount("camel");
  }
  maintenance(payload: MaintenancePayload) {
    this.send("maintenance", payload);
  }
  dotOS(command: DotCommand) {
    this.send("dot-os", {...command,runId:this.latest?.blackout.runId});
  }
  b1(payload: BlackoutInput) {
    this.send("b1", {...payload,runId:this.latest?.blackout.runId});
  }
  cards(payload: CardGameAction) {
    if (!this.connected) {
      bus.emit("toast", { text: "Reconnecting. Your card table will resume shortly.", tone: "warn" });
      return;
    }
    this.send("cards", payload);
  }
  writeBoard(text: string) {
    this.send("board:write", { text });
  }
  pinDot(id: DotId | null) {
    this.send("dot:pin", { id });
  }
  computer(payload: ComputerPayload) {
    this.send("computer", payload);
  }
  takeElevator(payload: ElevatorPayload) {
    this.send("elevator", payload);
  }
  activity(activity: string | null, input = false) {
    this.currentActivity = activity;
    this.send("activity", { activity, input });
  }
  markInput = () => {
    if (!this.connected || Date.now() - this.lastInputAt < 1000) return;
    this.lastInputAt = Date.now();
    this.activity(this.currentActivity, true);
  };
  /** Stop the client and release the socket. The server keeps the place. */
  suspend = () => {
    if (this.intentionalLeave || this.suspended) return;
    this.suspended = true;
    this.quietResume = true;
    window.clearInterval(this.heartbeat);
    window.clearInterval(this.clockTimer);
    this.clockTimer = undefined;
    window.clearTimeout(this.retry);
    this.retry = undefined;
    this.reconnectSince = 0;
    this.retryCount = 0;
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;
    try {
      socket.close(4001, "Away");
    } catch {
      /* The socket already closed. */
    }
  };
  /** Reconnect to the retained place after the tab becomes active again. */
  resumeFromAway = async (): Promise<void> => {
    if (document.visibilityState !== "visible" || !this.selfId) return;
    const returning = this.suspended;
    this.suspended = false;
    this.quietResume = this.quietResume || returning;
    if (this.connected) {
      this.startClock();
      this.sendPing();
      return;
    }
    // The socket may be open but still waiting for its initial snapshot.
    if (this.openingOrOpen) return;
    window.clearTimeout(this.retry);
    this.retry = undefined;
    this.retryCount = 0;
    if (!this.reconnectSince) this.reconnectSince = Date.now();
    try {
      await this.open(this.generation);
    } catch {
      this.reconnect(this.generation);
    }
  };
  /** The document is closing or navigating away. The server gets a short
   * refresh grace; if this page does not come back, the place is removed. */
  pageHide = (): void => {
    if (this.intentionalLeave) return;
    this.suspend();
    if (!this.selfId) return;
    const body = JSON.stringify({ selfId: this.selfId });
    try {
      if (navigator.sendBeacon) {
        const sent = navigator.sendBeacon(
          "/api/exit",
          new Blob([body], { type: "application/json" }),
        );
        if (sent) return;
      }
    } catch {
      /* Fall through to keepalive fetch. */
    }
    try {
      void fetch("/api/exit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      });
    } catch {
      /* The socket close still marks the player away. */
    }
  };
  markVisible = () => {
    if (document.visibilityState === "visible") void this.resumeFromAway();
    else this.suspend();
  };
  async leave(): Promise<void> {
    this.intentionalLeave = true;
    this.suspended = false;
    this.quietResume = false;
    this.generation++;
    window.clearInterval(this.heartbeat);
    window.clearInterval(this.clockTimer);
    window.clearTimeout(this.retry);
    this.send("leave", {});
    this.socket?.close(1000, "Left event");
    this.socket = null;
    this.latest = null;
    this.players.clear();
    this.selfId = "";
    this.reconnectSince = 0;
    this.retryCount = 0;
    this.currentActivity = null;
    this.clockTimer = undefined;
    this.clockStarted = false;
    this.clockSamples = [];
    this.pendingPings.clear();
    this.measuredRtt = 0;
  }
}

export const net = new NetClient();
if (import.meta.env.DEV) {
  (window as unknown as { __officeNet?: NetClient }).__officeNet = net;
}
window.addEventListener("keydown", net.markInput);
window.addEventListener("pointerdown", net.markInput);
document.addEventListener("visibilitychange", net.markVisible);
window.addEventListener("pagehide", net.pageHide);
window.addEventListener("pageshow", net.markVisible);
