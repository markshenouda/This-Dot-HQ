import { DESK_GOLF } from "./soloGames";

export const GOLF_ID = "desk-golf";
export const GROUP_GOLF_PANEL = "group-desk-golf";
export const GOLF_TITLE = "Desk Golf Tournament";
export const GOLF_COUNTDOWN_MS = 6_000;
export const GOLF_ROUND_MS = 4 * 60_000;
export const GOLF_MAX_STROKES = 5;
export const GOLF_POWER = { min: 8, max: 100, initial: 54 } as const;

export interface GolfBall { x: number; z: number }
export interface GolfHoleScore { strokes: number; sunk: boolean }
export interface GolfShot {
  angle: number;
  power: number;
  startsAt: number;
  endsAt: number;
}
export interface GroupGolfPlayer {
  id: string;
  name: string;
  hole: number;
  strokes: number;
  scorecard: GolfHoleScore[];
  ball: GolfBall;
  shot: GolfShot | null;
  finishedAt: number | null;
}
export interface GroupGolfView { id: string; startsAt: number; endsAt: number; players: GroupGolfPlayer[] }
export interface GroupGolfSummary { id: string; phase: "countdown" | "putting"; players: number; finished: number }
export interface GroupGolfResults {
  id: string;
  scored?: boolean;
  reason: "complete" | "time-limit" | "host-ended" | "abandoned";
  competitive: boolean;
  holeCount: number;
  standings: {
    id: string;
    name: string;
    scorecard: GolfHoleScore[];
    strokes: number;
    timeMs: number | null;
    place: number | null;
    withdrew: boolean;
    coins: number;
  }[];
}
export type GroupGolfAction =
  | { action: "putt"; golfId: string; hole: number; stroke: number; angle: number; power: number }
  | { action: "next"; golfId: string; hole: number }
  | { action: "leave"; golfId: string };

export function golfTee(hole: number): GolfBall {
  const [x, z] = DESK_GOLF.holes[hole].tee;
  return { x, z };
}

export function golfStrokes(scorecard: readonly GolfHoleScore[]): number {
  return scorecard.reduce((total, hole) => total + hole.strokes, 0);
}

// A fixed step produces the same path at any client frame rate and on the server.
export const GOLF_STEP_MS = 1000 / 160;
const stepSeconds = GOLF_STEP_MS / 1000;
const drag = Math.exp(-1.22 * stepSeconds);
export interface RollingGolfBall extends GolfBall {
  vx: number;
  vz: number;
  elapsed: number;
  outcome: "sunk" | "stopped" | null;
}

export function beginGolfPutt(ball: GolfBall, angle: number, power: number): RollingGolfBall {
  const speed = power * 0.067 + 0.43;
  return { ...ball, vx: Math.sin(angle) * speed, vz: -Math.cos(angle) * speed, elapsed: 0, outcome: null };
}

export function stepGolfPutt(hole: number, ball: RollingGolfBall): void {
  const { halfWidth, ballRadius, farZ, nearZ, cupRadius, holes } = DESK_GOLF;
  const layout = holes[hole];
  ball.x += ball.vx * stepSeconds;
  ball.z += ball.vz * stepSeconds;
  const edgeX = halfWidth - ballRadius;
  if (Math.abs(ball.x) > edgeX) {
    ball.x = Math.max(-edgeX, Math.min(edgeX, ball.x));
    ball.vx *= -0.7;
  }
  if (ball.z < farZ + ballRadius || ball.z > nearZ - ballRadius) {
    ball.z = Math.max(farZ + ballRadius, Math.min(nearZ - ballRadius, ball.z));
    ball.vz *= -0.7;
  }
  for (const [x, z, radius] of layout.bumpers) {
    const dx = ball.x - x;
    const dz = ball.z - z;
    const distance = Math.hypot(dx, dz);
    const edge = ballRadius + radius;
    if (distance === 0 || distance >= edge) continue;
    const nx = dx / distance;
    const nz = dz / distance;
    ball.x += nx * (edge - distance);
    ball.z += nz * (edge - distance);
    const approach = ball.vx * nx + ball.vz * nz;
    if (approach < 0) {
      ball.vx -= 1.66 * approach * nx;
      ball.vz -= 1.66 * approach * nz;
    }
  }
  ball.vx *= drag;
  ball.vz *= drag;
  ball.elapsed += GOLF_STEP_MS;
  const speedSquared = ball.vx ** 2 + ball.vz ** 2;
  if (Math.hypot(ball.x - layout.cup[0], ball.z - layout.cup[1]) < cupRadius * 0.74 && speedSquared < 2.1 ** 2)
    ball.outcome = "sunk";
  else if (speedSquared < 0.01) ball.outcome = "stopped";
}
