import type { FloorId } from "./constants";
import type { OffsiteView } from "./offsite";

export const EVENT_NAME = "This Dot HQ";
export const RECONNECT_MS = 20_000;
export const ACTIVE_MS = 60_000;
export const HEARTBEAT_TIMEOUT_MS = 45_000;

export interface AdminPlayer {
  id: string;
  name: string;
  floor: FloorId;
  activity: string;
  status: "active" | "idle" | "reconnecting";
  joinedAt: number;
  lastActiveAt: number;
}

export interface EventStats {
  name: string;
  capacity: number;
  online: number;
  active: number;
  reconnecting: number;
  peak: number;
  players: AdminPlayer[];
  game: OffsiteView;
  updatedAt: number;
}
