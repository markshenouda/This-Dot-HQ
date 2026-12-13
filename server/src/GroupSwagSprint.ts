import type { FloorId } from "../../shared/constants";
import { SOLO_GAMES } from "../../shared/soloGames";
import {
  SWAG_CATALOG, SWAG_COUNTDOWN_MS, SWAG_ROUND_MS, SWAG_SPRINT,
  createSwagOrders, formatSwagAccuracy, scoreSwagOrder, type GroupSwagAction, type GroupSwagPlayer,
  type GroupSwagView, type GroupSwagSummary, type GroupSwagResults, type SwagOrder,
} from "../../shared/swagSprint";
import { rebalancePreviousResult, type RecordGame } from "./EventStandings";
import type { PlayerState } from "./state";

interface Entry extends GroupSwagPlayer {
  profileId?: string;
  returnFloor: FloorId;
  left: boolean;
}

interface Sprint {
  id: string;
  scored?: boolean;
  startsAt: number;
  endsAt: number;
  orders: SwagOrder[];
  entries: Map<string, Entry>;
}

export class GroupSwagSprint {
  private active: Sprint | null = null;
  private lastResults: GroupSwagResults | null = null;

  constructor(
    private place: (id: string, floor: FloorId) => void,
    private profileForPlayer: (id: string) => string | undefined,
    private recordGame: RecordGame,
  ) {}

  start(players: ReadonlyMap<string, PlayerState>, scored: boolean, now = Date.now()): boolean {
    if (this.active || ![...players.values()].some((player) => player.connected)) return false;
    const startsAt = now + SWAG_COUNTDOWN_MS;
    this.active = {
      id: crypto.randomUUID(), scored, startsAt, endsAt: startsAt + SWAG_ROUND_MS,
      orders: createSwagOrders(), entries: new Map(),
    };
    for (const [id, player] of players) if (player.connected) this.join(id, player, now);
    return true;
  }

  join(id: string, player: PlayerState, now = Date.now()): void {
    const sprint = this.active;
    if (!sprint || now >= sprint.startsAt || sprint.entries.has(id)) return;
    const profileId = this.profileForPlayer(id);
    if (profileId && [...sprint.entries.values()].some((entry) => entry.profileId === profileId)) return;
    sprint.entries.set(id, {
      id, name: player.name, profileId, returnFloor: player.floor, left: false, shipped: 0,
      correct: 0, extra: 0, missed: 0, perfectOrders: 0, finishedAt: null, lastOrder: null,
    });
    this.place(id, SOLO_GAMES["swag-sprint"].floor);
  }

  has(id: string): boolean {
    return this.active?.entries.get(id)?.left === false;
  }

  handle(id: string, action: GroupSwagAction, now: number): void {
    const sprint = this.active;
    const entry = sprint?.entries.get(id);
    if (!sprint || !entry || entry.left || action?.sprintId !== sprint.id) return;
    if (action.action === "leave") {
      this.leave(id, true, now);
      return;
    }
    if (action.action !== "ship" || now < sprint.startsAt || now >= sprint.endsAt ||
      entry.finishedAt !== null || action.order !== entry.shipped ||
      !Array.isArray(action.packed) || action.packed.length > SWAG_SPRINT.capacity ||
      action.packed.some((item) => !Number.isInteger(item) || item < 0 || item >= SWAG_CATALOG.length)) return;

    const score = scoreSwagOrder(sprint.orders[entry.shipped], action.packed);
    entry.shipped++;
    entry.lastOrder = score;
    entry.correct += score.correct;
    entry.extra += score.extra;
    entry.missed += score.missed;
    if (!score.extra && !score.missed) entry.perfectOrders++;
    if (entry.shipped === sprint.orders.length) entry.finishedAt = now;
    this.finishIfReady(sprint, now);
  }

  leave(id: string, returnToOffice: boolean, now = Date.now()): void {
    const sprint = this.active;
    const entry = sprint?.entries.get(id);
    if (!sprint || !entry || entry.left) return;
    entry.left = true;
    if (returnToOffice) this.place(id, entry.returnFloor);
    this.finishIfReady(sprint, now);
  }

  private finishIfReady(sprint: Sprint, now: number): void {
    const players = [...sprint.entries.values()];
    if (players.every((entry) => entry.left || entry.finishedAt !== null)) {
      this.complete(players.some((entry) => entry.finishedAt !== null) ? "complete" : "abandoned", now);
    }
  }

  end(id: string, now = Date.now()): boolean {
    if (!this.active || this.active.id !== id) return false;
    this.complete("host-ended", now);
    return true;
  }

  tick(now: number): void {
    if (this.active && now >= this.active.endsAt) this.complete("time-limit", now);
  }

  private complete(reason: GroupSwagResults["reason"], now: number): void {
    const sprint = this.active;
    if (!sprint) return;
    const endedAt = Math.min(now, sprint.endsAt);
    const required = sprint.orders.reduce((sum, order) => sum + order.ids.length, 0);
    // Compare exact fractions so rounded percentages never decide a tie.
    const accuracyOrder = (a: Entry, b: Entry) =>
      b.correct * (required + a.extra) - a.correct * (required + b.extra);
    const entries = [...sprint.entries.values()].sort((a, b) =>
      Number(a.finishedAt === null) - Number(b.finishedAt === null) ||
      accuracyOrder(a, b) || (a.finishedAt ?? 0) - (b.finishedAt ?? 0) || a.name.localeCompare(b.name));
    const competitive = new Set(entries.filter((entry) => entry.correct + entry.extra > 0)
      .map((entry) => entry.profileId ?? entry.id)).size >= 2;
    let place = 0;
    const standings = entries.map((entry, index) => {
      if (!index || accuracyOrder(entry, entries[index - 1]) || entry.finishedAt !== entries[index - 1].finishedAt)
        place = index + 1;
      const ranked = entry.finishedAt !== null;
      const accuracy = entry.correct / (required + entry.extra);
      return { id: entry.id, name: entry.name, place: ranked ? place : null, accuracy: accuracy * 100,
        timeMs: entry.finishedAt === null ? null : entry.finishedAt - sprint.startsAt,
        shipped: entry.shipped, withdrew: entry.left && !ranked };
    });
    this.active = null;
    const awards = competitive ? this.recordGame("swag-sprint", sprint.id, endedAt, sprint.scored === true,
      standings.filter((row) => row.shipped > 0).map((row) => ({
        id: row.id, profileId: sprint.entries.get(row.id)?.profileId, name: row.name, place: row.place,
        score: row.timeMs === null ? null : row.accuracy,
        detail: `${row.shipped}/${sprint.orders.length} orders shipped` +
          (row.timeMs !== null ? ` · ${(row.timeMs / 1000).toFixed(1)}s` :
            ` · ${formatSwagAccuracy(row.accuracy)} batch accuracy · ${row.withdrew ? "Withdrew" : "Did not finish"}`),
        performance: row.accuracy / 100,
      }))) : null;
    this.lastResults = { id: sprint.id, reason, competitive, scored: awards?.scored ?? false, totalOrders: sprint.orders.length,
      standings: standings.map((row) => ({ ...row, coins: awards?.coins.get(row.id) ?? 0 })) };
    for (const entry of entries) if (!entry.left) this.place(entry.id, entry.returnFloor);
  }

  get running(): boolean { return this.active !== null; }

  get deadline(): number {
    return this.active?.endsAt ?? 0;
  }

  get view(): GroupSwagView | null {
    const sprint = this.active;
    if (!sprint) return null;
    return {
      id: sprint.id, startsAt: sprint.startsAt, endsAt: sprint.endsAt, orders: sprint.orders,
      players: [...sprint.entries.values()].filter((entry) => !entry.left)
        .map(({ profileId: _profile, returnFloor: _floor, left: _left, ...entry }) => entry),
    };
  }

  get summary(): GroupSwagSummary | null {
    const sprint = this.active;
    if (!sprint) return null;
    const players = [...sprint.entries.values()].filter((entry) => !entry.left);
    return { id: sprint.id, phase: Date.now() < sprint.startsAt ? "countdown" : "packing", players: players.length,
      finished: players.filter((entry) => entry.finishedAt !== null).length };
  }

  get results(): GroupSwagResults | null { return this.lastResults; }

  serialize() {
    return { active: this.active, results: this.lastResults };
  }

  restore(saved?: ReturnType<GroupSwagSprint["serialize"]>, rebalance = false): void {
    this.active = saved?.active ?? null;
    this.lastResults = saved?.results ?? null;
    if (rebalance) this.lastResults = rebalancePreviousResult("swag-sprint", this.lastResults);
  }
}
