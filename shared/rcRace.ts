import { ACTIVITY_MOUNTS, SOLO_GAMES } from "./soloGames";
import { slideMove } from "./world";

export const GROUP_RC_PANEL = "group-rc-race";
export const RC_FLOOR = SOLO_GAMES["rc-race"].floor;
export const RC_LAPS = 3;
export const RC_GRID = ACTIVITY_MOUNTS["rc-race"];
export const RC_FINISH = { label: "Start / finish", x: RC_GRID.x - 0.7, z: RC_GRID.z, yaw: Math.PI / 2 };
export const RC_GATE_REACH = 0.72;
export const RC_FINISH_REACH = 0.5;
export const RC_COUNTDOWN_MS = 6000;
export const RC_ROUND_MS = 5 * 60_000;
export const RC_BONUS_BUMP_LIMIT = 5;
export const RC_FRAME_MS = 100;
const RC_REFRESH_MS = 400;
// Leave room for a delayed refresh. A lost connection must still stop driving.
export const RC_INPUT_TIMEOUT_MS = RC_REFRESH_MS * 2;

export const RC_TRACK_POINTS: ReadonlyArray<readonly [x: number, z: number, checkpoint?: string]> = [
  [RC_FINISH.x, RC_FINISH.z],
  [-4.8, -2.32, "North aisle"],
  [-8.55, -2.32],
  [-9.22, -1.8],
  [-9.46, 0.7, "West wall"],
  [-9.46, 3.65],
  [-9.02, 4.35],
  [-7.9, 4.52, "Southwest turn"],
  [-3.4, 4.47, "Reception straight"],
  [1, 4.35],
  [3.65, 4.34],
  [4.43, 4.75],
  [4.92, 5.75, "Reception bend"],
  [5.6, 6.35],
  [6.55, 6.6, "South straight"],
  [7.85, 6.44],
  [8.65, 5.81],
  [8.9, 4.63, "Coffee corner"],
  [8.61, 3.51],
  [7.99, 2.77],
  [6.92, 2.19],
  [6.04, 1.45, "East aisle"],
  [5.61, 0.58],
  [5.67, -1.73],
  [5.62, -2.83],
  [5.02, -3.52, "Final corner"],
  [3.68, -3.3],
  [3.14, -2.96],
  [2.79, -2.46],
  [2.38, RC_GRID.z],
  [RC_GRID.x, RC_GRID.z],
];

export const RC_CHECKPOINTS = RC_TRACK_POINTS.flatMap(([x, z, label]) => label ? [{ x, z, label }] : []);

export interface RcCarMotion {
  x: number;
  z: number;
  heading: number;
  speed: number;
  steering: number;
  /** Signed angle in radians between the nose and the direction of travel. */
  slip: number;
}

export interface RcInput {
  throttle: number;
  steer: number;
}

/** Compare against the last successfully sent controls, so a busy socket can
 * discard intermediate samples without losing the eventual release. */
export function shouldSendRcInput(input: RcInput, sent: RcInput, elapsedMs: number): boolean {
  if ((sent.throttle && !input.throttle) || (sent.steer && !input.steer)) return true;
  if (!input.throttle && !input.steer) return false;
  if (elapsedMs >= RC_REFRESH_MS) return true;
  // Ignore stick noise, including small oscillations across the dead zone.
  const change = Math.max(Math.abs(input.steer - sent.steer), Math.abs(input.throttle - sent.throttle));
  if (change < 0.04) return false;
  const directionChanged = Math.sign(input.steer) !== Math.sign(sent.steer) ||
    Math.sign(input.throttle) !== Math.sign(sent.throttle);
  return elapsedMs >= (directionChanged ? 50 : RC_FRAME_MS);
}

export interface RcDriveAck {
  inputAt: number;
  simulatedMs: number;
}

export interface GroupRcRacer extends RcCarMotion {
  id: string;
  name: string;
  number: number;
  lap: number;
  gate: number;
  bumps: number;
  finishedAt: number;
  retired: boolean;
  driveAck?: RcDriveAck;
}

export interface GroupRcView {
  id: string;
  phase: "prepared" | "countdown" | "racing";
  startsAt: number;
  endsAt: number;
  racers: GroupRcRacer[];
}

/** Same race and grid as the last full view, in the server's current ranking
 * order. Keep input timestamps exact for replay. Round only the wire motion. */
export interface RcFrame {
  id: string;
  phase: GroupRcView["phase"];
  cars: Array<[
    number: number, x: number, z: number, heading: number, speed: number, steering: number,
    lap: number, gate: number, bumps: number, finishedAt: number, retired: boolean,
    inputAt?: number | null, simulatedMs?: number | null, slip?: number,
  ]>;
}

export function rcFrame(race: GroupRcView): RcFrame {
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    id: race.id, phase: race.phase,
    cars: race.racers.map(car => {
      const row: RcFrame["cars"][number] = [
        car.number, round(car.x), round(car.z), round(car.heading), round(car.speed), round(car.steering),
        car.lap, car.gate, car.bumps, car.finishedAt, car.retired,
      ];
      if (car.driveAck) row.push(car.driveAck.inputAt, car.driveAck.simulatedMs);
      // Append only while sliding, keeping the existing replay fields in place.
      const slip = round(car.slip);
      if (slip) {
        if (!car.driveAck) row.push(null, null);
        row.push(slip);
      }
      return row;
    }),
  };
}

export function applyRcFrame(race: GroupRcView, frame: RcFrame): GroupRcView {
  if (race.id !== frame.id) return race;
  const grid = new Map(race.racers.map(car => [car.number, car]));
  const racers: GroupRcRacer[] = [];
  for (const [number, x, z, heading, speed, steering, lap, gate, bumps, finishedAt, retired, inputAt, simulatedMs, slip = 0] of frame.cars) {
    const car = grid.get(number);
    if (!car) return race;
    racers.push({ ...car, x, z, heading, speed, steering, slip, lap, gate, bumps, finishedAt, retired,
      driveAck: inputAt != null && simulatedMs != null ? { inputAt, simulatedMs } : undefined });
  }
  return { ...race, phase: frame.phase, racers };
}

export interface GroupRcSummary {
  id: string;
  phase: GroupRcView["phase"];
  racing: number;
  finished: number;
}

export interface RcRaceResult {
  id: string;
  name: string;
  place: number | null;
  timeMs: number | null;
  laps: number;
  bumps: number;
  withdrew: boolean;
  coins: number;
}

export interface RcRaceResults {
  id: string;
  scored?: boolean;
  endedAt: number;
  competitive?: boolean;
  reason: "completed" | "time-limit" | "host-ended" | "abandoned";
  standings: RcRaceResult[];
}

export function rcCleanPerformance(bumps: number): number {
  return Math.max(0, RC_BONUS_BUMP_LIMIT - bumps) / RC_BONUS_BUMP_LIMIT;
}

export type GroupRcAction = { action: "drive"; raceId: string; inputAt?: number } & RcInput;

export const RC_TOP_SPEED = 3.6;
const RADIUS = 0.15;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Advance either race mode using the same steering, acceleration and wall collisions. */
export function driveRcCar(car: RcCarMotion, { throttle, steer }: RcInput, dt: number) {
  // Build up lock progressively. Letting go or countersteering unwinds it faster.
  const response = !steer ? 22 : car.steering * steer < 0 ? 17 : 9;
  const previousSteering = car.steering;
  car.steering += (steer - car.steering) * (1 - Math.exp(-response * dt));
  const wheel = (previousSteering + car.steering) / 2;
  const lock = wheel * (0.4 + 0.6 * Math.abs(wheel));
  const braking = car.speed * throttle < 0;
  const speedLimit = throttle < 0 ? 1.25 : RC_TOP_SPEED - 0.95 * lock * lock;
  const target = braking ? 0 : throttle * speedLimit;
  const rate = braking ? 9 : Math.abs(target) < Math.abs(car.speed) ? 2.9 : 4.8;
  car.speed += clamp(target - car.speed, -rate * dt, rate * dt);

  const speedRatio = Math.abs(car.speed) / RC_TOP_SPEED;
  const yawRate = lock * car.speed * (2.24 - 1.32 * speedRatio);
  // The tires pull the velocity back towards the nose. At speed the rear
  // steps out through a bend, with grip returning as the driver lifts off.
  const fast = clamp((car.speed - 1.2) / 1.85, 0, 1);
  const lag = 0.085 * fast * fast * (3 - 2 * fast);
  const previousSlip = car.slip;
  const slipTarget = clamp(yawRate * lag, -0.27, 0.27);
  car.slip += (slipTarget - car.slip) * (1 - Math.exp(-dt / (0.025 + lag)));
  if (car.speed <= 0 || Math.abs(car.slip) < 0.0001) car.slip = 0;
  const turn = yawRate * dt;
  const travelHeading = car.heading + turn / 2 - (previousSlip + car.slip) / 2;
  car.heading += turn;

  const travel = car.speed * dt;
  const next = slideMove(car.x, car.z,
    car.x - Math.sin(travelHeading) * travel, car.z - Math.cos(travelHeading) * travel,
    RADIUS, RC_FLOOR);
  const moved = Math.hypot(next.x - car.x, next.z - car.z);
  car.x = next.x;
  car.z = next.z;
  const bumped = Math.abs(car.speed) > 0.5 && moved < Math.abs(travel) * 0.25;
  if (Math.abs(travel) > 0.001 && moved < Math.abs(travel) * 0.25) car.speed = car.slip = 0;
  else if (Math.abs(travel) > 0.001 && moved < Math.abs(travel) * 0.82) car.speed *= Math.exp(-7 * dt);
  return { wheelTravel: moved * Math.sign(travel), speedRatio, bumped };
}

export function formatRcTime(seconds: number): string {
  const tenths = Math.round(Math.max(0, seconds) * 10);
  const minutes = Math.floor(tenths / 600);
  return `${minutes}:${(tenths % 600 / 10).toFixed(1).padStart(4, "0")}`;
}

export function rcPlace(place: number): string {
  const lastTwo = place % 100;
  const suffix = lastTwo >= 11 && lastTwo <= 13 ? "th" : ([null, "st", "nd", "rd"][place % 10] ?? "th");
  return `${place}${suffix}`;
}
