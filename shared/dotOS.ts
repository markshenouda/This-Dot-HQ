export const MAX_FILES = 64;
export const DOT_COMMAND_LIMIT = 320;
export const DOT_COMMANDS = [
  "connect", "grep", "head", "tail", "wc", "sort", "uniq", "less", "tree", "top", "htop", "df", "free",
  "systemctl", "journalctl", "echo", "hostname", "date", "incident", "role", "contain",
  "cloud", "queue", "scale", "trace", "probe", "releases", "deploy", "ledger", "journal", "monitor", "reconcile", "verify-live", "hint",
  "help", "status", "uptime", "whoami", "hardware", "diagnose", "network", "volumes", "partitions", "building",
  "ps", "memory", "services", "service", "jobs", "submit", "hold", "release", "cancel",
  "output", "logs", "config", "pwd", "cd", "ls", "cat", "mkdir", "write", "append",
  "cp", "rm", "backup", "restore", "find", "boot", "shutdown", "reboot", "clear",
] as const;

export interface BuildingStatus {
  mode: "normal" | "blackout";
  cachedAt: number | null;
  queued: number;
  published: number;
  pageReads: number;
  cacheHits: number;
  trips: number;
  grants: number;
  denials: number;
  announcements: number;
  announcementQueued: boolean;
}

export type DotPhase = "post" | "mount" | "starting" | "online" | "stopping" | "halted" | "power-off";
export type DotProgram = "report" | "verify" | "backup" | "index" | "update";
export type DotJobStatus = "scheduled" | "queued" | "running" | "held" | "done" | "cancelled";
export interface DotJobView {
  id: number;
  program: DotProgram;
  status: DotJobStatus;
  percent: number;
}
export interface DotLog { seq: number; at: number; text: string }

/** No file contents, identity keys, command lines or shell sessions in shared deltas. */
export interface DotOSView {
  release: string;
  phase: DotPhase;
  bootedAt: number;
  memoryMiB: number;
  processes: number;
  jobs: DotJobView[];
  spool: DotJobView[];
  events: DotLog[];
}

export interface DotCommand { line: string; cwd: string; tab?: number; node?: "api-01" }
export type Stream = "bookings" | "system" | "top";

export interface DotReply {
  tab?: number;
  stream?: Stream;
  match?: { value:string; insensitive:boolean };
  cwd: string;
  input: string;
  text: string;
  error?: boolean;
}
