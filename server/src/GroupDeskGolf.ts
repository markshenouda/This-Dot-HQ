import type { FloorId } from "../../shared/constants";
import { DESK_GOLF, SOLO_GAMES } from "../../shared/soloGames";
import {
  GOLF_COUNTDOWN_MS, GOLF_ID, GOLF_MAX_STROKES, GOLF_POWER, GOLF_ROUND_MS,
  beginGolfPutt, golfStrokes, golfTee, stepGolfPutt,
  type GolfBall, type GroupGolfAction, type GroupGolfPlayer, type GroupGolfResults, type GroupGolfSummary, type GroupGolfView,
} from "../../shared/deskGolf";
import type { RecordGame } from "./EventStandings";
import type { PlayerState } from "./state";

interface Entry extends GroupGolfPlayer {
  profileId?: string;
  returnFloor: FloorId;
  left: boolean;
  strokeResult: (GolfBall & { sunk: boolean }) | null;
}
interface Tournament {
  id: string;
  scored?: boolean;
  startsAt: number;
  endsAt: number;
  entries: Map<string, Entry>;
}

function totalStrokes(entry: Entry) {
  return golfStrokes(entry.scorecard) + (entry.scorecard[entry.hole] ? 0 : entry.strokes);
}

export class GroupDeskGolf {
  private active: Tournament | null = null;
  private lastResults: GroupGolfResults | null = null;

  constructor(
    private place: (id: string, floor: FloorId) => void,
    private profileForPlayer: (id: string) => string | undefined,
    private recordGame: RecordGame,
  ) {}

  prepare(id: string, scored: boolean): void {
    this.active = {
      id, scored, startsAt: 0, endsAt: 0, entries: new Map(),
    };
  }

  start(now: number): boolean {
    const tournament = this.active;
    if (!tournament || tournament.startsAt || !tournament.entries.size) return false;
    tournament.startsAt = now + GOLF_COUNTDOWN_MS;
    tournament.endsAt = tournament.startsAt + GOLF_ROUND_MS;
    return true;
  }

  join(id: string, player: PlayerState, now = Date.now()): void {
    const tournament = this.active;
    if (!tournament || (tournament.startsAt && now >= tournament.startsAt) || tournament.entries.has(id)) return;
    const profileId = this.profileForPlayer(id);
    if (profileId && [...tournament.entries.values()].some((entry) => entry.profileId === profileId)) return;
    tournament.entries.set(id, { id, name: player.name, profileId, returnFloor: player.floor, left: false,
      hole: 0, strokes: 0, scorecard: [], ball: golfTee(0), shot: null, strokeResult: null, finishedAt: null });
    this.place(id, SOLO_GAMES[GOLF_ID].floor);
  }

  has(id: string): boolean { return this.active?.entries.get(id)?.left === false; }

  handle(id: string, action: GroupGolfAction, now: number): void {
    const tournament = this.active;
    const entry = tournament?.entries.get(id);
    if (!tournament || !entry || entry.left || action?.golfId !== tournament.id) return;
    if (now < tournament.startsAt || now >= tournament.endsAt || entry.shot || entry.finishedAt !== null || action.hole !== entry.hole) return;

    if (action.action === "next" && entry.scorecard[entry.hole]) {
      entry.hole++;
      entry.strokes = 0;
      entry.ball = golfTee(entry.hole);
      return;
    }
    if (action.action !== "putt" || entry.scorecard[entry.hole] || action.stroke !== entry.strokes ||
      !Number.isFinite(action.angle) || Math.abs(action.angle) > Math.PI ||
      !Number.isFinite(action.power) || action.power < GOLF_POWER.min || action.power > GOLF_POWER.max) return;

    const ball = beginGolfPutt(entry.ball, action.angle, action.power);
    while (!ball.outcome) stepGolfPutt(entry.hole, ball);
    entry.strokes++;
    entry.shot = { angle: action.angle, power: action.power, startsAt: now, endsAt: now + ball.elapsed };
    entry.strokeResult = { x: ball.x, z: ball.z, sunk: ball.outcome === "sunk" };
  }

  private settle(entry: Entry, cutoff: number): void {
    const { shot, strokeResult } = entry;
    if (!shot || !strokeResult || shot.endsAt > cutoff) return;
    const { sunk, ...ball } = strokeResult;
    entry.ball = ball;
    entry.shot = null;
    entry.strokeResult = null;
    if (sunk || entry.strokes >= GOLF_MAX_STROKES) {
      entry.scorecard.push({ strokes: entry.strokes + Number(!sunk), sunk });
      if (entry.scorecard.length === DESK_GOLF.holes.length) entry.finishedAt = shot.endsAt;
    }
  }

  leave(id: string, now = Date.now()): void {
    const tournament = this.active;
    const entry = tournament?.entries.get(id);
    if (!tournament || !entry || entry.left) return;
    if (!tournament.startsAt) {
      tournament.entries.delete(id);
      return;
    }
    this.settle(entry, Math.min(now, tournament.endsAt));
    entry.left = true;
    entry.shot = null;
    entry.strokeResult = null;
    this.finishIfReady(tournament, now);
  }

  private finishIfReady(tournament: Tournament, now: number): void {
    const entries = [...tournament.entries.values()];
    if (entries.every((entry) => entry.left || entry.finishedAt !== null))
      this.complete(entries.some((entry) => entry.finishedAt !== null) ? "complete" : "abandoned", now);
  }

  end(id: string, now = Date.now()): boolean {
    if (!this.active?.startsAt || this.active.id !== id) return false;
    this.complete("host-ended", now);
    return true;
  }

  tick(now: number): void {
    const tournament = this.active;
    if (!tournament?.startsAt) return;
    if (now >= tournament.endsAt) { this.complete("time-limit", now); return; }
    for (const entry of tournament.entries.values()) this.settle(entry, now);
    this.finishIfReady(tournament, now);
  }

  private complete(reason: GroupGolfResults["reason"], now: number): void {
    const tournament = this.active;
    if (!tournament) return;
    const endedAt = Math.min(now, tournament.endsAt);
    const entries = [...tournament.entries.values()];
    for (const entry of entries) this.settle(entry, endedAt);
    const compare = (a: Entry, b: Entry) =>
      Number(a.finishedAt === null) - Number(b.finishedAt === null) ||
      b.scorecard.length - a.scorecard.length || totalStrokes(a) - totalStrokes(b) ||
      (a.finishedAt ?? 0) - (b.finishedAt ?? 0);
    entries.sort((a, b) => compare(a, b) || a.name.localeCompare(b.name));
    const competitive = new Set(entries.filter((entry) => entry.strokes > 0 || entry.scorecard.length > 0)
      .map((entry) => entry.profileId ?? entry.id)).size >= 2;
    let rank = 0;
    const standings = entries.map((entry, index) => {
      if (!index || compare(entry, entries[index - 1])) rank = index + 1;
      const place = entry.finishedAt === null ? null : rank;
      return { id: entry.id, name: entry.name, scorecard: entry.scorecard, strokes: totalStrokes(entry), place,
        timeMs: entry.finishedAt === null ? null : entry.finishedAt - tournament.startsAt,
        withdrew: entry.left && place === null };
    });
    this.active = null;
    const awards = competitive ? this.recordGame(GOLF_ID, tournament.id, endedAt, tournament.scored === true,
      standings.filter((row) => row.strokes > 0).map((row) => ({
        id: row.id, name: row.name, profileId: tournament.entries.get(row.id)?.profileId,
        place: row.place, score: row.timeMs === null ? null : row.strokes,
        performance: row.scorecard.filter(({ sunk }) => sunk).length / DESK_GOLF.holes.length,
        detail: `${row.scorecard.length}/${DESK_GOLF.holes.length} holes` +
          (row.timeMs === null ? row.withdrew ? " · Withdrew" : " · Did not finish" : ` · ${(row.timeMs / 1000).toFixed(2)}s`) +
          row.scorecard.map(({ strokes, sunk }, index) => ` · H${index + 1} ${strokes}${sunk ? "" : " (limit)"}`).join(""),
      }))) : null;
    this.lastResults = { id: tournament.id, reason, competitive, scored: awards?.scored ?? false, holeCount: DESK_GOLF.holes.length,
      standings: standings.map((row) => ({ ...row, coins: awards?.coins.get(row.id) ?? 0 })) };
    for (const entry of entries) if (!entry.left) this.place(entry.id, entry.returnFloor);
  }

  cancel() { this.active = null; }
  get running(): boolean { return this.active !== null; }

  get deadline(): number {
    const tournament = this.active;
    if (!tournament) return 0;
    return Math.min(tournament.endsAt, ...[...tournament.entries.values()].map((entry) => entry.shot?.endsAt ?? Infinity));
  }

  get view(): GroupGolfView | null {
    const tournament = this.active;
    if (!tournament) return null;
    return { id: tournament.id, startsAt: tournament.startsAt, endsAt: tournament.endsAt,
      players: [...tournament.entries.values()].filter((entry) => !entry.left)
        .map(({ profileId: _profile, returnFloor: _floor, left: _left, strokeResult: _result, ...entry }) => entry) };
  }

  get summary(): GroupGolfSummary | null {
    const tournament = this.active;
    if (!tournament) return null;
    const players = [...tournament.entries.values()].filter((entry) => !entry.left);
    return { id: tournament.id, phase: !tournament.startsAt ? "prepared" : Date.now() < tournament.startsAt ? "countdown" : "putting",
      players: players.length, finished: players.filter((entry) => entry.finishedAt !== null).length };
  }

  get results(): GroupGolfResults | null { return this.lastResults; }

  serialize() { return { active: this.active, results: this.lastResults }; }

  restore(saved?: ReturnType<GroupDeskGolf["serialize"]>): void {
    this.active = saved?.active ?? null;
    this.lastResults = saved?.results ?? null;
  }
}
