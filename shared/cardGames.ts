import type { CardFamily, CardId } from "./cardCatalog";
import type { DuelAction, DuelLock, DuelStats, DuelView } from "./duel";

export type CardGameId = "dot-clash" | "dot-bluff";
export const CARD_GAMES = {
  "dot-clash": { title: "Dot Clash", stationId: "card-table", minPlayers: 2, maxPlayers: 4 },
  "dot-bluff": { title: "Dot Bluff", stationId: "bluff-table", minPlayers: 3, maxPlayers: 8 },
} as const;

export const CLASH_RULES = {
  winScore: 3, maxRounds: 12, choiceMs: 25_000, revealMs: 6_000,
  initialEnergy: 1, evolveEnergy: 3, specialCost: 2, guardBlock: 5,
  waterBlock: 3, fireBonus: 3, electricWeakness: 2,
} as const;
export const BLUFF_RULES = { turnsEach: 2, claimMs: 25_000, voteMs: 20_000, revealMs: 6_000 } as const;
export const CARD_EVENT_PANEL = "card-event";
export const CARD_LONG_TABLE_PANEL = "card-long-table";
export const CARD_EVENT_TITLE = "This.Cards · Dot Bluff";
export const CARD_EVENT_COUNTDOWN_MS = 6_000;
export const CARD_EVENT_DURATION_MS = 4 * 60_000;
export const EVENT_BLUFF_RULES = { turnsEach: 1, claimMs: 12_000, voteMs: 10_000, revealMs: 5_000 } as const;

/** A single 20-player room, one speaking turn each, sized for a 15-minute remote slot. */
export const LONG_TABLE_TITLE = "This.Cards · The Long Table";
export const LONG_TABLE_COUNTDOWN_MS = 15_000;
export const LONG_TABLE_DURATION_MS = 15 * 60_000;
export const LONG_TABLE_RULES = { turnsEach: 1, claimMs: 18_000, voteMs: 10_000, revealMs: 5_000 } as const;

export type CardEventFormat = "tables" | "long-table";
export function cardEventTitle(format: CardEventFormat | undefined): string {
  return format === "long-table" ? LONG_TABLE_TITLE : CARD_EVENT_TITLE;
}

export interface CardEventView {
  id: string;
  format: CardEventFormat | "duel";
  duel?: DuelView;
  phase: "prepared" | "countdown" | "playing";
  startsAt: number;
  endsAt: number;
  seats: { id: string; table: number; index: number }[];
  tableCount: number;
  finishedTables: number;
  /** Current speaking turn in the single-room Long Table format. */
  turn: number;
  turns: number;
}

export interface CardEventResults {
  id: string;
  format: CardEventFormat | "duel";
  duelRounds?: number;
  title: string;
  scored?: boolean;
  reason: "complete" | "time-limit" | "host-ended" | "not-enough-players";
  tables: {
    number: number;
    finished: boolean;
    standings: { id: string; name: string; score: number; place: number | null; coins: number; left: boolean; duel?: DuelStats }[];
  }[];
}

export function clashStats(stage: number) {
  const level = Math.max(0, Math.min(2, stage));
  return { maxHp: 10 + level * 4, attack: 3 + level * 2, specialHeal: 4 + level * 2 };
}

export type ClashMove = "attack" | "guard" | "charge" | "special";
export interface ClashChoice { move: ClashMove; targetId?: string; }
export interface CardPlayerView { id: string; name: string; connected: boolean; score: number; isComputer?: boolean; }
export interface ClashPlayerView extends CardPlayerView {
  family: CardFamily;
  stage: number;
  hp: number;
  maxHp: number;
  energy: number;
  weakened: boolean;
  ready: boolean;
}
export interface ClashReveal {
  round: number;
  actions: Array<ClashChoice & { id: string }>;
  events: string[];
  knockouts: string[];
}
export interface ClashView {
  phase: "lobby" | "choosing" | "reveal" | "finished";
  hostId: string | null;
  players: ClashPlayerView[];
  round: number;
  roundKey: string;
  deadline: number;
  myChoice: ClashChoice | null;
  reveal: ClashReveal | null;
  winners: string[];
}
export interface BluffPlayerView extends CardPlayerView { ready: boolean; }
export interface BluffReveal {
  speakerId: string;
  cardId: CardId;
  claimId: CardId;
  truthful: boolean;
  votes: Array<{ id: string; vote: boolean | null; correct: boolean | null }>;
}
export interface BluffView {
  phase: "lobby" | "claiming" | "voting" | "reveal" | "finished";
  hostId: string | null;
  players: BluffPlayerView[];
  round: number;
  totalRounds: number;
  roundKey: string;
  deadline: number;
  speakerId: string | null;
  claimId: CardId | null;
  privateCardId: CardId | null;
  myVote: boolean | null;
  reveal: BluffReveal | null;
  winners: string[];
}
export interface CardGamesView {
  duelLock?: DuelLock;
  serverTime: number;
  mode: "office" | "solo" | "event" | "long-table";
  clash: ClashView;
  bluff: BluffView;
}

export type CardGameAction =
  | DuelAction
  | { game: CardGameId; action: "join" | "leave" | "start" | "rematch" | "solo" | "office" }
  | { game: "dot-clash"; action: "family"; family: CardFamily }
  | { game: "dot-clash"; action: "choose"; roundKey: string; move: ClashMove; targetId?: string }
  | { game: "dot-bluff"; action: "claim"; roundKey: string; cardId: CardId }
  | { game: "dot-bluff"; action: "vote"; roundKey: string; believe: boolean };

export function isCardGame(value: unknown): value is CardGameId {
  return value === "dot-clash" || value === "dot-bluff";
}
