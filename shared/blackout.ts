import type { Scenario, Incident, IncidentReport } from "./defense";
export const BLACKOUT_MS = 20 * 60_000;
export const JOURNAL_RACK = "server-rack-1-4";
export interface BlackoutResult {
  name: string;
  time: number | null;
  place: number | null;
  progress: number;
  coins: number;
}
export interface Blackout {
  phase: "idle" | "briefing" | "running" | "results";
  runId: string;
  scored: boolean;
  startedAt: number;
  endsAt: number;
  results: BlackoutResult[];
  /** True only when the winner received a new personal unicorn. */
  unicornAwarded?: boolean;
  scenario?: Scenario;
  objectives?: { completed: number; total: number };
  report?: IncidentReport;
}
export interface BlackoutAdmin extends Blackout {
  operators: { name: string; ready: boolean; online: boolean; progress: number; time: number | null; participating?: boolean }[];
}
export type HostBlackout =
  | { action: "trigger-blackout"; scored: boolean; scenario?: Scenario | "random" }
  | { action: "start-blackout" | "extend-blackout" | "cancel-blackout" | "end-blackout"; runId: string };

export function blackoutActive(b: Blackout) {
  return b.phase === "briefing" || b.phase === "running";
}

export function elapsed(ms: number, precise = true) {
  const n = Math.max(0, Math.floor(ms));
  return (
    String(Math.floor(n / 60000)).padStart(2, "0") +
    ":" +
    String(Math.floor(n / 1000) % 60).padStart(2, "0") +
    (precise ? "." + String(n % 1000).padStart(3, "0") : "")
  );
}

export interface Cabinet {
  door: boolean;
  isolated: boolean;
  powerOff: boolean;
  spare: boolean;
  drive: "fault" | "empty" | "ready";
  trip: boolean;
}
export const CONTROLS = {
  B06: ["feed", "reset"],
  P04: ["power"],
  B05: ["door", "drive"],
  A05: ["spare"],
  A07: ["tape"],
  A03: ["channelA"],
  A04: ["channelB"],
  C01: ["fan"],
  C02: ["fan"],
  A06: ["links"],
} as const;
export type DeviceLabel = keyof typeof CONTROLS;
export type Control = (typeof CONTROLS)[DeviceLabel][number];
export type BlackoutInput =
  | { action: "login"; user: string; password: string }
  | { action: "hardware"; device: DeviceLabel; control: Control }
  | { action: "execute"; command: string };
export interface Receipt {
  id: string;
  request: string;
  client: "web" | "mobile";
  units: number;
}
export const RELEASES = [
  { tag: "4.6", api: "web v2 · mobile v1", schema: "R2", notes: "Legacy ledger format" },
  { tag: "4.7", api: "web v2 · mobile v1", schema: "R3", notes: "Stable · accepts request keys" },
  { tag: "4.8", api: "web v2 · mobile v2", schema: "R3", notes: "Vendor build · v1 receipt field removed" },
  { tag: "4.9", api: "web v2 · mobile v1 + v2", schema: "R3", notes: "Candidate · restores v1 acknowledgements" },
] as const;
export interface Cluster {
  incident?: Incident;
  cabinet: Cabinet;
  release: string;
  source: "edge" | "origin";
  queue: number;
  paused: boolean;
  replicas: number;
  accepted: number;
  receipts: Receipt[];
  bookings?: Receipt[];
  logs: string[];
  incidentAt?: number;
  samples: { cpu: number; queue: number; at: number }[];
  last: number;
  sequence: number;
  latency: number;
}
/** Booking log and console clocks share the same simulated 09:05 start. */
export function clusterClock(c: Cluster, sample = c.last) {
  const at = c.incidentAt === undefined ? sample : (9 * 60 + 5) * 60_000 + sample - c.incidentAt;
  return new Date(at).toISOString().slice(11, 19);
}

export interface OperatorView {
  authenticated: boolean;
  time: number | null;
  cabinet: Cabinet | null;
  strip?: string;
  cluster: Cluster | null;
  reply: string;
  hints: string[];
}

export const MANUAL = [
  [
    "Field guide",
    "Inspect the booking API used by HQ on web and mobile. Follow request IDs from the client response to the ledger. Restore service without losing any acknowledged bookings. Run verify-live to test a new booking.",
  ],
  [
    "Team defense",
    "Ask TannerCyber what to check next. Type systemctl status zeus in Terminal and report the result in chat. Use incident to review the case, role NAME to choose a role and contain ID to stop an unapproved change. Share notes under /work. Verify live completes the team round.",
  ],
  [
    "Unix shell",
    "Run help, ps, logs, services, volumes, ls /sys or cat /sys/guide. Filter output with | grep TEXT, | head N, | tail N or | wc -l. WORK is shared during free play. Existing files and jobs keep their original owners.",
  ],
  [
    "Cloud",
    "cloud shows worker demand. scale 1..4 changes replicas. queue pause stops intake. queue replay coalesces retries against the journal and preserves unique requests. queue resume restarts traffic. service spooler start starts the OS worker.",
  ],
  [
    "Builds",
    "releases lists build compatibility. deploy TAG selects a release. Both current web v2 and installed mobile v1 clients must write to ledger R3. A successful deployment alone does not prove compatibility.",
  ],
  [
    "Observability",
    "trace [request] inspects application events. monitor edge reads a cached health sample. monitor origin uses live probes. probe web and probe mobile send a synthetic request and show the response contract.",
  ],
  [
    "Storage",
    "ledger [text] lists bookings. Compare IDs with the committed receipt list under the B05 door. reconcile ID retains the specified original and removes retries for that request. journal restore reconstructs missing committed rows from A05.",
  ],
  [
    "Maintenance",
    "Walk up to a cabinet and choose Inspect. The B06 feed protects the worker. For a journal swap, isolate the feed, switch off P04, open B05 and exchange the failed cartridge for a spare from A05. Restore power before resetting a tripped worker. Swapping a live module is inhibited.",
  ],
  [
    "Validation",
    "verify-live runs a fresh end-to-end check. Recovery requires live monitoring, valid receipts, healthy storage and normally flowing queues. Rebooting keeps releases, disk state and accepted bookings.",
  ],
] as const;
