import { BASEMENT_FLOOR, GROUND_FLOOR, type FloorId } from "./constants";
import { stationById } from "./world";

export const HUNT_ID = "scavenger-hunt";
export const HUNT_TITLE = "Office Scavenger Hunt";
export const HUNT_COUNTDOWN_MS = 6_000;
export const HUNT_ROUND_MS = 4 * 60_000;
export const HUNT_COLLECT_RADIUS = 1.2;

interface HuntClue {
  id: string;
  name: string;
  floor: FloorId;
  text: string;
  x: number;
  z: number;
}

// Anchor clues to existing approach points so a token stays reachable when furniture moves.
const route = [
  [GROUND_FLOOR, "reception-phone", "Reception phone", "I ring before visitors have even found their desks. Look by the phone at the welcome counter."],
  [2, "demo-desk", "Demo desk", "When a gadget needs to make a good first impression, it comes here. Look on the aisle side of the demo desk."],
  [3, "lounge", "Staff lounge", "Even a long meeting ends eventually. Look by the coffee table where coworkers put their feet up."],
  [BASEMENT_FLOOR, "server-console", "Server console", "The racks hum, but this desk tells you why. Find the console where the office runs its diagnostics."],
] as const;

export const HUNT_CLUES: readonly HuntClue[] = route.map(([floor, id, name, text]) => {
  const station = stationById(id, floor);
  if (!station) throw new Error(`Missing scavenger hunt station ${id} on floor ${floor}`);
  return { id, name, floor, text, x: station.x, z: station.z };
});

export interface HuntPlayer {
  id: string;
  name: string;
  solved: number;
  lastSolvedAt: number | null;
}

export interface HuntView {
  id: string;
  startsAt: number;
  endsAt: number;
  players: HuntPlayer[];
}

export interface HuntResult {
  id: string;
  name: string;
  place: number | null;
  solved: number;
  timeMs: number | null;
  left: boolean;
  coins: number;
}

export interface HuntResults {
  id: string;
  scored?: boolean;
  reason: "complete" | "time-limit" | "host-ended" | "abandoned";
  competitive: boolean;
  clueCount: number;
  standings: HuntResult[];
}

export interface HuntSummary {
  id: string;
  phase: "countdown" | "hunting";
  players: number;
  finished: number;
}

export type HuntAction =
  | { action: "collect"; huntId: string; clueId: string }
  | { action: "leave"; huntId: string };
