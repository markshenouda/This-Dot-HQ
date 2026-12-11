import { GROUND_FLOOR, type FloorId } from "../../shared/constants";
import {
  HUNT_COUNTDOWN_MS, HUNT_ID, HUNT_ROUND_MS, HUNT_STAGES, HUNT_SUBMIT_RADIUS, HUNT_WRONG_LOCK_MS,
  huntOrderFor, huntStageById,
  type HuntAction, type HuntAttemptResult, type HuntPlayer, type HuntResults, type HuntSummary, type HuntView,
} from "../../shared/scavengerHunt";
import { huntSealFor, validateHuntSolve } from "./huntPuzzles";
import type { RecordGame } from "./EventStandings";
import type { PlayerState } from "./state";

type HuntTone = "info" | "success" | "warn";
type HuntNotify = (id: string, text: string, tone?: HuntTone) => void;
type HuntSendResult = (id: string, result: HuntAttemptResult) => void;

interface Hunter extends HuntPlayer {
  profileId?: string;
  returnFloor: FloorId;
  left: boolean;
  /** Twelve shuffled clue stages followed by the finale. */
  order: readonly string[];
}

interface Hunt {
  id: string;
  scored?: boolean;
  startsAt: number;
  endsAt: number;
  players: Map<string, Hunter>;
}

export class ScavengerHunt {
  private active: Hunt | null = null;
  private lastResults: HuntResults | null = null;

  constructor(
    private place: (id: string, floor: FloorId, atStart?: boolean) => void,
    private profileForPlayer: (id: string) => string | undefined,
    private recordGame: RecordGame,
    private onWinner: (id: string) => void,
    private notify: HuntNotify,
    private sendResult: HuntSendResult,
  ) {}

  start(players: ReadonlyMap<string, PlayerState>, scored: boolean, now = Date.now()): boolean {
    if (this.active || ![...players.values()].some((player) => player.connected)) return false;
    const startsAt = now + HUNT_COUNTDOWN_MS;
    this.active = { id: crypto.randomUUID(), scored, startsAt, endsAt: startsAt + HUNT_ROUND_MS, players: new Map() };
    for (const [id, player] of players) if (player.connected) this.join(id, player, now);
    return true;
  }

  join(id: string, player: PlayerState, now = Date.now()): void {
    const hunt = this.active;
    if (!hunt || now >= hunt.startsAt || hunt.players.has(id)) return;
    const profileId = this.profileForPlayer(id);
    if (profileId && [...hunt.players.values()].some((hunter) => hunter.profileId === profileId)) return;
    const order = huntOrderFor(hunt.id, id);
    hunt.players.set(id, {
      id, name: player.name, profileId, returnFloor: player.floor, solved: 0, lastSolvedAt: null,
      attempts: 0, wrongUntil: 0, seals: [], left: false, order,
    });
    // Start on the floor of the first clue so a large group does not all pile
    // onto the ground-floor elevator at once.
    const first = huntStageById(order[0] ?? "");
    this.place(id, first?.floor ?? GROUND_FLOOR, true);
  }

  has(id: string): boolean {
    return this.active?.players.get(id)?.left === false;
  }

  isReady(now: number): boolean {
    return Boolean(this.active && now >= this.active.startsAt && now < this.active.endsAt);
  }

  private respond(id: string, huntId: string, hunter: Hunter | undefined, stageId: string, ok: boolean,
    reason?: HuntAttemptResult["reason"]): void {
    this.sendResult(id, {
      huntId, stageId, ok, reason,
      solved: hunter?.solved ?? 0,
      seals: hunter ? [...hunter.seals] : [],
      attempts: hunter?.attempts ?? 0,
      wrongUntil: hunter?.wrongUntil ?? 0,
    });
  }

  handle(id: string, player: PlayerState, action: HuntAction, now: number): void {
    const hunt = this.active;
    const hunter = hunt?.players.get(id);
    if (action?.action === "solve" && (!hunt || !hunter || hunter.left || action.huntId !== hunt.id)) {
      this.respond(id, action.huntId, hunter, action.stageId, false, "closed");
      return;
    }
    if (!hunt || !hunter || hunter.left || action?.huntId !== hunt.id) return;
    if (action.action === "leave") {
      this.leave(id, true, now);
      return;
    }
    if (action.action !== "solve") return;
    const stage = huntStageById(hunter.order[hunter.solved] ?? "");
    if (!stage || action.stageId !== stage.id || !this.isReady(now)) {
      this.respond(id, hunt.id, hunter, action.stageId, false, "closed");
      return;
    }
    if (player.floor !== stage.floor ||
      Math.hypot(player.x - stage.x, player.y - stage.z) > HUNT_SUBMIT_RADIUS) {
      this.respond(id, hunt.id, hunter, stage.id, false, "distance");
      this.notify(id, "Stand at the search point to use those controls.", "warn");
      return;
    }
    if (now < hunter.wrongUntil) {
      this.respond(id, hunt.id, hunter, stage.id, false, "locked");
      this.notify(id, `The controls are still cooling down (${Math.ceil((hunter.wrongUntil - now) / 1000)}s).`, "warn");
      return;
    }
    if (!action.solution || typeof action.solution !== "object" || !Array.isArray(action.solution.values)) {
      hunter.attempts += 1;
      hunter.wrongUntil = now + HUNT_WRONG_LOCK_MS;
      this.respond(id, hunt.id, hunter, stage.id, false, "answer");
      return;
    }
    const check = validateHuntSolve(stage.id, action.solution, Array.isArray(action.chips) ? action.chips : []);
    if (!check.ok) {
      hunter.attempts += 1;
      hunter.wrongUntil = now + HUNT_WRONG_LOCK_MS;
      this.respond(id, hunt.id, hunter, stage.id, false, check.reason ?? "answer");
      this.notify(id, check.reason === "chips"
        ? "Find both clue chips before using that panel."
        : "That setting is not right. The controls need a moment before another try.", "warn");
      return;
    }
    hunter.solved += 1;
    hunter.lastSolvedAt = now;
    hunter.attempts = 0;
    hunter.wrongUntil = 0;
    const seal = huntSealFor(stage.id);
    if (seal) hunter.seals.push(seal);
    this.respond(id, hunt.id, hunter, stage.id, true);
    this.notify(id, seal
      ? `Seal ${seal} earned · ${hunter.solved}/${HUNT_STAGES.length} stops clear.`
      : "Master phrase accepted. The hunt is complete — waiting for the final standings.", "success");
    this.finishIfReady(hunt, now);
  }

  leave(id: string, returnToOffice: boolean, now = Date.now()): void {
    const hunt = this.active;
    const hunter = hunt?.players.get(id);
    if (!hunt || !hunter || hunter.left) return;
    hunter.left = true;
    if (returnToOffice) this.place(id, hunter.returnFloor);
    this.finishIfReady(hunt, now);
  }

  private finishIfReady(hunt: Hunt, now: number): void {
    const hunters = [...hunt.players.values()];
    if (hunters.every((hunter) => hunter.left || hunter.solved === HUNT_STAGES.length))
      this.complete(hunters.some((hunter) => hunter.solved === HUNT_STAGES.length) ? "complete" : "abandoned", now);
  }

  end(id: string, now = Date.now()): boolean {
    if (!this.active || this.active.id !== id) return false;
    this.complete("host-ended", now);
    return true;
  }

  tick(now: number): void {
    if (this.active && now >= this.active.endsAt) this.complete("time-limit", now);
  }

  private complete(reason: HuntResults["reason"], now: number): void {
    const hunt = this.active;
    if (!hunt) return;
    const ranked = [...hunt.players.values()].sort((a, b) => b.solved - a.solved ||
      (a.lastSolvedAt ?? 0) - (b.lastSolvedAt ?? 0) || a.name.localeCompare(b.name));
    const activeHunters = ranked.filter((hunter) => !hunter.left);
    const competitive = new Set(ranked.filter((hunter) => hunter.solved > 0)
      .map((hunter) => hunter.profileId ?? hunter.id)).size >= 2;
    // A single hunter can earn the solo completion payout only after clearing
    // every stop. A partial solo run must not consume the one scored hunt slot.
    const soloFinisher = !competitive && hunt.scored === true && activeHunters.length === 1 &&
      activeHunters[0].solved === HUNT_STAGES.length ? activeHunters[0] : undefined;
    let place = 0;
    const standings = ranked.map((hunter, index) => {
      if (!index || hunter.solved !== ranked[index - 1].solved || hunter.lastSolvedAt !== ranked[index - 1].lastSolvedAt)
        place = index + 1;
      return { id: hunter.id, name: hunter.name, place: hunter.solved > 0 ? place : null,
        solved: hunter.solved, timeMs: hunter.lastSolvedAt === null ? null : hunter.lastSolvedAt - hunt.startsAt,
        left: hunter.left && hunter.solved < HUNT_STAGES.length };
    });
    this.active = null;
    const scoringRows = soloFinisher ? [soloFinisher] : ranked.filter((row) => row.solved > 0);
    const awards = competitive || soloFinisher
      ? this.recordGame(HUNT_ID, hunt.id, Math.min(now, hunt.endsAt), hunt.scored === true,
        scoringRows.map((row) => ({
          id: row.id, name: row.name, profileId: hunt.players.get(row.id)?.profileId,
          place: soloFinisher ? 1 : standings.find((entry) => entry.id === row.id)?.place ?? null,
          score: row.solved, performance: row.solved / HUNT_STAGES.length,
          detail: soloFinisher
            ? `${row.solved}/${HUNT_STAGES.length} stops · Solo completion`
            : `${row.solved}/${HUNT_STAGES.length} stops found · Last stop at ${(((row.lastSolvedAt ?? 0) - hunt.startsAt) / 1000).toFixed(1)}s`,
        }))) : null;
    this.lastResults = {
      id: hunt.id,
      requestedScored: hunt.scored === true,
      reason,
      competitive,
      scored: awards?.scored ?? false,
      clueCount: HUNT_STAGES.length,
      standings: standings.map((row) => ({ ...row, coins: awards?.coins.get(row.id) ?? 0 })),
    };
    const trophyWinners = awards?.scored
      ? standings.filter((row) => row.place === 1).map((row) => row.id)
      : [];
    for (const hunter of ranked) if (!hunter.left) this.place(hunter.id, hunter.returnFloor);
    for (const id of trophyWinners) this.onWinner(id);
  }

  get deadline(): number { return this.active?.endsAt ?? 0; }
  get results(): HuntResults | null { return this.lastResults; }

  get view(): HuntView | null {
    const hunt = this.active;
    if (!hunt) return null;
    return {
      id: hunt.id, startsAt: hunt.startsAt, endsAt: hunt.endsAt, scored: hunt.scored === true,
      players: [...hunt.players.values()].filter((hunter) => !hunter.left)
        .map(({ id, name, solved, lastSolvedAt, attempts, wrongUntil, seals }) => ({
          id, name, solved, lastSolvedAt, attempts, wrongUntil, seals: [...seals],
        })),
    };
  }

  get summary(): HuntSummary | null {
    const hunt = this.active;
    if (!hunt) return null;
    const players = [...hunt.players.values()].filter((hunter) => !hunter.left);
    return { id: hunt.id, scored: hunt.scored === true,
      phase: Date.now() < hunt.startsAt ? "countdown" : "hunting",
      players: players.length, finished: players.filter((hunter) => hunter.solved === HUNT_STAGES.length).length };
  }

  serialize() { return { active: this.active, results: this.lastResults }; }

  restore(saved?: ReturnType<ScavengerHunt["serialize"]>): void {
    this.active = saved?.active ?? null;
    const results = saved?.results;
    this.lastResults = results
      ? { ...results, requestedScored: results.requestedScored ?? results.scored ?? false }
      : null;
    const hunt = this.active;
    if (hunt) for (const hunter of hunt.players.values()) {
      hunter.attempts ??= 0;
      hunter.wrongUntil ??= 0;
      hunter.seals ??= [];
      hunter.order ??= huntOrderFor(hunt.id, hunter.id);
    }
  }
}
