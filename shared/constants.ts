/**
 * Shared game constants. Used by the event server and the Three.js client
 * so movement and map bounds stay in lockstep.
 *
 * World units are meters in the 3D build.
 */

export const PLAYER_SPEED = 3.4; // m / second
export const PLAYER_RADIUS = 0.32;
export const MAX_NET_SPEED = 5.4; // server validation ceiling

/**
 * How often a walking client sends its position. Every packet is handled by
 * one Durable Object, so a fuller office trades a little update rate for
 * headroom. Remote avatars are interpolated, so 10 Hz still looks smooth.
 *
 *   8 players × 20 Hz   = 160 packets/s
 *  20 players × 10 Hz   = 200 packets/s
 *  48 players × 10 Hz   = 480 packets/s
 * 100 players × 7.5 Hz  = 750 packets/s
 */
export function moveSendIntervalMs(players: number): number {
  if (players <= 8) return 50; // 20 Hz
  if (players <= 48) return 100; // 10 Hz
  return 133; // ~7.5 Hz
}

export const BASEMENT_FLOOR = 0;
export const DISCO_FLOOR = 9;
/** The disco is intentionally absent from the public office directory. */
export const PUBLIC_OFFICE_FLOOR_IDS = [1, 2, 3, BASEMENT_FLOOR] as const;
export const OFFICE_FLOOR_IDS = [...PUBLIC_OFFICE_FLOOR_IDS, DISCO_FLOOR] as const;
export type FloorId = (typeof OFFICE_FLOOR_IDS)[number];
export const GROUND_FLOOR: FloorId = 1;

export function isFloorId(value: unknown): value is FloorId {
  return OFFICE_FLOOR_IDS.some((floor) => floor === value);
}

export function floorCode(floor: FloorId): string {
  return floor === BASEMENT_FLOOR ? "B1" : String(floor);
}

export function floorLabel(floor: FloorId): string {
  return floor === BASEMENT_FLOOR ? floorCode(floor) : `Floor ${floor}`;
}

export const WATER_COOLDOWN_MS = 8_000;
export const WATER_DRINK_MS = 1_650;

export const PRESETS = [
  {
    id: "manager",
    name: "The Boss",
    tagline: "Always ready to run the team demo.",
    color: "#5b6b82",
    skin: "light",
  },
  {
    id: "assistant",
    name: "Assistant",
    tagline: "Keeps the team moving.",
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
    name: "Engineer",
    tagline: "Reviews the code and the pizza menu.",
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
