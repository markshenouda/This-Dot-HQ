import { EVENT_GAME_BUDGET, EVENT_SCORED_ROUNDS, eventRoundCoinCap, eventRoundCoins,
  type EventGameId, type EventGameStanding, type EventScoring, type EventStanding, type LocalScoredGame } from "../../shared/eventStandings";
import { GOLF_ID } from "../../shared/deskGolf";
import { SHOOTOUT_ID } from "../../shared/basketball";

type ProfileStanding = Omit<EventStanding, "place">;
export interface GamePerformance {
  id: string;
  name: string;
  profileId?: string;
  place: number | null;
  score: number | null;
  detail: string;
  performance?: number;
}
type Performance = GamePerformance & { profileId: string };
interface RoundAwards { scored: boolean; coins: Map<string, number> }
export type RecordGame = (game: EventGameId, roundId: string, endedAt: number, requested: boolean, results: GamePerformance[]) => RoundAwards;

const emptyGame = (): EventGameStanding => ({ rounds: 0, wins: 0, coins: 0, best: null, recent: [] });
const RECENT_ROUNDS = 5;
const SCORING_VERSION = 2;
const REBALANCED_GAMES = [SHOOTOUT_ID, "swag-sprint"] as const;
type RebalancedGame = typeof REBALANCED_GAMES[number];

function rebalancePreviousCoins(game: RebalancedGame, coins: number): number {
  return Math.floor(coins * eventRoundCoinCap(game) / EVENT_GAME_BUDGET);
}

export function rebalancePreviousResult<T extends { scored?: boolean; standings: { coins: number }[] }>(
  game: RebalancedGame, results: T | null,
): T | null {
  if (!results?.scored) return results;
  return { ...results, standings: results.standings.map((row) => ({ ...row, coins: rebalancePreviousCoins(game, row.coins) })) };
}

export class EventStandings {
  private profiles = new Map<string, ProfileStanding>();
  private lastRound: Partial<Record<EventGameId, string>> = {};
  private scoredRoundIds: Partial<Record<EventGameId, string[]>> = {};
  private armed = new Set<LocalScoredGame>();
  private cachedView: EventStanding[] | null = null;

  profile(id: string | undefined): ProfileStanding | undefined {
    return id ? this.profiles.get(id) : undefined;
  }

  register(id: string, name: string): ProfileStanding {
    const existing = this.profiles.get(id);
    if (existing?.name === name) return existing;
    const profile = existing ? { ...existing, name } :
      { id: crypto.randomUUID(), name, coins: 0, rounds: 0, games: {} };
    this.profiles.set(id, profile);
    this.cachedView = null;
    return profile;
  }

  canScore(game: EventGameId): boolean {
    return (this.scoredRoundIds[game]?.length ?? 0) < EVENT_SCORED_ROUNDS[game];
  }

  setArmed(game: LocalScoredGame, enabled: boolean): boolean {
    if (enabled && !this.canScore(game)) return false;
    if (enabled) this.armed.add(game);
    else this.armed.delete(game);
    return true;
  }

  takeArmed(game: LocalScoredGame): boolean {
    return this.armed.delete(game) && this.canScore(game);
  }

  get scoring(): EventScoring {
    const used = Object.fromEntries(Object.entries(this.scoredRoundIds).map(([game, ids]) => [game, ids.length]));
    return { used, armed: [...this.armed] };
  }

  record(game: EventGameId, roundId: string, endedAt: number, requested: boolean, results: Performance[]): RoundAwards {
    const coinsById = new Map<string, number>();
    if (!results.length || this.lastRound[game] === roundId || this.scoredRoundIds[game]?.includes(roundId))
      return { scored: false, coins: coinsById };
    const scored = requested && this.canScore(game) && results.some(({ place, performance }) =>
      place !== null || (game === "blackout-defense" && (performance ?? 0) > 0));
    if (scored) (this.scoredRoundIds[game] ??= []).push(roundId);
    this.lastRound[game] = roundId;
    const seen = new Set<string>();
    for (const { id, profileId, name, performance, ...result } of results) {
      if (seen.has(profileId)) continue;
      seen.add(profileId);
      const profile = this.profile(profileId) ?? this.register(profileId, name);
      const previous = profile.games[game] ?? emptyGame();
      const coins = scored ? eventRoundCoins(game, result.place, performance ?? 0) : 0;
      coinsById.set(id, coins);
      const best = result.score === null ? previous.best : previous.best === null ? result.score :
        game === "blackout" || game === "rc-race" || game === GOLF_ID ? Math.min(previous.best, result.score) : Math.max(previous.best, result.score);
      this.profiles.set(profileId, { ...profile, coins: profile.coins + coins, prizeCoins: (profile.prizeCoins ?? 0) + coins,
        rounds: profile.rounds + 1, scoredRounds: (profile.scoredRounds ?? 0) + Number(scored),
        games: { ...profile.games, [game]: {
          ...previous,
          rounds: previous.rounds + 1, wins: previous.wins + Number(result.place === 1),
          coins: previous.coins + coins, prizeCoins: (previous.prizeCoins ?? 0) + coins, best,
          recent: [{ ...result, coins, scored, endedAt }, ...previous.recent].slice(0, RECENT_ROUNDS),
        } } });
    }
    this.cachedView = null;
    return { scored, coins: coinsById };
  }

  importRaceCoins(balances: ReadonlyMap<string, number>): void {
    for (const [id, coins] of balances) {
      const profile = this.profile(id) ?? this.register(id, id.startsWith("guest-") ? "Guest" : id);
      this.profiles.set(id, { ...profile, coins: profile.coins + coins,
        games: { ...profile.games, "rc-race": { ...emptyGame(), coins, carriedCoins: coins } } });
    }
    this.cachedView = null;
  }

  get view(): EventStanding[] {
    if (this.cachedView) return this.cachedView;
    const sorted = [...this.profiles.values()].sort((a, b) => (b.prizeCoins ?? 0) - (a.prizeCoins ?? 0) ||
      a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    let place = 0;
    return this.cachedView = sorted.map((profile, index) => {
      if (!index || (profile.prizeCoins ?? 0) !== (sorted[index - 1].prizeCoins ?? 0)) place = index + 1;
      return { ...profile, place: profile.prizeCoins ? place : null };
    });
  }

  serialize() {
    return { profiles: this.profiles, lastRound: this.lastRound, scoredRoundIds: this.scoredRoundIds, armed: [...this.armed],
      scoringVersion: SCORING_VERSION };
  }

  restore(saved?: Pick<ReturnType<EventStandings["serialize"]>, "profiles" | "lastRound"> &
    Partial<Pick<ReturnType<EventStandings["serialize"]>, "scoredRoundIds" | "armed" | "scoringVersion">>): boolean {
    if (!saved) return false;
    this.profiles = saved.profiles;
    this.lastRound = saved.lastRound;
    this.scoredRoundIds = saved.scoredRoundIds ?? {};
    this.armed = new Set(saved.armed);
    this.cachedView = null;
    const rebalance = saved.scoringVersion === undefined;
    if (rebalance) this.rebalancePreviousPrizes();
    return rebalance;
  }

  private rebalancePreviousPrizes(): void {
    // The prior schedule allowed one scored round for each of these games.
    for (const [id, profile] of this.profiles) {
      const games = { ...profile.games };
      let adjustment = 0;
      for (const game of REBALANCED_GAMES) {
        const previous = games[game];
        if (!previous?.prizeCoins) continue;
        const prizeCoins = rebalancePreviousCoins(game, previous.prizeCoins);
        adjustment += previous.prizeCoins - prizeCoins;
        games[game] = { ...previous, prizeCoins, recent: previous.recent.map((round) => round.scored
          ? { ...round, prizeCoins: rebalancePreviousCoins(game, round.coins) } : round) };
      }
      if (adjustment) this.profiles.set(id, { ...profile, games, prizeCoins: (profile.prizeCoins ?? 0) - adjustment });
    }
  }
}
