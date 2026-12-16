export const DANCE_DIRECTIONS = ["left", "down", "up", "right"] as const;
export type DanceDirection = typeof DANCE_DIRECTIONS[number];
export type DanceGrade = "perfect" | "good" | "miss";
export const DANCE_MOVES: Record<DanceDirection, string> = {
  left: "Shuffle", down: "Dip", up: "Disco point", right: "Spin",
};

export const DANCE_OFF = {
  bpm: 116,
  joinMs: 10_000,
  hostedCountdownMs: 6_000,
  noteCount: 24,
  noteSpacingMs: 60_000 / 116 * 2,
  hitWindowMs: 260,
  perfectWindowMs: 100,
  latencyAllowanceMs: 180,
  stepCooldownMs: 120,
  resultMs: 10_000,
  crownMs: 120_000,
} as const;

export interface DanceNote { direction: DanceDirection; at: number; }
export interface DanceMove { direction: DanceDirection; at: number; }
export interface DanceHit {
  noteIndex: number;
  grade: DanceGrade;
  points: number;
  at: number;
}
export interface DanceOffParticipant {
  id: string;
  name: string;
  score: number;
  hits: number;
  combo: number;
  bestCombo: number;
  forfeited: boolean;
  lastHit: DanceHit | null;
  lastMove: DanceMove | null;
  coins?: number;
}
export interface DiscoCrown { playerId: string; expiresAt: number; }
export interface DanceOffView {
  localEnabled: boolean;
  phase: "idle" | "prepared" | "joining" | "dancing" | "results";
  roundId: string;
  hosted?: boolean;
  scored?: boolean;
  startsAt: number;
  endsAt: number;
  resultsUntil: number;
  participants: DanceOffParticipant[];
  notes: DanceNote[];
  winnerId: string | null;
  crown: DiscoCrown | null;
}
export interface HostedDanceSummary {
  id: string;
  phase: "prepared" | "countdown" | "dancing";
  players: number;
}
export interface HostedDanceResults {
  id: string;
  scored: boolean;
  winnerId: string | null;
  reindeerAwarded: boolean;
  standings: Pick<DanceOffParticipant, "id" | "name" | "score" | "hits" | "bestCombo" | "forfeited" | "coins">[];
}
export type DanceOffAction =
  | { action: "start" }
  | { action: "join" }
  | { action: "leave" }
  | { action: "step"; roundId: string; direction: DanceDirection; noteIndex?: number; at?: number }
  | { action: "hit"; roundId: string; noteIndex: number; direction: DanceDirection; at?: number };

/** Same short routine for everyone; each round rotates the starting direction. */
export function createDanceNotes(startsAt: number, roundId: string): DanceNote[] {
  let seed = 0;
  for (const character of roundId) seed = (seed * 31 + character.charCodeAt(0)) >>> 0;
  const routine = [0, 1, 2, 3, 0, 2, 1, 3, 3, 2, 0, 1, 0, 3, 2, 1, 2, 0, 3, 1, 0, 1, 3, 2];
  return routine.map((direction, index) => ({
    direction: DANCE_DIRECTIONS[(direction + seed % 4) % 4],
    // Leave a full cue interval after the dancing phase starts so clients can
    // receive the shared transition before the first scored step arrives.
    at: startsAt + (index + 1) * DANCE_OFF.noteSpacingMs,
  }));
}

export function isDancing(view: DanceOffView | undefined, playerId: string): boolean {
  return Boolean(view?.phase === "dancing" && view.participants.some((p) => p.id === playerId && !p.forfeited));
}
