import type { FloorId } from "./constants";
import { CARD_GAMES } from "./cardGames";
import { CUP_CATCH } from "./cupCatch";
import { FIREWALL_FLOOR } from "./firewallFloor";

export const COFFEE_CORNER = { x: 7.3, z: 4.2, width: 1.05, depth: 0.62, topY: 0.92 } as const;

export const DESK_GOLF = {
  x: 4.86,
  entranceZ: -1.12,
  nearZ: -1.86,
  farZ: -5.8,
  halfWidth: 0.91,
  ballRadius: 0.056,
  cupRadius: 0.135,
  holes: [
    { tee: [0, -2.21], cup: [0.23, -5.19], bumpers: [[-0.51, -3.72, 0.23]] },
    { tee: [-0.35, -2.30], cup: [-0.26, -5.28], bumpers: [[-0.29, -4.01, 0.28], [0.57, -4.68, 0.19]] },
    { tee: [0.30, -2.23], cup: [-0.33, -5.22], bumpers: [[0.12, -3.35, 0.22], [-0.39, -4.45, 0.22], [0.48, -4.82, 0.18]] },
    { tee: [-0.54, -2.25], cup: [0.48, -5.24], bumpers: [[0.34, -3.55, 0.23], [-0.35, -4.37, 0.27]] },
    { tee: [0.47, -2.34], cup: [0.32, -5.33], bumpers: [[-0.50, -3.19, 0.19], [0.44, -3.91, 0.30], [-0.31, -4.76, 0.24]] },
  ],
} as const;

interface SoloStation {
  title: string;
  sign: string;
  floor: FloorId | null;
  x: number;
  z: number;
}

export const SOLO_GAMES = {
  "cup-catch": { title: "Water Cooler Cup Catch", sign: "CUP CATCH", floor: 1, x: CUP_CATCH.x, z: CUP_CATCH.z + 0.72 },
  "coffee-pour": { title: "Coffee Corner Pour-Off", sign: "COFFEE POUR-OFF", floor: 1, x: COFFEE_CORNER.x, z: COFFEE_CORNER.z + 1 },
  "desk-golf": { title: "Desk Golf", sign: "DESK GOLF", floor: 3, x: DESK_GOLF.x, z: DESK_GOLF.entranceZ },
  "swag-sprint": { title: "Swag Box Sprint", sign: "SWAG BOX SPRINT", floor: 2, x: 8.45, z: -4.94 },
  "sticker-flick": { title: "Sticker Flick", sign: "STICKER FLICK", floor: 2, x: 10.07, z: -5.48 },
  "rc-race": { title: "Office RC Grand Prix", sign: "RC GRAND PRIX", floor: 1, x: 1.81, z: -1.35 },
  "firewall-floor": {
    title: FIREWALL_FLOOR.title,
    sign: FIREWALL_FLOOR.sign,
    floor: null, // Game Lab only
    x: FIREWALL_FLOOR.x,
    z: FIREWALL_FLOOR.z,
  },
} as const satisfies Record<string, SoloStation>;

export type SoloGameId = keyof typeof SOLO_GAMES;
export type StationGameId = Exclude<SoloGameId, "desk-golf">;
export const SOLO_GAME_IDS = Object.keys(SOLO_GAMES) as SoloGameId[];

export interface ActivityMount {
  x: number;
  z: number;
  height: number;
  width: number;
  depth: number;
  yaw?: number;
  bench?: true;
  eye?: readonly [number, number, number];
  focus?: readonly [number, number, number];
  /** Minimum framing aspect, keeping wide workstations visible on phones. */
  framingAspect?: number;
}

export const ACTIVITY_MOUNTS: Record<StationGameId, ActivityMount> = {
  "cup-catch": { x: CUP_CATCH.x, z: CUP_CATCH.z, height: CUP_CATCH.trayY, width: CUP_CATCH.width, depth: CUP_CATCH.depth,
    eye: [0, 0.78, 1.78], focus: [0, 0.54, 0.05] },
  "coffee-pour": { x: COFFEE_CORNER.x + 0.18, z: COFFEE_CORNER.z - 0.025, height: COFFEE_CORNER.topY,
    width: COFFEE_CORNER.width, depth: COFFEE_CORNER.depth, eye: [0, 0.69, 0.69], focus: [0, 0.08, 0.04] },
  "swag-sprint": { x: 6.64, z: -6.28, height: 0.82, width: 1.28, depth: 0.60, bench: true,
    eye: [0, 0.76, 1.18], focus: [0, 0.10, 0], framingAspect: 1.4 },
  "sticker-flick": { x: 10.04, z: -6.20, height: 0.87, width: 1.20, depth: 0.60, bench: true, focus: [0, 0.29, 0] },
  "rc-race": { x: 2.10, z: -2.32, height: 0, width: 1.72, depth: 1.22 },
  "firewall-floor": {
    x: FIREWALL_FLOOR.x,
    z: FIREWALL_FLOOR.z,
    height: 0.02,
    width: FIREWALL_FLOOR.columns * FIREWALL_FLOOR.tile,
    depth: FIREWALL_FLOOR.rows * FIREWALL_FLOOR.tile,
    eye: [0, 4.25, 4.75],
    focus: [0, 0, -0.25],
    framingAspect: 1.0,
  },
};

export function isSoloGame(id: string | null): id is SoloGameId {
  return id !== null && Object.hasOwn(SOLO_GAMES, id);
}

/** Walk-up games that lose power along with the hosted rounds. */
export const GAME_STATIONS: ReadonlyMap<string, string> = new Map([
  ...SOLO_GAME_IDS.map(id => [id, SOLO_GAMES[id].title] as const),
  ["basketball", "Basketball"],
  ["copier", "Paper Jam (copier)"],
  ...Object.values(CARD_GAMES).map(({ stationId, title }) => [stationId, title] as const),
]);

export function isGameStation(id: string | null): boolean {
  return id !== null && GAME_STATIONS.has(id);
}
