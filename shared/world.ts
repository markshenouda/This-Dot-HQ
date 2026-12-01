import { PLAYER_RADIUS } from "./constants";

/**
 * The 3D Dunder Mifflin floor plan, in meters.
 *
 * x runs west -> east. z runs north -> south. The camera lives south of the
 * office, so the south side is open like a dollhouse cutaway. The network
 * protocol names the depth axis "y"; the Three.js renderer maps y -> z.
 *
 * This file is the single source of truth for the office shell, furniture,
 * collision, stations, spawns and cast. The server validates against the same
 * solids the client renders.
 */

export interface Rect {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface FloorDef {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  material: "carpet" | "wood" | "lino";
}

export interface WallRun {
  id: string;
  /** "x" means the wall runs east-west at a constant z. */
  axis: "x" | "z";
  /** Constant z (axis x) or constant x (axis z). */
  at: number;
  from: number;
  to: number;
  height: number;
  thickness: number;
  style: "wall" | "glass" | "half";
  doors?: Array<[number, number]>;
  windows?: Array<[number, number]>;
}

export type PropKind =
  | "desk"
  | "reception"
  | "chair"
  | "partition"
  | "copier"
  | "printer"
  | "coffee-cart"
  | "water-cooler"
  | "fridge"
  | "break-counter"
  | "break-table"
  | "conference-table"
  | "sofa"
  | "coffee-table"
  | "bookshelf"
  | "filing"
  | "plant"
  | "plant-small"
  | "whiteboard"
  | "poster"
  | "clock"
  | "sign"
  | "trash"
  | "side-table"
  | "paper-box"
  | "vending"
  | "tv"
  | "dundie"
  | "mug"
  | "rug"
  | "lamp";

export interface PropDef {
  id: string;
  kind: PropKind;
  x: number;
  z: number;
  /** Vertical offset for wall-mounted decor / objects on desks. */
  y?: number;
  /** Y rotation in radians. */
  rotation?: number;
  /** Visual hints; the builder has per-kind defaults. */
  w?: number;
  d?: number;
  h?: number;
  variant?: string;
  solid?: { w: number; d: number; dx?: number; dz?: number } | false;
}

export interface StationDef {
  id: string;
  label: string;
  shortLabel: string;
  x: number;
  z: number;
  radius: number;
  network: boolean;
  icon: "copier" | "coffee" | "water" | "dundie" | "reception" | "talk";
}

export interface NpcDef {
  id: string;
  name: string;
  role: string;
  x: number;
  z: number;
  dir: "down" | "left" | "right" | "up";
  variant: string;
  barks: string[];
}

/** Interior bounds: the outer walls sit just outside these. */
export const OFFICE = {
  minX: -10.85,
  maxX: 10.85,
  minZ: -8.85,
  maxZ: 7.85,
};

export const FLOORS: FloorDef[] = [
  { id: "main", x: -11.1, z: -9.1, w: 22.2, d: 17.6, material: "carpet" },
  { id: "michael", x: -10.7, z: -8.7, w: 5.5, d: 5.8, material: "wood" },
  { id: "conference", x: -3.7, z: -8.7, w: 7.4, d: 5.8, material: "carpet" },
  { id: "break", x: 6.2, z: -8.7, w: 4.6, d: 4.9, material: "lino" },
];

export const WALLS: WallRun[] = [
  {
    id: "outer-north",
    axis: "x",
    at: -9,
    from: -11,
    to: 11,
    height: 2.8,
    thickness: 0.2,
    style: "wall",
    windows: [
      [-9.9, -6.1],
      [-2.9, 2.7],
      [6.9, 10.1],
    ],
  },
  { id: "outer-west", axis: "z", at: -11, from: -9, to: 7.9, height: 2.8, thickness: 0.2, style: "wall" },
  { id: "outer-east", axis: "z", at: 11, from: -9, to: 7.9, height: 2.8, thickness: 0.2, style: "wall" },
  {
    id: "michael-south",
    axis: "x",
    at: -2.9,
    from: -10.8,
    to: -5.2,
    height: 2.45,
    thickness: 0.12,
    style: "glass",
    doors: [[-6.8, -5.6]],
  },
  { id: "michael-east", axis: "z", at: -5.2, from: -8.8, to: -2.9, height: 2.45, thickness: 0.12, style: "glass" },
  {
    id: "conference-south",
    axis: "x",
    at: -2.9,
    from: -3.8,
    to: 3.8,
    height: 2.45,
    thickness: 0.12,
    style: "glass",
    doors: [[1.2, 2.4]],
  },
  { id: "conference-west", axis: "z", at: -3.8, from: -8.8, to: -2.9, height: 2.45, thickness: 0.12, style: "glass" },
  { id: "conference-east", axis: "z", at: 3.8, from: -8.8, to: -2.9, height: 2.45, thickness: 0.12, style: "glass" },
  {
    id: "break-south",
    axis: "x",
    at: -3.8,
    from: 6.2,
    to: 10.8,
    height: 2.45,
    thickness: 0.12,
    style: "glass",
    doors: [[7.2, 8.4]],
  },
  { id: "break-west", axis: "z", at: 6.2, from: -8.8, to: -3.8, height: 2.55, thickness: 0.18, style: "wall" },
  { id: "reception-back", axis: "x", at: 4.9, from: -0.9, to: 3.9, height: 2.55, thickness: 0.18, style: "wall" },
];

const DESK_XS = [-7.8, -3.8, 0.2];
const TOP_Z = 0.4;
const BOTTOM_Z = 3.4;

export const PROPS: PropDef[] = [
  // ---- reception -------------------------------------------------------
  { id: "reception-rug", kind: "rug", x: 1.5, z: 6.95, y: 0.012, w: 5.8, d: 2.3, variant: "reception", solid: false },
  { id: "entry-mat", kind: "rug", x: 1.4, z: 7.65, y: 0.012, w: 3.2, d: 0.55, variant: "mat", solid: false },
  { id: "reception-desk", kind: "reception", x: 1.5, z: 6.2, w: 4.4, d: 1.0, solid: { w: 4.4, d: 1.0 } },
  { id: "reception-sign", kind: "sign", x: 1.5, z: 5.015, y: 2.0, w: 3.6, h: 0.9, solid: false },
  { id: "reception-clock", kind: "clock", x: -0.72, z: 5.015, y: 2.28, w: 0.4, h: 0.4, solid: false },
  { id: "waiting-chair-1", kind: "chair", x: -4.2, z: 6.4, rotation: Math.PI / 2, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "waiting-chair-2", kind: "chair", x: -4.2, z: 7.3, rotation: Math.PI / 2, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "reception-side-table", kind: "side-table", x: -5.5, z: 6.85, w: 1.0, d: 0.6, solid: { w: 1.0, d: 0.6 } },
  { id: "reception-plant-l", kind: "plant", x: -6.2, z: 7.35, solid: { w: 0.46, d: 0.46 } },
  { id: "reception-plant-r", kind: "plant", x: 10.3, z: 6.9, solid: { w: 0.46, d: 0.46 } },

  // ---- bullpen --------------------------------------------------------
  ...DESK_XS.flatMap((x, i) => [
    { id: `desk-top-${i}`, kind: "desk" as const, x, z: TOP_Z, w: 2.0, d: 1.0, variant: i === 1 ? "dwight" : "a", solid: { w: 2.0, d: 1.0 } },
    { id: `desk-btm-${i}`, kind: "desk" as const, x, z: BOTTOM_Z, w: 2.0, d: 1.0, variant: i === 2 ? "jim" : "b", solid: { w: 2.0, d: 1.0 } },
    { id: `partition-top-${i}`, kind: "partition" as const, x, z: TOP_Z - 1.25, w: 2.1, d: 0.08, h: 1.35, solid: { w: 2.1, d: 0.08 } },
    { id: `partition-btm-${i}`, kind: "partition" as const, x, z: BOTTOM_Z - 1.25, w: 2.1, d: 0.08, h: 1.35, solid: { w: 2.1, d: 0.08 } },
  ]),
  { id: "chair-top-1", kind: "chair", x: -3.8, z: TOP_Z - 0.9, variant: "gray", solid: { w: 0.58, d: 0.58 } },
  { id: "chair-btm-0", kind: "chair", x: -7.8, z: BOTTOM_Z - 0.9, variant: "gray", solid: { w: 0.58, d: 0.58 } },
  { id: "chair-btm-1", kind: "chair", x: -3.8, z: BOTTOM_Z - 0.9, variant: "gray", solid: { w: 0.58, d: 0.58 } },
  { id: "chair-bottom-2", kind: "chair", x: 0.2, z: TOP_Z - 0.9, variant: "gray", solid: { w: 0.58, d: 0.58 } },

  { id: "filing-a", kind: "filing", x: -10.35, z: 1.05, solid: { w: 0.55, d: 0.5 } },
  { id: "filing-b", kind: "filing", x: -10.35, z: 2.05, solid: { w: 0.55, d: 0.5 } },
  { id: "bookshelf-main", kind: "bookshelf", x: -10.35, z: 0.0, solid: { w: 0.5, d: 1.3 } },
  { id: "whiteboard-west", kind: "whiteboard", x: -10.885, z: -0.6, y: 1.65, rotation: Math.PI / 2, w: 2.2, h: 1.05, solid: false },
  { id: "poster-bullpen", kind: "poster", x: -10.885, z: 3.45, y: 1.72, rotation: Math.PI / 2, w: 1.25, h: 0.8, solid: false },
  { id: "clock-north", kind: "clock", x: -4.6, z: -8.885, y: 2.25, w: 0.46, h: 0.46, solid: false },
  { id: "bullpen-plant", kind: "plant", x: -10.2, z: 4.35, solid: { w: 0.46, d: 0.46 } },
  { id: "bullpen-trash", kind: "trash", x: -1.25, z: 1.25, solid: { w: 0.4, d: 0.4 } },

  // ---- water / coffee / copier ---------------------------------------
  { id: "water-cooler", kind: "water-cooler", x: 4.6, z: -2.55, solid: { w: 0.5, d: 0.5 } },
  { id: "coffee-cart", kind: "coffee-cart", x: 7.3, z: 4.2, w: 1.05, d: 0.62, solid: { w: 1.05, d: 0.62 } },
  { id: "copier", kind: "copier", x: 10.05, z: 0.0, solid: { w: 1.0, d: 0.8 } },
  { id: "printer", kind: "printer", x: 10.0, z: -1.1, solid: { w: 0.7, d: 0.6 } },
  { id: "paper-boxes", kind: "paper-box", x: 9.3, z: -1.9, solid: { w: 0.55, d: 0.45 } },
  { id: "copier-plant", kind: "plant", x: 10.3, z: -2.75, solid: { w: 0.46, d: 0.46 } },

  // ---- Michael's office ----------------------------------------------
  { id: "michael-rug", kind: "rug", x: -7.8, z: -6.2, y: 0.013, w: 4.4, d: 3.4, variant: "office", solid: false },
  { id: "michael-desk", kind: "desk", x: -7.8, z: -6.4, w: 2.4, d: 1.0, variant: "boss", solid: { w: 2.4, d: 1.0 } },
  { id: "michael-sofa", kind: "sofa", x: -8.0, z: -8.2, w: 2.2, d: 0.9, solid: { w: 2.2, d: 0.9 } },
  { id: "michael-coffee-table", kind: "coffee-table", x: -8.0, z: -7.25, w: 1.2, d: 0.55, solid: { w: 1.2, d: 0.55 } },
  { id: "michael-bookshelf", kind: "bookshelf", x: -10.35, z: -7.0, solid: { w: 0.5, d: 1.2 } },
  { id: "michael-filing", kind: "filing", x: -10.35, z: -4.5, solid: { w: 0.55, d: 0.5 } },
  { id: "michael-plant", kind: "plant", x: -5.7, z: -8.15, solid: { w: 0.46, d: 0.46 } },
  { id: "michael-lamp", kind: "lamp", x: -10.35, z: -3.35, solid: { w: 0.3, d: 0.3 } },
  { id: "michael-dundie", kind: "dundie", x: -8.15, z: -6.05, y: 0.78, solid: false },
  { id: "michael-mug", kind: "mug", x: -7.2, z: -6.1, y: 0.78, variant: "boss", solid: false },
  { id: "michael-poster", kind: "poster", x: -10.885, z: -5.4, y: 1.78, rotation: Math.PI / 2, w: 1.2, h: 0.82, solid: false },

  // ---- conference -----------------------------------------------------
  { id: "conference-rug", kind: "rug", x: 0, z: -5.6, y: 0.013, w: 4.4, d: 2.2, variant: "conference", solid: false },
  { id: "conference-table", kind: "conference-table", x: 0, z: -5.6, w: 3.8, d: 1.4, solid: { w: 3.8, d: 1.4 } },
  { id: "conf-chair-1", kind: "chair", x: -1.25, z: -4.75, rotation: Math.PI, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "conf-chair-2", kind: "chair", x: 0, z: -4.75, rotation: Math.PI, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "conf-chair-3", kind: "chair", x: 1.25, z: -4.75, rotation: Math.PI, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "conf-chair-4", kind: "chair", x: -1.25, z: -6.45, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "conf-chair-5", kind: "chair", x: 0, z: -6.45, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "conf-chair-6", kind: "chair", x: 1.25, z: -6.45, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "conf-tv", kind: "tv", x: 3.0, z: -7.85, w: 1.15, d: 0.4, rotation: Math.PI, solid: { w: 1.15, d: 0.4 } },
  { id: "conf-plant", kind: "plant", x: -3.35, z: -7.85, solid: { w: 0.46, d: 0.46 } },
  { id: "conf-whiteboard", kind: "whiteboard", x: 3.725, z: -5.9, y: 1.68, rotation: -Math.PI / 2, w: 2.1, h: 1.0, solid: false },

  // ---- break room -----------------------------------------------------
  { id: "break-counter", kind: "break-counter", x: 8.35, z: -8.28, w: 3.5, d: 0.65, solid: { w: 3.5, d: 0.65 } },
  { id: "break-fridge", kind: "fridge", x: 10.2, z: -7.4, solid: { w: 0.82, d: 0.7 } },
  { id: "break-vending", kind: "vending", x: 6.75, z: -8.4, solid: { w: 0.82, d: 0.7 } },
  { id: "break-table", kind: "break-table", x: 8.0, z: -5.5, w: 1.8, d: 1.0, solid: { w: 1.8, d: 1.0 } },
  { id: "break-chair-1", kind: "chair", x: 7.1, z: -4.75, rotation: Math.PI, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "break-chair-2", kind: "chair", x: 8.9, z: -4.75, rotation: Math.PI, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "break-chair-3", kind: "chair", x: 7.1, z: -6.25, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "break-chair-4", kind: "chair", x: 8.9, z: -6.25, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "break-trash", kind: "trash", x: 10.2, z: -4.35, solid: { w: 0.4, d: 0.4 } },
  { id: "break-plant", kind: "plant-small", x: 6.75, z: -4.35, solid: { w: 0.34, d: 0.34 } },
  { id: "break-poster", kind: "poster", x: 6.29, z: -6.1, y: 1.72, rotation: Math.PI / 2, w: 1.05, h: 0.72, solid: false },
];

export const NPCS: NpcDef[] = [
  {
    id: "michael",
    name: "Michael",
    role: "Regional Manager",
    x: -8.0,
    z: -7.0,
    dir: "down",
    variant: "michael",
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
    x: -7.8,
    z: -0.5,
    dir: "down",
    variant: "dwight",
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
    x: 1.5,
    z: 5.4,
    dir: "down",
    variant: "pam",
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
    x: 0.2,
    z: 2.55,
    dir: "down",
    variant: "jim",
    barks: [
      "Look busy. He's coming.",
      "I've been here ten years. I know every squeaky chair.",
      "Need a stapler? Mine is... in the jelly.",
      "I'm not saying it's a prank. I'm just saying it's art.",
    ],
  },
];

export const STATIONS: StationDef[] = [
  {
    id: "copier",
    label: "Clear the copier jam",
    shortLabel: "Copier",
    x: 8.8,
    z: 0.7,
    radius: 1.9,
    network: true,
    icon: "copier",
  },
  {
    id: "coffee",
    label: "Pour a coffee",
    shortLabel: "Coffee",
    x: 7.3,
    z: 5.2,
    radius: 1.7,
    network: true,
    icon: "coffee",
  },
  {
    id: "water",
    label: "Gossip at the water cooler",
    shortLabel: "Water cooler",
    x: 4.6,
    z: -1.4,
    radius: 1.7,
    network: false,
    icon: "water",
  },
  {
    id: "reception",
    label: "Check the reception desk",
    shortLabel: "Reception",
    x: 1.5,
    z: 7.2,
    radius: 1.8,
    network: false,
    icon: "reception",
  },
  {
    id: "michael-office",
    label: "Peer into Michael's office",
    shortLabel: "Michael's office",
    x: -6.1,
    z: -1.9,
    radius: 1.9,
    network: false,
    icon: "talk",
  },
  {
    id: "conference",
    label: "Peek into the conference room",
    shortLabel: "Conference room",
    x: 0.4,
    z: -1.9,
    radius: 1.9,
    network: false,
    icon: "talk",
  },
  {
    id: "breakroom",
    label: "Peek into the break room",
    shortLabel: "Break room",
    x: 7.8,
    z: -3.0,
    radius: 1.8,
    network: false,
    icon: "coffee",
  },
];

export const SPAWNS = [
  { x: -1.9, z: 7.4 },
  { x: -1.2, z: 7.4 },
  { x: -0.4, z: 7.45 },
  { x: 0.4, z: 7.55 },
  { x: 1.4, z: 7.55 },
  { x: 2.4, z: 7.55 },
  { x: 3.4, z: 7.45 },
  { x: 4.2, z: 7.3 },
  { x: -2.5, z: 7.3 },
  { x: -2.8, z: 7.6 },
  { x: 0.9, z: 7.1 },
  { x: 4.0, z: 7.2 },
];

export const TALK_RADIUS = 2.2;

export interface WallSegment {
  start: number;
  end: number;
}

export function wallSegments(wall: WallRun): WallSegment[] {
  const gaps = (wall.doors ?? [])
    .map(([a, b]) => [Math.max(wall.from, a), Math.min(wall.to, b)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);

  const segments: WallSegment[] = [];
  let cursor = wall.from;
  for (const [a, b] of gaps) {
    if (a > cursor) segments.push({ start: cursor, end: a });
    cursor = Math.max(cursor, b);
  }
  if (cursor < wall.to) segments.push({ start: cursor, end: wall.to });
  return segments;
}

function wallSolids(): Rect[] {
  return WALLS.flatMap((wall) =>
    wallSegments(wall).map((segment) =>
      wall.axis === "x"
        ? {
            x: segment.start,
            z: wall.at - wall.thickness / 2,
            w: segment.end - segment.start,
            d: wall.thickness,
          }
        : {
            x: wall.at - wall.thickness / 2,
            z: segment.start,
            w: wall.thickness,
            d: segment.end - segment.start,
          },
    ),
  );
}

function propSolids(): Rect[] {
  return PROPS.filter((prop) => prop.solid).map((prop) => {
    const solid = prop.solid as { w: number; d: number; dx?: number; dz?: number };
    return {
      x: prop.x + (solid.dx ?? 0) - solid.w / 2,
      z: prop.z + (solid.dz ?? 0) - solid.d / 2,
      w: solid.w,
      d: solid.d,
    };
  });
}

const npcSolids: Rect[] = NPCS.map((npc) => ({
  x: npc.x - 0.23,
  z: npc.z - 0.23,
  w: 0.46,
  d: 0.46,
}));

export const SOLIDS: Rect[] = [...wallSolids(), ...propSolids(), ...npcSolids];

export function circleIntersectsRect(
  x: number,
  z: number,
  radius: number,
  rect: Rect,
): boolean {
  const closestX = Math.max(rect.x, Math.min(x, rect.x + rect.w));
  const closestZ = Math.max(rect.z, Math.min(z, rect.z + rect.d));
  const dx = x - closestX;
  const dz = z - closestZ;
  return dx * dx + dz * dz < radius * radius;
}

export function isWalkable(x: number, z: number, radius = PLAYER_RADIUS): boolean {
  if (
    x < OFFICE.minX ||
    x > OFFICE.maxX ||
    z < OFFICE.minZ ||
    z > OFFICE.maxZ
  ) {
    return false;
  }
  for (const rect of SOLIDS) {
    if (circleIntersectsRect(x, z, radius, rect)) return false;
  }
  return true;
}

/** Try a full move, then slide along each axis. */
export function slideMove(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  radius = PLAYER_RADIUS,
): { x: number; z: number } {
  if (isWalkable(toX, toZ, radius)) return { x: toX, z: toZ };
  if (isWalkable(toX, fromZ, radius)) return { x: toX, z: fromZ };
  if (isWalkable(fromX, toZ, radius)) return { x: fromX, z: toZ };
  return { x: fromX, z: fromZ };
}

export function distance(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export function stationById(id: string): StationDef | undefined {
  return STATIONS.find((station) => station.id === id);
}

export function nearestStation(
  x: number,
  z: number,
): { station: StationDef; distance: number } | null {
  let best: { station: StationDef; distance: number } | null = null;
  for (const station of STATIONS) {
    const d = distance(x, z, station.x, station.z);
    if (d <= station.radius && (!best || d < best.distance)) {
      best = { station, distance: d };
    }
  }
  return best;
}

export function nearestNpc(
  x: number,
  z: number,
): { npc: NpcDef; distance: number } | null {
  let best: { npc: NpcDef; distance: number } | null = null;
  for (const npc of NPCS) {
    const d = distance(x, z, npc.x, npc.z);
    if (d <= TALK_RADIUS && (!best || d < best.distance)) {
      best = { npc, distance: d };
    }
  }
  return best;
}

/** A camera ray should be blocked by solid walls, never by glass. */
export function cameraWallRuns(): WallRun[] {
  return WALLS.filter((wall) => wall.style !== "glass");
}
