import { GROUND_FLOOR, PLAYER_RADIUS, type FloorId } from "./constants";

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
  material: "carpet" | "wood" | "lino" | "operations";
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
  | "noticeboard"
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
  | "lamp"
  | "elevator"
  | "packing-bench"
  | "stock-shelf"
  | "trophy-case"
  | "placard";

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
  label?: string;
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
  job?: { reward: number; completed: string };
  icon: "copier" | "coffee" | "water" | "dundie" | "reception" | "talk" | "elevator" | "archive" | "paper" | "shipping";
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

const EAST_WALL_X = 11;
export const ELEVATOR = { x: EAST_WALL_X + 0.1, z: 6, w: 2.24, d: 0.64, landingX: 9.55 };

const MAIN_SURFACE: FloorDef = { id: "main", x: -11.1, z: -9.1, w: 22.2, d: 17.6, material: "carpet" };
const BREAK_SURFACE: FloorDef = { id: "break", x: 6.2, z: -8.7, w: 4.6, d: 4.9, material: "lino" };
const EXECUTIVE_SURFACES: FloorDef[] = [
  { id: "michael", x: -10.7, z: -8.7, w: 5.5, d: 5.8, material: "wood" },
  { id: "conference", x: -3.7, z: -8.7, w: 7.4, d: 5.8, material: "carpet" },
  { id: "lounge", x: 5.15, z: -8.7, w: 5.65, d: 5.2, material: "wood" },
];

const SHELL: WallRun[] = [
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
  {
    id: "outer-east",
    axis: "z",
    at: EAST_WALL_X,
    from: -9,
    to: 7.9,
    height: 2.8,
    thickness: 0.2,
    style: "wall",
    doors: [[ELEVATOR.z - ELEVATOR.w / 2 + 0.04, ELEVATOR.z + ELEVATOR.w / 2 - 0.04]],
  },
];

const EXECUTIVE_WALLS: WallRun[] = [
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
];

const SALES_WALLS: WallRun[] = [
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

const SALES_PROPS: PropDef[] = [
  // ---- reception -------------------------------------------------------
  { id: "reception-rug", kind: "rug", x: 1.5, z: 6.95, y: 0.012, w: 5.8, d: 2.3, variant: "reception", solid: false },
  { id: "entry-mat", kind: "rug", x: 1.4, z: 7.65, y: 0.02, w: 3.2, d: 0.55, variant: "mat", solid: false },
  { id: "reception-desk", kind: "reception", x: 1.5, z: 6.2, w: 4.4, d: 1.0, solid: { w: 4.4, d: 1.0 } },
  { id: "reception-sign", kind: "sign", x: 1.5, z: 5.015, y: 2.0, w: 3.6, h: 0.9, solid: false },
  { id: "reception-clock", kind: "clock", x: -0.72, z: 5.015, y: 2.28, w: 0.4, h: 0.4, solid: false },
  { id: "waiting-chair-1", kind: "chair", x: -4.2, z: 6.4, rotation: Math.PI / 2, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "waiting-chair-2", kind: "chair", x: -4.2, z: 7.3, rotation: Math.PI / 2, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "reception-side-table", kind: "side-table", x: -5.5, z: 6.85, w: 1.0, d: 0.6, solid: { w: 1.0, d: 0.6 } },
  { id: "reception-plant-l", kind: "plant", x: -6.2, z: 7.35, solid: { w: 0.46, d: 0.46 } },
  { id: "reception-plant-r", kind: "plant", x: 10.27, z: 7.52, solid: { w: 0.46, d: 0.46 } },

  // ---- bullpen --------------------------------------------------------
  ...DESK_XS.flatMap((x, i) => [
    { id: `desk-top-${i}`, kind: "desk" as const, x, z: TOP_Z, w: 2.0, d: 1.0, variant: ["dwight", "sales", "accounts"][i], solid: { w: 2.0, d: 1.0 } },
    { id: `desk-btm-${i}`, kind: "desk" as const, x, z: BOTTOM_Z, w: 2.0, d: 1.0, variant: ["shipping", "support", "jim"][i], solid: { w: 2.0, d: 1.0 } },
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
  { id: "bullpen-notices", kind: "noticeboard", x: -10.885, z: 1.88, y: 1.82, rotation: Math.PI / 2, w: 1.45, h: 0.82, solid: false },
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

  // ---- break room -----------------------------------------------------
  { id: "break-counter", kind: "break-counter", x: 8.35, z: -8.28, w: 3.5, d: 0.65, solid: { w: 3.5, d: 0.65 } },
  { id: "break-fridge", kind: "fridge", x: 10.2, z: -7.4, solid: { w: 0.82, d: 0.7 } },
  { id: "break-vending", kind: "vending", x: 10.27, z: -6.05, rotation: -Math.PI / 2, solid: { w: 0.7, d: 0.82 } },
  { id: "break-table", kind: "break-table", x: 8.0, z: -5.5, w: 1.8, d: 1.0, solid: { w: 1.8, d: 1.0 } },
  { id: "break-chair-1", kind: "chair", x: 7.1, z: -4.75, rotation: Math.PI, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "break-chair-2", kind: "chair", x: 8.9, z: -4.75, rotation: Math.PI, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "break-chair-3", kind: "chair", x: 7.1, z: -6.25, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "break-chair-4", kind: "chair", x: 8.9, z: -6.25, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "break-trash", kind: "trash", x: 10.2, z: -4.35, solid: { w: 0.4, d: 0.4 } },
  { id: "break-plant", kind: "plant-small", x: 6.75, z: -4.35, solid: { w: 0.34, d: 0.34 } },
  { id: "break-poster", kind: "poster", x: 6.29, z: -6.1, y: 1.72, rotation: Math.PI / 2, w: 1.05, h: 0.72, solid: false },
];

const CAST: NpcDef[] = [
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

const BASE_STATIONS: StationDef[] = [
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

const ELEVATOR_PROPS: PropDef[] = [
  {
    id: "elevator",
    kind: "elevator",
    x: ELEVATOR.x,
    z: ELEVATOR.z,
    w: ELEVATOR.w,
    d: ELEVATOR.d,
    rotation: -Math.PI / 2,
    solid: { w: ELEVATOR.d, d: ELEVATOR.w },
  },
  { id: "elevator-mat", kind: "rug", x: 9.75, z: ELEVATOR.z, w: 1.7, d: 2.38, variant: "mat", solid: false },
  {
    id: "elevator-direction-sign",
    kind: "placard",
    variant: "camera-facing",
    label: "ELEVATOR",
    x: ELEVATOR.x - ELEVATOR.d / 2 - 0.65,
    z: ELEVATOR.z - ELEVATOR.w / 2 - 0.14,
    y: 1.78,
    w: 1.15,
    h: 0.22,
    solid: { w: 0.24, d: 0.21 },
  },
];

const ELEVATOR_STATION: StationDef = {
  id: "elevator",
  label: "Use the elevator",
  shortLabel: "Elevator",
  x: ELEVATOR.landingX,
  z: ELEVATOR.z,
  radius: 1.63,
  network: false,
  icon: "elevator",
};

function deskRow(ids: readonly string[], xs: readonly number[], z: number): PropDef[] {
  return xs.flatMap((x, i) => [
    { id: `desk-${ids[i]}`, kind: "desk", x, z, w: 2, d: 1, variant: ids[i], solid: { w: 2, d: 1 } },
    { id: `chair-${ids[i]}`, kind: "chair", x, z: z - 0.91, variant: "teal", solid: { w: 0.58, d: 0.58 } },
    { id: `partition-${ids[i]}`, kind: "partition", x, z: z - 1.27, w: 2.1, d: 0.08, h: 1.32, solid: { w: 2.1, d: 0.08 } },
  ]);
}

const OPERATIONS_WALLS: WallRun[] = [
  { id: "archive-south", axis: "x", at: -2.65, from: -10.85, to: -5.05, height: 2.45, thickness: 0.14, style: "glass", doors: [[-8.15, -6.55]] },
  { id: "archive-east", axis: "z", at: -5.05, from: -8.85, to: -2.65, height: 2.42, thickness: 0.14, style: "wall" },
  { id: "training-south", axis: "x", at: -3.45, from: -3.75, to: 3.3, height: 2.45, thickness: 0.12, style: "glass", doors: [[-0.4, 1.2]] },
  { id: "training-west", axis: "z", at: -3.75, from: -8.85, to: -3.45, height: 2.45, thickness: 0.12, style: "glass" },
  { id: "training-east", axis: "z", at: 3.3, from: -8.85, to: -3.45, height: 2.45, thickness: 0.12, style: "glass" },
  { id: "stock-south", axis: "x", at: -2.8, from: 5.65, to: 10.85, height: 2.45, thickness: 0.12, style: "glass", doors: [[7.25, 8.85]] },
  { id: "stock-west", axis: "z", at: 5.65, from: -8.85, to: -2.8, height: 2.42, thickness: 0.14, style: "wall" },
];

const OPERATIONS_PROPS: PropDef[] = [
  ...deskRow(["accounts", "support", "sales"], [-7.7, -3.85, 0.25], 0.55),
  ...deskRow(["shipping", "dwight"], [-7.7, -3.85], 3.7),
  { id: "operations-notices", kind: "noticeboard", x: -10.885, z: 0.4, y: 1.7, w: 1.6, h: 0.9, rotation: Math.PI / 2, solid: false },
  { id: "operations-water", kind: "water-cooler", x: 3.92, z: -3.15, solid: { w: 0.5, d: 0.5 } },
  { id: "archive-label", kind: "placard", label: "RECORDS ARCHIVE", x: -7.35, z: -2.57, y: 2.38, w: 1.9, solid: false },
  ...[-7.68, -6.18, -4.68].map((z, i): PropDef => ({
    id: `archive-shelf-${i}`, kind: "bookshelf", x: -10.42, z, d: 1.24, solid: { w: 0.5, d: 1.24 },
  })),
  { id: "record-files", kind: "filing", x: -5.78, z: -6.8, solid: { w: 0.55, d: 0.5 } },
  { id: "record-files-2", kind: "filing", x: -5.78, z: -5.85, solid: { w: 0.55, d: 0.5 } },
  { id: "record-counter", kind: "packing-bench", variant: "archive", x: -8.03, z: -6.78, w: 1.75, d: 0.86, solid: { w: 1.75, d: 0.86 } },
  { id: "training-label", kind: "placard", label: "TRAINING ROOM", x: 0.4, z: -3.37, y: 2.38, w: 1.8, solid: false },
  { id: "training-board", kind: "whiteboard", x: -2.75, z: -8.875, y: 1.78, w: 1.48, h: 0.92, solid: false },
  { id: "training-tv", kind: "tv", x: 2.25, z: -8.15, w: 1.15, d: 0.4, solid: { w: 1.15, d: 0.4 } },
  ...[-6.65, -4.9].flatMap((z, i): PropDef[] => [
    { id: `training-table-${i}`, kind: "break-table", x: -0.75, z, w: 2.65, d: 0.77, solid: { w: 2.65, d: 0.77 } },
    ...[-1.5, 0.02].map((x, chair): PropDef => ({
      id: `training-seat-${i}-${chair}`, kind: "chair", x, z: z + 0.68, rotation: Math.PI, variant: "green", solid: { w: 0.58, d: 0.58 },
    })),
  ]),
  { id: "stock-label", kind: "placard", label: "PAPER STOCKROOM", x: 8.05, z: -2.72, y: 2.38, w: 1.9, solid: false },
  { id: "stock-shelf-west", kind: "stock-shelf", x: 6.45, z: -6.96, w: 1.56, d: 0.53, solid: { w: 1.56, d: 0.53 } },
  { id: "stock-shelf-north", kind: "stock-shelf", x: 8.65, z: -7.93, w: 2.68, d: 0.57, solid: { w: 2.68, d: 0.57 } },
  { id: "stock-count-table", kind: "packing-bench", variant: "stock", x: 8.45, z: -6.02, w: 2.2, d: 0.81, solid: { w: 2.2, d: 0.81 } },
  { id: "shipping-counter", kind: "packing-bench", x: 8.5, z: 1.48, w: 2.8, d: 0.93, solid: { w: 2.8, d: 0.93 } },
  { id: "shipping-label", kind: "placard", label: "SHIPPING", x: 8.57, z: 1.61, y: 1.96, w: 1.48, variant: "post", solid: false },
  { id: "shipping-queue", kind: "stock-shelf", x: 10.47, z: 3.79, w: 1.66, d: 0.55, h: 1.05, rotation: -Math.PI / 2, solid: { w: 0.55, d: 1.66 } },
  { id: "ops-elevator-plant", kind: "plant", x: 10.27, z: 7.52, solid: { w: 0.46, d: 0.46 } },
];

const OPERATIONS_STATIONS: StationDef[] = [
  { id: "archive", label: "Pull the client files", shortLabel: "Records", x: -8.03, z: -5.73, radius: 1.3, network: true, icon: "archive", job: { reward: 25, completed: "Client files pulled from the archive." } },
  { id: "stock", label: "Restock the paper cartons", shortLabel: "Stockroom", x: 8.45, z: -4.94, radius: 1.35, network: true, icon: "paper", job: { reward: 25, completed: "Paper cartons counted and restocked." } },
  { id: "shipping", label: "Pack a paper order", shortLabel: "Shipping", x: 8.5, z: 2.55, radius: 1.45, network: true, icon: "shipping", job: { reward: 35, completed: "Paper order packed and ready for dispatch." } },
];

const EXECUTIVE_PROPS: PropDef[] = [
  // ---- Michael's office ----------------------------------------------
  { id: "michael-rug", kind: "rug", x: -7.8, z: -6.2, y: 0.013, w: 4.4, d: 3.4, variant: "office", solid: false },
  { id: "michael-desk", kind: "desk", x: -7.8, z: -6.4, w: 2.4, d: 1.0, variant: "boss", solid: { w: 2.4, d: 1.0 } },
  { id: "michael-sofa", kind: "sofa", x: -8.0, z: -8.2, w: 2.2, d: 0.9, solid: { w: 2.2, d: 0.9 } },
  { id: "michael-coffee-table", kind: "coffee-table", x: -8.0, z: -7.25, w: 1.2, d: 0.55, solid: { w: 1.2, d: 0.55 } },
  { id: "michael-bookshelf", kind: "bookshelf", x: -10.35, z: -7.0, solid: { w: 0.5, d: 1.2 } },
  { id: "michael-filing", kind: "filing", x: -10.35, z: -4.5, solid: { w: 0.55, d: 0.5 } },
  { id: "michael-plant", kind: "plant", x: -5.7, z: -8.15, solid: { w: 0.46, d: 0.46 } },
  { id: "michael-lamp", kind: "lamp", x: -10.35, z: -3.35, solid: { w: 0.3, d: 0.3 } },
  { id: "michael-dundie", kind: "dundie", x: -8.54, z: -6.05, y: 0.79, solid: false },
  { id: "michael-mug", kind: "mug", x: -7.2, z: -6.1, y: 0.79, variant: "boss", solid: false },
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
  { id: "conf-tv", kind: "tv", x: 3.0, z: -7.85, w: 1.15, d: 0.4, solid: { w: 1.15, d: 0.4 } },
  { id: "conf-plant", kind: "plant", x: -3.35, z: -7.85, solid: { w: 0.46, d: 0.46 } },
  { id: "conf-whiteboard", kind: "whiteboard", x: 3.725, z: -5.9, y: 1.68, rotation: -Math.PI / 2, w: 2.1, h: 1.0, solid: false },

  { id: "manager-label", kind: "placard", label: "REGIONAL MANAGER", x: -6.2, z: -2.82, y: 2.39, w: 1.7, solid: false },
  { id: "conference-label", kind: "placard", label: "CONFERENCE ROOM", x: 1.8, z: -2.82, y: 2.39, w: 1.9, solid: false },
  { id: "lounge-label", kind: "placard", label: "STAFF LOUNGE", x: 8.02, z: -3.55, y: 1.95, w: 1.75, variant: "post", solid: false },
  { id: "lounge-rug", kind: "rug", x: 7.89, z: -6.22, w: 4.75, d: 3.4, variant: "reception", solid: false },
  { id: "lounge-sofa", kind: "sofa", x: 7.92, z: -8.06, w: 2.9, d: 0.9, variant: "teal", solid: { w: 2.9, d: 0.9 } },
  { id: "lounge-table", kind: "coffee-table", x: 7.98, z: -6.64, w: 1.72, d: 0.71, solid: { w: 1.72, d: 0.71 } },
  { id: "lounge-chair-l", kind: "chair", x: 6.2, z: -6.55, rotation: Math.PI / 2, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "lounge-chair-r", kind: "chair", x: 9.76, z: -6.44, rotation: -Math.PI / 2, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "lounge-plant", kind: "plant", x: 10.1, z: -8.18, solid: { w: 0.46, d: 0.46 } },
  { id: "lounge-floor-lamp", kind: "lamp", x: 5.91, z: -8.2, solid: { w: 0.33, d: 0.33 } },
  { id: "dundies", kind: "trophy-case", x: -7.88, z: 0.52, w: 2.65, d: 0.52, solid: { w: 2.65, d: 0.52 } },
  { id: "dundies-sign", kind: "placard", label: "THE DUNDIES", x: -7.88, z: 0.52, y: 1.95, w: 1.85, variant: "post", solid: false },
  { id: "lobby-lounge-sofa", kind: "sofa", x: -3.35, z: 3.15, w: 2.55, d: 0.89, solid: { w: 2.55, d: 0.89 } },
  { id: "lobby-lounge-rug", kind: "rug", x: -3.35, z: 4.24, w: 4.15, d: 3, variant: "conference", solid: false },
  { id: "lobby-lounge-table", kind: "coffee-table", x: -3.35, z: 4.48, w: 1.36, d: 0.7, solid: { w: 1.36, d: 0.7 } },
  { id: "lobby-lounge-plant", kind: "plant", x: -5.18, z: 3.14, solid: { w: 0.46, d: 0.46 } },
  { id: "executive-elevator-plant", kind: "plant", x: 10.27, z: 7.52, solid: { w: 0.46, d: 0.46 } },
];

export interface OfficeLevel {
  name: string;
  description: string;
  surfaces: readonly FloorDef[];
  walls: readonly WallRun[];
  props: readonly PropDef[];
  npcs: readonly NpcDef[];
  stations: readonly StationDef[];
}

const MANAGEMENT_STATIONS = new Set(["michael-office", "conference"]);

export const OFFICE_LEVELS: Record<FloorId, OfficeLevel> = {
  1: {
    name: "Sales & Reception",
    description: "Reception, sales desks, copier and coffee",
    surfaces: [MAIN_SURFACE, BREAK_SURFACE],
    walls: [...SHELL, ...SALES_WALLS],
    props: [...SALES_PROPS, ...deskRow(["north-sales", "north-support", "north-accounts"], [-7.8, -3.8, 0.2], -6.4), ...deskRow(["inside-sales", "inside-support"], [-7.8, -3.8], -3.35), ...ELEVATOR_PROPS],
    npcs: CAST.filter((npc) => npc.id !== "michael"),
    stations: [...BASE_STATIONS.filter((station) => !MANAGEMENT_STATIONS.has(station.id)), ELEVATOR_STATION],
  },
  2: {
    name: "Operations",
    description: "Accounting, records, stockroom, shipping and training",
    surfaces: [
      { ...MAIN_SURFACE, material: "operations" },
      { id: "stock", x: 5.76, z: -8.72, w: 5.06, d: 5.87, material: "lino" },
    ],
    walls: [...SHELL, ...OPERATIONS_WALLS],
    props: [...OPERATIONS_PROPS, ...ELEVATOR_PROPS],
    npcs: [],
    stations: [...OPERATIONS_STATIONS, ELEVATOR_STATION],
  },
  3: {
    name: "Management & Lounge",
    description: "Michael’s office, conference room, staff lounge and Dundies",
    surfaces: [MAIN_SURFACE, ...EXECUTIVE_SURFACES],
    walls: [...SHELL, ...EXECUTIVE_WALLS],
    props: [...EXECUTIVE_PROPS, ...ELEVATOR_PROPS],
    npcs: CAST.filter((npc) => npc.id === "michael"),
    stations: [
      ...BASE_STATIONS.filter((station) => MANAGEMENT_STATIONS.has(station.id)),
      { id: "lounge", label: "Listen for lounge gossip", shortLabel: "Staff lounge", x: 7.95, z: -5.47, radius: 1.5, network: false, icon: "talk" },
      { id: "dundies", label: "Inspect the Dundie trophies", shortLabel: "Dundies", x: -7.88, z: 1.36, radius: 1.4, network: false, icon: "dundie" },
      ELEVATOR_STATION,
    ],
  },
};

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

function wallSolids(walls: readonly WallRun[]): Rect[] {
  return walls.flatMap((wall) =>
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

function propSolids(props: readonly PropDef[]): Rect[] {
  return props.filter((prop) => prop.solid).map((prop) => {
    const solid = prop.solid as { w: number; d: number; dx?: number; dz?: number };
    return {
      x: prop.x + (solid.dx ?? 0) - solid.w / 2,
      z: prop.z + (solid.dz ?? 0) - solid.d / 2,
      w: solid.w,
      d: solid.d,
    };
  });
}

function levelSolids(level: OfficeLevel): Rect[] {
  const npcs = level.npcs.map((npc) => ({ x: npc.x - 0.23, z: npc.z - 0.23, w: 0.46, d: 0.46 }));
  return [...wallSolids(level.walls), ...propSolids(level.props), ...npcs];
}

const SOLIDS: Record<FloorId, Rect[]> = {
  1: levelSolids(OFFICE_LEVELS[1]),
  2: levelSolids(OFFICE_LEVELS[2]),
  3: levelSolids(OFFICE_LEVELS[3]),
};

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

export function isWalkable(
  x: number, z: number, radius = PLAYER_RADIUS, floor: FloorId = GROUND_FLOOR,
): boolean {
  if (
    x < OFFICE.minX ||
    x > OFFICE.maxX ||
    z < OFFICE.minZ ||
    z > OFFICE.maxZ
  ) {
    return false;
  }
  for (const rect of SOLIDS[floor]) {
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
  floor: FloorId = GROUND_FLOOR,
): { x: number; z: number } {
  if (isWalkable(toX, toZ, radius, floor)) return { x: toX, z: toZ };
  if (isWalkable(toX, fromZ, radius, floor)) return { x: toX, z: fromZ };
  if (isWalkable(fromX, toZ, radius, floor)) return { x: fromX, z: toZ };
  return { x: fromX, z: fromZ };
}

export function distance(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export function stationById(id: string, floor: FloorId = GROUND_FLOOR): StationDef | undefined {
  return OFFICE_LEVELS[floor].stations.find((station) => station.id === id);
}

export function nearestStation(
  x: number,
  z: number,
  floor: FloorId = GROUND_FLOOR,
): { station: StationDef; distance: number } | null {
  let best: { station: StationDef; distance: number } | null = null;
  for (const station of OFFICE_LEVELS[floor].stations) {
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
  floor: FloorId = GROUND_FLOOR,
): { npc: NpcDef; distance: number } | null {
  let best: { npc: NpcDef; distance: number } | null = null;
  for (const npc of OFFICE_LEVELS[floor].npcs) {
    const d = distance(x, z, npc.x, npc.z);
    if (d <= TALK_RADIUS && (!best || d < best.distance)) {
      best = { npc, distance: d };
    }
  }
  return best;
}

/** A camera ray should be blocked by solid walls, never by glass. */
export function cameraWallRuns(floor: FloorId = GROUND_FLOOR): WallRun[] {
  return OFFICE_LEVELS[floor].walls.filter((wall) => wall.style !== "glass");
}
