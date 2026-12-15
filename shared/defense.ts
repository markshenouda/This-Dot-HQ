export const cases = {
  release: {
    title: "The Poisoned Release",
    level: "Easy",
    risk: "Unsigned build",
    control: "Freeze publisher",
    subject: "publisher",
    symptom: "Reception received two confirmations for one booking.",
  },
  ghost: {
    title: "Ghost Accounts",
    level: "Medium",
    risk: "Unassigned session",
    control: "Suspend session",
    subject: "session",
    symptom: "Bookings are changing after their owners signed out.",
  },
  silent: {
    title: "Silent Outage",
    level: "Medium",
    risk: "Stale health feed",
    control: "Quarantine feed",
    subject: "feed",
    symptom: "The status board is green. Meeting rooms have stopped updating.",
  },
  locked: {
    title: "Locked Office",
    level: "Hard",
    risk: "Unapproved archive lock",
    control: "Release lock",
    subject: "lock",
    symptom: "Storage is locked. Reception cannot read yesterday’s reservations.",
  },
  insider: {
    title: "The Insider",
    level: "Hard",
    risk: "Unapproved change",
    control: "Revoke change",
    subject: "change",
    symptom: "A configuration change bypassed the office approval queue.",
  },
  total: {
    title: "Total Blackout",
    level: "Expert",
    risk: "Untrusted rollout",
    control: "Halt rollout",
    subject: "rollout",
    symptom: "The booking service and its journal failed together. B1 needs help.",
  },
} as const;
export type Scenario = keyof typeof cases;
export const roles = ["Responder", "Commander", "Analyst", "DevOps", "Database", "Hardware"] as const;
export interface IncidentEvent {
  at: number;
  by: string;
  text: string;
}
export interface Incident {
  scenario: Scenario;
  subjects: string[];
  suspect: string;
  audit: string[];
  containedAt?: number;
  stage: number;
  surgeAt: number;
  offlineSeconds: number;
  mistakes: number;
  lastSample: number;
  actions: IncidentEvent[];
  team: { name: string; role: string }[];
}
export interface IncidentReport {
  verified: boolean;
  total: number;
  metrics: { name: string; points: number; max: number }[];
  actions: IncidentEvent[];
  summary: string;
}
export function incidentTime(seconds: number) {
  return new Date((9 * 3600 + 300 + seconds) * 1000).toISOString().slice(11, 19);
}
