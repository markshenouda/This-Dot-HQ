import { BASEMENT_FLOOR, DISCO_FLOOR, GROUND_FLOOR, PLAYER_RADIUS, type FloorId } from "./constants";
import { BASKETBALL } from "./basketball";
import { ACTIVITY_MOUNTS, COFFEE_CORNER, DESK_GOLF, SOLO_GAME_IDS, SOLO_GAMES } from "./soloGames";
import { CUP_CATCH } from "./cupCatch";
import { SERVER_RACKS } from "./maintenance";
import { PHOTO_BOOTH } from "./photoBooth";
import { DRILL_BREAKER } from "./serverDrill";

/** Shared geometry and seats for the first-person card games. */
export const CARD_TABLE = {
  floor: 3,
  x: 0,
  z: -5.6,
  width: 4.6,
  depth: 2.4,
  topY: 0.806,
  seatIds: [
    "conf-chair-1", "conf-chair-2", "conf-chair-3", "conf-chair-4",
    "conf-chair-5", "conf-chair-6", "conf-chair-7", "conf-chair-8",
  ],
} as const;

export function isCardTableSeat(id: string): boolean {
  return (CARD_TABLE.seatIds as readonly string[]).includes(id);
}

/**
 * The 3D This Dot HQ floor plan, in meters.
 *
 * x runs west -> east. z runs north -> south. The camera lives south of the
 * office, so the south side is a dollhouse cutaway: the fourth wall is drawn
 * as a single inward-facing plane, visible from inside but culled from the
 * camera side. The network protocol names the depth axis "y"; the Three.js
 * renderer maps y -> z.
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
  material: "carpet" | "wood" | "lino" | "operations" | "basement";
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
  /**
   * Backdrop wall for the dollhouse cutaway: rendered as a single plane that
   * faces the room, so it is visible from inside and culled from the camera
   * side. It has no thickness and is excluded from collision.
   */
  cutaway?: boolean;
}

export type PropKind =
  | "desk"
  | "reception"
  | "chair"
  | "partition"
  | "build-console"
  | "copier"
  | "device-dock"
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
  | "brand-emblem"
  | "trash"
  | "side-table"
  | "hardware-case"
  | "vending"
  | "tv"
  | "dot"
  | "mug"
  | "rug"
  | "lamp"
  | "elevator"
  | "tech-bench"
  | "hardware-shelf"
  | "swag-shelf"
  | "swag-display"
  | "trophy-case"
  | "basketball"
  | "desk-golf"
  | "activity-bench"
  | "rc-pit"
  | "server-rack"
  | "cooling-unit"
  | "server-console"
  | "breaker-panel"
  | "firewall-floor"
  | "photo-booth"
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
  computer?: "cubicle" | "project-terminal";
  computerDeskId?: string;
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
  icon: "coffee" | "water" | "dot" | "reception" | "talk" | "elevator" | "swag" | "phone" | "computer" | "whiteboard" | "snack" | "lunch" | "basketball" | "game" | "camera";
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
    id: "outer-south",
    axis: "x",
    at: 8,
    from: -11,
    to: 11,
    height: 2.8,
    thickness: 0.2,
    style: "wall",
    cutaway: true,
  },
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
  { id: "reception-emblem", kind: "brand-emblem", x: 1.5, z: 5.015, y: 2.03, w: 1.65, solid: false },
  { id: "reception-clock", kind: "clock", x: -0.72, z: 5.015, y: 2.28, w: 0.4, h: 0.4, solid: false },
  { id: "waiting-chair-1", kind: "chair", x: -4.2, z: 6.4, rotation: Math.PI / 2, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "waiting-chair-2", kind: "chair", x: -4.2, z: 7.3, rotation: Math.PI / 2, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "reception-side-table", kind: "side-table", x: -5.5, z: 6.85, w: 1.0, d: 0.6, solid: { w: 1.0, d: 0.6 } },
  { id: "reception-plant-l", kind: "plant", x: -6.2, z: 7.35, solid: false },
  { id: "reception-plant-r", kind: "plant", x: 10.27, z: 7.52, solid: false },

  // ---- bullpen --------------------------------------------------------
  ...DESK_XS.flatMap((x, i) => [
    ...cubicle(`top-${i}`, ["dwight", "sales", "accounts"][i], x, TOP_Z, {
      id: i === 2 ? "chair-bottom-2" : `chair-top-${i}`,
      variant: "gray",
      computer: i === 1 ? "project-terminal" : "cubicle",
    }),
    ...cubicle(`btm-${i}`, ["qa", "support", "jim"][i], x, BOTTOM_Z, { variant: "gray" }),
  ]),

  { id: "filing-a", kind: "filing", x: -10.35, z: 1.05, solid: { w: 0.55, d: 0.5 } },
  { id: "filing-b", kind: "filing", x: -10.35, z: 2.05, solid: { w: 0.55, d: 0.5 } },
  // Keep the reference books clear of the whiteboard so the wall can be read
  // and used for the scavenger hunt.
  { id: "bookshelf-main", kind: "bookshelf", x: -10.35, z: -2.2, solid: { w: 0.5, d: 1.3 } },
  { id: "whiteboard-west", kind: "whiteboard", x: -10.885, z: -0.6, y: 1.65, rotation: Math.PI / 2, w: 2.2, h: 1.05, solid: false },
  { id: "bullpen-notices", kind: "noticeboard", x: -10.885, z: 1.88, y: 1.82, rotation: Math.PI / 2, w: 1.45, h: 0.82, solid: false },
  { id: "poster-bullpen", kind: "poster", x: -10.885, z: 3.45, y: 1.72, rotation: Math.PI / 2, w: 1.25, h: 0.8, solid: false },
  { id: "clock-north", kind: "clock", x: -4.6, z: -8.885, y: 2.25, w: 0.46, h: 0.46, solid: false },
  { id: "bullpen-plant", kind: "plant", x: -10.2, z: 4.35, solid: false },
  { id: "bullpen-trash", kind: "trash", x: -1.25, z: 1.25, solid: false },

  // ---- water / coffee / copier ---------------------------------------
  { id: "water-cooler", kind: "water-cooler", variant: "cup-catch", x: CUP_CATCH.x, z: CUP_CATCH.z,
    solid: { w: CUP_CATCH.width, d: CUP_CATCH.depth } },
  { id: "coffee-cart", kind: "coffee-cart", x: COFFEE_CORNER.x, z: COFFEE_CORNER.z,
    w: COFFEE_CORNER.width, d: COFFEE_CORNER.depth, solid: { w: COFFEE_CORNER.width, d: COFFEE_CORNER.depth } },
  { id: "copier", kind: "copier", x: 10.05, z: 0, rotation: -Math.PI / 2, solid: { w: 0.82, d: 1.02 } },
  { id: "device-dock", kind: "device-dock", x: 10.0, z: -1.1, solid: { w: 0.7, d: 0.6 } },
  { id: "device-case", kind: "hardware-case", x: 9.3, z: -1.9, solid: { w: 0.55, d: 0.45 } },
  { id: "copier-plant", kind: "plant", x: 10.3, z: -2.75, solid: false },

  // ---- break room -----------------------------------------------------
  { id: "break-counter", kind: "break-counter", x: 8.35, z: -8.28, w: 3.5, d: 0.65, solid: { w: 3.5, d: 0.65 } },
  { id: "break-fridge", kind: "fridge", x: 10.2, z: -7.4, solid: { w: 0.82, d: 0.7 } },
  { id: "break-vending", kind: "vending", x: 10.27, z: -6.05, rotation: -Math.PI / 2, solid: { w: 0.7, d: 0.82 } },
  { id: "break-table", kind: "break-table", x: 7.57, z: -5.77, w: 1.8, d: 1.0, solid: { w: 1.8, d: 1.0 } },
  { id: "break-chair-1", kind: "chair", x: 6.91, z: -4.99, rotation: Math.PI, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "break-chair-2", kind: "chair", x: 8.12, z: -5.15, rotation: Math.PI, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "break-chair-3", kind: "chair", x: 6.91, z: -6.55, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "break-chair-4", kind: "chair", x: 8.23, z: -6.55, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "break-trash", kind: "trash", x: 10.2, z: -4.35, solid: false },
  { id: "break-plant", kind: "plant-small", x: 6.75, z: -4.35, solid: false },
  { id: "break-poster", kind: "poster", x: 6.29, z: -6.1, y: 1.72, rotation: Math.PI / 2, w: 1.05, h: 0.72, solid: false },
];

const BASE_STATIONS: StationDef[] = [
  { id: "reception-phone", label: "Answer the reception phone", shortLabel: "Reception phone", x: 3.05, z: 7.3, radius: 1.1, network: true, icon: "phone" },
  { id: "desk-phone", label: "Answer the desk phone", shortLabel: "Desk phone", x: -3.8, z: 4.42, radius: 1.1, network: true, icon: "phone" },
  { id: "whiteboard", label: "Write on the whiteboard", shortLabel: "Whiteboard", x: -9.62, z: -0.62, radius: 1.12, network: false, icon: "whiteboard" },
  { id: "copier", label: "Play Paper Jam on the copier", shortLabel: "Paper Jam", x: 8.95, z: 0.05, radius: 1.28, network: false, icon: "game" },
  { id: "vending", label: "Use vending machine", shortLabel: "Vending machine", x: 9.47, z: -5.85, radius: 1.05, network: false, icon: "snack" },
  { id: "fridge", label: "Open the fridge", shortLabel: "Fridge", x: 9.45, z: -7.08, radius: 0.95, network: false, icon: "lunch" },
  { id: "microwave", label: "Use microwave", shortLabel: "Microwave", x: 7.42, z: -7.54, radius: 1.05, network: false, icon: "lunch" },
  {
    id: "water",
    label: "Drink water",
    shortLabel: "Water cooler",
    x: 4.6,
    z: -1.4,
    radius: 1.7,
    network: true,
    icon: "water",
  },
  {
    id: "reception",
    label: "View event welcome",
    shortLabel: "Reception",
    x: 1.5,
    z: 7.2,
    radius: 1.8,
    network: false,
    icon: "reception",
  },
  {
    id: "michael-office",
    label: "Visit the demo room",
    shortLabel: "Demo room",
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
    x: 2.45,
    z: -4.28,
    radius: 1.35,
    network: false,
    icon: "talk",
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
  // Centre the trigger on the mat, not the landing strip, and keep a generous
  // radius: this is the only route between floors and the isometric camera
  // makes the mat hard to judge from a screenshot.
  x: 9.75,
  z: ELEVATOR.z,
  radius: 2.2,
  network: false,
  icon: "elevator",
};

function cubicle(
  id: string, variant: string, x: number, z: number,
  chair: Pick<Partial<PropDef>, "id" | "variant" | "computer"> = {},
): PropDef[] {
  const deskId = `desk-${id}`;
  const divider = { w: 1.45, d: 0.08 };
  return [
    { id: deskId, kind: "desk", x, z, w: 2, d: 1, variant, solid: { w: 2, d: 1 } },
    { id: `chair-${id}`, kind: "chair", x, z: z - 0.91, variant: "teal", computer: "cubicle",
      computerDeskId: deskId, solid: { w: 0.58, d: 0.58 }, ...chair },
    // The divider runs along the side, leaving the aisle-facing end open behind the chair.
    { id: `partition-${id}`, kind: "partition", x: x + 1.06, z: z - 0.56,
      rotation: -Math.PI / 2, ...divider, h: 1.32, solid: { w: divider.d, d: divider.w } },
  ];
}

function deskRow(ids: readonly string[], xs: readonly number[], z: number): PropDef[] {
  return xs.flatMap((x, i) => cubicle(ids[i], ids[i], x, z));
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
  ...deskRow(["qa", "dwight"], [-7.7, -3.85], 3.7),
  { id: "operations-notices", kind: "noticeboard", x: -10.885, z: 0.4, y: 1.7, w: 1.6, h: 0.9, rotation: Math.PI / 2, solid: false },
  { id: "operations-water", kind: "water-cooler", x: 3.92, z: -3.15, solid: { w: 0.5, d: 0.5 } },
  { id: "qa-label", kind: "placard", label: "QA LAB", x: -9.4, z: -2.57, y: 2.38, w: 1.9, solid: false },
  ...[-7.68, -6.18, -4.68].map((z, i): PropDef => ({
    id: `qa-device-shelf-${i}`, kind: "hardware-shelf", x: -10.42, z, w: 1.24, d: 0.5, rotation: Math.PI / 2, solid: { w: 0.5, d: 1.24 },
  })),
  { id: "qa-case", kind: "hardware-case", x: -5.78, z: -6.8, solid: { w: 0.55, d: 0.5 } },
  { id: "qa-dock", kind: "device-dock", x: -5.78, z: -5.85, solid: { w: 0.55, d: 0.5 } },
  { id: "qa-bench", kind: "tech-bench", x: -8.03, z: -6.78, w: 1.75, d: 0.86, solid: { w: 1.75, d: 0.86 } },
  { id: "training-label", kind: "placard", label: "TEAM ROOM", x: 0.4, z: -3.37, y: 2.38, w: 1.8, solid: false },
  { id: "training-board", kind: "whiteboard", x: -2.75, z: -8.875, y: 1.78, w: 1.48, h: 0.92, solid: false },
  { id: "training-tv", kind: "tv", x: 2.25, z: -8.15, w: 1.15, d: 0.4, solid: { w: 1.15, d: 0.4 } },
  ...[-6.65, -4.9].flatMap((z, i): PropDef[] => [
    { id: `training-table-${i}`, kind: "break-table", x: -0.75, z, w: 2.65, d: 0.77, solid: { w: 2.65, d: 0.77 } },
    ...[-1.5, 0.02].map((x, chair): PropDef => ({
      id: `training-seat-${i}-${chair}`, kind: "chair", x, z: z + 0.68, rotation: Math.PI, variant: "green", solid: { w: 0.58, d: 0.58 },
    })),
  ]),
  { id: "swag-store-label", kind: "placard", label: "SWAG STORE", x: 8.05, z: -2.72, y: 2.38, w: 2.18, solid: false },
  { id: "swag-shelf-west", kind: "swag-shelf", x: 6.45, z: -6.96, w: 1.56, d: 0.53, solid: { w: 1.56, d: 0.53 } },
  { id: "swag-shelf-north", kind: "swag-shelf", x: 8.65, z: -7.93, w: 2.68, d: 0.57, solid: { w: 2.68, d: 0.57 } },
  { id: "swag-display", kind: "swag-display", x: 8.45, z: -6.02, w: 2.2, d: 0.81, solid: { w: 2.2, d: 0.81 } },
  { id: "demo-bench", kind: "tech-bench", x: 8.5, z: 1.48, w: 2.8, d: 0.93, solid: { w: 2.8, d: 0.93 } },
  { id: "demo-label", kind: "placard", label: "DEMO DESK", x: 8.57, z: 1.61, y: 1.96, w: 1.6, variant: "post", solid: false },
  { id: "demo-devices", kind: "hardware-shelf", x: 10.47, z: 3.79, w: 1.66, d: 0.55, h: 1.05, rotation: -Math.PI / 2, solid: { w: 0.55, d: 1.66 } },
  { id: "ops-elevator-plant", kind: "plant", x: 10.27, z: 7.52, solid: false },
  { id: PHOTO_BOOTH.id, kind: "photo-booth", x: PHOTO_BOOTH.x, z: PHOTO_BOOTH.z,
    rotation: Math.PI / 2, solid: { w: PHOTO_BOOTH.depth, d: PHOTO_BOOTH.width } },
  { id: "photo-booth-mat", kind: "rug", x: PHOTO_BOOTH.queueX, z: PHOTO_BOOTH.queueZ,
    w: 1.35, d: 1.1, variant: "reception", solid: false },
];

const OPERATIONS_STATIONS: StationDef[] = [
  { id: "whiteboard", label: "Write on the whiteboard", shortLabel: "Team whiteboard", x: -2.75, z: -7.95, radius: 1.2, network: false, icon: "whiteboard" },
  { id: "water", label: "Drink water", shortLabel: "Water cooler", x: 3.92, z: -2.12, radius: 1.45, network: true, icon: "water" },
  { id: "find-bug", label: "Inspect QA devices", shortLabel: "QA lab", x: SOLO_GAMES["find-bug"].x, z: SOLO_GAMES["find-bug"].z, radius: 1.5, network: false, icon: "computer" },
  { id: "demo-desk", label: "Inspect the demo setup", shortLabel: "Demo desk", x: 8.5, z: 2.55, radius: 1.45, network: true, icon: "computer" },
  { id: PHOTO_BOOTH.id, label: "Open Photo Booth", shortLabel: "Photo Booth", x: PHOTO_BOOTH.queueX, z: PHOTO_BOOTH.queueZ,
    radius: PHOTO_BOOTH.queueRadius, network: false, icon: "camera" },
];

const EXECUTIVE_PROPS: PropDef[] = [
  // ---- Demo room ----------------------------------------------
  { id: "michael-rug", kind: "rug", x: -7.8, z: -6.2, y: 0.013, w: 4.4, d: 3.4, variant: "office", solid: false },
  { id: "michael-desk", kind: "desk", x: -7.8, z: -6.4, w: 2.4, d: 1.0, variant: "boss", solid: { w: 2.4, d: 1.0 } },
  { id: "michael-sofa", kind: "sofa", x: -8.0, z: -8.2, w: 2.2, d: 0.9, solid: { w: 2.2, d: 0.9 } },
  { id: "michael-coffee-table", kind: "coffee-table", x: -8.0, z: -7.25, w: 1.2, d: 0.55, solid: { w: 1.2, d: 0.55 } },
  { id: "michael-bookshelf", kind: "bookshelf", x: -10.35, z: -7.0, solid: { w: 0.5, d: 1.2 } },
  { id: "michael-filing", kind: "filing", x: -10.35, z: -4.5, solid: { w: 0.55, d: 0.5 } },
  { id: "michael-plant", kind: "plant", x: -5.7, z: -8.15, solid: false },
  { id: "michael-lamp", kind: "lamp", x: -10.35, z: -3.35, solid: { w: 0.3, d: 0.3 } },
  { id: "michael-dot", kind: "dot", x: -8.54, z: -6.05, y: 0.79, solid: false },
  { id: "michael-mug", kind: "mug", x: -7.2, z: -6.1, y: 0.79, variant: "boss", solid: false },
  { id: "michael-poster", kind: "poster", x: -10.885, z: -5.4, y: 1.78, rotation: Math.PI / 2, w: 1.2, h: 0.82, solid: false },

  // ---- conference -----------------------------------------------------
  { id: "conference-rug", kind: "rug", x: CARD_TABLE.x, z: CARD_TABLE.z, y: 0.013, w: 6.2, d: 4.1, variant: "conference", solid: false },
  { id: "conference-table", kind: "conference-table", x: CARD_TABLE.x, z: CARD_TABLE.z, w: CARD_TABLE.width, d: CARD_TABLE.depth, solid: { w: CARD_TABLE.width, d: CARD_TABLE.depth } },
  { id: "conf-chair-1", kind: "chair", x: -1.45, z: -4.0, rotation: Math.PI, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "conf-chair-2", kind: "chair", x: 0, z: -4.0, rotation: Math.PI, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "conf-chair-3", kind: "chair", x: 1.45, z: -4.0, rotation: Math.PI, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "conf-chair-4", kind: "chair", x: -1.45, z: -7.2, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "conf-chair-5", kind: "chair", x: 0, z: -7.2, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "conf-chair-6", kind: "chair", x: 1.45, z: -7.2, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "conf-chair-7", kind: "chair", x: -2.7, z: -5.6, rotation: Math.PI / 2, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "conf-chair-8", kind: "chair", x: 2.7, z: -5.6, rotation: -Math.PI / 2, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "conf-tv", kind: "tv", x: 3.0, z: -7.85, w: 1.15, d: 0.4, solid: { w: 1.15, d: 0.4 } },
  { id: "conf-plant", kind: "plant", x: -3.35, z: -7.85, solid: false },
  { id: "conf-whiteboard", kind: "whiteboard", x: 3.725, z: -5.9, y: 1.68, rotation: -Math.PI / 2, w: 2.1, h: 1.0, solid: false },

  { id: "manager-label", kind: "placard", label: "DEMO ROOM", x: -6.2, z: -2.82, y: 2.39, w: 1.7, solid: false },
  { id: "conference-label", kind: "placard", label: "CONFERENCE ROOM", x: 1.8, z: -2.82, y: 2.39, w: 1.9, solid: false },
  { id: "lounge-label", kind: "placard", label: "STAFF LOUNGE", x: 8.02, z: -3.55, y: 1.95, w: 1.75, variant: "post", solid: false },
  { id: "lounge-rug", kind: "rug", x: 7.89, z: -6.22, w: 4.75, d: 3.4, variant: "reception", solid: false },
  { id: "lounge-sofa", kind: "sofa", x: 7.92, z: -8.06, w: 2.9, d: 0.9, variant: "teal", solid: { w: 2.9, d: 0.9 } },
  { id: "lounge-table", kind: "coffee-table", x: 7.98, z: -6.24, w: 1.72, d: 0.71, solid: { w: 1.72, d: 0.71 } },
  { id: "lounge-chair-l", kind: "chair", x: 6.2, z: -6.55, rotation: Math.PI / 2, variant: "teal", solid: { w: 0.58, d: 0.58 } },
  { id: "lounge-chair-r", kind: "chair", x: 9.76, z: -6.44, rotation: -Math.PI / 2, variant: "green", solid: { w: 0.58, d: 0.58 } },
  { id: "lounge-plant", kind: "plant", x: 10.1, z: -8.18, solid: false },
  { id: "lounge-floor-lamp", kind: "lamp", x: 5.91, z: -8.2, solid: { w: 0.33, d: 0.33 } },
  { id: BASKETBALL.id, kind: "basketball", x: BASKETBALL.x, z: BASKETBALL.z, solid: false },
  { id: "dots", kind: "trophy-case", x: -7.88, z: 0.52, w: 2.65, d: 0.52, solid: { w: 2.65, d: 0.52 } },
  { id: "dots-sign", kind: "placard", label: "THE DOTS", x: -7.88, z: 0.52, y: 1.95, w: 1.85, variant: "post", solid: false },
  { id: "lobby-lounge-sofa", kind: "sofa", x: -3.35, z: 3.15, w: 2.55, d: 0.89, solid: { w: 2.55, d: 0.89 } },
  { id: "lobby-lounge-rug", kind: "rug", x: -3.35, z: 4.24, w: 4.15, d: 3, variant: "conference", solid: false },
  { id: "lobby-lounge-table", kind: "coffee-table", x: -3.35, z: 4.94, w: 1.36, d: 0.7, solid: { w: 1.36, d: 0.7 } },
  { id: "lobby-lounge-plant", kind: "plant", x: -5.18, z: 3.14, solid: false },
  { id: "executive-elevator-plant", kind: "plant", x: 10.27, z: 7.52, solid: false },

  // ---- south hall ------------------------------------------------------
  // The elevator lobby is the first thing visitors see. Give it a second
  // seating nook, wall art and greenery so the long walk to the lounge or
  // the court is not a stretch of empty carpet. Leave the east side at
  // x ≈ 5 clear: that is the walking line from the elevator to Desk Golf.
  { id: "exec-lobby-rug", kind: "rug", x: 1.0, z: 4.3, w: 3.4, d: 2.5, variant: "reception", solid: false },
  { id: "exec-lobby-sofa", kind: "sofa", x: 1.0, z: 3.2, w: 2.25, d: 0.88, variant: "teal", solid: { w: 2.25, d: 0.88 } },
  { id: "exec-lobby-table", kind: "coffee-table", x: 1.0, z: 5.05, w: 1.35, d: 0.62, solid: { w: 1.35, d: 0.62 } },
  { id: "exec-lobby-lamp", kind: "lamp", x: 0.0, z: 4.9, solid: { w: 0.33, d: 0.33 } },
  { id: "exec-lobby-plant", kind: "plant", x: 2.9, z: 4.9, solid: false },
  { id: "exec-hall-poster", kind: "poster", x: -10.885, z: 2.5, y: 1.78, rotation: Math.PI / 2, w: 1.25, h: 0.82, solid: false },
  { id: "exec-hall-side-table", kind: "side-table", x: -10.3, z: 4.6, w: 0.95, d: 0.55, solid: { w: 0.95, d: 0.55 } },
  { id: "exec-hall-plant", kind: "plant", x: -10.2, z: 5.6, solid: false },
];

const BASEMENT_WALLS: WallRun[] = [
  ...SHELL.map((wall) => ({ ...wall, windows: undefined })),
  { id: "data-hall-south", axis: "x", at: -0.47, from: -10.85, to: 4.12, height: 2.48, thickness: 0.12, style: "glass", doors: [[-8.6, -6.9], [0.5, 2.4]] },
  { id: "data-hall-east", axis: "z", at: 4.12, from: -8.85, to: -0.47, height: 2.48, thickness: 0.12, style: "glass" },
];

const BASEMENT_PROPS: PropDef[] = [
  ...SERVER_RACKS.map(({ id, label, x, z }): PropDef => ({
    id,
    kind: "server-rack",
    x,
    z,
    w: 1.02,
    d: 1.12,
    solid: { w: 1.02, d: 1.12 },
    label,
  })),
  { id: "server-hall-sign", kind: "placard", label: "SERVER ROOM", x: -3.04, z: -0.39, y: 2.31, w: 2.25, solid: false },
  { id: "cooling-sign", kind: "placard", label: "COOLING & POWER", x: 8.15, z: -8.85, y: 2.34, w: 2.37, solid: false },
  { id: "cooling-north", kind: "cooling-unit", x: 9.33, z: -7.84, w: 1.45, d: 1.0, solid: { w: 1.45, d: 1.0 } },
  { id: "cooling-south", kind: "cooling-unit", x: 7.56, z: -7.84, w: 1.45, d: 1.0, solid: { w: 1.45, d: 1.0 } },
  { id: "backup-power", kind: "server-rack", label: "UPS", x: 5.73, z: -7.81, w: 1.02, d: 1.12, solid: { w: 1.02, d: 1.12 } },
  { id: "server-console", kind: "server-console", x: 5.55, z: 2.52, w: 2.65, d: 0.9, solid: { w: 2.65, d: 0.9 } },
  { id: "server-console-chair", kind: "chair", x: 7.32, z: 2.75, variant: "gray", solid: { w: 0.58, d: 0.58 } },
  { id: "breaker-panel", kind: "breaker-panel", x: DRILL_BREAKER.x, z: DRILL_BREAKER.z, w: 0.62, d: 0.52, h: 1.82,
    label: "POWER", solid: { w: 0.62, d: 0.52 } },
  { id: "server-spares", kind: "hardware-shelf", x: -9.94, z: 2.24, w: 2.28, d: 0.64, h: 2.1, rotation: Math.PI / 2, solid: { w: 0.64, d: 2.28 } },
  { id: "server-workbench", kind: "tech-bench", x: -6.63, z: 2.41, w: 2.65, d: 0.94, solid: { w: 2.65, d: 0.94 } },
  { id: "server-workbench-chair", kind: "chair", x: -5.25, z: 3.37, variant: "gray", solid: { w: 0.58, d: 0.58 } },
  { id: "server-maintenance-sign", kind: "placard", label: "MAINTENANCE", x: -8.03, z: 0.66, y: 1.95, w: 1.68, variant: "post", solid: { w: 1.25, d: 0.12 } },

  // ---- south bay -------------------------------------------------------
  // The half of the basement nearest the elevator was bare tile. A spare
  // parts bench, mat and plant make it read as a working room instead of
  // an empty floor.
  { id: "basement-console-mat", kind: "rug", x: 6.2, z: 3.9, w: 2.6, d: 1.7, variant: "mat", solid: false },
  { id: "basement-spares-bench", kind: "tech-bench", x: -2.4, z: 5.5, w: 2.2, d: 0.86, solid: { w: 2.2, d: 0.86 } },
  { id: "basement-spares-chair", kind: "chair", x: -2.4, z: 6.5, rotation: Math.PI, variant: "gray", solid: { w: 0.58, d: 0.58 } },
  { id: "basement-spares-rug", kind: "rug", x: -2.4, z: 5.5, w: 3.4, d: 2.3, variant: "mat", solid: false },
  { id: "basement-spares-shelf", kind: "hardware-shelf", x: -10.35, z: 5.1, w: 2.2, d: 0.6, h: 1.9, rotation: Math.PI / 2, solid: { w: 0.6, d: 2.2 } },
  { id: "basement-spares-sign", kind: "placard", label: "SPARES", x: -2.4, z: 4.92, y: 1.92, w: 1.25, variant: "post", solid: false },
  { id: "basement-hall-poster", kind: "poster", x: -10.885, z: 3.6, y: 1.72, rotation: Math.PI / 2, w: 1.15, h: 0.76, solid: false },
  { id: "basement-elevator-plant", kind: "plant-small", x: 9.55, z: 7.1, solid: false },
  { id: "basement-trash", kind: "trash", x: 0.9, z: 5.7, solid: false },
];

// Keep the dance floor and the route from the elevator to both mounts open.
// The disco renderer decorates these same booth/speaker footprints.
const DISCO_PROPS: PropDef[] = [
  { id: "disco-dj-booth", kind: "activity-bench", x: 0, z: -6.8, w: 3.8, d: 1.2, h: 1.05, solid: { w: 3.8, d: 1.2 } },
  { id: "disco-speaker-left", kind: "hardware-case", x: -3.15, z: -6.8, w: 1, d: 0.9, h: 1.8, solid: { w: 1, d: 0.9 } },
  { id: "disco-speaker-right", kind: "hardware-case", x: 3.15, z: -6.8, w: 1, d: 0.9, h: 1.8, solid: { w: 1, d: 0.9 } },
  { id: "disco-lounge-north", kind: "sofa", x: -8.5, z: -5.3, w: 3, d: 0.95, variant: "teal", solid: { w: 3, d: 0.95 } },
  { id: "disco-lounge-south", kind: "sofa", x: -8.5, z: 0.9, w: 3, d: 0.95, variant: "teal", solid: { w: 3, d: 0.95 } },
  { id: "disco-table-north", kind: "coffee-table", x: -8.5, z: -3.7, w: 1.6, d: 0.7, solid: { w: 1.6, d: 0.7 } },
  { id: "disco-table-south", kind: "coffee-table", x: -8.5, z: 2.5, w: 1.6, d: 0.7, solid: { w: 1.6, d: 0.7 } },
  { id: "disco-plant-north", kind: "plant", x: -10.1, z: -7.8, solid: false },
  { id: "disco-plant-south", kind: "plant", x: -10.1, z: 4.5, solid: false },
];

export interface OfficeLevel {
  name: string;
  description: string;
  surfaces: readonly FloorDef[];
  walls: readonly WallRun[];
  props: readonly PropDef[];
  stations: readonly StationDef[];
}

const MANAGEMENT_STATIONS = new Set(["michael-office", "conference"]);

function soloStations(floor: FloorId): StationDef[] {
  return SOLO_GAME_IDS.filter((id) => SOLO_GAMES[id].floor === floor && id !== "find-bug").map((id) => {
    const { title, x, z } = SOLO_GAMES[id];
    return { id, label: `Play ${title}`, shortLabel: title, x, z, radius: 1.8, network: false, icon: "game" };
  });
}

function soloProps(floor: FloorId): PropDef[] {
  return SOLO_GAME_IDS.filter((id) => SOLO_GAMES[id].floor === floor).flatMap((id) => {
    if (id === "cup-catch") return [];
    if (id === "firewall-floor") {
      const game = SOLO_GAMES[id];
      return [{ id, kind: "firewall-floor", x: game.x, z: game.z, solid: false }];
    }
    if (id === "coffee-pour") {
      return [{ id: `${id}-sign`, kind: "placard", variant: "post", label: SOLO_GAMES[id].sign,
        x: COFFEE_CORNER.x, z: COFFEE_CORNER.z - COFFEE_CORNER.depth / 2 - 0.08,
        y: 1.65, w: 1.6, solid: false }];
    }
    if (id === "rc-race") {
      // The race starts on this pit mat and uses the whole office floor. Keep
      // the set walkable so the grid, pit cart and parked car never block a lap.
      const mount = ACTIVITY_MOUNTS["rc-race"];
      return [
        { id: "rc-pit", kind: "rc-pit", x: mount.x, z: mount.z, w: 1.72, d: 1.22, solid: false },
      ];
    }
    const { sign, x, z } = SOLO_GAMES[id];
    const mount = id === "desk-golf" ? undefined : ACTIVITY_MOUNTS[id];
    const placard: PropDef = { id: `${id}-sign`, kind: "placard", variant: "post", label: sign,
      x: id === "swag-sprint" ? ACTIVITY_MOUNTS[id].x : x,
      z: mount?.bench ? mount.z - mount.depth / 2 - 0.08 : z - 0.64,
      y: mount?.bench ? 1.65 : 1.32, w: sign.length > 15 ? 1.6 : 1.26, solid: false };
    if (!mount?.bench) return [placard];
    return [placard, {
      id: `${id}-bench`, kind: "activity-bench", x: mount.x, z: mount.z, h: mount.height,
      w: mount.width, d: mount.depth, solid: { w: mount.width, d: mount.depth },
    }];
  });
}

export const OFFICE_LEVELS: Record<FloorId, OfficeLevel> = {
  [DISCO_FLOOR]: {
    name: "Hump Day Disco",
    description: "A secret dance floor with a unicorn and Santa’s reindeer",
    surfaces: [{ ...MAIN_SURFACE, material: "wood" }],
    walls: SHELL.map((wall) => ({ ...wall, windows: undefined })),
    props: [...DISCO_PROPS, ...ELEVATOR_PROPS],
    stations: [ELEVATOR_STATION],
  },
  [BASEMENT_FLOOR]: {
    name: "Server Room",
    description: "Server racks, cooling and IT maintenance",
    surfaces: [{ ...MAIN_SURFACE, material: "basement" }],
    walls: BASEMENT_WALLS,
    props: [...BASEMENT_PROPS, ...ELEVATOR_PROPS, ...soloProps(0)],
    stations: [
      { id: "server-console", label: "Use the on-call terminal", shortLabel: "On-call terminal", x: 5.55, z: 3.65, radius: 1.23, network: false, icon: "computer" },
      ELEVATOR_STATION, ...soloStations(0),
    ],
  },
  1: {
    name: "Project Desks & Reception",
    description: "Reception, project desks, copier and coffee",
    surfaces: [MAIN_SURFACE, BREAK_SURFACE],
    walls: [...SHELL, ...SALES_WALLS],
    props: [...SALES_PROPS, ...deskRow(["north-sales", "north-support", "north-accounts"], [-7.8, -3.8, 0.2], -6.4), ...deskRow(["inside-sales", "inside-support"], [-7.8, -3.8], -3.35), ...ELEVATOR_PROPS, ...soloProps(1)],
    stations: [...BASE_STATIONS.filter((station) => !MANAGEMENT_STATIONS.has(station.id)), ELEVATOR_STATION, ...soloStations(1)],
  },
  [PHOTO_BOOTH.floor]: {
    name: "Team Rooms",
    description: "QA lab, demo desk, Swag Store and Photo Booth",
    surfaces: [
      { ...MAIN_SURFACE, material: "operations" },
      { id: "stock", x: 5.76, z: -8.72, w: 5.06, d: 5.87, material: "lino" },
    ],
    walls: [...SHELL, ...OPERATIONS_WALLS],
    props: [...OPERATIONS_PROPS, ...ELEVATOR_PROPS, ...soloProps(2)],
    stations: [...OPERATIONS_STATIONS, ELEVATOR_STATION, ...soloStations(2)],
  },
  3: {
    name: "Conference & Lounge",
    description: "Conference room, Dot Clash, Dot Bluff, basketball and Desk Golf",
    surfaces: [MAIN_SURFACE, ...EXECUTIVE_SURFACES],
    walls: [...SHELL, ...EXECUTIVE_WALLS],
    props: [...EXECUTIVE_PROPS, ...ELEVATOR_PROPS, ...soloProps(3),
      { id: "desk-golf-green", kind: "desk-golf", x: DESK_GOLF.x, z: DESK_GOLF.nearZ, solid: false }],
    stations: [
      ...BASE_STATIONS.filter((station) => MANAGEMENT_STATIONS.has(station.id)),
      { id: "card-table", label: "Sit at the card table", shortLabel: "Card table", x: CARD_TABLE.x, z: -3.28, radius: 1.2, network: true, icon: "game" },
      { id: "lounge", label: "Listen for lounge gossip", shortLabel: "Staff lounge", x: 7.95, z: -5.47, radius: 1.5, network: false, icon: "talk" },
      { id: BASKETBALL.id, label: "Play basketball", shortLabel: "Basketball", x: BASKETBALL.x, z: BASKETBALL.z, radius: 1.55, network: false, icon: "basketball" },
      { id: "whiteboard", label: "Write on the whiteboard", shortLabel: "Conference whiteboard", x: 2.78, z: -5.94, radius: 1.06, network: false, icon: "whiteboard" },
      { id: "dots", label: "View the Dots winners", shortLabel: "Dots", x: -7.88, z: 1.36, radius: 1.4, network: false, icon: "dot" },
      ELEVATOR_STATION, ...soloStations(3),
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

export const SEAT_RADIUS = 1.1;

export interface SeatDef {
  id: string;
  kind: "chair" | "couch";
  x: number;
  z: number;
  angle: number;
  drop: number;
  computer?: PropDef["computer"];
  computerDeskId?: string;
}

function buildSeats(level: OfficeLevel): SeatDef[] {
  return level.props.flatMap((prop): SeatDef[] => {
    if (prop.kind === "chair") {
      return [{ id: prop.id, kind: "chair", x: prop.x, z: prop.z, angle: prop.rotation ?? 0, drop: 0.26,
        computer: prop.computer, computerDeskId: prop.computerDeskId }];
    }
    if (prop.kind !== "sofa") return [];
    return [-1, 1].map((side) => ({
      id: `${prop.id}-seat-${side === -1 ? "left" : "right"}`,
      kind: "couch",
      x: prop.x + side * (prop.w ?? 2.2) * 0.21,
      z: prop.z + 0.08,
      angle: 0,
      drop: 0.19,
    }));
  });
}

const SEATS: Record<FloorId, SeatDef[]> = {
  [DISCO_FLOOR]: buildSeats(OFFICE_LEVELS[DISCO_FLOOR]),
  [BASEMENT_FLOOR]: buildSeats(OFFICE_LEVELS[BASEMENT_FLOOR]),
  1: buildSeats(OFFICE_LEVELS[1]),
  2: buildSeats(OFFICE_LEVELS[2]),
  3: buildSeats(OFFICE_LEVELS[3]),
};

export function seatById(id: string, floor: FloorId): SeatDef | undefined {
  return SEATS[floor].find((seat) => seat.id === id);
}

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
  return walls.filter((wall) => !wall.cutaway).flatMap((wall) =>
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
  return [...wallSolids(level.walls), ...propSolids(level.props)];
}

const SOLIDS: Record<FloorId, Rect[]> = {
  [DISCO_FLOOR]: levelSolids(OFFICE_LEVELS[DISCO_FLOOR]),
  [BASEMENT_FLOOR]: levelSolids(OFFICE_LEVELS[BASEMENT_FLOOR]),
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
  allowed?: (station: StationDef) => boolean,
): { station: StationDef; distance: number } | null {
  let best: { station: StationDef; distance: number } | null = null;
  for (const station of OFFICE_LEVELS[floor].stations) {
    if (allowed && !allowed(station)) continue;
    const d = distance(x, z, station.x, station.z);
    if (d <= station.radius && (!best || d < best.distance)) {
      best = { station, distance: d };
    }
  }
  return best;
}

export function nearestSeat(x: number, z: number, floor: FloorId): { seat: SeatDef; distance: number } | null {
  let best: { seat: SeatDef; distance: number } | null = null;
  for (const seat of SEATS[floor]) {
    const d = distance(x, z, seat.x, seat.z);
    if (d <= SEAT_RADIUS && (!best || d < best.distance)) best = { seat, distance: d };
  }
  return best;
}

/** A camera ray should be blocked by solid walls, never by glass or the cutaway backdrop. */
export function cameraWallRuns(floor: FloorId = GROUND_FLOOR): WallRun[] {
  return OFFICE_LEVELS[floor].walls.filter((wall) => wall.style !== "glass" && !wall.cutaway);
}
