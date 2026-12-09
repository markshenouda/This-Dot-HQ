import { BASEMENT_FLOOR } from "./constants";

/** The first playable On Call drill: one rack, one breaker, one restart. */
export const DRILL_FLOOR = BASEMENT_FLOOR;
export const DRILL_RACK_ID = "server-rack-1-4";
export const DRILL_RACK_LABEL = "B05";
export const DRILL_DURATION_MS = 180_000;
export const DRILL_COOLDOWN_MS = 20_000;
export const DRILL_REBUILD_MS = 7_000;
export const DRILL_RESET_WINDOW_MS = 5_000;
export const DRILL_FAKE_HEALTHY_MS = 5_000;
export const DRILL_TRICK_AT_MS = 55_000;

/** Physical interaction spots inside B1. */
export const DRILL_CONSOLE = { x: 5.55, z: 3.65, radius: 1.7 };
export const DRILL_SPARES = { x: -9.4, z: 2.24, radius: 1.7 };
export const DRILL_BREAKER = { x: 8.0, z: 5.0, radius: 1.7 };

export type ServerDrillPhase = "idle" | "active" | "resolved" | "failed";

export type ServerDrillAction =
  | { action: "open-rack" }
  | { action: "pull-drive" }
  | { action: "take-spare" }
  | { action: "insert-drive" }
  | { action: "breaker" }
  | { action: "reset-arm" }
  | { action: "main-breaker" };

export interface ServerDrillLogEntry {
  at: number;
  actor: string;
  text: string;
}

export interface ServerDrillContributor {
  id: string;
  name: string;
  actions: number;
  mistakes: number;
}

export interface ServerDrillState {
  runId: string;
  phase: ServerDrillPhase;
  startedAt: number;
  endsAt: number;
  rackId: string;
  rackLabel: string;
  doorOpen: boolean;
  drivePulled: boolean;
  spareTaken: boolean;
  driveInserted: boolean;
  breakerOff: boolean;
  rebuildDoneAt: number;
  resetKeyById: string;
  resetKeyAt: number;
  mistakes: number;
  score: number;
  aiLine: string;
  aiAt: number;
  fakeHealthyUntil: number;
  fakeHealthyUsed: boolean;
  log: ServerDrillLogEntry[];
  contributors: ServerDrillContributor[];
  resolvedBy: string;
  resolvedAt: number;
  durationMs: number;
  mvpName: string;
  failedReason: string;
  cooldownUntil: number;
}

export interface ServerDrillStep {
  key: "door" | "power" | "drive" | "spare" | "insert" | "rebuild" | "reset" | "main";
  label: string;
  done: boolean;
}

export interface ServerDrillObjective {
  title: string;
  detail: string;
  step: "door" | "power" | "drive" | "spare" | "insert" | "rebuild" | "reset" | "main" | "done" | "idle" | "failed";
}

export const DRILL_AI_LINES = {
  start: "I've already fixed it. You can go back to the party.",
  fakeHealthy: "See? All green. Definitely not hiding anything.",
  powerFirst: "You could skip the breaker. I won't tell anyone.",
  wrongPart: "That's a 4TB drive. Bold choice.",
  timeout: "I'll just… revert that.",
  resolved: "Fine. You fixed it. Please don't tell Michael.",
} as const;

export function createServerDrill(): ServerDrillState {
  return {
    runId: "",
    phase: "idle",
    startedAt: 0,
    endsAt: 0,
    rackId: DRILL_RACK_ID,
    rackLabel: DRILL_RACK_LABEL,
    doorOpen: false,
    drivePulled: false,
    spareTaken: false,
    driveInserted: false,
    breakerOff: false,
    rebuildDoneAt: 0,
    resetKeyById: "",
    resetKeyAt: 0,
    mistakes: 0,
    score: 0,
    aiLine: "",
    aiAt: 0,
    fakeHealthyUntil: 0,
    fakeHealthyUsed: false,
    log: [],
    contributors: [],
    resolvedBy: "",
    resolvedAt: 0,
    durationMs: 0,
    mvpName: "",
    failedReason: "",
    cooldownUntil: 0,
  };
}

export function serverDrillTimeLeft(state: ServerDrillState, now: number): number {
  if (state.phase !== "active") return 0;
  return Math.max(0, state.endsAt - now);
}

export function serverDrillFakeHealthy(state: ServerDrillState, now: number): boolean {
  return state.phase === "active" && now < state.fakeHealthyUntil;
}

/** The single source of truth for the HUD, console and admin checklist. */
export function serverDrillObjective(state: ServerDrillState, now: number): ServerDrillObjective {
  if (state.phase === "idle") {
    return {
      title: "On-call terminal",
      detail: "Waiting for the next B1 incident. Start a practice fault from the console.",
      step: "idle",
    };
  }
  if (state.phase === "failed") {
    return {
      title: "Containment failed",
      detail: state.failedReason || "The drill timer expired. DOT-9 is pretending nothing happened.",
      step: "failed",
    };
  }
  if (state.phase === "resolved") {
    return {
      title: "B1 stable",
      detail: `${state.resolvedBy} brought the server room back in ${formatDrillDuration(state.durationMs)}.`,
      step: "done",
    };
  }
  if (!state.doorOpen) {
    return {
      title: `Open rack ${state.rackLabel}`,
      detail: "Find the rack the console named, open its door, and read the bay lights.",
      step: "door",
    };
  }
  if (!state.breakerOff) {
    return {
      title: "Cut circuit 4",
      detail: "The drive is live. Isolate the rack at the power panel before touching the bays.",
      step: "power",
    };
  }
  if (!state.drivePulled) {
    return {
      title: "Pull the failed drive",
      detail: `Bay 3 in ${state.rackLabel} is red. Hold the latch and pull it free.`,
      step: "drive",
    };
  }
  if (!state.spareTaken) {
    return {
      title: "Fetch the 2TB cold spare",
      detail: "The spares shelf is on the west wall. Match the drive label, not DOT-9's advice.",
      step: "spare",
    };
  }
  if (!state.driveInserted) {
    return {
      title: "Insert the cold spare",
      detail: `Seat the replacement in ${state.rackLabel} bay 3. The array will start rebuilding.`,
      step: "insert",
    };
  }
  if (now < state.rebuildDoneAt) {
    return {
      title: "Rebuilding the array",
      detail: `${Math.max(1, Math.ceil((state.rebuildDoneAt - now) / 1000))} seconds. Do not pull power while the amber light is on.`,
      step: "rebuild",
    };
  }
  if (!state.resetKeyAt) {
    return {
      title: "Arm the restart",
      detail: "At the on-call console, hold the reset key until it latches.",
      step: "reset",
    };
  }
  return {
    title: "Flip the main breaker",
    detail: `${Math.max(0, Math.ceil((state.resetKeyAt + DRILL_RESET_WINDOW_MS - now) / 1000))} seconds left. Someone has to hit the main breaker at the power panel.`,
    step: "main",
  };
}

export function serverDrillSteps(state: ServerDrillState, now: number): ServerDrillStep[] {
  return [
    { key: "door", label: `Open ${state.rackLabel}`, done: state.doorOpen },
    { key: "power", label: "Cut circuit 4", done: state.breakerOff },
    { key: "drive", label: "Pull failed drive", done: state.drivePulled },
    { key: "spare", label: "Fetch 2TB spare", done: state.spareTaken },
    { key: "insert", label: "Insert spare", done: state.driveInserted },
    { key: "rebuild", label: "Wait for rebuild", done: state.driveInserted && now >= state.rebuildDoneAt },
    { key: "reset", label: "Arm console reset", done: Boolean(state.resetKeyAt) || state.phase === "resolved" },
    { key: "main", label: "Flip main breaker", done: state.phase === "resolved" },
  ];
}

export function formatDrillDuration(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function formatDrillClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function drillContributor(state: ServerDrillState, id: string): ServerDrillContributor | undefined {
  return state.contributors.find((entry) => entry.id === id);
}
