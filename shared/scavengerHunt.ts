import { BASEMENT_FLOOR, GROUND_FLOOR, type FloorId } from "./constants";
import { PHOTO_BOOTH } from "./photoBooth";
import { stationById } from "./world";

export const HUNT_ID = "scavenger-hunt";
export const HUNT_TITLE = "Office Scavenger Hunt";
export const HUNT_COUNTDOWN_MS = 8_000;
/** Long enough for a real route, with room for a slow team. */
export const HUNT_ROUND_MS = 20 * 60_000;
/** How close the player must be to the search point to submit a puzzle. */
export const HUNT_SUBMIT_RADIUS = 2.6;
/** How close the player must be to touch a puzzle control. */
export const HUNT_INTERACT_RADIUS = 2.2;
/** How long the controls stay locked after a rejected answer. */
export const HUNT_WRONG_LOCK_MS = 5_000;
/** Reveal the stage hint after this many rejected attempts. */
export const HUNT_HINT_ATTEMPTS = 2;
/** Reveal the hint automatically after this long on one stage. */
export const HUNT_HINT_MS = 45_000;

export type HuntPuzzleKind = "levers" | "dial" | "sequence" | "lights" | "letters";

/**
 * Public puzzle content. The target for the twelve clue stops is also public:
 * the room displays the required state, and the client uses it to give instant
 * local feedback. The finale phrase stays server-side.
 */
export interface HuntPuzzle {
  kind: HuntPuzzleKind;
  /** Short instruction shown in the HUD. */
  prompt: string;
  /** Longer hint, revealed after a couple of misses or 45 seconds. */
  hint: string;
  /** Labels for levers, dials, buttons or floor keys. */
  labels?: readonly string[];
  /** Hex colours used by dials, buttons and sequence displays. */
  colors?: readonly string[];
  /** Required local state: lever positions, dial indices, button order or light grid. */
  target?: readonly number[] | readonly boolean[];
  /** Initial lights-out grid. */
  start?: readonly boolean[];
  /** Scrambled finale letter tiles. */
  tiles?: readonly string[];
}

export interface HuntChip {
  id: string;
  x: number;
  z: number;
}

export type HuntMountTheme = "panel" | "whiteboard";

/** Where the personal 3D control panel sits on the room's existing prop. */
export interface HuntMount {
  x: number;
  z: number;
  /** Panel centre, or the console surface for the flat lights panels. */
  y: number;
  yaw: number;
  scale: number;
  /** Only the golf scorecard keeps a floor stand. */
  stand: boolean;
  /** Flat consoles sit on a desk; wall panels are vertical. */
  layout?: "flat" | "vertical";
  theme: HuntMountTheme;
}

export interface HuntStage {
  id: string;
  name: string;
  floor: FloorId;
  /** Riddle that leads the player to the search point. */
  text: string;
  /** Search point / approach point. */
  x: number;
  z: number;
  /** Personal 3D control panel mounted on the room's existing prop. */
  mount: HuntMount;
  puzzle: HuntPuzzle;
  /** Seal letter earned at this stage. The finale has none. */
  seal?: string;
  /** Hidden clue chips that unlock the panel. */
  chips?: readonly HuntChip[];
}

interface StageDef {
  id: string;
  name: string;
  floor: FloorId;
  /** Existing station used as the approach point, so the stop stays reachable. */
  station: string;
  mount: HuntMount;
  text: string;
  puzzle: HuntPuzzle;
  seal?: string;
  chips?: readonly HuntChip[];
}

const SEAL_ORDER = "WORKTOGETHER";
export const HUNT_FINALE_TILES: readonly string[] = [...SEAL_ORDER].sort();

// Four reusable 3D puzzle types across twelve stops, then a letter-board
// finale. Each stop's target is displayed in the room after its clue chips
// are found, so the client can give immediate local feedback.
const route: readonly StageDef[] = [
  {
    id: "whiteboard", name: "Bullpen whiteboard", floor: GROUND_FLOOR, station: "whiteboard",
    mount: { x: -10.85, z: -0.62, y: 1.65, yaw: Math.PI / 2, scale: 1, stand: false, theme: "whiteboard" },
    text: "The bullpen's idea wall. Find the whiteboard where the project team sketches its plans.",
    seal: "W",
    puzzle: {
      kind: "sequence",
      prompt: "Press the project phases in order.",
      hint: "Research comes first. Ship comes last.",
      labels: ["Research", "Design", "Build", "Ship"],
      colors: ["#7dd3fc", "#a7f3d0", "#fcd34d", "#fca5a5"],
      target: [0, 1, 2, 3],
    },
    chips: [
      { id: "sticky-design", x: -8.9, z: -1.2 },
      { id: "sticky-ship", x: -9.3, z: 0.4 },
    ],
  },
  {
    id: "reception-desk", name: "Reception desk", floor: GROUND_FLOOR, station: "reception",
    mount: { x: 2.7, z: 6.25, y: 1.25, yaw: 0, scale: 0.85, stand: false, theme: "panel" },
    text: "Every visitor starts here. Find the welcome desk in reception.",
    seal: "O",
    puzzle: {
      kind: "dial",
      prompt: "Match the three welcome-desk colours.",
      hint: "The welcome poster shows the colours: amber, lime, sky.",
      labels: ["Visitor", "Badge", "Coffee"],
      colors: ["#f97316", "#38bdf8", "#a3e635", "#f472b6"],
      target: [0, 2, 1],
    },
  },
  {
    id: "copier", name: "Copier", floor: GROUND_FLOOR, station: "copier",
    mount: { x: 9.55, z: 0.45, y: 1.12, yaw: -Math.PI / 2, scale: 0.7, stand: false, theme: "panel" },
    text: "The machine that eats paper. Find the copier by the break room.",
    seal: "R",
    puzzle: {
      kind: "lights",
      prompt: "Clear the jam sensor grid. Every light green.",
      hint: "Clicking a sensor also flips its neighbours. Start with the centre and the south-east sensor.",
      start: [true, false, true, false, false, true, true, true, false],
      target: [true, true, true, true, true, true, true, true, true],
    },
    chips: [
      { id: "toner", x: 8.1, z: -1.0 },
      { id: "paper-tray", x: 9.3, z: 1.1 },
    ],
  },
  {
    id: "qa-lab", name: "QA lab", floor: 2, station: "find-bug",
    mount: { x: -7.8, z: -6.35, y: 1.3, yaw: 0, scale: 0.7, stand: false, theme: "panel" },
    text: "Where new devices are tested before they ship. Find the QA lab.",
    seal: "K",
    puzzle: {
      kind: "levers",
      prompt: "Set the three test switches to the batch card.",
      hint: "Power up, test down, firmware up.",
      labels: ["Power", "Test", "Firmware"],
      target: [1, 0, 1],
    },
  },
  {
    id: "desk-phone", name: "Desk phone", floor: GROUND_FLOOR, station: "desk-phone",
    mount: { x: -3.8, z: 4.0, y: 1.05, yaw: 0, scale: 0.55, stand: false, theme: "panel" },
    text: "A phone that rings in the middle of the project desks. Find the desk phone.",
    seal: "T",
    puzzle: {
      kind: "dial",
      prompt: "Match the three extension colours on the sticky note.",
      hint: "The sticky note shows lime, orange, sky.",
      labels: ["Ext 1", "Ext 2", "Ext 3"],
      colors: ["#f97316", "#38bdf8", "#a3e635", "#f472b6"],
      target: [2, 0, 1],
    },
  },
  {
    id: "photo-booth", name: "Photo Booth", floor: PHOTO_BOOTH.floor, station: PHOTO_BOOTH.id,
    mount: { x: -9.55, z: 5.5, y: 1.35, yaw: Math.PI / 2, scale: 0.7, stand: false, theme: "panel" },
    text: "New hires take their first badge photo here. Find the Photo Booth.",
    seal: "O",
    puzzle: {
      kind: "dial",
      prompt: "Set the booth to the new-hire photo card.",
      hint: "The photo card shows pink, sky, lime.",
      labels: ["Backdrop", "Pose", "Prints"],
      colors: ["#f472b6", "#38bdf8", "#fcd34d", "#a3e635"],
      target: [0, 1, 2],
    },
  },
  {
    id: "desk-golf", name: "Desk Golf", floor: 3, station: "desk-golf",
    mount: { x: 4.2, z: -1.8, y: 0.84, yaw: 0, scale: 0.75, stand: true, theme: "panel" },
    text: "A putter, a cup, and a very small green. Find Desk Golf.",
    seal: "G",
    puzzle: {
      kind: "dial",
      prompt: "Set the club, power and angle from the scorecard.",
      hint: "The scorecard shows amber, pink, lime.",
      labels: ["Club", "Power", "Angle"],
      colors: ["#a3e635", "#fcd34d", "#38bdf8", "#f472b6"],
      target: [1, 3, 0],
    },
  },
  {
    id: "demo-desk", name: "Demo desk", floor: 2, station: "demo-desk",
    mount: { x: 9.2, z: 1.7, y: 1.35, yaw: 0, scale: 0.7, stand: false, theme: "panel" },
    text: "Where gadgets make their first impression. Find the demo desk.",
    seal: "E",
    puzzle: {
      kind: "levers",
      prompt: "Set the demo power switches to the checklist.",
      hint: "Screen off, camera on, audio on.",
      labels: ["Screen", "Camera", "Audio"],
      target: [0, 1, 1],
    },
  },
  {
    id: "lounge", name: "Staff lounge", floor: 3, station: "lounge",
    mount: { x: 7.25, z: -6.24, y: 0.85, yaw: 0, scale: 0.6, stand: false, theme: "panel" },
    text: "Where coworkers put their feet up after a long meeting. Find the staff lounge.",
    seal: "T",
    puzzle: {
      kind: "levers",
      prompt: "Set the coffee machine levers to the order card.",
      hint: "Espresso on, steam on, water off.",
      labels: ["Espresso", "Steam", "Water"],
      target: [1, 1, 0],
    },
  },
  {
    id: "demo-room", name: "Demo room", floor: 3, station: "michael-office",
    mount: { x: -7.5, z: -2.85, y: 1.35, yaw: 0, scale: 0.75, stand: false, theme: "panel" },
    text: "The room where the boss shows off the latest setup. Find the demo room.",
    seal: "H",
    puzzle: {
      kind: "sequence",
      prompt: "Run the demo routine in order.",
      hint: "Power, screen, lights, play.",
      labels: ["Power", "Screen", "Lights", "Play"],
      colors: ["#fcd34d", "#7dd3fc", "#a3e635", "#f472b6"],
      target: [0, 1, 2, 3],
    },
  },
  {
    id: "elevator", name: "Elevator", floor: GROUND_FLOOR, station: "elevator",
    mount: { x: 10.5, z: 6.8, y: 1.25, yaw: -Math.PI / 2, scale: 0.65, stand: false, theme: "panel" },
    text: "The office's only route between floors. Find the elevator.",
    seal: "E",
    puzzle: {
      kind: "sequence",
      prompt: "Press the floor keys in the order on the route card.",
      hint: "The route is 2, B1, 3, 1.",
      labels: ["1", "3", "B1", "2"],
      colors: ["#7dd3fc", "#fcd34d", "#a3e635", "#f472b6"],
      target: [3, 2, 1, 0],
    },
  },
  {
    id: "server-console", name: "Server console", floor: BASEMENT_FLOOR, station: "server-console",
    mount: { x: 6.3, z: 2.6, y: 1.05, yaw: 0, scale: 0.8, stand: false, layout: "flat", theme: "panel" },
    text: "The on-call terminal in the server room. Find the server console.",
    seal: "R",
    puzzle: {
      kind: "lights",
      prompt: "Bring every breaker online. The whole grid green.",
      hint: "Clicking a breaker also flips its neighbours. Start with the centre and the south-east breaker.",
      start: [true, false, true, false, false, true, true, true, false],
      target: [true, true, true, true, true, true, true, true, true],
    },
    chips: [
      { id: "rack-key-a", x: 4.4, z: 3.9 },
      { id: "rack-key-b", x: 6.2, z: 4.8 },
    ],
  },
  {
    id: "finale", name: "Reception finale", floor: GROUND_FLOOR, station: "reception",
    mount: { x: 2.7, z: 6.25, y: 1.5, yaw: 0, scale: 0.85, stand: false, theme: "panel" },
    text: "Bring the master phrase back to where the hunt began. Return to reception.",
    puzzle: {
      kind: "letters",
      prompt: "Press the twelve seal letters in order to spell the master phrase.",
      hint: "Two words: what a good offsite builds.",
      tiles: HUNT_FINALE_TILES,
    },
  },
];

export const HUNT_STAGES: readonly HuntStage[] = route.map(({ station, ...stage }) => {
  const point = stationById(station, stage.floor);
  if (!point) throw new Error(`Missing scavenger hunt station ${station} on floor ${stage.floor}`);
  return { ...stage, x: point.x, z: point.z };
});

export const HUNT_FINALE_ID = HUNT_STAGES[HUNT_STAGES.length - 1].id;
export const HUNT_CLUE_STAGES: readonly HuntStage[] = HUNT_STAGES.filter((stage) => stage.id !== HUNT_FINALE_ID);
const HUNT_STAGE_BY_ID = new Map(HUNT_STAGES.map((stage) => [stage.id, stage]));

export function huntStageById(id: string): HuntStage | undefined {
  return HUNT_STAGE_BY_ID.get(id);
}

function huntSeed(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Each hunter gets the same twelve clue stages in a different order, with the
 * finale fixed last. The order is derived from the hunt and player ids, so the
 * server and client agree without sending an order array in every snapshot.
 */
export function huntOrderFor(huntId: string, playerId: string): readonly string[] {
  const random = mulberry32(huntSeed(`${huntId}:${playerId}`));
  const order = HUNT_CLUE_STAGES.map((stage) => stage.id);
  for (let index = order.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [order[index], order[swap]] = [order[swap], order[index]];
  }
  // Everyone spawns at an elevator landing. Never make its stage a free first solve.
  if (order[0] === "elevator" && order.length > 1) {
    const swap = 1 + Math.floor(random() * (order.length - 1));
    [order[0], order[swap]] = [order[swap], order[0]];
  }
  return [...order, HUNT_FINALE_ID];
}

export interface HuntPlayer {
  id: string;
  name: string;
  solved: number;
  lastSolvedAt: number | null;
  attempts: number;
  /** Server time until another submission is accepted. */
  wrongUntil: number;
  /** Seal letters earned so far, in collection order. */
  seals: string[];
}

export interface HuntView {
  id: string;
  startsAt: number;
  endsAt: number;
  /** The host requested a scored round. Coins still need two hunters or a solo completion. */
  scored: boolean;
  players: HuntPlayer[];
}

export interface HuntResult {
  id: string;
  name: string;
  place: number | null;
  solved: number;
  timeMs: number | null;
  left: boolean;
  coins: number;
}

export interface HuntResults {
  id: string;
  /** The host requested a scored round, even if no award was possible. */
  requestedScored: boolean;
  scored?: boolean;
  reason: "complete" | "time-limit" | "host-ended" | "abandoned";
  competitive: boolean;
  clueCount: number;
  standings: HuntResult[];
}

export interface HuntSummary {
  id: string;
  phase: "countdown" | "hunting";
  scored: boolean;
  players: number;
  finished: number;
}

export interface HuntSolution {
  kind: HuntPuzzleKind;
  values: readonly (number | boolean | string)[];
}

export type HuntAction =
  | { action: "solve"; huntId: string; stageId: string; solution: HuntSolution; chips: string[] }
  | { action: "leave"; huntId: string };

export type HuntAttemptReason = "answer" | "distance" | "locked" | "closed" | "chips";

/** A tiny acknowledgement sent only to the submitting hunter. */
export interface HuntAttemptResult {
  huntId: string;
  stageId: string;
  ok: boolean;
  reason?: HuntAttemptReason;
  solved: number;
  seals: string[];
  attempts: number;
  wrongUntil: number;
}
