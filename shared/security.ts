import { clamp } from "./constants";
import { distance } from "./world";

export const TIMEOUT_SECONDS = [30, 60, 120, 300] as const;
export type TimeoutSeconds = typeof TIMEOUT_SECONDS[number];
export function isTimeoutSeconds(value: unknown): value is TimeoutSeconds {
  return TIMEOUT_SECONDS.some(seconds => seconds === value);
}

export const TRAINING = [
  {
    question: "Is throwing 47 paper planes at your colleagues appropriate workplace behavior?",
    options: ["No. Retire the fleet.", "Only during lunch.", "Depends on the aerodynamics."],
    correct: 0, hint: "The flight tower has denied your request for a 48th departure.",
  },
  {
    question: "Someone left a sandwich in the fridge with their name on it. What does the name mean?",
    options: ["It’s the sandwich’s name.", "That’s who it belongs to. Leave it alone.", "They’re sponsoring lunch."],
    correct: 1, hint: "The fridge is shared. The sandwiches have individual owners.",
  },
  {
    question: "Your camel needs a parking spot before stand-up. Where do you leave it?",
    options: ["Across the elevator doors.", "In the meeting, as my proxy.", "Off the main path, clear of the doors."],
    correct: 2, hint: "Your colleagues still need to get through the hallway.",
  },
] as const;

export type Point = { x: number; z: number };
export interface Escort {
  /** Elevator to pickup point. Both trips follow the same path. */
  path: Point[];
  length: number;
  pickupAt: number;
  departAt: number;
}

export interface SecurityVisit {
  startedAt: number;
  arrivesAt: number;
  endsAt: number;
  escort: Escort | null;
  completed: number;
}

export const DOOR_MS = 700;
export function createVisit(path: Point[], seconds: TimeoutSeconds, now: number): SecurityVisit {
  let length = 0;
  for (let i = 1; i < path.length; i++)
    length += distance(path[i-1].x, path[i-1].z, path[i].x, path[i].z);
  const pickupAt = now + DOOR_MS + Math.round(clamp(length * 290, 1000, 9400));
  const departAt = pickupAt + 1700;
  const arrivesAt = departAt + Math.round(clamp(length * 370, 1300, 11500)) + DOOR_MS;
  return { startedAt: now, arrivesAt, endsAt: arrivesAt + seconds * 1000,
    escort: { path, length, pickupAt, departAt }, completed: 0 };
}

/** Handles alarms that wake after one or both deadlines. */
export function advanceVisit(visit: SecurityVisit, now: number): SecurityVisit | undefined {
  if (now >= visit.endsAt) return undefined;
  return visit.escort && now >= visit.arrivesAt ? { ...visit, escort: null } : visit;
}

export function answerTraining(visit: SecurityVisit, question: number, answer: number, now: number): boolean {
  if (visit.escort || now < visit.arrivesAt || now >= visit.endsAt || question !== visit.completed ||
      question >= TRAINING.length || TRAINING[question].correct !== answer) return false;
  visit.completed++;
  return true;
}

export function countdown(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
}

export function onPath({ path, length }: Escort, at: number): Point {
  let remaining = clamp(at, 0, length);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const segment = distance(a.x, a.z, b.x, b.z);
    if (remaining < segment)
      return { x: a.x + (b.x - a.x) * remaining / segment, z: a.z + (b.z - a.z) * remaining / segment };
    remaining -= segment;
  }
  return path[path.length - 1];
}
