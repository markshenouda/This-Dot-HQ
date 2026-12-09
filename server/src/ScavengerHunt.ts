import { GROUND_FLOOR, type FloorId } from "../../shared/constants";
import {
  HUNT_CLUES, HUNT_COLLECT_RADIUS, HUNT_COUNTDOWN_MS, HUNT_ID, HUNT_ROUND_MS,
  type HuntAction, type HuntPlayer, type HuntResults, type HuntSummary, type HuntView,
} from "../../shared/scavengerHunt";
import type { RecordGame } from "./EventStandings";
import type { PlayerState } from "./state";

interface Hunter extends HuntPlayer {
  profileId?: string;
  returnFloor: FloorId;
  left: boolean;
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
    hunt.players.set(id, { id, name: player.name, profileId, returnFloor: player.floor, solved: 0, lastSolvedAt: null, left: false });
    this.place(id, GROUND_FLOOR, true);
  }

  has(id: string): boolean {
    return this.active?.players.get(id)?.left === false;
  }

  isReady(now: number): boolean {
    return Boolean(this.active && now >= this.active.startsAt && now < this.active.endsAt);
  }

  handle(id: string, player: PlayerState, action: HuntAction, now: number): void {
    const hunt = this.active;
    const hunter = hunt?.players.get(id);
    if (!hunt || !hunter || hunter.left || action?.huntId !== hunt.id) return;
    if (action.action === "leave") {
      this.leave(id, true, now);
      return;
    }
    const clue = HUNT_CLUES[hunter.solved];
    if (action.action !== "collect" || !this.isReady(now) || !clue || action.clueId !== clue.id ||
      player.floor !== clue.floor || Math.hypot(player.x - clue.x, player.y - clue.z) > HUNT_COLLECT_RADIUS + 0.2) return;
    hunter.solved++;
    hunter.lastSolvedAt = now;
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
    if (hunters.every((hunter) => hunter.left || hunter.solved === HUNT_CLUES.length))
      this.complete(hunters.some((hunter) => hunter.solved === HUNT_CLUES.length) ? "complete" : "abandoned", now);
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
    const competitive = new Set(ranked.filter((hunter) => hunter.solved > 0)
      .map((hunter) => hunter.profileId ?? hunter.id)).size >= 2;
    let place = 0;
    const standings = ranked.map((hunter, index) => {
      if (!index || hunter.solved !== ranked[index - 1].solved || hunter.lastSolvedAt !== ranked[index - 1].lastSolvedAt)
        place = index + 1;
      return { id: hunter.id, name: hunter.name, place: hunter.solved > 0 ? place : null,
        solved: hunter.solved, timeMs: hunter.lastSolvedAt === null ? null : hunter.lastSolvedAt - hunt.startsAt,
        left: hunter.left && hunter.solved < HUNT_CLUES.length };
    });
    this.active = null;
    const awards = competitive ? this.recordGame(HUNT_ID, hunt.id, Math.min(now, hunt.endsAt), hunt.scored === true,
      standings.filter((row) => row.solved > 0).map((row) => ({
        id: row.id, name: row.name, profileId: hunt.players.get(row.id)?.profileId,
        place: row.place, score: row.solved, performance: row.solved / HUNT_CLUES.length,
        detail: `${row.solved}/${HUNT_CLUES.length} found · Last clue at ${((row.timeMs ?? 0) / 1000).toFixed(1)}s`,
      }))) : null;
    this.lastResults = { id: hunt.id, reason, competitive, scored: awards?.scored ?? false, clueCount: HUNT_CLUES.length,
      standings: standings.map((row) => ({ ...row, coins: awards?.coins.get(row.id) ?? 0 })) };
    const trophyWinners = competitive && awards?.scored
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
      id: hunt.id, startsAt: hunt.startsAt, endsAt: hunt.endsAt,
      players: [...hunt.players.values()].filter((hunter) => !hunter.left)
        .map(({ id, name, solved, lastSolvedAt }) => ({ id, name, solved, lastSolvedAt })),
    };
  }

  get summary(): HuntSummary | null {
    const hunt = this.active;
    if (!hunt) return null;
    const players = [...hunt.players.values()].filter((hunter) => !hunter.left);
    return { id: hunt.id, phase: Date.now() < hunt.startsAt ? "countdown" : "hunting",
      players: players.length, finished: players.filter((hunter) => hunter.solved === HUNT_CLUES.length).length };
  }

  serialize() { return { active: this.active, results: this.lastResults }; }

  restore(saved?: ReturnType<ScavengerHunt["serialize"]>): void {
    this.active = saved?.active ?? null;
    this.lastResults = saved?.results ?? null;
  }
}
