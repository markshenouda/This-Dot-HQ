import { CARD_GAMES } from "./cardGames";
import { SHOOTOUT_ID } from "./basketball";
import { formatRcTime } from "./rcRace";
import { formatSwagAccuracy } from "./swagSprint";
import { HUNT_ID, HUNT_TITLE } from "./scavengerHunt";
import { GOLF_ID, GOLF_TITLE } from "./deskGolf";
import type { PersonalMountKind } from "./personalMounts";

export const EVENT_GAMES = {
  "rc-race": "Group RC Grand Prix",
  [SHOOTOUT_ID]: "Basketball Shootout",
  "swag-sprint": "Swag Box Sprint",
  [HUNT_ID]: HUNT_TITLE,
  [GOLF_ID]: GOLF_TITLE,
  "dance-off": "Dance-off",
  "dot-clash": CARD_GAMES["dot-clash"].title,
  "dot-bluff": CARD_GAMES["dot-bluff"].title,
} as const;

export type EventGameId = keyof typeof EVENT_GAMES;
export const EVENT_GAME_IDS = Object.keys(EVENT_GAMES) as EventGameId[];

export const EVENT_GAME_BUDGET = 120;
export const EVENT_BASE_PAYOUT = [100, 70, 50, 30] as const;
export const EVENT_PERFORMANCE_BONUS = EVENT_GAME_BUDGET - EVENT_BASE_PAYOUT[0];
export const LOCAL_SCORED_GAMES = ["dance-off", "dot-clash"] as const;
export type LocalScoredGame = typeof LOCAL_SCORED_GAMES[number];
export const EVENT_SCORED_ROUNDS = {
  "rc-race": 1, [SHOOTOUT_ID]: 1, "swag-sprint": 2, [HUNT_ID]: 1, [GOLF_ID]: 1,
  "dance-off": 2, "dot-clash": 1, "dot-bluff": 3,
} as const satisfies Record<EventGameId, number>;

export interface EventScoring {
  used: Partial<Record<EventGameId, number>>;
  armed: LocalScoredGame[];
}

export function eventGameCoinBudget(game: EventGameId): number {
  return game === SHOOTOUT_ID ? 40 : EVENT_GAME_BUDGET;
}

export function eventRoundCoinCap(game: EventGameId): number {
  return Math.floor(eventGameCoinBudget(game) / EVENT_SCORED_ROUNDS[game]);
}

export const EVENT_TOTAL_COIN_BUDGET = EVENT_GAME_IDS.reduce((total, game) => total + eventGameCoinBudget(game), 0);

export function eventRoundCoins(game: EventGameId, place: number, performance: number): number {
  const cap = eventRoundCoinCap(game);
  if (game === "dot-bluff" && place === 1) return cap;
  const base = EVENT_BASE_PAYOUT[Math.min(place, EVENT_BASE_PAYOUT.length) - 1];
  const bonus = Math.floor(Math.max(0, Math.min(1, performance)) * EVENT_PERFORMANCE_BONUS);
  return Math.floor((base + bonus) * cap / EVENT_GAME_BUDGET);
}

export function eventRoundCoinRange(game: EventGameId, place: number): string {
  const base = eventRoundCoins(game, place, 0);
  const maximum = eventRoundCoins(game, place, 1);
  return base === maximum ? String(base) : `${base}–${maximum}`;
}

export interface EventRoundResult {
  endedAt: number;
  place: number | null;
  score: number | null;
  detail: string;
  coins: number;
  /** Prize value of an older award whose original value is still in coins. */
  prizeCoins?: number;
  scored?: boolean;
}

export interface EventGameStanding {
  rounds: number;
  wins: number;
  coins: number;
  prizeCoins?: number;
  best: number | null;
  carriedCoins?: number;
  recent: EventRoundResult[];
}

export interface EventStanding {
  id: string;
  name: string;
  place: number | null;
  rounds: number;
  coins: number;
  prizeCoins?: number;
  scoredRounds?: number;
  games: Partial<Record<EventGameId, EventGameStanding>>;
  /** Personal mounts owned by this employee, added by the live office view. */
  trophies?: PersonalMountKind[];
}

export function formatEventScore(game: EventGameId, score: number): string {
  if (game === "rc-race") return formatRcTime(score / 1000);
  if (game === "swag-sprint") return `${formatSwagAccuracy(score)} accuracy`;
  const unit = game === SHOOTOUT_ID ? "basket" : game === HUNT_ID ? "clue" : game === GOLF_ID ? "stroke" : "point";
  return `${score.toLocaleString()} ${unit}${score === 1 ? "" : "s"}`;
}
