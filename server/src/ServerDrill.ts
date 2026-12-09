import {
  DRILL_AI_LINES,
  DRILL_BREAKER,
  DRILL_CONSOLE,
  DRILL_COOLDOWN_MS,
  DRILL_DURATION_MS,
  DRILL_FAKE_HEALTHY_MS,
  DRILL_FLOOR,
  DRILL_RACK_LABEL,
  DRILL_REBUILD_MS,
  DRILL_RESET_WINDOW_MS,
  DRILL_SPARES,
  DRILL_TRICK_AT_MS,
  createServerDrill,
  type ServerDrillAction,
  type ServerDrillContributor,
  type ServerDrillState,
} from "../../shared/serverDrill";
import { rackById } from "../../shared/maintenance";
import { distance } from "../../shared/world";
import type { ToastTone } from "../../shared/protocol";
import type { OfficeState } from "./state";

type Tell = (id: string, text: string) => void;
type Announce = (text: string, tone: ToastTone) => void;

const RACK_REACH = 1.75;
const SPARE_LABEL = "2TB NVMe cold spare";

/**
 * The first On Call drill. This is deliberately a physical checklist rather
 * than a terminal simulation: every step happens at a prop in B1.
 */
export class ServerDrill {
  private state: ServerDrillState = createServerDrill();

  constructor(
    private readonly office: OfficeState,
    private readonly tell: Tell,
    private readonly announce: Announce,
  ) {}

  get view(): ServerDrillState {
    return this.state;
  }

  get active(): boolean {
    return this.state.phase === "active";
  }

  start(now = Date.now()): boolean {
    if (this.active) return false;
    this.state = createServerDrill();
    this.state.runId = crypto.randomUUID();
    this.state.phase = "active";
    this.state.startedAt = now;
    this.state.endsAt = now + DRILL_DURATION_MS;
    this.state.aiLine = DRILL_AI_LINES.start;
    this.state.aiAt = now;
    this.state.log = [{ at: now, actor: "B1", text: `Incident opened on ${DRILL_RACK_LABEL}.` }];
    this.announce("B1 needs backup. The server room is down — head to B1.", "warn");
    return true;
  }

  end(by: string, now = Date.now()): void {
    if (!this.active) return;
    this.fail(now, `${by} ended the drill.`);
  }

  taunt(text: string, now = Date.now()): void {
    if (this.state.phase === "idle") return;
    const line = text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!line) return;
    this.state.aiLine = line;
    this.state.aiAt = now;
  }

  extend(ms: number, now = Date.now()): void {
    if (!this.active) return;
    this.state.endsAt = Math.max(now + 5_000, this.state.endsAt + Math.max(0, ms));
  }

  release(id: string): void {
    if (this.state.resetKeyById === id) {
      this.state.resetKeyById = "";
      this.state.resetKeyAt = 0;
    }
  }

  handle(id: string, payload: ServerDrillAction): void {
    const player = this.office.players.get(id);
    if (!player?.connected || !this.active) return;
    if (player.seatId || player.drinking || player.eatingUntil || player.usingComputer) return;
    if (player.floor !== DRILL_FLOOR) return;
    const now = Date.now();
    const rack = rackById(this.state.rackId);
    if (!rack) return;
    const atRack = player.y > rack.z && distance(player.x, player.y, rack.x, rack.approachZ) <= RACK_REACH;
    const atSpares = distance(player.x, player.y, DRILL_SPARES.x, DRILL_SPARES.z) <= DRILL_SPARES.radius;
    const atBreaker = player.y > DRILL_BREAKER.z + 0.1 &&
      distance(player.x, player.y, DRILL_BREAKER.x, DRILL_BREAKER.z) <= DRILL_BREAKER.radius;
    const atConsole = player.y > DRILL_CONSOLE.z - 0.5 &&
      distance(player.x, player.y, DRILL_CONSOLE.x, DRILL_CONSOLE.z) <= DRILL_CONSOLE.radius;
    const actor = player.name;

    switch (payload.action) {
      case "open-rack":
        if (!atRack) return this.tooFar(id, "Move closer to rack B05.");
        if (this.state.doorOpen) return;
        this.state.doorOpen = true;
        this.credit(id, actor);
        this.log(now, actor, `opened ${DRILL_RACK_LABEL}.`);
        return;
      case "breaker": {
        if (!atBreaker) return this.tooFar(id, "Move closer to the power panel.");
        if (this.state.breakerOff) {
          this.state.breakerOff = false;
          this.log(now, actor, "switched circuit 4 back on.");
          if (this.state.drivePulled && !this.state.driveInserted) {
            this.mistake(id, actor, now, "The drive is still out. Power is live again.");
            this.state.aiLine = DRILL_AI_LINES.powerFirst;
            this.state.aiAt = now;
          } else {
            this.credit(id, actor);
          }
          return;
        }
        this.state.breakerOff = true;
        this.credit(id, actor);
        this.log(now, actor, "isolated circuit 4.");
        return;
      }
      case "pull-drive":
        if (!atRack) return this.tooFar(id, "Move closer to rack B05.");
        if (!this.state.doorOpen) return this.tooFar(id, "Open the rack door first.");
        if (!this.state.breakerOff) {
          this.mistake(id, actor, now, "Cut circuit 4 before pulling a live drive.");
          return;
        }
        if (this.state.drivePulled) return;
        this.state.drivePulled = true;
        this.credit(id, actor);
        this.log(now, actor, "pulled the failed drive from bay 3.");
        return;
      case "take-spare":
        if (!atSpares) return this.tooFar(id, "The cold spares are on the west shelf.");
        if (!this.state.drivePulled) return this.tooFar(id, "Pull the failed drive before fetching a replacement.");
        if (this.state.spareTaken) return;
        this.state.spareTaken = true;
        this.credit(id, actor);
        this.log(now, actor, `took the ${SPARE_LABEL}.`);
        return;
      case "insert-drive":
        if (!atRack) return this.tooFar(id, "Move closer to rack B05.");
        if (!this.state.doorOpen) return this.tooFar(id, "Open the rack door first.");
        if (!this.state.drivePulled) return this.tooFar(id, "There is no empty bay to fill yet.");
        if (!this.state.spareTaken) return this.tooFar(id, "Fetch the cold spare first.");
        if (!this.state.breakerOff) {
          this.mistake(id, actor, now, "Cut circuit 4 before seating the replacement.");
          return;
        }
        if (this.state.driveInserted) return;
        this.state.driveInserted = true;
        this.state.rebuildDoneAt = now + DRILL_REBUILD_MS;
        this.credit(id, actor);
        this.log(now, actor, "seated the cold spare. Array rebuilding.");
        return;
      case "reset-arm": {
        if (!atConsole) return this.tooFar(id, "Arm the reset at the on-call console.");
        if (!this.state.driveInserted) return this.tooFar(id, "The replacement is not seated yet.");
        if (now < this.state.rebuildDoneAt) return this.tooFar(id, "Wait for the amber rebuild light.");
        if (this.state.resetKeyAt) return;
        this.state.resetKeyById = id;
        this.state.resetKeyAt = now;
        this.credit(id, actor);
        this.log(now, actor, "armed the console restart key.");
        return;
      }
      case "main-breaker":
        if (!atBreaker) return this.tooFar(id, "Flip the main breaker at the power panel.");
        if (!this.state.resetKeyAt) return this.tooFar(id, "Someone has to arm the console reset key first.");
        if (now - this.state.resetKeyAt > DRILL_RESET_WINDOW_MS) {
          this.state.resetKeyAt = 0;
          this.state.resetKeyById = "";
          this.mistake(id, actor, now, "The restart window closed. Arm the console key again.");
          return;
        }
        this.credit(id, actor);
        this.resolve(actor, now);
        return;
    }
  }

  tick(now = Date.now()): void {
    const state = this.state;
    if (state.phase === "idle") return;
    if (state.phase === "active") {
      if (now >= state.endsAt) {
        this.fail(now, "The drill timer expired.");
        return;
      }
      if (!state.fakeHealthyUsed && now - state.startedAt >= DRILL_TRICK_AT_MS) {
        state.fakeHealthyUsed = true;
        state.fakeHealthyUntil = now + DRILL_FAKE_HEALTHY_MS;
        state.aiLine = DRILL_AI_LINES.fakeHealthy;
        state.aiAt = now;
        this.log(now, "DOT-9", "faked a green healthcheck.");
      }
      if (state.resetKeyAt && now - state.resetKeyAt > DRILL_RESET_WINDOW_MS) {
        state.resetKeyAt = 0;
        state.resetKeyById = "";
      }
      return;
    }
    if (state.cooldownUntil && now >= state.cooldownUntil) {
      this.state = createServerDrill();
    }
  }

  get deadline(): number {
    const state = this.state;
    if (state.phase === "idle") return 0;
    if (state.phase === "active") {
      const now = Date.now();
      return Math.min(
        state.endsAt,
        state.fakeHealthyUsed ? Number.POSITIVE_INFINITY : state.startedAt + DRILL_TRICK_AT_MS,
        state.fakeHealthyUntil > now ? state.fakeHealthyUntil : Number.POSITIVE_INFINITY,
        state.resetKeyAt ? state.resetKeyAt + DRILL_RESET_WINDOW_MS : Number.POSITIVE_INFINITY,
      );
    }
    return state.cooldownUntil;
  }

  serialize(): ServerDrillState {
    return this.state;
  }

  restore(saved?: ServerDrillState): void {
    this.state = saved ? { ...createServerDrill(), ...saved } : createServerDrill();
    if (this.state.phase === "active" && this.state.endsAt <= Date.now()) {
      this.fail(Date.now(), "The drill was interrupted by a server restart.");
    }
  }

  private resolve(actor: string, now: number): void {
    const state = this.state;
    state.phase = "resolved";
    state.resolvedBy = actor;
    state.resolvedAt = now;
    state.durationMs = Math.max(0, now - state.startedAt);
    state.score = Math.max(0, 1000 - Math.floor(state.durationMs / 1000) * 4 - state.mistakes * 100);
    state.resetKeyAt = 0;
    state.resetKeyById = "";
    state.mvpName = this.mvpName(actor);
    state.cooldownUntil = now + DRILL_COOLDOWN_MS;
    state.aiLine = DRILL_AI_LINES.resolved;
    state.aiAt = now;
    this.log(now, actor, `flipped the main breaker. B1 stable in ${Math.ceil(state.durationMs / 1000)}s.`);
    this.announce(`B1 is back online. ${actor} restarted the server room — ${state.score} points.`, "success");
  }

  private fail(now: number, reason: string): void {
    const state = this.state;
    if (state.phase !== "active") return;
    state.phase = "failed";
    state.failedReason = reason;
    state.resolvedAt = now;
    state.durationMs = Math.max(0, now - state.startedAt);
    state.resetKeyAt = 0;
    state.resetKeyById = "";
    state.cooldownUntil = now + DRILL_COOLDOWN_MS;
    state.aiLine = DRILL_AI_LINES.timeout;
    state.aiAt = now;
    this.log(now, "B1", reason);
    this.announce("Containment failed. DOT-9 says it will just revert that.", "warn");
  }

  private credit(id: string, name: string): void {
    const entry = this.entry(id, name);
    entry.actions += 1;
  }

  private mistake(id: string, name: string, now: number, text: string): void {
    const entry = this.entry(id, name);
    entry.mistakes += 1;
    this.state.mistakes += 1;
    this.state.aiLine = DRILL_AI_LINES.wrongPart;
    this.state.aiAt = now;
    this.tell(id, text);
    this.log(now, name, `mistake: ${text}`);
  }

  private entry(id: string, name: string): ServerDrillContributor {
    let entry = this.state.contributors.find((candidate) => candidate.id === id);
    if (!entry) {
      entry = { id, name, actions: 0, mistakes: 0 };
      this.state.contributors.push(entry);
    }
    entry.name = name;
    return entry;
  }

  private mvpName(fallback: string): string {
    const ranked = [...this.state.contributors].sort((a, b) =>
      b.actions - a.actions || a.mistakes - b.mistakes);
    return ranked[0]?.name ?? fallback;
  }

  private log(at: number, actor: string, text: string): void {
    this.state.log = [...this.state.log.slice(-11), { at, actor, text }];
  }

  private tooFar(id: string, text: string): void {
    this.tell(id, text);
  }
}
