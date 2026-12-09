import { createIncidentState, type IncidentState } from "./incident";

export const SERVER_RACKS = [-6.52, -3.02].flatMap((z, row) =>
  [-8.58, -6.76, -4.94, -3.12, -1.3, 0.52, 2.34].map((x, slot) => ({
    id: `server-rack-${row}-${slot}`, label: `${row === 0 ? "A" : "B"}${String(slot + 1).padStart(2, "0")}`,
    x, z, approachZ: z + 1.08,
  })),
);
export const QA_DEFECTS = ["Status light", "USB module", "Antenna", "Battery clip", "Status light"];
export const QA_LIMIT_MS = 50_000;
export const MAINTENANCE_STEP_MS = 850;
export const PATCH_ORDERS = [[2, 0, 3, 1], [3, 1, 0, 2], [1, 3, 2, 0]];
export const RACK_FAULTS = ["Uplink disconnected", "Crossed patch cable", "Loose network connection"];
export type MaintenanceGame = "find-bug" | "patch-panel";
export interface QaResult { runId: string; correct: number; total: number; author: string; completedAt: number; timedOut: boolean; }
export interface RepairResult { runId: string; rackId: string; mistakes: number; author: string; completedAt: number; }
export interface PlayerMaintenance {
  targetRackId: string;
  inspectedRackId: string;
  qaResult: QaResult | null;
  repairResult: RepairResult | null;
}
export interface RackState { id: string; status: "fault" | "online"; fault: string; repairedBy: string; repairedAt: number; }
export interface MaintenanceState {
  qa: { ownerId: string; runId: string; startedAt: number; deadline: number; batch: number; faults: number[]; choices: number[]; nextAt: number; lastResult: QaResult | null };
  /** Legacy cable-repair state retained for saved events; new repairs use incidents. */
  patch: { ownerId: string; runId: string; rackId: string; startedAt: number; expiresAt: number; stage: number; connected: number[]; mistakes: number; nextAt: number };
  racks: RackState[];
  incident: IncidentState;
}
export type MaintenancePayload =
  | { action: "start-qa" | "start-repair" | "new-repair-round" | "cancel-job" }
  | { action: "select-rack" | "inspect-rack"; rackId: string }
  | { action: "flag-unit"; runId: string; batch: number; unit: number }
  | { action: "connect-port"; runId: string; stage: number; source: number; destination: number }
  | { action: "cancel"; game: MaintenanceGame }
  | { action: "incident-command"; command: string }
  | { action: "new-incident" };
export function createPlayerMaintenance(): PlayerMaintenance {
  return { targetRackId: "", inspectedRackId: "", qaResult: null, repairResult: null };
}
export function createMaintenance(): MaintenanceState {
  return {
    qa: { ownerId: "", runId: "", startedAt: 0, deadline: 0, batch: 0, faults: [], choices: [], nextAt: 0, lastResult: null },
    patch: { ownerId: "", runId: "", rackId: "", startedAt: 0, expiresAt: 0, stage: 0, connected: [], mistakes: 0, nextAt: 0 },
    racks: SERVER_RACKS.map((rack) => ({ id: rack.id, status: "online", fault: "", repairedBy: "", repairedAt: 0 })),
    incident: createIncidentState(),
  };
}
export function rackById(id: string) { return SERVER_RACKS.find((rack) => rack.id === id); }
export function isMaintenanceGame(id: string | null): id is MaintenanceGame { return id === "find-bug" || id === "patch-panel"; }
