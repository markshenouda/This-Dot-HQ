export const BASKETBALL = {
  id: "basketball",
  floor: 3,
  x: 7.0,
  z: 0.6,
  rimX: 10.44,
  rimY: 2.19,
  rimRadius: 0.31,
  rimThickness: 0.017,
  boardX: 10.84,
  wallX: 10.88,
  ballRadius: 0.1,
  shots: [0, 0.62, -0.62, 0.4, -0.4],
} as const;

export const SHOOTOUT_ID = "basketball-shootout";
export const SHOOTOUT_COUNTDOWN_MS = 6_000;
export const SHOOTOUT_ROUND_MS = 60_000;
export const BASKETBALL_AIM = { minYaw: -0.38, maxYaw: 0.38, minPitch: -0.12, maxPitch: 0.38 } as const;
export const BASKETBALL_EYE_HEIGHT = 1.57;

const RELEASE_HEIGHT = 1.28;
const FLIGHT_TO_RIM = 0.87;
const GRAVITY = 9.81;
const DISTANCE = BASKETBALL.rimX - BASKETBALL.x;
const UP_SPEED = (BASKETBALL.rimY - RELEASE_HEIGHT) / FLIGHT_TO_RIM + GRAVITY * FLIGHT_TO_RIM / 2;
export const BASKETBALL_PITCH = Math.atan2(BASKETBALL.rimY - BASKETBALL_EYE_HEIGHT, DISTANCE);
export const BASKETBALL_INITIAL_YAW = -0.105;
export const BASKETBALL_STEP = 1 / 120;

export interface BasketballAim { yaw: number; pitch: number; }

export interface ShootoutShot extends BasketballAim {
  attempt: number;
  launchedAt: number;
  landedAt: number;
}

export interface ShootoutPlayer {
  id: string;
  name: string;
  results: boolean[];
  lastBasketAt: number | null;
  shot: ShootoutShot | null;
}

export interface ShootoutView {
  id: string;
  startsAt: number;
  endsAt: number;
  players: ShootoutPlayer[];
}

export interface ShootoutResult {
  id: string;
  name: string;
  place: number | null;
  baskets: number;
  attempts: number;
  lastBasketMs: number | null;
  withdrew: boolean;
  coins: number;
}

export interface ShootoutResults {
  id: string;
  scored?: boolean;
  reason: "complete" | "time-limit" | "host-ended" | "abandoned";
  competitive: boolean;
  standings: ShootoutResult[];
}

export interface ShootoutSummary {
  id: string;
  phase: "countdown" | "playing";
  players: number;
  finished: number;
}

export type ShootoutAction =
  | { action: "shoot"; shootoutId: string; attempt: number; yaw: number; pitch: number }
  | { action: "leave"; shootoutId: string };

export interface BasketballFlight {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  elapsed: number;
  madeAt: number | null;
  done: boolean;
}

export function basketballShotZ(attempt: number): number {
  return BASKETBALL.z + BASKETBALL.shots[Math.min(attempt, BASKETBALL.shots.length - 1)];
}

export function launchBasketball(attempt: number, { yaw, pitch }: BasketballAim): BasketballFlight {
  const z = basketballShotZ(attempt);
  const range = Math.hypot(DISTANCE, z - BASKETBALL.z);
  const forwardSpeed = range / FLIGHT_TO_RIM;
  const speed = Math.hypot(forwardSpeed, UP_SPEED);
  // Aim at the rim to apply the lift needed for a descending basket.
  const reticlePitch = Math.atan2(BASKETBALL.rimY - BASKETBALL_EYE_HEIGHT, range);
  const launchPitch = pitch + Math.atan2(UP_SPEED, forwardSpeed) - reticlePitch;
  const horizontal = speed * Math.cos(launchPitch);
  return {
    x: BASKETBALL.x, y: RELEASE_HEIGHT, z,
    vx: horizontal * Math.cos(yaw), vy: speed * Math.sin(launchPitch), vz: horizontal * Math.sin(yaw),
    elapsed: 0, madeAt: null, done: false,
  };
}

/** Serve and render the same flight with fixed-size collision steps. */
export function stepBasketball(ball: BasketballFlight): void {
  const dt = BASKETBALL_STEP;
  const { ballRadius, boardX, wallX, rimX, rimY, rimRadius, rimThickness, z } = BASKETBALL;
  const previousY = ball.y;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt - 0.5 * GRAVITY * dt * dt;
  ball.z += ball.vz * dt;
  ball.vy -= GRAVITY * dt;
  ball.elapsed += dt;

  const offsetX = ball.x - rimX;
  const offsetZ = ball.z - z;
  const radial = Math.hypot(offsetX, offsetZ);
  const contact = ballRadius + rimThickness;
  if (radial > 0 && Math.abs(radial - rimRadius) < contact && Math.abs(ball.y - rimY) < contact) {
    const factor = 1 - rimRadius / radial;
    const nx = offsetX * factor;
    const ny = ball.y - rimY;
    const nz = offsetZ * factor;
    const separation = Math.hypot(nx, ny, nz);
    if (separation > 0 && separation < contact) {
      const approach = (ball.vx * nx + ball.vy * ny + ball.vz * nz) / separation;
      if (approach < 0) {
        const bounce = -1.52 * approach / separation;
        ball.vx += nx * bounce;
        ball.vy += ny * bounce;
        ball.vz += nz * bounce;
      }
      const correction = (contact - separation) / separation;
      ball.x += nx * correction;
      ball.y += ny * correction;
      ball.z += nz * correction;
    }
  }
  if (ball.madeAt === null && previousY >= rimY && ball.y < rimY && ball.vy < 0 &&
    Math.hypot(ball.x - rimX, ball.z - z) < rimRadius - contact) ball.madeAt = ball.elapsed;

  const overBoard = Math.abs(ball.z - z) <= 0.61 + ballRadius &&
    ball.y >= rimY - 0.11 - ballRadius && ball.y <= rimY + 0.53 + ballRadius;
  const backstop = (overBoard ? boardX - 0.03 : wallX) - ballRadius;
  if (ball.vx > 0 && ball.x >= backstop) {
    ball.x = backstop;
    ball.vx *= -0.57;
  }
  ball.done = ball.y <= ballRadius || ball.elapsed >= 3;
}
