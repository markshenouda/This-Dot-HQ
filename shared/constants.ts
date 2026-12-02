/**
 * Shared game constants. Used by the Colyseus server and the Three.js client
 * so movement, map bounds and the workday stay in lockstep.
 *
 * World units are meters in the 3D build.
 */

export const MAX_PLAYERS = 12;
export const PLAYER_SPEED = 3.4; // m / second
export const PLAYER_RADIUS = 0.32;
export const MAX_NET_SPEED = 5.4; // server validation ceiling
export const TICK_HZ = 20;
export const STATE_PATCH_HZ = 15;

export const OFFICE_FLOOR_IDS = [1, 2, 3] as const;
export type FloorId = (typeof OFFICE_FLOOR_IDS)[number];
export const GROUND_FLOOR: FloorId = 1;

export function isFloorId(value: unknown): value is FloorId {
  return value === 1 || value === 2 || value === 3;
}

export const DAY_START_MINUTES = 9 * 60;
export const DAY_END_MINUTES = 17 * 60;
export const DAY_LENGTH_MS = 8 * 60 * 1000; // an 8-minute workday
export const PAYDAY_PAUSE_MS = 19_000;

export const START_ENERGY = 100;
export const MAX_ENERGY = 100;
export const TASK_ENERGY_COST = 14;
export const COFFEE_ENERGY = 32;
export const COFFEE_COOLDOWN_MS = 10_000;
export const TASK_DURATION_MS = 6_500;
export const TASK_COOLDOWN_MS = 14_000;
export const TASK_REWARD = 120;
export const DAILY_QUOTA = 6;

export const CHAT_MAX_LENGTH = 160;
export const CHAT_COOLDOWN_MS = 900;

export const PRESETS = [
  {
    id: "manager",
    name: "The Boss",
    tagline: "Leads by instinct. Mostly bad instinct.",
    color: "#5b6b82",
    skin: "light",
  },
  {
    id: "assistant",
    name: "Assistant",
    tagline: "Beets. Bears. Boundaries.",
    color: "#b08a3e",
    skin: "light",
  },
  {
    id: "receptionist",
    name: "Reception",
    tagline: "Knows where everything is. And everyone.",
    color: "#9b6b74",
    skin: "light",
  },
  {
    id: "sales",
    name: "Sales",
    tagline: "Technically working. Emotionally elsewhere.",
    color: "#4b7088",
    skin: "light",
  },
  {
    id: "custom",
    name: "Custom Avatar",
    tagline: "Modeled from your reference photo.",
    color: "#7394b2",
    skin: "medium",
  },
] as const;

export type PresetId = (typeof PRESETS)[number]["id"];

export const EMOTES = [
  "wave",
  "laugh",
  "shrug",
  "thumbsup",
  "coffee",
  "dance",
  "heart",
  "cry",
] as const;
export type EmoteId = (typeof EMOTES)[number];

export const EMOTE_MS = 2600;

export const DIRECTIONS = ["down", "left", "right", "up"] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const PRESET_IDS = PRESETS.map((p) => p.id);

export function isPreset(value: unknown): value is PresetId {
  return typeof value === "string" && (PRESET_IDS as readonly string[]).includes(value);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function formatClock(minutes: number): string {
  const total = Math.round(minutes);
  const h24 = Math.floor(total / 60) % 24;
  const m = ((total % 60) + 60) % 60;
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  const suffix = h24 >= 12 ? "PM" : "AM";
  return `${h}:${m.toString().padStart(2, "0")} ${suffix}`;
}

export function money(value: number): string {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}
