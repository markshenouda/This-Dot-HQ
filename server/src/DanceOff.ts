import { DISCO_FLOOR } from "../../shared/constants";
import { mountForRider } from "../../shared/personalMounts";
import {
  DANCE_DIRECTIONS, DANCE_OFF, createDanceNotes,
  type DanceOffAction, type DanceOffParticipant, type DanceOffView,
} from "../../shared/danceOff";
import type { OfficeState } from "./state";
import type { RecordGame } from "./EventStandings";

interface Dancer extends DanceOffParticipant {
  attempted: number[];
  played?: boolean;
  timingError: number;
  joinedOrder: number;
}
interface SavedDanceOff {
  round: Omit<DanceOffView, "participants">;
  dancers: Dancer[];
}

const idleRound = (): Omit<DanceOffView, "participants"> => ({
  phase: "idle", roundId: "", startsAt: 0, endsAt: 0, resultsUntil: 0,
  notes: [], winnerId: null, crown: null,
});

/** A shared routine: the server owns membership, timing, scores and the crown. */
export class DanceOff {
  private round = idleRound();
  private dancers = new Map<string, Dancer>();

  constructor(
    private readonly state: OfficeState,
    private readonly toast: (id: string, text: string) => void,
    private readonly recordGame: RecordGame,
    private readonly scoreRound: () => boolean,
    private readonly awardReindeer: (id: string) => boolean,
  ) {}

  get view(): DanceOffView {
    return {
      ...this.round,
      participants: [...this.dancers.values()]
        .sort((a, b) => Number(a.forfeited) - Number(b.forfeited) || b.score - a.score || b.hits - a.hits ||
          b.bestCombo - a.bestCombo || a.timingError - b.timingError || a.joinedOrder - b.joinedOrder)
        .map(({ attempted: _attempted, played: _played, timingError: _timing, joinedOrder: _order, ...participant }) => participant),
    };
  }

  isDancing(id: string): boolean {
    return this.round.phase === "dancing" && this.dancers.get(id)?.forfeited === false;
  }

  handle(id: string, action: DanceOffAction, now = Date.now()): void {
    this.tick(now);
    if (!action || typeof action !== "object") return;
    if (action.action === "leave") { this.release(id, now); return; }
    const player = this.state.players.get(id);
    if (!player?.connected || player.floor !== DISCO_FLOOR) return;
    if (action.action === "step" || action.action === "hit") {
      this.step(id, action, now);
      return;
    }
    if (action.action !== "start" && action.action !== "join") return;
    if (player.seatId || player.usingComputer || player.drinking || player.eatingUntil || player.food || mountForRider(this.state, id)) {
      this.toast(id, "Stand up, hop off your ride, and put away your food to join the dance-off.");
      return;
    }
    if (this.round.phase === "idle" && action.action === "start") {
      const beatMs = 60_000 / DANCE_OFF.bpm;
      const startsAt = Math.ceil((now + DANCE_OFF.joinMs) / beatMs) * beatMs;
      const roundId = crypto.randomUUID();
      this.round = {
        ...idleRound(), crown: this.round.crown, phase: "joining", roundId, startsAt,
        scored: this.scoreRound(),
        notes: createDanceNotes(startsAt, roundId),
        endsAt: startsAt + DANCE_OFF.noteCount * DANCE_OFF.noteSpacingMs +
          DANCE_OFF.hitWindowMs + DANCE_OFF.latencyAllowanceMs,
      };
      this.dancers.clear();
    }
    if (this.round.phase !== "joining") {
      this.toast(id, this.round.phase === "dancing" ? "This dance-off is underway. Join the next round!" : "Wait for the next dance-off to open.");
      return;
    }
    if (this.dancers.has(id)) return;
    this.dancers.set(id, {
      id, name: player.name, score: 0, hits: 0, combo: 0, bestCombo: 0, forfeited: false,
      lastHit: null, lastMove: null, attempted: [], timingError: 0,
      joinedOrder: Math.max(-1, ...[...this.dancers.values()].map((dancer) => dancer.joinedOrder)) + 1,
    });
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
    if (this.round.phase === "joining" || this.round.phase === "dancing") {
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
    if (winner) {
      this.round.crown = { playerId: winner.id, expiresAt: now + DANCE_OFF.crownMs };
      // A new mount already announces the winner to the whole office.
      if (this.round.scored) this.round.reindeerAwarded = this.awardReindeer(winner.id);
      if (this.round.reindeerAwarded) return;
      for (const [id, player] of this.state.players) {
        if (player.connected && player.floor === DISCO_FLOOR)
          this.toast(id, `${winner.name} wins the dance-off! The disco crown is theirs for two minutes.`);
      }
    }
  }

  release(id: string, now = Date.now()): void {
    const dancer = this.dancers.get(id);
    if (!dancer) return;
    if (this.round.phase === "joining") {
      this.dancers.delete(id);
      if (this.dancers.size === 0) this.reset();
    } else if (this.round.phase === "dancing") {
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

  serialize(): SavedDanceOff { return { round: this.round, dancers: [...this.dancers.values()] }; }

  restore(saved: SavedDanceOff | undefined, now = Date.now()): void {
    this.round = saved?.round ?? idleRound();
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
