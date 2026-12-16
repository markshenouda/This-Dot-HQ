import { DISCO_FLOOR, type FloorId } from "../../shared/constants";
import { mountForRider } from "../../shared/personalMounts";
import {
  DANCE_DIRECTIONS, DANCE_OFF, createDanceNotes,
  type DanceOffAction, type DanceOffParticipant, type DanceOffView,
  type HostedDanceResults, type HostedDanceSummary,
} from "../../shared/danceOff";
import type { OfficeState, PlayerState } from "./state";
import type { RecordGame } from "./EventStandings";

interface Dancer extends DanceOffParticipant {
  attempted: number[];
  played?: boolean;
  timingError: number;
  joinedOrder: number;
  returnFloor?: FloorId;
}
type DanceRound = Omit<DanceOffView, "participants" | "localEnabled">;
interface SavedDanceOff {
  localEnabled?: boolean;
  round: DanceRound;
  dancers: Dancer[];
  results?: HostedDanceResults | null;
}

const idleRound = (): DanceRound => ({
  phase: "idle", roundId: "", startsAt: 0, endsAt: 0, resultsUntil: 0,
  notes: [], winnerId: null, crown: null,
});

// The lit floor is 10 by 9 metres, centred on (-1, -1). Fill from the
// middle out, leaving alternate spaces free until the crowd needs them.
const danceSpots = Array.from({ length: 100 }, (_, i) => {
  const col = i % 10, row = Math.floor(i / 10);
  const x = col - 4.5 + (row % 4 < 2 ? 0.4 : -0.4), z = (row - 4.5) * 0.9;
  return { x: x - 1, y: z - 1, priority: (col % 2 + row % 2) * 100 + x * x + 2.5 * z * z };
}).sort((a, b) => a.priority - b.priority);

/** A shared routine: the server owns membership, timing, scores and the crown. */
export class DanceOff {
  private allowLocal = true;
  private round = idleRound();
  private dancers = new Map<string, Dancer>();
  private lastResults: HostedDanceResults | null = null;

  constructor(
    private readonly state: OfficeState,
    private readonly toast: (id: string, text: string) => void,
    private readonly recordGame: RecordGame,
    private readonly scoreRound: () => boolean,
    private readonly awardReindeer: (id: string) => boolean,
    private readonly place: (id: string, floor: FloorId, spot?: { x: number; y: number }) => void,
  ) {}

  get view(): DanceOffView {
    return {
      ...this.round,
      localEnabled: this.allowLocal,
      participants: [...this.dancers.values()]
        .sort((a, b) => Number(a.forfeited) - Number(b.forfeited) || b.score - a.score || b.hits - a.hits ||
          b.bestCombo - a.bestCombo || a.timingError - b.timingError || a.joinedOrder - b.joinedOrder)
        .map(({ attempted: _attempted, played: _played, timingError: _timing, joinedOrder: _order, returnFloor: _floor, ...participant }) => participant),
    };
  }

  isDancing(id: string): boolean {
    return this.round.phase === "dancing" && this.dancers.get(id)?.forfeited === false;
  }

  // Local rounds never reserve the office or block the host's next game.
  get running(): boolean { return this.round.hosted === true; }
  has(id: string): boolean { return this.running && this.dancers.get(id)?.forfeited === false; }
  get results() { return this.lastResults; }
  get localEnabled() { return this.allowLocal; }

  setLocalEnabled(enabled: boolean): void {
    this.allowLocal = enabled;
    if (enabled || this.running || (this.round.phase !== "joining" && this.round.phase !== "dancing")) return;
    for (const dancer of this.dancers.values()) {
      if (!dancer.forfeited) this.toast(dancer.id, "The host turned off player-started Dance-offs. This round was canceled.");
    }
    this.reset();
  }

  get summary(): HostedDanceSummary | null {
    if (!this.running) return null;
    return {
      id: this.round.roundId,
      phase: this.round.phase === "prepared" ? "prepared" : this.round.phase === "joining" ? "countdown" : "dancing",
      players: [...this.dancers.values()].filter(d => !d.forfeited).length,
    };
  }

  prepare(roundId: string, scored: boolean): void {
    this.reset();
    this.round = { ...this.round, phase: "prepared", hosted: true, roundId, scored };
  }

  join(id: string, player: PlayerState, now = Date.now()): void {
    if (!this.running || this.dancers.has(id) || (this.round.startsAt && now >= this.round.startsAt)) return;
    const dancer = this.addDancer(id, player.name);
    dancer.returnFloor = player.floor;
    this.place(id, DISCO_FLOOR, danceSpots[dancer.joinedOrder]);
  }

  start(now: number): boolean {
    if (this.round.phase !== "prepared" || !this.dancers.size) return false;
    this.countdown(now, DANCE_OFF.hostedCountdownMs);
    return true;
  }

  end(roundId: string, now = Date.now()): boolean {
    if (!this.running || !this.round.startsAt || this.round.roundId !== roundId) return false;
    this.finish(now);
    return true;
  }

  private countdown(now: number, duration: number) {
    const beatMs = 60_000 / DANCE_OFF.bpm;
    const startsAt = Math.ceil((now + duration) / beatMs) * beatMs;
    this.round = {
      ...this.round, phase: "joining", startsAt,
      notes: createDanceNotes(startsAt, this.round.roundId),
      endsAt: startsAt + DANCE_OFF.noteCount * DANCE_OFF.noteSpacingMs +
        DANCE_OFF.hitWindowMs + DANCE_OFF.latencyAllowanceMs,
    };
  }

  private addDancer(id: string, name: string): Dancer {
    const taken = new Set([...this.dancers.values()].map(d => d.joinedOrder));
    let joinedOrder = 0;
    // Reuse vacated spots during setup. Local rounds break ties by arrival.
    if (this.running) {
      while (taken.has(joinedOrder)) joinedOrder++;
    } else joinedOrder = Math.max(-1, ...taken) + 1;
    const dancer: Dancer = {
      id, name, score: 0, hits: 0, combo: 0, bestCombo: 0, forfeited: false,
      lastHit: null, lastMove: null, attempted: [], timingError: 0, joinedOrder,
    };
    this.dancers.set(id, dancer);
    return dancer;
  }

  handle(id: string, action: DanceOffAction, now = Date.now()): void {
    this.tick(now);
    if (!action || typeof action !== "object") return;
    // Only the host controls membership in an office-wide round.
    if (this.running && action.action !== "step" && action.action !== "hit") return;
    if (action.action === "leave") { this.release(id, now); return; }
    const player = this.state.players.get(id);
    if (!player?.connected || player.floor !== DISCO_FLOOR) return;
    if (action.action === "step" || action.action === "hit") {
      this.step(id, action, now);
      return;
    }
    if (action.action !== "start" && action.action !== "join") return;
    if (!this.allowLocal) {
      this.toast(id, "Player-started Dance-offs are turned off.");
      return;
    }
    if (player.seatId || player.usingComputer || player.drinking || player.eatingUntil || player.food || mountForRider(this.state, id)) {
      this.toast(id, "Stand up, hop off your ride, and put away your food to join the dance-off.");
      return;
    }
    if (this.round.phase === "idle" && action.action === "start") {
      this.round = { ...this.round, roundId: crypto.randomUUID(), scored: this.scoreRound() };
      this.countdown(now, DANCE_OFF.joinMs);
    }
    if (this.round.phase !== "joining") {
      this.toast(id, this.round.phase === "dancing" ? "This dance-off is underway. Join the next round!" : "Wait for the next dance-off to open.");
      return;
    }
    if (!this.dancers.has(id)) this.addDancer(id, player.name);
  }

  private step(id: string, action: Extract<DanceOffAction, { action: "step" | "hit" }>, now: number): void {
    const dancer = this.dancers.get(id);
    if (!this.isDancing(id) || !dancer || action.roundId !== this.round.roundId ||
      !(DANCE_DIRECTIONS as readonly string[]).includes(action.direction)) return;
    const noteIndex = action.noteIndex;
    if ((action.action === "hit" && noteIndex === undefined) ||
      (noteIndex !== undefined && (!Number.isInteger(noteIndex) || noteIndex < 0 || noteIndex >= this.round.notes.length))) return;
    // Every deliberate arrow press is a visible move, even between scored cues.
    // Use receipt time so a client cannot forge an old timestamp to bypass the
    // cooldown or restart its animation on other players' screens indefinitely.
    if (dancer.lastMove && now - dancer.lastMove.at < DANCE_OFF.stepCooldownMs) return;
    dancer.lastMove = { direction: action.direction, at: now };
    if (noteIndex !== undefined) {
      this.hit(id, { action: "hit", roundId: action.roundId, direction: action.direction, noteIndex, at: action.at }, now);
    }
  }

  private hit(id: string, action: Extract<DanceOffAction, { action: "hit" }>, now: number): void {
    const dancer = this.dancers.get(id);
    if (!this.isDancing(id) || !dancer || action.roundId !== this.round.roundId ||
      !Number.isInteger(action.noteIndex) || action.noteIndex < 0 || action.noteIndex >= this.round.notes.length ||
      !(DANCE_DIRECTIONS as readonly string[]).includes(action.direction) || dancer.attempted.includes(action.noteIndex)) return;
    const note = this.round.notes[action.noteIndex];
    // A timestamp can only compensate a short trip to the server. Old or future
    // claims never turn an arbitrary packet into an on-time hit.
    const at = typeof action.at === "number" && Number.isFinite(action.at)
      ? Math.max(now - DANCE_OFF.latencyAllowanceMs, Math.min(now, action.at)) : now;
    const error = Math.abs(at - note.at);
    if (error > DANCE_OFF.hitWindowMs || now < note.at - DANCE_OFF.hitWindowMs ||
      now > note.at + DANCE_OFF.hitWindowMs + DANCE_OFF.latencyAllowanceMs) return;
    dancer.attempted.push(action.noteIndex);
    dancer.played = true;
    const grade = action.direction !== note.direction ? "miss" : error <= DANCE_OFF.perfectWindowMs ? "perfect" : "good";
    const points = grade === "perfect" ? 100 : grade === "good" ? 60 : 0;
    dancer.score += points;
    if (points) {
      dancer.hits++;
      dancer.combo++;
      dancer.bestCombo = Math.max(dancer.bestCombo, dancer.combo);
      dancer.timingError += error;
    } else dancer.combo = 0;
    dancer.lastHit = { noteIndex: action.noteIndex, grade, points, at: now };
  }

  tick(now = Date.now()): void {
    if (this.round.crown && (now >= this.round.crown.expiresAt || !this.state.players.has(this.round.crown.playerId)))
      this.round.crown = null;
    // Hosted rosters survive a temporary disconnect. The engine withdraws
    // players explicitly on exit, security or an admin move.
    if (!this.running && (this.round.phase === "joining" || this.round.phase === "dancing")) {
      for (const dancer of this.dancers.values()) {
        const player = this.state.players.get(dancer.id);
        if (!player?.connected || player.floor !== DISCO_FLOOR || player.seatId || player.usingComputer ||
          player.drinking || player.eatingUntil || player.food || mountForRider(this.state, dancer.id)) this.release(dancer.id, now);
      }
      // release() can settle the round while this loop is running. Do not finish
      // a second time or replace the results deadline it just established.
      if ((this.round.phase === "joining" || this.round.phase === "dancing") &&
        ![...this.dancers.values()].some((dancer) => !dancer.forfeited)) {
        if (this.round.phase === "joining") this.reset();
        else this.finish(now);
        return;
      }
    }
    if (this.round.phase === "joining" && now >= this.round.startsAt) {
      this.round.phase = "dancing";
      for (const dancer of this.dancers.values()) {
        if (dancer.forfeited) continue;
        const player = this.state.players.get(dancer.id);
        if (player) player.moving = false;
      }
    }
    if (this.round.phase === "dancing") {
      for (const dancer of this.dancers.values()) {
        if (dancer.forfeited) continue;
        this.round.notes.forEach((note, noteIndex) => {
          if (now < note.at + DANCE_OFF.hitWindowMs + DANCE_OFF.latencyAllowanceMs || dancer.attempted.includes(noteIndex)) return;
          dancer.attempted.push(noteIndex);
          dancer.combo = 0;
          dancer.lastHit = { noteIndex, grade: "miss", points: 0, at: now };
        });
      }
      if (now >= this.round.endsAt) this.finish(now);
    }
    if (this.round.phase === "results" && now >= this.round.resultsUntil) this.reset();
  }

  private finish(now: number): void {
    this.round.phase = "results";
    // Use the same complete ordering as the public leaderboard for ties.
    const participants = this.view.participants;
    const winner = participants.find((p) => !p.forfeited && p.score > 0);
    this.round.winnerId = winner?.id ?? null;
    this.round.resultsUntil = now + DANCE_OFF.resultMs;
    const played = participants.filter((dancer) => this.dancers.get(dancer.id)?.played);
    if (played.length >= 2) {
      let place = 0;
      const awards = this.recordGame("dance-off", this.round.roundId, now, this.round.scored === true, played.map((dancer) => {
        const ranked = !dancer.forfeited && dancer.score > 0;
        const position = ranked ? ++place : null;
        return { id: dancer.id, name: dancer.name, score: dancer.score, place: position,
          detail: `${dancer.forfeited ? "Withdrew · " : ""}${dancer.hits}/${DANCE_OFF.noteCount} hits · ${dancer.bestCombo} best combo`,
          performance: dancer.hits / DANCE_OFF.noteCount };
      }));
      this.round.scored = awards.scored;
      for (const dancer of this.dancers.values()) dancer.coins = awards.coins.get(dancer.id) ?? 0;
    } else this.round.scored = false;
    if (winner) this.round.crown = { playerId: winner.id, expiresAt: now + DANCE_OFF.crownMs };
    if (this.running) {
      const { roundId, scored, winnerId } = this.round;
      const standings = participants.map(({ id, name, score, hits, bestCombo, forfeited }) =>
        ({ id, name, score, hits, bestCombo, forfeited, coins: this.dancers.get(id)?.coins ?? 0 }));
      const dancers = [...this.dancers.values()];
      // Release the roster before relocating. Spawn the prize beside its
      // owner on their return floor, even if the host ended the game early.
      this.reset();
      for (const dancer of dancers) {
        if (!dancer.forfeited && dancer.returnFloor !== undefined) this.place(dancer.id, dancer.returnFloor);
      }
      this.lastResults = {
        id: roundId, scored, winnerId, standings,
        reindeerAwarded: scored && winnerId !== null && this.awardReindeer(winnerId),
      };
    } else if (winner) {
      for (const [id, player] of this.state.players) {
        if (player.connected && player.floor === DISCO_FLOOR)
          this.toast(id, `${winner.name} wins the dance-off! The disco crown is theirs for two minutes.`);
      }
    }
  }

  release(id: string, now = Date.now()): void {
    const dancer = this.dancers.get(id);
    if (!dancer) return;
    if (this.round.phase === "prepared") {
      this.dancers.delete(id);
    } else if (this.round.phase === "joining" && !this.running) {
      this.dancers.delete(id);
      if (this.dancers.size === 0) this.reset();
    } else if (this.round.phase === "dancing" || this.round.phase === "joining") {
      dancer.forfeited = true;
      dancer.combo = 0;
      if (![...this.dancers.values()].some((participant) => !participant.forfeited)) this.finish(now);
    }
  }

  reset(): void {
    this.round = { ...idleRound(), crown: this.round.crown };
    this.dancers.clear();
  }

  get deadlines(): number[] {
    const deadlines = this.round.crown ? [this.round.crown.expiresAt] : [];
    if (this.round.phase === "joining") deadlines.push(this.round.startsAt);
    if (this.round.phase === "dancing") {
      deadlines.push(this.round.endsAt);
      for (let i = 0; i < this.round.notes.length; i++) {
        if ([...this.dancers.values()].some((dancer) => !dancer.forfeited && !dancer.attempted.includes(i))) {
          // Include overdue notes: a checkpoint may follow their deadline by a
          // few milliseconds and the next alarm still needs to consume them.
          deadlines.push(this.round.notes[i].at + DANCE_OFF.hitWindowMs + DANCE_OFF.latencyAllowanceMs + 1);
          break;
        }
      }
    }
    if (this.round.phase === "results") deadlines.push(this.round.resultsUntil);
    return deadlines;
  }

  serialize(): SavedDanceOff {
    return { localEnabled: this.allowLocal, round: this.round, dancers: [...this.dancers.values()], results: this.lastResults };
  }

  restore(saved: SavedDanceOff | undefined, now = Date.now()): void {
    this.allowLocal = saved?.localEnabled ?? true;
    this.round = saved?.round ?? idleRound();
    this.lastResults = saved?.results ?? null;
    this.dancers = new Map((saved?.dancers ?? []).map((dancer) => [dancer.id, {
      ...dancer, lastMove: dancer.lastMove ?? null,
    }]));
    // A long sleep must not mint a brand-new two-minute crown for an old round.
    if (this.round.phase === "dancing" && now >= this.round.endsAt) {
      this.tick(this.round.endsAt);
    }
    this.tick(now);
  }
}
