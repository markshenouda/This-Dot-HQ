import { createIncidentState, type IncidentState } from "./incident";
import { SERVER_RACKS } from "./serverLayout";
export { SERVER_RACKS };

export const MAINTENANCE_STEP_MS = 850;
export const PATCH_ORDERS = [[2, 0, 3, 1], [3, 1, 0, 2], [1, 3, 2, 0]];
export const RACK_FAULTS = ["Uplink disconnected", "Crossed patch cable", "Loose network connection"];
export type MaintenanceGame = "patch-panel";
export interface RepairResult { runId: string; rackId: string; mistakes: number; author: string; completedAt: number; }
export interface PlayerMaintenance {
  targetRackId: string;
  inspectedRackId: string;
  repairResult: RepairResult | null;
}
export interface RackState { id: string; status: "fault" | "online"; fault: string; repairedBy: string; repairedAt: number; }
export interface MaintenanceState {
  /** Legacy cable-repair state retained for saved events; B1 uses its own equipment state. */
  patch: { ownerId: string; runId: string; rackId: string; startedAt: number; expiresAt: number; stage: number; connected: number[]; mistakes: number; nextAt: number };
  racks: RackState[];
  /** Retain previous practice records when loading an older event. */
  incident: IncidentState;
}
export type MaintenancePayload =
  | { action: "start-repair" | "new-repair-round" | "cancel-job" }
  | { action: "select-rack" | "inspect-rack"; rackId: string }
  | { action: "connect-port"; runId: string; stage: number; source: number; destination: number }
  | { action: "cancel"; game: MaintenanceGame };
export function createPlayerMaintenance(): PlayerMaintenance {
  return { targetRackId: "", inspectedRackId: "", repairResult: null };
}
export function createMaintenance(): MaintenanceState {
  return {
    patch: { ownerId: "", runId: "", rackId: "", startedAt: 0, expiresAt: 0, stage: 0, connected: [], mistakes: 0, nextAt: 0 },
    racks: SERVER_RACKS.map((rack) => ({ id: rack.id, status: "online", fault: "", repairedBy: "", repairedAt: 0 })),
    incident: createIncidentState(),
  };
}
export function rackById(id: string) { return SERVER_RACKS.find((rack) => rack.id === id); }
export function isMaintenanceGame(id: string | null): id is MaintenanceGame { return id === "patch-panel"; }
