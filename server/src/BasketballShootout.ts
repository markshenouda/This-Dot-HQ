import {
  BASKETBALL, BASKETBALL_AIM, SHOOTOUT_COUNTDOWN_MS, SHOOTOUT_ID, SHOOTOUT_ROUND_MS,
  launchBasketball, stepBasketball, type ShootoutAction, type ShootoutPlayer, type ShootoutResults,
  type ShootoutShot, type ShootoutSummary, type ShootoutView,
} from "../../shared/basketball";
import type { FloorId } from "../../shared/constants";
import { rebalancePreviousResult, type RecordGame } from "./EventStandings";
import type { PlayerState } from "./state";

interface Entry extends ShootoutPlayer {
  profileId?: string;
  returnFloor: FloorId;
  left: boolean;
  withdrew: boolean;
  shot: (ShootoutShot & { basketAt: number | null }) | null;
}

interface Shootout {
  id: string;
  scored?: boolean;
  startsAt: number;
  endsAt: number;
  entries: Map<string, Entry>;
}

const attempts = BASKETBALL.shots.length;

export class BasketballShootout {
  private active: Shootout | null = null;
  private lastResults: ShootoutResults | null = null;

  constructor(
    private place: (id: string, floor: FloorId) => void,
    private profileForPlayer: (id: string) => string | undefined,
    private recordGame: RecordGame,
  ) {}

  start(players: ReadonlyMap<string, PlayerState>, scored: boolean, now = Date.now()): boolean {
    if (this.active || ![...players.values()].some((player) => player.connected)) return false;
    const startsAt = now + SHOOTOUT_COUNTDOWN_MS;
    this.active = { id: crypto.randomUUID(), scored, startsAt, endsAt: startsAt + SHOOTOUT_ROUND_MS, entries: new Map() };
    for (const [id, player] of players) if (player.connected) this.join(id, player, now);
    return true;
  }

  join(id: string, player: PlayerState, now = Date.now()): void {
    const active = this.active;
    if (!active || now >= active.startsAt || active.entries.has(id)) return;
    const profileId = this.profileForPlayer(id);
    if (profileId && [...active.entries.values()].some((entry) => entry.profileId === profileId)) return;
    active.entries.set(id, { id, profileId, name: player.name, returnFloor: player.floor,
      results: [], lastBasketAt: null, shot: null, left: false, withdrew: false });
    this.place(id, BASKETBALL.floor);
  }

  has(id: string): boolean {
    return this.active?.entries.get(id)?.left === false;
  }

  handle(id: string, action: ShootoutAction, now: number): void {
    const active = this.active;
    const player = active?.entries.get(id);
    if (!active || !player || player.left || action?.shootoutId !== active.id) return;
    if (action.action === "leave") {
      this.leave(id, true, now);
      return;
    }
    if (action.action !== "shoot" || now < active.startsAt || now >= active.endsAt || player.shot ||
      action.attempt !== player.results.length || action.attempt >= attempts ||
      !Number.isFinite(action.yaw) || action.yaw < BASKETBALL_AIM.minYaw || action.yaw > BASKETBALL_AIM.maxYaw ||
      !Number.isFinite(action.pitch) || action.pitch < BASKETBALL_AIM.minPitch || action.pitch > BASKETBALL_AIM.maxPitch) return;

    const flight = launchBasketball(action.attempt, action);
    while (!flight.done) stepBasketball(flight);
    player.shot = {
      attempt: action.attempt, yaw: action.yaw, pitch: action.pitch, launchedAt: now,
      landedAt: now + Math.ceil(flight.elapsed * 1000),
      basketAt: flight.madeAt === null ? null : now + Math.ceil(flight.madeAt * 1000),
    };
  }

  leave(id: string, returnToOffice: boolean, now = Date.now()): void {
    const active = this.active;
    const player = active?.entries.get(id);
    if (!active || !player || player.left) return;
    if (player.shot) this.resolve(player, Math.min(now, active.endsAt));
    player.left = true;
    player.withdrew = player.results.length < attempts;
    if (returnToOffice) this.place(id, player.returnFloor);
    if ([...active.entries.values()].every((entry) => entry.left || entry.results.length === attempts))
      this.complete(this.hasFinishers(active) ? "complete" : "abandoned", now);
  }

  end(id: string, now = Date.now()): boolean {
    if (!this.active || this.active.id !== id) return false;
    this.complete("host-ended", now);
    return true;
  }

  tick(now: number): void {
    const active = this.active;
    if (!active || now < active.startsAt) return;
    if (now >= active.endsAt) {
      this.complete("time-limit", now);
      return;
    }
    for (const entry of active.entries.values()) {
      if (entry.shot && now >= entry.shot.landedAt) this.resolve(entry, now);
    }
    if ([...active.entries.values()].every((entry) => entry.left || entry.results.length === attempts))
      this.complete(this.hasFinishers(active) ? "complete" : "abandoned", now);
  }

  private hasFinishers(active: Shootout): boolean {
    return [...active.entries.values()].some((entry) => entry.results.length === attempts);
  }

  private resolve(entry: Entry, cutoff: number): void {
    if (!entry.shot) return;
    const { basketAt } = entry.shot;
    const scored = basketAt !== null && basketAt <= cutoff;
    if (scored) entry.lastBasketAt = basketAt;
    entry.results = [...entry.results, scored];
    entry.shot = null;
  }

  private complete(reason: ShootoutResults["reason"], now: number): void {
    const active = this.active;
    if (!active) return;
    const endedAt = Math.min(now, active.endsAt);
    const rows = [...active.entries.values()];
    for (const entry of rows) this.resolve(entry, endedAt);
    const standings = rows.map((entry) => ({
      id: entry.id, name: entry.name, baskets: entry.results.filter(Boolean).length, attempts: entry.results.length,
      lastBasketMs: entry.lastBasketAt === null ? null : entry.lastBasketAt - active.startsAt, withdrew: entry.withdrew,
    })).sort((a, b) => Number(a.withdrew) - Number(b.withdrew) || b.baskets - a.baskets ||
      (a.lastBasketMs ?? 0) - (b.lastBasketMs ?? 0) || a.name.localeCompare(b.name));
    const competitive = new Set(rows.filter((entry) => entry.results.length)
      .map((entry) => entry.profileId ?? entry.id)).size >= 2;
    let place = 0;
    const rankedRows = standings.map((row, index) => {
      if (!index || row.baskets !== standings[index - 1].baskets || row.lastBasketMs !== standings[index - 1].lastBasketMs)
        place = index + 1;
      const ranked = !row.withdrew && row.baskets > 0;
      return { ...row, place: ranked ? place : null };
    });
    this.active = null;
    const awards = competitive ? this.recordGame(SHOOTOUT_ID, active.id, endedAt, active.scored === true,
      rankedRows.filter((row) => row.attempts > 0).map((row) => ({
        id: row.id, profileId: active.entries.get(row.id)?.profileId, name: row.name, place: row.place, score: row.baskets,
        detail: `${row.withdrew ? "Withdrew · " : ""}${row.attempts}/${attempts} shots taken` +
          (row.lastBasketMs === null ? "" : ` · Last basket at ${(row.lastBasketMs / 1000).toFixed(1)}s`),
        performance: row.baskets / attempts,
      }))) : null;
    this.lastResults = { id: active.id, reason, competitive, scored: awards?.scored ?? false,
      standings: rankedRows.map((row) => ({ ...row, coins: awards?.coins.get(row.id) ?? 0 })) };
    for (const entry of rows) if (!entry.left) this.place(entry.id, entry.returnFloor);
  }

  get running(): boolean { return this.active !== null; }

  get deadline(): number {
    if (!this.active) return 0;
    let next = this.active.endsAt;
    for (const { shot } of this.active.entries.values()) if (shot) next = Math.min(next, shot.landedAt);
    return next;
  }

  get view(): ShootoutView | null {
    const active = this.active;
    if (!active) return null;
    return {
      id: active.id, startsAt: active.startsAt, endsAt: active.endsAt,
      players: [...active.entries.values()].filter((entry) => !entry.left).map((entry) => {
        const { id, name, results, lastBasketAt, shot } = entry;
        return { id, name, results, lastBasketAt, shot: shot ? {
          attempt: shot.attempt, yaw: shot.yaw, pitch: shot.pitch, launchedAt: shot.launchedAt, landedAt: shot.landedAt,
        } : null };
      }),
    };
  }

  get summary(): ShootoutSummary | null {
    const active = this.active;
    if (!active) return null;
    const entries = [...active.entries.values()].filter((entry) => !entry.left);
    return { id: active.id, phase: Date.now() < active.startsAt ? "countdown" : "playing",
      players: entries.length, finished: entries.filter((entry) => entry.results.length === attempts).length };
  }

  get results(): ShootoutResults | null { return this.lastResults; }

  serialize() {
    return { active: this.active, results: this.lastResults };
  }

  restore(saved?: ReturnType<BasketballShootout["serialize"]>, rebalance = false): void {
    this.active = saved?.active ?? null;
    this.lastResults = saved?.results ?? null;
    if (rebalance) this.lastResults = rebalancePreviousResult(SHOOTOUT_ID, this.lastResults);
  }
}
