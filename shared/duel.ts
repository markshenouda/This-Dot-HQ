import type { CardFamily } from "./cardCatalog";

export const DUEL_TITLE = "Dot Clash Duel";
export const DUEL_PANEL = "card-duel";
export const DUEL = { hp: 12, energy: 3, turns: 5, pickMs: 8_000, revealMs: 2_000, rounds: 6 } as const;
export const DUEL_SECONDS = [30, 40, 50] as const;
export type DuelSeconds = typeof DUEL_SECONDS[number];
export interface DuelSettings { rounds: number; seconds: DuelSeconds; }
export const DUEL_SPECIALS = {
  plant: { name: "Bloom", damage: 4, effect: "4 damage, heal 3" },
  fire: { name: "Inferno", damage: 7, effect: "7 damage" },
  water: { name: "Tidal Wave", damage: 5, effect: "5 damage, block 2" },
  electric: { name: "Surge", damage: 5, effect: "5 damage, drain 2 energy" },
} as const;

export function maxDuelRounds(players: number): number {
  return players < 2 ? 0 : players % 2 ? players : players - 1;
}

export type DuelMove = "strike" | "guard" | "charge" | "special" | "feint";
export type DuelPhase = "picking" | "choosing" | "reveal";
export interface DuelFighter { id: string; family: CardFamily; hp: number; energy: number; }
export type Pair<T> = [T, T];
export interface DuelTurn {
  moves: Pair<DuelMove>;
  automatic: Pair<boolean>;
  hpChange: Pair<number>;
  evolved: Pair<boolean>;
  drained: Pair<number>;
}
export type DuelOutcome = "knockout" | "health" | "forfeit" | "idle";
export interface DuelMatch {
  ids: Pair<string>;
  fighters: Pair<DuelFighter> | null;
  last: DuelTurn | null;
  outcome: DuelOutcome | null;
  winner: string | null;
}
export interface DuelStats { wins: number; draws: number; losses: number; rests: number; margin: number; }
export interface DuelStanding extends DuelStats {
  id: string; name: string; score: number; place: number | null; left: boolean;
}
export interface DuelView extends DuelSettings {
  round: number;
  phase: DuelPhase;
  deadline: number;
  pausedAt: number | null;
  matches: DuelMatch[];
  standings: DuelStanding[];
  scored: boolean;
}
export interface DuelLock {
  eventId: string; round: number; turn: number;
  choice: CardFamily | DuelMove;
}
export type DuelAction =
  | ({ game: "dot-clash"; action: "duel" } & DuelLock)
  | { game: "dot-clash"; action: "leave-duel"; eventId: string };

export function duelMoves(fighter: DuelFighter): readonly DuelMove[] {
  return fighter.energy === DUEL.energy ? ["special", "guard", "feint"] : ["strike", "guard", "charge"];
}

export function duelMoveName(move: DuelMove, family: CardFamily) {
  return move === "special" ? DUEL_SPECIALS[family].name : move[0].toUpperCase() + move.slice(1);
}

// Compute both actions from the same starting position. A successful Guard cancels
// special effects as well as damage. Energy drain applies after gains and spending.
export function duelTurn(fighters: Pair<DuelFighter>, moves: Pair<DuelMove>, automatic: Pair<boolean> = [false, false]) {
  const next: Pair<DuelFighter> = [{ ...fighters[0] }, { ...fighters[1] }];
  const last: DuelTurn = { moves, automatic, hpChange: [0, 0], evolved: [false, false], drained: [0, 0] };
  for (const i of [0, 1] as const) {
    const j = 1 - i;
    const self = next[i], opponent = fighters[j];
    const mine = moves[i], theirs = moves[j];
    const special = mine === "special" && theirs !== "guard";
    let damage = 0;
    if (theirs === "feint") damage = mine === "guard" ? 5 : 1;
    if (mine !== "guard") {
      if (theirs === "strike") damage = 3;
      if (theirs === "special") damage = DUEL_SPECIALS[opponent.family].damage;
      if (theirs === "guard" && (mine === "strike" || mine === "special")) damage = 2;
    }
    if (special && self.family === "water") damage = Math.max(0, damage - 2);
    const healing = special && self.family === "plant" ? 3 : 0;
    self.hp = Math.max(0, Math.min(DUEL.hp, self.hp - damage + healing));
    last.hpChange[i] = self.hp - fighters[i].hp;
    if (mine === "special") self.energy = 0;
    if (mine === "strike" || mine === "charge")
      self.energy = Math.min(DUEL.energy, self.energy + (mine === "strike" ? 1 : 2));
    if (theirs === "special" && opponent.family === "electric" && mine !== "guard") {
      last.drained[i] = Math.min(self.energy, 2);
      self.energy -= last.drained[i];
    }
    last.evolved[i] = self.energy === DUEL.energy && fighters[i].energy !== DUEL.energy;
  }
  return { fighters: next, last };
}
