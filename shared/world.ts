import { PLAYER_RADIUS } from "./constants";

/**
 * Fixed-camera HD-2D office diorama.
 *
 * The painted plate is 1672 x 941. Walkable space is a union of screen-space
 * rectangles; characters move their feet over the carpet and are scaled by
 * depth. Both the server and client validate against exactly this geometry.
 */

export const SCENE_W = 1672;
export const SCENE_H = 941;
export const SCENE_ASSET = "office-gameplay";

export const CHARACTER_BODY_H = 248; // source pixels inside a processed sprite

export interface WalkZone {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Overlapping rectangles forming the open carpet, side wings and top aisle. */
export const WALK_ZONES: WalkZone[] = [
  { id: "main", x: 450, y: 335, w: 755, h: 360 }, // central bullpen
  { id: "top", x: 560, y: 345, w: 640, h: 62 }, // in front of the glass rooms
  { id: "left-wing", x: 400, y: 660, w: 95, h: 275 }, // left of reception
  { id: "right-connector", x: 1080, y: 660, w: 125, h: 275 }, // right of reception
  { id: "right-wing", x: 1150, y: 720, w: 280, h: 215 }, // copier / coffee corner
];

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Added furniture the painted plate does not include. */
export const OBSTACLES: Rect[] = [
  { x: 1183, y: 758, w: 114, h: 44 }, // coffee cart footprint
];

export interface StationDef {
  id: string;
  label: string;
  shortLabel: string;
  x: number;
  y: number;
  radius: number;
  network: boolean;
  icon: "copier" | "coffee" | "water" | "dundie" | "reception" | "talk";
}

export const STATIONS: StationDef[] = [
  {
    id: "copier",
    label: "Clear the copier jam",
    shortLabel: "Copier",
    x: 1382,
    y: 728,
    radius: 132,
    network: true,
    icon: "copier",
  },
  {
    id: "coffee",
    label: "Pour a coffee",
    shortLabel: "Coffee",
    x: 1240,
    y: 858,
    radius: 104,
    network: true,
    icon: "coffee",
  },
  {
    id: "water",
    label: "Gossip at the water cooler",
    shortLabel: "Water cooler",
    x: 862,
    y: 378,
    radius: 104,
    network: false,
    icon: "water",
  },
  {
    id: "reception",
    label: "Check the reception desk",
    shortLabel: "Reception",
    x: 740,
    y: 680,
    radius: 100,
    network: false,
    icon: "reception",
  },
  {
    id: "michael-office",
    label: "Peer into Michael's office",
    shortLabel: "Michael's office",
    x: 640,
    y: 392,
    radius: 100,
    network: false,
    icon: "talk",
  },
  {
    id: "conference",
    label: "Peek into the conference room",
    shortLabel: "Conference room",
    x: 985,
    y: 392,
    radius: 100,
    network: false,
    icon: "talk",
  },
];

export const SPAWNS = [
  { x: 700, y: 560 },
  { x: 780, y: 545 },
  { x: 860, y: 545 },
  { x: 620, y: 590 },
  { x: 940, y: 590 },
  { x: 760, y: 505 },
  { x: 840, y: 505 },
  { x: 1000, y: 560 },
  { x: 580, y: 560 },
  { x: 700, y: 640 },
  { x: 940, y: 640 },
  { x: 820, y: 600 },
];

export interface NpcDef {
  id: string;
  name: string;
  role: string;
  sprite: string;
  x: number;
  y: number;
  dir: "down" | "left" | "right" | "up";
  barks: string[];
}

export const NPCS: NpcDef[] = [
  {
    id: "michael",
    name: "Michael",
    role: "Regional Manager",
    sprite: "npc-michael",
    x: 566,
    y: 292,
    dir: "down",
    barks: [
      "I am not a hero. I am a leader. There is a difference.",
      "This office runs on one thing: me. And paper.",
      "Coffee first. Decisions second.",
      "I have a huge meeting. I don't know when, but it's huge.",
    ],
  },
  {
    id: "dwight",
    name: "Dwight",
    role: "Assistant to the Regional Manager",
    sprite: "npc-dwight",
    x: 492,
    y: 512,
    dir: "right",
    barks: [
      "Safety is not a hobby. It is a way of life.",
      "I own a beet farm. You would not understand.",
      "That copier is a liability waiting to happen.",
      "The parking lot has been audited. Twice.",
    ],
  },
  {
    id: "pam",
    name: "Pam",
    role: "Receptionist",
    sprite: "npc-pam",
    x: 790,
    y: 656,
    dir: "down",
    barks: [
      "Welcome! The coffee is... technically coffee.",
      "You're doing great. Probably.",
      "The printer jams if you look at it wrong.",
      "There's a spare key in the top drawer. Don't tell anyone.",
    ],
  },
  {
    id: "jim",
    name: "Jim",
    role: "Sales",
    sprite: "npc-jim",
    x: 1206,
    y: 566,
    dir: "left",
    barks: [
      "Look busy. He's coming.",
      "I've been here ten years. I know every squeaky chair.",
      "Need a stapler? Mine is... in the jelly.",
      "I'm not saying it's a prank. I'm just saying it's art.",
    ],
  },
];

export const TALK_RADIUS = 118;

export function bodyHeightForY(y: number): number {
  return 168 + 64 * clamp01(y / SCENE_H);
}

export function scaleForY(y: number): number {
  return bodyHeightForY(y) / CHARACTER_BODY_H;
}

export function speedForY(y: number): number {
  return 198 + 38 * clamp01(y / SCENE_H);
}

export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function rectContains(rect: Rect, x: number, y: number, inset = 0): boolean {
  return (
    x >= rect.x + inset &&
    x <= rect.x + rect.w - inset &&
    y >= rect.y + inset &&
    y <= rect.y + rect.h - inset
  );
}

export function isWalkable(x: number, y: number): boolean {
  let inside = false;
  for (const zone of WALK_ZONES) {
    if (rectContains(zone, x, y, 2)) {
      inside = true;
      break;
    }
  }
  if (!inside) return false;
  for (const obstacle of OBSTACLES) {
    if (rectContains(obstacle, x, y, -2)) return false;
  }
  return true;
}

/** Try a full move, then slide along each axis. */
export function slideMove(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): { x: number; y: number } {
  if (isWalkable(toX, toY)) return { x: toX, y: toY };
  if (isWalkable(toX, fromY)) return { x: toX, y: fromY };
  if (isWalkable(fromX, toY)) return { x: fromX, y: toY };
  return { x: fromX, y: fromY };
}

export function distance(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

export function stationById(id: string): StationDef | undefined {
  return STATIONS.find((station) => station.id === id);
}

export function nearestStation(
  x: number,
  y: number,
): { station: StationDef; distance: number } | null {
  let best: { station: StationDef; distance: number } | null = null;
  for (const station of STATIONS) {
    const d = distance(x, y, station.x, station.y);
    if (d <= station.radius && (!best || d < best.distance)) {
      best = { station, distance: d };
    }
  }
  return best;
}

export function nearestNpc(
  x: number,
  y: number,
): { npc: NpcDef; distance: number } | null {
  let best: { npc: NpcDef; distance: number } | null = null;
  for (const npc of NPCS) {
    const d = distance(x, y, npc.x, npc.y);
    if (d <= TALK_RADIUS && (!best || d < best.distance)) {
      best = { npc, distance: d };
    }
  }
  return best;
}

/** Feet must be inside the walkable union and inside the scene. */
export function isValidSpawn(x: number, y: number): boolean {
  return isWalkable(x, y);
}

export const WORLD_RADIUS = PLAYER_RADIUS;
