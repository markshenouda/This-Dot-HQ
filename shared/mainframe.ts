import { BASEMENT_FLOOR, type FloorId } from "./constants";

/** Ratings for the fictional B1 machine. IO and tape rates are in MiB/s. */
export const MAINFRAME = {
  cores: 8,
  bankMiB: 16 * 1024,
  diskMiB: 8 * 1024 * 1024,
  systemMiB: 2 * 1024 * 1024,
  journalMiB: 8192,
  channelMiBps: 160,
  networkMbps: 1000,
  tapeMiBps: 96,
  cartridgeMiB: 1024 * 1024,
  supplyW: 2400,
  batteryWh: 240,
} as const;

export const REDACTED = "[REDACTED]";
export type MainframePort = "B1" | "F1" | "F2" | "F3" | typeof REDACTED;

/** Only public ports may be named. Unknown destinations are private by default. */
export function mainframePort(floor: FloorId): MainframePort {
  switch (floor) {
    case BASEMENT_FLOOR: return "B1";
    case 1: return "F1";
    case 2: return "F2";
    case 3: return "F3";
    default: return REDACTED;
  }
}

/** Free text in the existing shell can include player commands and host messages. */
export function redactConsoleText(text: string): string {
  return text
    .replace(/\b(?:(?:floor|level|fl|f|l)[ _:#-]*(?:0?9|nine)|(?:0?9(?:th)?|ninth|nine)[ _-]*(?:floor|level|f)|(?:hump[ _-]+day[ _-]+)?disco)\b/gi, REDACTED)
    .replace(/^(elevator|dispatch|access|route|lift)\s+(?:(?:to|from)\s+)?#?(?:0?9|nine)$/gim, "$1 " + REDACTED);
}

export interface MainframeLoad {
  ports: Record<MainframePort, number>;
  sessions: number;
  desktops: number;
}

/** Aggregate operator telemetry only. No floor IDs, player identities or application data. */
export interface MainframeView extends MainframeLoad {
  startedAt: number;
  sampledAt: number;
  power: "mains" | "battery" | "offline";
  watts: number;
  batteryPercent: number;
  batterySeconds: number;
  temperatureC: number;
  fanPercent: number;
  throttled: boolean;
  cpuPercent: number;
  memoryMiB: number;
  usedMiB: number;
  diskUsedMiB: number;
  channels: number;
  ioMiBps: number;
  networkMbps: number;
  tapeMounted: boolean;
  tapeMiBps: number;
  tapeUsedMiB: number;
  pending: number;
  completed: number;
}
