import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BASEMENT_FLOOR, DISCO_FLOOR, GROUND_FLOOR, floorCode, type FloorId } from "@shared/constants";
import { CARD_TABLE, ELEVATOR, OFFICE_LEVELS, wallSegments, type FloorDef, type PropDef, type WallRun } from "@shared/world";
import { FIREWALL_FLOOR, firewallTilePosition } from "@shared/firewallFloor";
import { SWAG_ITEMS, type SwagItemId } from "@shared/activities";
import { BASKETBALL } from "@shared/basketball";
import { CUP_CATCH } from "@shared/cupCatch";
import { COFFEE_CORNER, DESK_GOLF, SOLO_GAMES } from "@shared/soloGames";
import { loadCardArtwork } from "./cardArtwork";
import { CRT_HEIGHT, CRT_WIDTH } from "../computerView";
import { COPIER_SCREEN_HEIGHT, COPIER_SCREEN_WIDTH } from "../copierView";
import { makeBasementFloor, makeLinoFloor, makeRugTexture, type OfficeMaterials } from "./officeAssets";
import { KitchenScene } from "./KitchenScene";
import { MaintenanceScene } from "./MaintenanceScene";
import { DiscoScene, discoMaterials } from "./DiscoScene";
import { rackById, SERVER_RACKS } from "@shared/maintenance";
import { PHOTO_BOOTH } from "@shared/photoBooth";
import { DRILL_RACK_ID } from "@shared/serverDrill";

const EVENT_LABELS: Record<string, string> = {
  "poster-bullpen": "PROJECT DESKS",
  "break-poster": "COFFEE CORNER",
  "michael-poster": "THIS DOT HQ",
  "manager-label": "DEMO ROOM",
  "conference-label": "CONFERENCE ROOM",
};

export interface ComputerScreen {
  mesh: THREE.Mesh;
  center: THREE.Vector3;
  normal: THREE.Vector3;
  right: THREE.Vector3;
}

/** The copier's control-panel display, used to dock the Paper Jam game. */
export interface CopierScreen {
  mesh: THREE.Mesh;
  center: THREE.Vector3;
  normal: THREE.Vector3;
  right: THREE.Vector3;
}

export interface OfficeBuild {
  group: THREE.Group;
  dispose(): void;
  shadowLight: THREE.DirectionalLight;
  occluders: THREE.Mesh[];
  computerScreens: ReadonlyMap<string, ComputerScreen>;
  copierScreen: CopierScreen | null;
  elevatorDoor: THREE.Mesh | null;
  photoBooth: THREE.Group | null;
  kitchen: KitchenScene | null;
  /** Kept whole so the fridge close-up can hide the label, frame and posts together. */
  shuffleboardSign: THREE.Group | null;
  golfSign: THREE.Group | null;
  /** Idle deck and felt, replaced by the interactive board while seated. */
  cardTableDisplay: THREE.Group | null;
  rcPitMount: THREE.Group | null;
  /** Hinged doors for the drill rack, keyed by rack id. */
  serverDoors: ReadonlyMap<string, THREE.Group>;
  maintenance: MaintenanceScene;
  disco: DiscoScene | null;
  /** Placard label faces, faded when they cover the local player. */
  placards: ReadonlyArray<THREE.Mesh | THREE.Sprite>;
}

type Material = THREE.Material;

const addMesh = (
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: Material,
  x = 0,
  y = 0,
  z = 0,
  shadow = true,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Mesh => {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = shadow;
  mesh.receiveShadow = shadow;
  parent.add(mesh);
  return mesh;
};

const box = (
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  material: Material,
  x = 0,
  y = 0,
  z = 0,
  shadow = true,
  rx = 0,
  ry = 0,
  rz = 0,
) => addMesh(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z, shadow, rx, ry, rz);

const rounded = (
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  radius: number,
  material: Material,
  x = 0,
  y = 0,
  z = 0,
  shadow = true,
  rx = 0,
  ry = 0,
  rz = 0,
) =>
  addMesh(
    parent,
    new RoundedBoxGeometry(w, h, d, 2, radius),
    material,
    x,
    y,
    z,
    shadow,
    rx,
    ry,
    rz,
  );

const cyl = (
  parent: THREE.Object3D,
  top: number,
  bottom: number,
  h: number,
  material: Material,
  x = 0,
  y = 0,
  z = 0,
  shadow = true,
  segments = 12,
  rx = 0,
  ry = 0,
  rz = 0,
) =>
  addMesh(
    parent,
    new THREE.CylinderGeometry(top, bottom, h, segments),
    material,
    x,
    y,
    z,
    shadow,
    rx,
    ry,
    rz,
  );

const sphere = (
  parent: THREE.Object3D,
  radius: number,
  material: Material,
  x = 0,
  y = 0,
  z = 0,
  shadow = true,
) => addMesh(parent, new THREE.SphereGeometry(radius, 16, 12), material, x, y, z, shadow);

function buildCutawayWall(
  group: THREE.Group,
  mats: OfficeMaterials,
  wall: WallRun,
  basement: boolean,
): void {
  const alongX = wall.axis === "x";
  // The backdrop faces the centre of the office. A plane is used instead of a
  // box so the exterior side is a backface and never shows in the diorama view.
  const inward = wall.at >= 0 ? -1 : 1;
  const face = wall.at + (inward * wall.thickness) / 2;
  const rotationY = alongX
    ? (inward > 0 ? 0 : Math.PI)
    : (inward > 0 ? Math.PI / 2 : -Math.PI / 2);
  const surface = basement ? mats.basementWall : mats.wall;
  const plane = (
    length: number,
    height: number,
    material: Material,
    along: number,
    y: number,
    inset: number,
  ) => {
    const position = face + inward * inset;
    return addMesh(
      group,
      new THREE.PlaneGeometry(length, height),
      material,
      alongX ? along : position,
      y,
      alongX ? position : along,
      false,
      0,
      rotationY,
    );
  };

  for (const segment of wallSegments(wall)) {
    const length = segment.end - segment.start;
    if (length <= 0.01) continue;
    const mid = (segment.start + segment.end) / 2;
    plane(length, wall.height, surface, mid, wall.height / 2, 0);
    if (!basement) {
      if (wall.style === "wall") {
        plane(length - 0.015, 0.68, mats.wallSage, mid, 0.437, 0.008);
        plane(length - 0.015, 0.032, mats.wallWarm, mid, 0.79, 0.016);
      }
      plane(length - 0.015, 0.10, mats.trim, mid, 0.05, 0.012);
      plane(length, 0.033, mats.wallWarm, mid, wall.height - 0.0165, 0.012);
    }
  }
}

function buildWalls(
  group: THREE.Group,
  mats: OfficeMaterials,
  walls: readonly WallRun[],
  occluders: THREE.Mesh[],
  basement: boolean,
): void {
  for (const wall of walls) {
    if (wall.cutaway) {
      buildCutawayWall(group, mats, wall, basement);
      continue;
    }
    const alongX = wall.axis === "x";
    const wallPiece = (
      w: number, h: number, d: number, material: Material,
      along: number, y: number, offset = 0, shadow = true,
    ) => box(
      group, alongX ? w : d, h, alongX ? d : w, material,
      alongX ? along : wall.at + offset, y, alongX ? wall.at + offset : along, shadow,
    );

    for (const segment of wallSegments(wall)) {
      const length = segment.end - segment.start;
      if (length <= 0.01) continue;
      const mid = (segment.start + segment.end) / 2;
      if (wall.style === "glass") {
        const panes = Math.max(1, Math.ceil(length / 1.8));
        for (let i = 0; i < panes; i += 1) {
          const width = length / panes;
          const position = segment.start + (i + 0.5) * width;
          wallPiece(width - 0.04, wall.height - 0.11, 0.027, mats.glass, position, wall.height / 2, 0, false);
          wallPiece(width - 0.05, 0.29, 0.045, basement ? mats.darkMetal : mats.wallSage, position, 0.19);
        }
        for (let i = 0; i <= panes; i += 1) {
          wallPiece(0.045, wall.height, 0.065, mats.frame, segment.start + i * length / panes, wall.height / 2);
        }
        for (const y of [0.039, 0.346, wall.height]) {
          wallPiece(length, 0.05, 0.07, mats.frame, mid, y);
        }
        continue;
      }

      const reception = wall.id === "reception-back";
      const material = basement ? mats.basementWall : reception || wall.style === "half" ? mats.wallSage : mats.wall;
      const windows = (wall.windows ?? []).filter(([from, to]) => from >= segment.start && to <= segment.end);
      if (windows.length === 0) {
        const mesh = wallPiece(length, wall.height, wall.thickness, material, mid, wall.height / 2);
        if (wall.style === "wall") occluders.push(mesh);
      } else {
        // The shell still blocks the chase camera. The render geometry has real
        // openings so the north light can cast window and mullion shadows.
        const bounds = wallPiece(length, wall.height, wall.thickness, material, mid, wall.height / 2, 0, false);
        bounds.visible = false;
        occluders.push(bounds);

        const sill = 0.91;
        const lintel = 2.38;
        wallPiece(length, sill, wall.thickness, material, mid, sill / 2);
        wallPiece(length, wall.height - lintel, wall.thickness, material, mid, (lintel + wall.height) / 2);
        let start = segment.start;
        for (const [from, to] of windows) {
          if (from > start) wallPiece(from - start, lintel - sill, wall.thickness, material, (start + from) / 2, (sill + lintel) / 2);
          start = to;
          const width = to - from;
          const center = (from + to) / 2;
          const trim = wall.thickness / 2 + 0.012;
          addMesh(group, new THREE.PlaneGeometry(width, lintel - sill), mats.sky,
            alongX ? center : wall.at - wall.thickness / 2, (sill + lintel) / 2,
            alongX ? wall.at - wall.thickness / 2 : center, false, 0, alongX ? 0 : Math.PI / 2);
          wallPiece(width + 0.16, 0.064, 0.29, mats.wallWarm, center, sill, 0.043);
          wallPiece(width + 0.07, 0.084, 0.11, mats.wallWarm, center, lintel, trim);
          for (let i = 0; i <= 2; i += 1) {
            wallPiece(i === 1 ? 0.045 : 0.076, lintel - sill, 0.11, mats.wallWarm, from + i * width / 2, (sill + lintel) / 2, trim);
          }
          wallPiece(width, 0.034, 0.095, mats.wallWarm, center, 1.68, trim);
          for (let i = 0; i < 7; i += 1) {
            wallPiece(width - 0.14, 0.024, 0.069, mats.paper, center, lintel - 0.1 - i * 0.058, trim + 0.066);
          }
        }
        if (segment.end > start) wallPiece(segment.end - start, lintel - sill, wall.thickness, material, (start + segment.end) / 2, (sill + lintel) / 2);
      }

      wallPiece(length - 0.015, 0.10, wall.thickness + 0.047, mats.trim, mid, 0.05);
      wallPiece(length, 0.066, wall.thickness + 0.036, basement ? mats.darkMetal : mats.wallWarm, mid, wall.height);
      if (wall.style === "wall") {
        const paneling = basement ? mats.darkMetal : reception ? mats.wood : mats.wallSage;
        wallPiece(length - 0.015, 0.68, wall.thickness + 0.021, paneling, mid, 0.437);
        wallPiece(length - 0.015, 0.032, wall.thickness + 0.045, basement ? mats.metal : reception ? mats.woodDark : mats.wallWarm, mid, 0.79);
      }
    }

    for (const [from, to] of wall.doors ?? []) {
      const frame = wall.style === "glass" ? mats.frame : mats.trim;
      for (const along of [from, to]) {
        wallPiece(0.063, wall.height - 0.1, 0.1, frame, along, (wall.height - 0.1) / 2);
      }
      wallPiece(to - from, 0.1, 0.13, frame, (from + to) / 2, wall.height - 0.06);
      wallPiece(to - from, 0.016, 0.34, mats.metal, (from + to) / 2, 0.011, 0, false);
    }
  }
}

function buildFloor(group: THREE.Group, mats: OfficeMaterials, surfaces: readonly FloorDef[], basement: boolean): void {
  // Diorama base.
  rounded(group, 23.6, 0.32, 19.0, 0.07, mats.stage, 0, -0.2, 0.15);
  box(group, 22.22, 0.073, 0.079, basement ? mats.darkMetal : mats.woodDark, 0, -0.031, 8.5);

  let lino: THREE.MeshStandardMaterial | undefined;
  let serverTiles: THREE.MeshStandardMaterial | undefined;
  const materials = {
    carpet: mats.carpetFloor,
    wood: mats.woodFloor,
    operations: mats.operationsFloor,
    get lino() { return lino ??= makeLinoFloor(); },
    get basement() { return serverTiles ??= makeBasementFloor(); },
  };
  for (const floor of surfaces) {
    const plane = addMesh(
      group,
      new THREE.PlaneGeometry(floor.w, floor.d),
      materials[floor.material],
      floor.x + floor.w / 2,
      floor.id === "main" ? 0 : 0.007,
      floor.z + floor.d / 2,
      false,
      -Math.PI / 2,
    );
    plane.receiveShadow = true;
  }
}

/**
 * The roof is a single downward-facing plane. From the diorama camera above
 * the office it is a backface and is culled, keeping the dollhouse view open;
 * first-person cameras inside the office still see a finished ceiling.
 */
function buildCeiling(group: THREE.Group, mats: OfficeMaterials, basement: boolean): void {
  const ceiling = addMesh(
    group,
    new THREE.PlaneGeometry(21.8, 16.8),
    basement ? mats.darkMetal : mats.ceiling,
    0,
    2.8,
    -0.5,
    false,
    Math.PI / 2,
  );
  // Repeat the wall texture at roughly one-metre tiles instead of stretching
  // it once across the whole floor plate.
  const uv = ceiling.geometry.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * 7, uv.getY(i) * 9.6);
  uv.needsUpdate = true;
}

/** A CRT and keyboard with the working side facing local -Z. */
function buildComputer(
  parent: THREE.Group,
  mats: OfficeMaterials,
  x: number,
  y: number,
  z: number,
  rotation = 0,
  dark = false,
): THREE.Mesh {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotation;
  parent.add(g);
  const plastic = dark ? mats.darkMetal : mats.white;
  const keys = dark ? mats.fabricGray : mats.paper;
  rounded(g, 0.28, 0.035, 0.19, 0.012, plastic, 0, 0.018, 0.015);
  cyl(g, 0.08, 0.105, 0.075, plastic, 0, 0.067, 0.02, true, 8);
  rounded(g, 0.37, 0.29, 0.29, 0.045, plastic, 0, 0.235, 0.048);
  rounded(g, 0.46, 0.35, 0.105, 0.028, plastic, 0, 0.249, -0.117);
  rounded(g, 0.388, 0.267, 0.018, 0.016, mats.darkMetal, 0, 0.263, -0.174);
  const screen = addMesh(g, new THREE.PlaneGeometry(CRT_WIDTH, CRT_HEIGHT), mats.desktop, 0, 0.263, -0.185, false, 0, Math.PI);
  box(g, 0.022, 0.007, 0.008, mats.plant, 0.155, 0.099, -0.172, false);
  for (let i = 0; i < 4; i += 1) {
    box(g, 0.23 - i * 0.015, 0.01, 0.007, mats.fabricGray, 0, 0.31 - i * 0.025, 0.193, false);
  }
  rounded(g, 0.42, 0.026, 0.145, 0.009, plastic, 0, 0.014, -0.292, true, 0.07);
  for (const zRow of [-0.338, -0.314, -0.29, -0.266]) {
    for (let i = 0; i < 10; i += 1) {
      box(g, 0.03, 0.008, 0.016, keys, -0.174 + i * 0.038, 0.031 + (zRow + 0.292) * 0.07, zRow, false);
    }
  }
  rounded(g, 0.064, 0.028, 0.099, 0.012, plastic, -0.285, 0.015, -0.28, true, 0, 0.13);
  return screen;
}

function buildPaperwork(
  g: THREE.Group,
  mats: OfficeMaterials,
  x: number,
  y: number,
  z: number,
  rotation: number,
  cover: Material,
): void {
  box(g, 0.32, 0.016, 0.23, cover, x, y + 0.008, z, false, 0, rotation);
  box(g, 0.264, 0.016, 0.19, mats.paper, x, y + 0.021, z, false, 0, rotation + 0.12);
  box(g, 0.13, 0.002, 0.022, mats.fabricGray, x, y + 0.03, z - 0.023, false, 0, rotation + 0.12);
}

function buildPhone(parent: THREE.Group, mats: OfficeMaterials, x: number, y: number, z: number, rotation: number): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotation;
  parent.add(g);
  rounded(g, 0.25, 0.08, 0.21, 0.02, mats.darkMetal, 0, 0.045, 0, true, 0.14);
  rounded(g, 0.064, 0.065, 0.232, 0.025, mats.black, -0.084, 0.108, 0, true, 0.12);
  box(g, 0.104, 0.01, 0.036, mats.screen, 0.031, 0.087, 0.052, false);
  for (let i = 0; i < 12; i += 1) {
    box(g, 0.021, 0.008, 0.015, mats.fabricGray, -0.002 + (i % 3) * 0.035, 0.09, -0.007 - Math.floor(i / 3) * 0.021, false);
  }
}

function buildDeskLamp(g: THREE.Group, mats: OfficeMaterials, x: number, y: number, z: number): void {
  cyl(g, 0.08, 0.091, 0.021, mats.darkMetal, x, y + 0.011, z, true, 12);
  const arm = new THREE.CatmullRomCurve3([
    new THREE.Vector3(x, y + 0.021, z), new THREE.Vector3(x, y + 0.223, z),
    new THREE.Vector3(x + 0.047, y + 0.314, z - 0.025), new THREE.Vector3(x + 0.135, y + 0.313, z - 0.047),
  ]);
  addMesh(g, new THREE.TubeGeometry(arm, 10, 0.012, 8, false), mats.darkMetal);
  cyl(g, 0.05, 0.087, 0.071, mats.fabricGreen, x + 0.135, y + 0.287, z - 0.051, true, 12, 0.18, 0, 0.31);
  cyl(g, 0.078, 0.078, 0.009, mats.paper, x + 0.145, y + 0.253, z - 0.057, false, 12, 0.18, 0, 0.31);
}

function buildDesk(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): THREE.Mesh {
  const w = prop.w ?? 2.0;
  const d = prop.d ?? 1.0;
  const boss = prop.variant === "boss";
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  g.rotation.y = prop.rotation ?? 0;
  group.add(g);

  const top = 0.79;
  const frame = boss ? mats.woodDark : mats.darkMetal;
  const cabinetX = w / 2 - 0.32;
  rounded(g, w, 0.068, d, 0.024, boss ? mats.woodDark : mats.woodLight, 0, top - 0.034, 0);
  box(g, w - 0.1, boss ? 0.56 : 0.31, 0.035, boss ? mats.wood : mats.fabricGray, 0, boss ? 0.4 : 0.55, d / 2 - 0.065);
  box(g, w - 0.11, 0.035, 0.045, frame, 0, 0.39, d / 2 - 0.068);
  if (boss) {
    box(g, 0.11, 0.71, d - 0.11, frame, -w / 2 + 0.09, 0.37, 0);
  } else {
    for (const z of [-d / 2 + 0.12, d / 2 - 0.12]) {
      box(g, 0.046, 0.71, 0.051, frame, -w / 2 + 0.092, 0.37, z);
    }
    box(g, 0.05, 0.045, d - 0.17, frame, -w / 2 + 0.092, 0.152, 0);
  }

  rounded(g, 0.48, 0.65, d - 0.19, 0.019, boss ? mats.woodDark : mats.metal, cabinetX, 0.36, 0.027);
  for (const [y, height] of [[0.202, 0.28], [0.425, 0.15], [0.588, 0.14]]) {
    const front = -d / 2 + 0.122;
    box(g, 0.44, height, 0.027, boss ? mats.wood : mats.white, cabinetX, y, front);
    box(g, 0.11, 0.022, 0.027, frame, cabinetX, y + 0.043, front - 0.017);
  }

  const jim = prop.variant === "jim";
  const dwight = prop.variant === "dwight";
  const darkComputer = jim || prop.variant === "qa" || prop.variant === "support";
  const screen = buildComputer(g, mats, boss ? -0.38 : -0.15, top, 0.07, jim ? -0.18 : 0.13, darkComputer);
  if (boss) {
    box(g, 0.55, 0.009, 0.31, mats.leather, 0.36, top + 0.004, -0.1);
    buildPhone(g, mats, 0.77, top, 0.04, -0.19);
    buildPaperwork(g, mats, 0.32, top + 0.009, -0.12, 0.09, mats.red);
  } else if (dwight) {
    buildDeskLamp(g, mats, -0.72, top, 0.19);
    buildPaperwork(g, mats, 0.58, top, -0.18, -0.09, mats.plantDark);
    buildPaperwork(g, mats, 0.59, top + 0.031, -0.16, 0.17, mats.orange);
    cyl(g, 0.054, 0.04, 0.105, mats.red, 0.63, top + 0.052, 0.23);
    for (const [x, z, tilt] of [[0.61, 0.22, -0.12], [0.65, 0.24, 0.18], [0.63, 0.2, 0.08]]) {
      cyl(g, 0.008, 0.008, 0.15, mats.gold, x, top + 0.089, z, false, 6, 0, 0, tilt);
    }
  } else if (jim) {
    buildPaperwork(g, mats, 0.53, top, -0.15, -0.24, mats.blue);
    buildCup(g, mats, 0.53, top, 0.25, mats.blue);
    rounded(g, 0.21, 0.05, 0.067, 0.012, mats.red, 0.8, top + 0.025, 0.12, true, 0, 0.28);
  } else if (prop.variant === "accounts") {
    buildPaperwork(g, mats, 0.57, top, -0.2, 0.19, mats.plantDark);
    for (let i = 0; i < 3; i += 1) {
      const x = 0.44 + i * 0.122;
      box(g, 0.108, 0.24 + i * 0.031, 0.178, [mats.blue, mats.fabricTeal, mats.red][i], x, top + 0.12 + i * 0.0155, 0.242);
      box(g, 0.056, 0.053, 0.004, mats.paper, x, top + 0.173, 0.333, false);
    }
    buildCup(g, mats, -0.72, top, 0.12, mats.mug);
  } else if (prop.variant === "qa") {
    for (let i = 0; i < 2; i += 1) {
      const y = top + i * 0.071;
      box(g, 0.39, 0.038, 0.257, mats.darkMetal, 0.63, y + 0.019, 0.208);
      box(g, 0.317, 0.016, 0.206, mats.paper, 0.617, y + 0.044, 0.219, false, 0, i * 0.07);
      for (const side of [-1, 1]) {
        box(g, 0.027, 0.076, 0.253, mats.darkMetal, 0.63 + side * 0.18, y + 0.038, 0.208);
      }
    }
    buildPaperwork(g, mats, 0.58, top, -0.183, 0.13, mats.orange);
    buildCup(g, mats, -0.72, top, 0.12, mats.mug);
  } else {
    buildPhone(g, mats, 0.67, top, 0.19, -0.16);
    buildPaperwork(g, mats, 0.55, top, -0.22, 0.21, darkComputer ? mats.fabricTeal : mats.red);
    buildCup(g, mats, -0.72, top, 0.15, darkComputer ? mats.mug : mats.fabricTeal);
  }
  return screen;
}

function buildChair(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  g.rotation.y = prop.rotation ?? 0;
  group.add(g);
  const fabric = prop.variant === "teal" ? mats.fabricTeal : prop.variant === "green" ? mats.fabricGreen : mats.fabricGray;
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2;
    const base = new THREE.Group();
    base.rotation.y = a;
    g.add(base);
    box(base, 0.046, 0.032, 0.215, mats.darkMetal, 0, 0.07, 0.12, true, 0.12);
    cyl(base, 0.041, 0.041, 0.041, mats.black, 0, 0.041, 0.248, true, 10, 0, 0, Math.PI / 2);
  }
  cyl(g, 0.029, 0.029, 0.35, mats.metal, 0, 0.23, 0, true, 8);
  cyl(g, 0.049, 0.049, 0.14, mats.darkMetal, 0, 0.155, 0, true, 8);
  rounded(g, 0.445, 0.054, 0.425, 0.017, mats.darkMetal, 0, 0.408, 0);
  rounded(g, 0.43, 0.091, 0.416, 0.037, fabric, 0, 0.453, 0.014);
  box(g, 0.08, 0.28, 0.052, mats.darkMetal, 0, 0.519, -0.16, true, 0.16);
  rounded(g, 0.403, 0.393, 0.07, 0.031, mats.darkMetal, 0, 0.683, -0.202, true, -0.14);
  rounded(g, 0.372, 0.358, 0.073, 0.032, fabric, 0, 0.686, -0.164, true, -0.14);
  for (const side of [-1, 1]) {
    box(g, 0.034, 0.18, 0.045, mats.darkMetal, side * 0.215, 0.497, -0.06, true, -0.16, 0, side * 0.18);
    rounded(g, 0.065, 0.04, 0.238, 0.012, mats.black, side * 0.232, 0.585, 0.019);
  }
}

function buildPartition(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const w = prop.w ?? 2.1;
  const d = prop.d ?? 0.08;
  const h = prop.h ?? 1.35;
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  g.rotation.y = prop.rotation ?? 0;
  group.add(g);
  box(g, w - 0.06, 0.12, d, mats.darkMetal, 0, 0.09, 0);
  box(g, w - 0.04, h - 0.24, d, mats.fabricTeal, 0, h / 2 + 0.055, 0);
  box(g, w, 0.042, d + 0.016, mats.metal, 0, h - 0.09, 0);
  box(g, w, 0.036, d + 0.028, mats.darkMetal, 0, h, 0);
  for (const side of [-1, 1]) {
    box(g, 0.045, h, d + 0.016, mats.darkMetal, side * (w - 0.047) / 2, h / 2, 0);
  }
  box(g, 0.026, h - 0.24, d + 0.008, mats.metal, 0, h / 2 + 0.055, 0);

  const left = prop.x <= -3.8;
  const paperZ = d / 2 + 0.006;
  box(g, 0.245, 0.31, 0.007, mats.paper, left ? -0.56 : 0.48, 1.02, paperZ, false, 0, 0, left ? 0.09 : -0.1);
  box(g, 0.076, 0.074, 0.01, mats.orange, left ? -0.3 : 0.72, 1.11, paperZ, false, 0, 0, -0.1);
  for (let i = 0; i < 4; i += 1) {
    box(g, 0.11 + (i % 2) * 0.038, 0.009, 0.007, mats.fabricGray, left ? -0.565 : 0.48, 1.09 - i * 0.032, paperZ + 0.005, false);
  }
}

function buildReception(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  const w = prop.w ?? 4.4;
  const d = prop.d ?? 1.0;
  const surface = 0.817;
  rounded(g, w, 0.76, d - 0.08, 0.048, mats.woodDark, 0, 0.414, -0.015);
  rounded(g, w - 0.1, 0.075, d - 0.18, 0.023, mats.trim, 0, 0.052, -0.015);
  rounded(g, w, 0.069, d - 0.075, 0.023, mats.woodLight, 0, surface - 0.0345, -0.015);

  for (const x of [-w * 0.33, 0, w * 0.33]) {
    rounded(g, w * 0.31, 0.59, 0.042, 0.016, mats.wood, x, 0.418, d / 2 - 0.06);
  }
  box(g, w - 0.08, 0.255, 0.15, mats.woodDark, 0, 0.921, d / 2 - 0.101);
  rounded(g, w, 0.06, 0.285, 0.029, mats.receptionTop, 0, 1.073, d / 2 - 0.145);
  for (const side of [-1, 1]) {
    rounded(g, 0.21, 0.084, d - 0.3, 0.02, mats.receptionTop, side * (w / 2 - 0.11), 0.89, -0.062);
  }
  buildComputer(g, mats, -0.73, surface, -0.02, -0.12);
  buildPhone(g, mats, 0.63, surface, -0.15, Math.PI + 0.15);
  buildPaperwork(g, mats, 1.35, surface, -0.155, -0.19, mats.blue);

  cyl(g, 0.062, 0.069, 0.017, mats.black, -0.22, 1.111, d / 2 - 0.13, false);
  const bell = sphere(g, 0.058, mats.gold, -0.22, 1.124, d / 2 - 0.13);
  bell.scale.y = 0.65;
  cyl(g, 0.013, 0.013, 0.024, mats.metal, -0.22, 1.166, d / 2 - 0.13, false);
  const clipboard = 1.45;
  box(g, 0.32, 0.016, 0.222, mats.woodDark, clipboard, 1.109, 0.35, false, 0, 0.06);
  box(g, 0.25, 0.006, 0.184, mats.paper, clipboard, 1.119, 0.35, false, 0, 0.06);
  box(g, 0.086, 0.009, 0.025, mats.metal, clipboard, 1.124, 0.273, false, 0, 0.06);
  buildFoliage(g, mats, -1.64, surface, -0.036, 0.4);
  buildReceptionGarland(g, mats, w, d);
}

function buildReceptionGarland(group: THREE.Group, mats: OfficeMaterials, width: number, depth: number): void {
  const span = width * 0.41;
  for (const start of [-span, 0]) {
    const points = Array.from({ length: 17 }, (_, i) => {
      const t = i / 16;
      return new THREE.Vector3(start + span * t, 0.982 - Math.sin(t * Math.PI) * 0.235, depth / 2 + 0.017);
    });
    const swag = new THREE.CatmullRomCurve3(points);
    addMesh(group, new THREE.TubeGeometry(swag, 24, 0.04, 8), mats.plantDark, 0, 0, 0, false);
    for (const [i, point] of points.entries()) {
      const sprig = sphere(group, 0.058, i % 3 === 0 ? mats.plant : mats.plantDark,
        point.x, point.y, point.z, false);
      sprig.scale.set(1.55, 0.65, 0.8);
      const tangent = swag.getTangent(i / 16);
      sprig.rotation.z = Math.atan2(tangent.y, tangent.x) + (i % 2 ? 0.48 : -0.48);
      if (i % 4 === 2) {
        sphere(group, 0.035, i % 8 === 2 ? mats.red : mats.gold, point.x, point.y - 0.025, point.z + 0.044, false);
      }
    }
  }
}

function buildModernMonitor(parent: THREE.Group, mats: OfficeMaterials, x: number, top: number, z: number): void {
  box(parent, 0.27, 0.035, 0.22, mats.darkMetal, x, top + 0.018, z);
  box(parent, 0.06, 0.18, 0.057, mats.metal, x, top + 0.12, z);
  rounded(parent, 0.81, 0.48, 0.065, 0.025, mats.black, x, top + 0.4, z);
  addMesh(parent, new THREE.PlaneGeometry(0.76, 0.41), mats.screenTexture, x, top + 0.41, z + 0.036, false);
}

function copierDisplayTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 144;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#0c1712";
    context.fillRect(0, 0, 256, 144);
    context.fillStyle = "#163328";
    context.fillRect(0, 0, 256, 38);
    context.fillStyle = "#b6e5af";
    context.font = "700 21px 'Courier New', monospace";
    context.textAlign = "left";
    context.textBaseline = "middle";
    context.fillText("PAPER JAM", 14, 20);
    context.fillStyle = "#6ea583";
    context.font = "10px 'Courier New', monospace";
    context.fillText("COPY DEPT. 001", 160, 20);
    context.strokeStyle = "#376b50";
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(30, 82);
    context.lineTo(226, 82);
    context.stroke();
    for (const x of [76, 132, 188]) {
      context.fillStyle = "#7b9c8b";
      context.beginPath();
      context.arc(x, 67, 8, 0, Math.PI * 2);
      context.fill();
      context.beginPath();
      context.arc(x, 97, 8, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "#2a4538";
      context.beginPath();
      context.arc(x, 67, 3, 0, Math.PI * 2);
      context.fill();
      context.beginPath();
      context.arc(x, 97, 3, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = "#f2ecd8";
    context.fillRect(48, 74, 34, 22);
    context.fillStyle = "#a49f8d";
    context.fillRect(54, 80, 20, 2);
    context.fillRect(54, 86, 16, 2);
    context.fillStyle = "#79bd90";
    context.font = "11px 'Courier New', monospace";
    context.fillText("PRESS START", 90, 128);
    context.fillStyle = "#c9dba9";
    context.beginPath();
    context.arc(222, 126, 5, 0, Math.PI * 2);
    context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildCopier(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  g.rotation.y = prop.rotation ?? 0;
  group.add(g);

  // Plinth and enamel body.
  rounded(g, 0.98, 0.1, 0.76, 0.026, mats.darkMetal, 0, 0.055, 0.02);
  rounded(g, 1.0, 0.74, 0.78, 0.036, mats.white, 0, 0.47, 0);
  rounded(g, 0.99, 0.29, 0.77, 0.025, mats.darkMetal, 0, 0.89, -0.008);
  rounded(g, 1.01, 0.135, 0.79, 0.032, mats.white, 0, 1.06, 0);

  // Scanner lid, glass strip and a warm little status glow.
  box(g, 0.86, 0.011, 0.62, mats.screen, 0, 1.132, -0.045, false);
  box(g, 0.9, 0.026, 0.66, mats.frame, 0, 1.118, -0.045);
  box(g, 0.7, 0.014, 0.04, mats.serverLed, -0.03, 1.139, 0.285, false);

  // Paper output tray with a fresh copy waiting on it.
  rounded(g, 0.69, 0.07, 0.45, 0.022, mats.darkMetal, -0.04, 1.158, -0.115, true, -0.055);
  box(g, 0.58, 0.007, 0.34, mats.paper, -0.04, 1.204, -0.075, false, -0.055);
  box(g, 0.22, 0.02, 0.03, mats.darkMetal, -0.04, 1.176, 0.105);

  // Front paper drawers.
  for (let i = 0; i < 3; i += 1) {
    const y = 0.255 + i * 0.172;
    rounded(g, 0.86, 0.145, 0.038, 0.012, mats.paper, 0, y, 0.382, false);
    box(g, 0.23, 0.027, 0.026, mats.darkMetal, 0, y + 0.034, 0.402);
    box(g, 0.6, 0.008, 0.012, mats.darkMetal, 0, y - 0.045, 0.402, false);
  }

  // Control panel, angled toward whoever is standing at the machine.
  const control = new THREE.Group();
  control.position.set(0.265, 1.136, 0.238);
  control.rotation.x = 0.46;
  g.add(control);
  rounded(control, 0.48, 0.036, 0.3, 0.02, mats.darkMetal, 0, 0, 0);
  rounded(control, 0.39, 0.008, 0.2, 0.008, mats.black, -0.035, 0.022, -0.006);
  const display = addMesh(control, new THREE.PlaneGeometry(COPIER_SCREEN_WIDTH, COPIER_SCREEN_HEIGHT), new THREE.MeshBasicMaterial({
    map: copierDisplayTexture(), toneMapped: false,
  }), -0.035, 0.0275, -0.006, false, -Math.PI / 2);
  display.userData.copierScreen = true;
  cyl(control, 0.026, 0.026, 0.016, mats.plant, 0.18, 0.026, 0.078, false, 14);
  cyl(control, 0.021, 0.021, 0.014, mats.brandRed, 0.18, 0.026, 0.012, false, 12);
  box(control, 0.035, 0.009, 0.025, mats.white, 0.18, 0.026, -0.05, false);
  box(control, 0.035, 0.009, 0.025, mats.white, 0.18, 0.026, -0.098, false);

  // Front badge, vents and status lamps.
  addMesh(g, new THREE.PlaneGeometry(0.52, 0.12), placardMaterial("COPIER"), 0, 0.92, 0.393, false);
  for (let i = 0; i < 5; i += 1) {
    box(g, 0.42, 0.008, 0.012, mats.black, 0, 0.13 + i * 0.02, 0.397, false);
  }
  for (const [x, material] of [[-0.4, mats.serverLed], [-0.33, mats.amberLed], [-0.26, mats.brandRed]] as const) {
    cyl(g, 0.013, 0.013, 0.01, material, x, 0.76, 0.397, false, 10, Math.PI / 2);
  }

  // Side vents and a service hatch keep the silhouette from reading as a plain box.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i += 1) {
      box(g, 0.012, 0.012, 0.29, mats.black, side * 0.506, 0.31 + i * 0.047, 0.02, false);
    }
  }
  rounded(g, 0.05, 0.34, 0.44, 0.016, mats.darkMetal, 0.503, 0.54, -0.06, false);
}

function buildCiConsole(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const console = new THREE.Group();
  console.position.set(prop.x, 0, prop.z);
  console.rotation.y = -Math.PI / 2;
  group.add(console);
  rounded(console, 0.64, 0.77, 0.57, 0.034, mats.frame, 0, 0.412, 0);
  rounded(console, 0.77, 0.074, 0.64, 0.026, mats.darkMetal, 0, 0.839, 0.06);
  for (let i = 0; i < 3; i++) {
    const y = 0.3 + i * 0.115;
    box(console, 0.53, 0.09, 0.023, mats.black, 0, y, 0.295);
    box(console, 0.08, 0.021, 0.024, i === 2 ? mats.brandRed : mats.serverLed, 0.155, y, 0.31);
  }
  buildModernMonitor(console, mats, 0, 0.877, -0.12);
  box(console, 0.45, 0.027, 0.145, mats.fabricGray, 0, 0.891, 0.195);
  addMesh(console, new THREE.PlaneGeometry(0.7, 0.125), placardMaterial("BUILD CONSOLE"), 0, 1.63, -0.086, false);
}

function buildDeviceDock(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const dock = new THREE.Group();
  dock.position.set(prop.x, 0, prop.z);
  dock.rotation.y = -Math.PI / 2;
  group.add(dock);
  const w = prop.solid ? Math.min(prop.solid.w, prop.solid.d) : 0.6;
  buildSideTable(dock, { ...prop, x: 0, z: 0, w, d: w }, mats, false);
  box(dock, w - 0.09, 0.048, 0.26, mats.darkMetal, 0, 0.639, -0.012);
  for (const x of [-0.11, 0.11]) {
    rounded(dock, 0.14, 0.27, 0.028, 0.012, mats.black, x, 0.77, -0.033, false, -0.16);
    addMesh(dock, new THREE.PlaneGeometry(0.118, 0.216), mats.screenTexture, x, 0.774, -0.014, false, -0.16);
    box(dock, 0.046, 0.012, 0.018, mats.serverLed, x, 0.667, 0.073, false);
  }
}

function buildCoffeeCart(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  rounded(g, COFFEE_CORNER.width, 0.1, COFFEE_CORNER.depth, 0.025, mats.wood, 0, COFFEE_CORNER.topY - 0.05, 0);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(g, 0.07, 0.82, 0.07, mats.woodDark, sx * 0.44, 0.44, sz * 0.24);
      cyl(g, 0.06, 0.06, 0.04, mats.black, sx * 0.44, 0.035, sz * 0.24, true, 10, 0, 0, Math.PI / 2);
    }
  }
  box(g, 0.92, 0.035, 0.52, mats.woodDark, 0, 0.36, 0);
  box(g, 0.72, 0.52, 0.42, mats.woodLight, 0, 0.62, 0);
  buildCoffeeMaker(g, mats, -0.26, COFFEE_CORNER.topY, -0.04);
  // Keep the right side clear for the Pour-Off cup and pitcher.
  const sign = addMesh(
    g,
    new THREE.PlaneGeometry(0.5, 0.24),
    mats.coffeeSign,
    0.02,
    0.7,
    0.33,
    false,
  );
  sign.castShadow = false;
  buildCoffeeCartLights(g, mats);
}

function buildCoffeeCartLights(group: THREE.Group, mats: OfficeMaterials): void {
  const points = Array.from({ length: 9 }, (_, i) => {
    const t = i / 8;
    return new THREE.Vector3(
      (t - 0.5) * COFFEE_CORNER.width * 0.88,
      COFFEE_CORNER.topY - 0.036 - 0.026 * Math.sin(t * Math.PI),
      COFFEE_CORNER.depth / 2 + 0.018,
    );
  });
  addMesh(group, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 16, 0.006, 5), mats.plantDark, 0, 0, 0, false);
  for (const [i, { x, y, z }] of points.entries()) {
    const bulb = sphere(group, 0.022, i % 2 ? mats.paper : mats.amberLed, x, y - 0.018, z + 0.015, false);
    bulb.scale.set(0.75, 1, 0.75);
  }
}

function buildCoffeeMaker(g: THREE.Group, mats: OfficeMaterials, x: number, y: number, z: number): void {
  rounded(g, 0.293, 0.045, 0.264, 0.012, mats.black, x, y + 0.023, z);
  rounded(g, 0.27, 0.276, 0.093, 0.019, mats.darkMetal, x, y + 0.16, z - 0.093);
  rounded(g, 0.29, 0.092, 0.255, 0.022, mats.black, x, y + 0.308, z - 0.013);
  box(g, 0.055, 0.018, 0.009, mats.red, x + 0.064, y + 0.315, z + 0.117, false);
  cyl(g, 0.072, 0.091, 0.148, mats.glass, x, y + 0.128, z + 0.022, false, 14);
  cyl(g, 0.072, 0.083, 0.089, mats.woodDark, x, y + 0.106, z + 0.022, true, 14);
  cyl(g, 0.078, 0.073, 0.026, mats.black, x, y + 0.2, z + 0.022, true, 14);
  addMesh(g, new THREE.TorusGeometry(0.055, 0.011, 6, 14), mats.black, x + 0.076, y + 0.134, z + 0.024);
}

function buildWaterCooler(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  if (prop.variant === "cup-catch") {
    const { width, depth, trayY, spoutY, spoutZ, taps } = CUP_CATCH;
    const headY = spoutY + 0.132;
    rounded(g, width, trayY, depth, 0.045, mats.white, 0, trayY / 2, 0);
    rounded(g, width, 0.198, depth, 0.045, mats.white, 0, headY, 0);
    box(g, width - 0.09, spoutY - trayY + 0.07, 0.12, mats.darkMetal, 0, (spoutY + trayY) / 2, -0.234);
    for (const side of [-1, 1]) {
      rounded(g, 0.095, headY - trayY, depth - 0.03, 0.03, mats.white,
        side * (width / 2 - 0.049), (headY + trayY) / 2, 0);
    }
    rounded(g, width - 0.12, 0.033, 0.43, 0.015, mats.darkMetal, 0, trayY - 0.017, 0.142);
    for (let i = -7; i <= 7; i++) {
      box(g, 0.008, 0.006, 0.29, mats.metal, i * 0.051, trayY + 0.001, 0.193);
    }
    for (const [index, x] of taps.entries()) {
      const accent = [mats.blue, mats.fabricTeal, mats.blue][index];
      rounded(g, 0.104, 0.084, 0.141, 0.015, mats.metal, x, spoutY + 0.045, spoutZ - 0.033);
      cyl(g, 0.030, 0.025, 0.047, mats.darkMetal, x, spoutY + 0.024, spoutZ);
      rounded(g, 0.103, 0.058, 0.021, 0.013, accent, x, spoutY + 0.109, depth / 2 + 0.008);
    }
    box(g, width - 0.084, 0.041, depth - 0.07, mats.frame, 0, 0.027, 0);
    addMesh(g, new THREE.PlaneGeometry(0.44, 0.111), placardMaterial(SOLO_GAMES["cup-catch"].sign),
      0, 0.547, depth / 2 + 0.001, false);
    cyl(g, 0.159, 0.164, 0.065, mats.blue, 0, headY + 0.112, -0.055, true, 24);
    cyl(g, 0.187, 0.193, 0.36, mats.water, 0, headY + 0.3, -0.055, false, 24);
    for (const y of [headY + 0.204, headY + 0.377]) {
      addMesh(g, new THREE.TorusGeometry(0.187, 0.008, 6, 24), mats.water, 0, y, -0.055, false, Math.PI / 2);
    }
    return;
  }
  rounded(g, 0.48, 0.72, 0.46, 0.05, mats.white, 0, 0.38, 0);
  cyl(g, 0.2, 0.18, 0.18, mats.white, 0, 0.83, 0);
  cyl(g, 0.22, 0.18, 0.52, mats.water, 0, 1.16, 0, false, 16);
  cyl(g, 0.235, 0.235, 0.035, mats.blue, 0, 1.02, 0);
  for (const side of [-1, 1]) {
    box(g, 0.06, 0.06, 0.1, mats.blue, side * 0.09, 0.68, 0.25);
  }
  box(g, 0.36, 0.05, 0.34, mats.darkMetal, 0, 0.04, 0);
}

function buildFridge(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  rounded(g, 0.82, 1.85, 0.7, 0.04, mats.white, 0, 0.95, 0);
  box(g, 0.76, 0.02, 0.705, mats.darkMetal, 0, 1.32, 0);
  for (const side of [-1, 1]) {
    box(g, 0.025, 0.45, 0.03, mats.darkMetal, side * 0.12, 1.55, 0.36);
    box(g, 0.025, 0.5, 0.03, mats.darkMetal, side * 0.29, 0.7, 0.36);
  }
  const magnetColors = [mats.red, mats.blue, mats.gold, mats.plant, mats.orange];
  for (let i = 0; i < 7; i += 1) {
    box(g, 0.05, 0.05, 0.01, magnetColors[i % magnetColors.length], -0.24 + i * 0.08, 1.1 + (i % 3) * 0.1, 0.357, false);
  }
}

function buildBreakCounter(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  const w = prop.w ?? 3.5;
  const d = prop.d ?? 0.65;
  box(g, w, 0.82, d, mats.woodLight, 0, 0.43, 0);
  rounded(g, w + 0.06, 0.08, d + 0.06, 0.02, mats.receptionTop, 0, 0.88, 0);
  for (let i = 0; i < 4; i += 1) {
    box(g, w / 4 - 0.04, 0.56, 0.025, mats.wood, -w / 2 + (i + 0.5) * (w / 4), 0.42, d / 2 + 0.015);
    box(g, 0.18, 0.025, 0.025, mats.metal, -w / 2 + (i + 0.5) * (w / 4), 0.6, d / 2 + 0.035);
  }
  box(g, w, 0.45, 0.037, mats.wallSage, 0, 1.14, -d / 2 + 0.016);
  for (let i = 0; i < 15; i += 1) {
    box(g, 0.004, 0.437, 0.003, mats.wallWarm, -w / 2 + (i + 0.5) * w / 15, 1.14, -d / 2 + 0.037, false);
  }
  box(g, w, 0.007, 0.004, mats.wallWarm, 0, 1.13, -d / 2 + 0.037, false);
  buildCoffeeMaker(g, mats, 0.87, 0.92, -0.058);
  buildCup(g, mats, 1.27, 0.92, 0.07, mats.red);
  rounded(g, 0.55, 0.022, 0.36, 0.01, mats.metal, 0.05, 0.925, 0.007);
  rounded(g, 0.43, 0.011, 0.257, 0.005, mats.darkMetal, 0.05, 0.939, 0.007);
  const spout = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.05, 0.931, -0.17), new THREE.Vector3(0.05, 1.112, -0.17),
    new THREE.Vector3(0.05, 1.145, -0.094), new THREE.Vector3(0.05, 1.104, -0.043),
  ]);
  addMesh(g, new THREE.TubeGeometry(spout, 10, 0.015, 8, false), mats.metal);
}

function buildTable(
  group: THREE.Group,
  prop: PropDef,
  mats: OfficeMaterials,
  kind: "break" | "conference" | "coffee",
): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  const w = prop.w ?? (kind === "conference" ? 3.8 : 1.8);
  const d = prop.d ?? (kind === "conference" ? 1.4 : 1.0);
  const topY = kind === "coffee" ? 0.42 : 0.76;
  const surface = topY + 0.045;
  if (kind === "break") {
    // Break-room and training tables: bright laminate, dark edge band and
    // slim chrome legs. Deliberately different from the wood conference table.
    rounded(g, w, 0.09, d, 0.025, mats.white, 0, topY, 0);
    box(g, w - 0.12, 0.016, 0.014, mats.frame, 0, topY - 0.031, d / 2 - 0.007);
    box(g, w - 0.12, 0.016, 0.014, mats.frame, 0, topY - 0.031, -d / 2 + 0.007);
    box(g, 0.014, 0.016, d - 0.12, mats.frame, w / 2 - 0.007, topY - 0.031, 0);
    box(g, 0.014, 0.016, d - 0.12, mats.frame, -w / 2 + 0.007, topY - 0.031, 0);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        cyl(g, 0.043, 0.05, topY - 0.045, mats.metal,
          sx * (w / 2 - 0.18), (topY - 0.045) / 2, sz * (d / 2 - 0.14), true, 12);
      }
    }
    box(g, w - 0.42, 0.032, d - 0.28, mats.frame, 0, 0.22, 0);
    if (prop.id.startsWith("training-table-")) {
      cyl(g, 0.06, 0.05, 0.16, mats.mug, -0.25, topY + 0.11, 0.1);
      box(g, 0.35, 0.02, 0.28, mats.paper, 0.44, topY + 0.06, -0.08, false, 0, 0.1);
    }
  } else if (kind === "conference") {
    rounded(g, w, 0.09, d, 0.03, mats.wood, 0, topY, 0);
    for (const sx of [-1, 1]) {
      rounded(g, 0.16, topY - 0.02, d - 0.34, 0.03, mats.woodDark, sx * (w / 2 - 0.5), (topY - 0.02) / 2, 0);
    }
    box(g, w - 2.0, 0.5, 0.055, mats.woodDark, 0, 0.36, 0);
    // Keep the surface clear for the real, interactive card deck.
  } else {
    // Lounge coffee table: lower shelf with a small magazine stack.
    rounded(g, w, 0.09, d, 0.03, mats.wood, 0, topY, 0);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        box(g, 0.08, topY, 0.08, mats.woodDark, sx * (w / 2 - 0.18), topY / 2, sz * (d / 2 - 0.14));
      }
    }
    box(g, w - 0.3, 0.028, d - 0.2, mats.woodDark, 0, 0.16, 0);
    box(g, 0.28, 0.025, 0.21, mats.blue, -w / 4, 0.187, 0, false, 0, 0.16);
    box(g, 0.26, 0.022, 0.2, mats.paper, -w / 4 + 0.02, 0.211, 0.01, false, 0, -0.09);
    cyl(g, 0.06, 0.05, 0.16, mats.mug, -0.25, topY + 0.11, 0.1);
    box(g, 0.35, 0.02, 0.28, mats.paper, 0.44, topY + 0.06, -0.08, false, 0, 0.1);
  }
}

function buildSofa(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  const w = prop.w ?? 2.2;
  const d = prop.d ?? 0.9;
  const upholstery = prop.variant === "teal" ? mats.fabricTeal : mats.leather;
  rounded(g, w, 0.42, d, 0.08, upholstery, 0, 0.25, 0);
  rounded(g, w - 0.2, 0.16, d - 0.16, 0.07, upholstery, 0, 0.5, 0.02);
  rounded(g, w, 0.65, 0.15, 0.06, upholstery, 0, 0.6, -d / 2 + 0.07);
  for (const side of [-1, 1]) {
    rounded(g, 0.16, 0.5, d, 0.05, upholstery, side * (w / 2 - 0.04), 0.4, 0);
  }
}

function buildBookshelf(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  const h = 2.0;
  const w = 0.5;
  const d = prop.d ?? 1.2;
  box(g, 0.042, h, d, mats.woodDark, -w / 2 + 0.021, h / 2, 0);
  for (const side of [-1, 1]) {
    box(g, w, h, 0.037, mats.woodDark, 0, h / 2, side * (d / 2 - 0.019));
  }
  const colors = [mats.red, mats.blue, mats.fabricTeal, mats.paper, mats.woodLight];
  for (let shelf = 0; shelf < 5; shelf += 1) {
    const level = 0.095 + shelf * 0.47;
    box(g, w, 0.041, d, mats.wood, 0, level, 0);
    if (shelf === 4) break;
    if (shelf === 0 || shelf === 2) {
      box(g, 0.34, 0.25, 0.326, mats.woodLight, 0.012, level + 0.147, d / 2 - 0.243);
      box(g, 0.36, 0.033, 0.343, mats.paper, 0.012, level + 0.274, d / 2 - 0.243);
      box(g, 0.01, 0.048, 0.12, mats.white, 0.188, level + 0.203, d / 2 - 0.243, false);
    }
    for (let i = 0; i < (shelf % 2 === 0 ? 6 : 9); i += 1) {
      const height = 0.21 + ((i + shelf * 3) % 5) * 0.029;
      const z = -d / 2 + 0.099 + i * 0.106;
      box(g, 0.284, height, 0.082, colors[(shelf * 2 + i) % colors.length], 0.026, level + 0.02 + height / 2, z);
      box(g, 0.007, 0.044, 0.056, mats.white, 0.172, level + height * 0.63, z, false);
    }
  }
}

function buildFiling(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  box(g, 0.55, 1.15, 0.5, mats.fabricGray, 0, 0.6, 0);
  for (let i = 0; i < 3; i += 1) {
    box(g, 0.48, 0.3, 0.02, mats.white, 0, 0.27 + i * 0.34, 0.26);
    box(g, 0.14, 0.025, 0.035, mats.metal, 0, 0.3 + i * 0.34, 0.28);
  }
}

function buildFoliage(
  parent: THREE.Group, mats: OfficeMaterials, x: number, y: number, z: number, scale: number,
): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.setScalar(scale);
  parent.add(g);
  const pot = scale < 0.5 ? mats.pot : mats.terracotta;
  cyl(g, 0.19, 0.13, 0.268, pot, 0, 0.142, 0, true, 14);
  cyl(g, 0.197, 0.197, 0.038, pot, 0, 0.263, 0, true, 14);
  cyl(g, 0.171, 0.171, 0.013, mats.woodDark, 0, 0.284, 0, false, 14);
  for (let i = 0; i < 12; i += 1) {
    const base = i < 6 ? 0.36 : 0.60;
    const reach = (i < 6 ? 0.34 : 0.25) + (i % 3) * 0.04;
    const rise = 0.12 + (i % 4) * 0.077;
    const angle = i * 2.4;
    const positions: number[] = [];
    const indices: number[] = [];
    for (let j = 0; j <= 6; j += 1) {
      const t = j / 6;
      const width = 0.066 * Math.sin(Math.PI * t) ** 0.78;
      const height = rise * t + 0.13 * Math.sin(Math.PI * t);
      const depth = reach * t;
      positions.push(-width, height - width * 0.4, depth, 0, height, depth, width, height - width * 0.4, depth);
      if (j > 0) {
        const a = (j - 1) * 3;
        indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
      }
    }
    const leaf = new THREE.BufferGeometry();
    leaf.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    leaf.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(42), 2));
    leaf.setIndex(indices);
    leaf.computeVertexNormals();
    addMesh(g, leaf, i % 3 === 0 ? mats.plantDark : mats.plant, 0, base, 0, true, 0, angle);
  }
  cyl(g, 0.015, 0.023, 0.36, mats.plantDark, 0, 0.457, 0, false, 8);
}

function buildPlant(group: THREE.Group, prop: PropDef, mats: OfficeMaterials, small: boolean): void {
  buildFoliage(group, mats, prop.x, 0, prop.z, small ? 0.67 : 1.14);
}

function buildWhiteboard(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, prop.y ?? 1.6, prop.z);
  g.rotation.y = prop.rotation ?? 0;
  group.add(g);
  const w = prop.w ?? 2.1;
  const h = prop.h ?? 1.0;
  addMesh(g, new THREE.PlaneGeometry(w, h), mats.whiteboard, 0, 0, 0.035, false);
  box(g, w + 0.08, h + 0.08, 0.04, mats.frame, 0, 0, 0);
  box(g, w, 0.035, 0.1, mats.metal, 0, -h / 2 - 0.02, 0.06);
}

function buildNoticeboard(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, prop.y ?? 1.7, prop.z);
  g.rotation.y = prop.rotation ?? 0;
  group.add(g);
  const w = prop.w ?? 1.45;
  const h = prop.h ?? 0.82;
  box(g, w + 0.08, h + 0.08, 0.04, mats.woodDark);
  box(g, w, h, 0.021, mats.cork, 0, 0, 0.022);
  const colors = [mats.paper, mats.wallWarm, mats.blue, mats.paper, mats.orange];
  for (let i = 0; i < colors.length; i += 1) {
    const x = (i - 2) * w * 0.185;
    const y = (i % 2 ? -0.17 : 0.16) * h;
    const page = new THREE.Group();
    page.position.set(x, y, 0.036);
    page.rotation.z = (i % 3 - 1) * 0.12;
    g.add(page);
    box(page, 0.22, 0.31, 0.008, colors[i], 0, 0, 0, false);
    box(page, 0.018, 0.018, 0.018, mats.red, 0, 0.131, 0.004, false);
    for (let row = 0; row < 4; row += 1) {
      box(page, 0.12 + row % 2 * 0.033, 0.01, 0.003, i === 2 ? mats.paper : mats.fabricGray, 0, 0.066 - row * 0.037, 0.006, false);
    }
  }
}

function buildPoster(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, prop.y ?? 1.7, prop.z);
  g.rotation.y = prop.rotation ?? 0;
  group.add(g);
  const w = prop.w ?? 1.2;
  const h = prop.h ?? 0.8;
  box(g, w + 0.08, h + 0.08, 0.035, mats.frame, 0, 0, 0);
  addMesh(g, new THREE.PlaneGeometry(w, h), prop.label ? placardMaterial(prop.label) : mats.poster, 0, 0, 0.025, false);
}

function buildClock(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, prop.y ?? 2.2, prop.z);
  g.rotation.y = prop.rotation ?? 0;
  group.add(g);
  const r = (prop.w ?? 0.46) / 2;
  cyl(g, r, r, 0.035, mats.frame, 0, 0, 0, false, 24, Math.PI / 2);
  addMesh(g, new THREE.CircleGeometry(r * 0.94, 24), mats.clock, 0, 0, 0.025, false);
}

function buildBrandEmblem(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const emblem = new THREE.Group();
  emblem.position.set(prop.x, prop.y ?? 2, prop.z);
  emblem.rotation.y = prop.rotation ?? 0;
  group.add(emblem);

  const width = prop.w ?? 1.65;
  const depth = 0.055;
  for (const side of [-1, 1]) {
    const bracket = new THREE.Shape();
    bracket.moveTo(side * 0.12, 0.285);
    bracket.lineTo(side * 0.275, 0.285);
    bracket.lineTo(side * 0.5, 0);
    bracket.lineTo(side * 0.275, -0.285);
    bracket.lineTo(side * 0.12, -0.285);
    bracket.lineTo(side * 0.343, 0);
    bracket.closePath();

    const geometry = new THREE.ExtrudeGeometry(bracket, { depth, bevelEnabled: false });
    geometry.scale(width, width, 1);
    addMesh(emblem, geometry, mats.brandBracket);
  }

  const dotRadius = 0.176 * width;
  const dot = new THREE.CylinderGeometry(dotRadius, dotRadius, depth, 40);
  addMesh(emblem, dot, mats.brandRed, 0, 0, depth / 2, true, Math.PI / 2);

  buildReceptionWreath(emblem, mats, width / 2 + 0.62);
}

function buildReceptionWreath(parent: THREE.Group, mats: OfficeMaterials, x: number): void {
  const wreath = new THREE.Group();
  wreath.position.set(x, -0.065, 0.048);
  parent.add(wreath);

  const radius = 0.294;
  addMesh(wreath, new THREE.TorusGeometry(radius, 0.062, 8, 32), mats.plantDark);
  for (let i = 0; i < 22; i += 1) {
    const angle = i / 22 * Math.PI * 2;
    const distance = radius + (i % 2 ? 0.025 : -0.029);
    const sprig = sphere(wreath, 0.064, i % 3 ? mats.plantDark : mats.plant,
      Math.cos(angle) * distance, Math.sin(angle) * distance, 0.044);
    sprig.scale.set(1.65, 0.65, 0.72);
    sprig.rotation.z = angle + Math.PI / 2 + (i % 2 ? 0.48 : -0.45);
    if (i % 4 === 1) {
      const berryX = Math.cos(angle) * radius;
      const berryY = Math.sin(angle) * radius;
      sphere(wreath, 0.027, mats.red, berryX, berryY, 0.098, false);
      sphere(wreath, 0.02, mats.red, berryX + 0.037, berryY + 0.016, 0.089, false);
    }
  }

  for (const side of [-1, 1]) {
    const loop = sphere(wreath, 0.078, mats.red, side * 0.091, -0.257, 0.097);
    loop.scale.set(1.4, 0.68, 0.48);
    loop.rotation.z = side * 0.26;
    box(wreath, 0.055, 0.159, 0.026, mats.red, side * 0.064, -0.338, 0.087, true, 0, 0, side * 0.4);
  }
  sphere(wreath, 0.048, mats.red, 0, -0.277, 0.115).scale.z = 0.69;
}

function buildTrash(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  cyl(g, 0.18, 0.15, 0.45, mats.darkMetal, 0, 0.23, 0);
  cyl(g, 0.19, 0.19, 0.025, mats.black, 0, 0.46, 0);
  cyl(g, 0.14, 0.14, 0.02, mats.paper, 0, 0.47, 0, false);
}

function buildSideTable(group: THREE.Group, prop: PropDef, mats: OfficeMaterials, paperwork = true): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  const w = prop.w ?? 1.0;
  const d = prop.d ?? 0.6;
  rounded(g, w, 0.07, d, 0.025, mats.wood, 0, 0.58, 0);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(g, 0.07, 0.56, 0.07, mats.woodDark, sx * (w / 2 - 0.08), 0.29, sz * (d / 2 - 0.07));
    }
  }
  if (paperwork) buildPaperwork(g, mats, 0, 0.615, 0, 0.16, mats.fabricTeal);
}

function addHardwareCase(parent: THREE.Group, mats: OfficeMaterials, x: number, y: number, z: number, w: number, d = 0.32): void {
  rounded(parent, w, 0.19, d, 0.021, mats.darkMetal, x, y + 0.097, z);
  box(parent, w * 0.92, 0.017, d + 0.012, mats.frame, x, y + 0.13, z, false);
  for (const side of [-1, 1]) {
    box(parent, 0.031, 0.05, 0.021, mats.metal, x + side * w * 0.29, y + 0.132, z + d / 2 + 0.009, false);
  }
  rounded(parent, w * 0.27, 0.032, 0.058, 0.012, mats.black, x, y + 0.072, z + d / 2 + 0.022, false);
}

function buildHardwareCase(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const w = prop.solid ? prop.solid.w : 0.55;
  const d = prop.solid ? prop.solid.d : 0.45;
  addHardwareCase(group, mats, prop.x, 0, prop.z, w, d);
  addHardwareCase(group, mats, prop.x, 0.19, prop.z, w * 0.86, d * 0.88);
}

function buildVending(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  g.rotation.y = prop.rotation ?? 0;
  group.add(g);
  box(g, 0.82, 1.9, 0.7, mats.darkMetal, 0, 0.95, 0);
  box(g, 0.58, 1.45, 0.02, mats.glass, 0, 1.05, 0.36, false);
  const snack = [mats.red, mats.blue, mats.gold, mats.paper, mats.orange];
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      box(
        g,
        0.09,
        0.13,
        0.04,
        snack[(row + col) % snack.length],
        -0.2 + col * 0.13,
        0.6 + row * 0.22,
        0.38,
        false,
      );
    }
  }
  box(g, 0.5, 0.08, 0.04, mats.black, 0, 0.38, 0.38);
}

function buildTv(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  g.rotation.y = prop.rotation ?? 0;
  group.add(g);
  box(g, 0.9, 0.08, 0.38, mats.darkMetal, 0, 0.2, 0);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      cyl(g, 0.035, 0.035, 0.2, mats.darkMetal, sx * 0.35, 0.12, sz * 0.12, true, 8);
    }
  }
  box(g, 0.08, 0.55, 0.08, mats.darkMetal, 0, 0.45, 0);
  rounded(g, 1.15, 0.68, 0.1, 0.02, mats.black, 0, 0.95, 0);
  box(g, 1.02, 0.55, 0.02, mats.screenTexture, 0, 0.95, 0.055, false);
}

function buildDot(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, prop.y ?? 0.8, prop.z);
  group.add(g);
  cyl(g, 0.12, 0.15, 0.07, mats.black, 0, 0.035, 0, true, 16);
  cyl(g, 0.035, 0.035, 0.2, mats.gold, 0, 0.17, 0, true, 12);
  cyl(g, 0.11, 0.06, 0.14, mats.gold, 0, 0.33, 0, true, 16);
  const star = addMesh(g, new THREE.CircleGeometry(0.09, 5), mats.gold, 0, 0.46, 0.01, false);
  star.rotation.z = Math.PI / 2;
}

function buildCup(
  group: THREE.Group, mats: OfficeMaterials, x: number, y: number, z: number, ceramic: Material,
): void {
  cyl(group, 0.05, 0.041, 0.097, ceramic, x, y + 0.049, z, true, 12);
  addMesh(group, new THREE.TorusGeometry(0.047, 0.004, 5, 16), ceramic, x, y + 0.098, z, false, Math.PI / 2);
  cyl(group, 0.041, 0.041, 0.004, mats.woodDark, x, y + 0.097, z, false, 12);
  addMesh(group, new THREE.TorusGeometry(0.028, 0.008, 5, 12), ceramic, x + 0.05, y + 0.052, z);
}

function buildMug(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  buildCup(group, mats, prop.x, prop.y ?? 0.8, prop.z, mats.mug);
}

function buildRug(group: THREE.Group, prop: PropDef, textures: Map<string, THREE.Texture>): void {
  const variant = prop.variant ?? "reception";
  let texture = textures.get(variant);
  if (!texture) {
    texture = makeRugTexture(variant);
    textures.set(variant, texture);
  }
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.95 });
  const mesh = addMesh(
    group,
    new THREE.PlaneGeometry(prop.w ?? 4, prop.d ?? 2),
    material,
    prop.x,
    prop.y ?? 0.012,
    prop.z,
    false,
    -Math.PI / 2,
  );
  mesh.receiveShadow = true;
}

function buildLamp(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  cyl(g, 0.16, 0.18, 0.04, mats.darkMetal, 0, 0.02, 0);
  cyl(g, 0.025, 0.025, 1.55, mats.darkMetal, 0, 0.8, 0);
  cyl(g, 0.24, 0.15, 0.3, mats.paper, 0, 1.62, 0, true, 16);
  const light = new THREE.PointLight(0xffd9a0, 5, 4, 2);
  light.position.set(0, 1.55, 0);
  g.add(light);
}

type ArrowDirection = "left" | "right";

function paintPlacard(canvas: HTMLCanvasElement, label: string, arrow?: ArrowDirection): void {
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#26302e";
    context.fillRect(0, 0, 512, 96);
    context.strokeStyle = "#8c7954";
    context.lineWidth = 2;
    context.strokeRect(8, 8, 496, 80);
    context.fillStyle = "#efe1bc";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.font = "700 40px Arial, sans-serif";
    const textX = arrow === "left" ? 298 : arrow === "right" ? 214 : 256;
    context.fillText(label, textX, 49, arrow ? 345 : 444);
    if (arrow) {
      const x = (point: number) => arrow === "left" ? 512 - point : point;
      context.strokeStyle = "#efe1bc";
      context.lineWidth = 8;
      context.lineCap = "round";
      context.lineJoin = "round";
      context.beginPath();
      context.moveTo(x(385), 48);
      context.lineTo(x(455), 48);
      context.moveTo(x(434), 28);
      context.lineTo(x(455), 48);
      context.lineTo(x(434), 68);
      context.stroke();
    }
  }
}

function placardTexture(label: string, arrow?: ArrowDirection): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  paintPlacard(canvas, label, arrow);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function placardMaterial(label: string): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ map: placardTexture(label), toneMapped: false });
}

function buildPlacard(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const sign = new THREE.Group();
  const y = prop.y ?? 2.35;
  const w = prop.w ?? 1.6;
  sign.position.set(prop.x, y, prop.z);
  group.add(sign);
  if (prop.variant === "camera-facing") {
    const h = prop.h ?? 0.36;
    const label = prop.label ?? "";
    let direction: ArrowDirection = "right";
    const map = placardTexture(label, direction);
    const postHeight = y - h / 3;
    box(sign, 0.065, postHeight, 0.065, mats.frame, 0, postHeight / 2 - y, 0);
    box(sign, 0.24, 0.045, 0.21, mats.darkMetal, 0, 0.0225 - y, 0);
    const face = new THREE.Sprite(new THREE.SpriteMaterial({
      map,
      toneMapped: false,
      transparent: true,
      opacity: 1,
    }));
    face.name = prop.id;
    face.position.z = 0.045;
    face.scale.set(w, h, 1);
    face.userData.signFace = true;
    const signPosition = new THREE.Vector3();
    const doorPosition = new THREE.Vector3();
    face.onBeforeRender = (_renderer, _scene, camera) => {
      const signX = signPosition.setFromMatrixPosition(face.matrixWorld).project(camera).x;
      const doorX = doorPosition.set(ELEVATOR.x - ELEVATOR.d / 2, y, ELEVATOR.z).project(camera).x;
      const next = doorX < signX ? "left" : "right";
      if (next === direction) return;
      direction = next;
      paintPlacard(map.image, label, direction);
      map.needsUpdate = true;
    };
    sign.add(face);
    return;
  }
  if (prop.variant === "post") {
    box(sign, 0.05, y - 0.12, 0.05, mats.frame, -w * 0.36, (0.12 - y) / 2, 0);
    box(sign, 0.05, y - 0.12, 0.05, mats.frame, w * 0.36, (0.12 - y) / 2, 0);
  }
  box(sign, w, 0.28, 0.045, mats.frame, 0, 0, 0, false);
  const face = addMesh(sign, new THREE.PlaneGeometry(w - 0.035, 0.254), placardMaterial(prop.label ?? ""), 0, 0, 0.024, false);
  const material = face.material as THREE.MeshBasicMaterial;
  // Labels are the widest occluders in the office. They fade instead of
  // hiding the avatar when the chase camera lines them up between the two.
  material.transparent = true;
  material.depthWrite = false;
  face.userData.signFace = true;
  face.renderOrder = 2;
}

function buildElevator(group: THREE.Group, prop: PropDef, mats: OfficeMaterials, floor: FloorId): THREE.Mesh {
  const shell = new THREE.Group();
  shell.position.set(prop.x, 0, prop.z);
  shell.rotation.y = prop.rotation ?? 0;
  group.add(shell);
  const w = prop.w ?? 2.24;
  const d = prop.d ?? 0.64;
  const front = d / 2;
  const casing = box(shell, w, 2.75, d, floor === BASEMENT_FLOOR ? mats.basementWall : mats.wall, 0, 1.375, 0);
  box(shell, w - 0.28, 2.26, 0.07, mats.frame, -0.035, 1.13, front - 0.02);
  for (const side of [-1, 1]) {
    const doorX = side * (w - 0.37) / 4 - 0.035;
    box(shell, (w - 0.41) / 2, 2.13, 0.048, mats.metal, doorX, 1.10, front + 0.01);
    box(shell, 0.027, 2.13, 0.012, mats.white, doorX - 0.36, 1.10, front + 0.037, false);
  }
  box(shell, 0.11, 2.31, 0.12, mats.darkMetal, -w / 2 + 0.09, 1.155, front - 0.01);
  box(shell, 0.11, 2.31, 0.12, mats.darkMetal, w / 2 - 0.23, 1.155, front - 0.01);
  box(shell, w - 0.12, 0.027, 0.23, mats.metal, 0, 0.018, front + 0.07, false);
  box(shell, 0.105, 0.258, 0.045, mats.black, w / 2 - 0.086, 1.16, front + 0.022);
  cyl(shell, 0.028, 0.028, 0.023, mats.gold, w / 2 - 0.086, 1.205, front + 0.052, false, 12, Math.PI / 2);
  cyl(shell, 0.023, 0.023, 0.022, mats.metal, w / 2 - 0.086, 1.118, front + 0.052, false, 12, Math.PI / 2);
  addMesh(shell, new THREE.PlaneGeometry(1.48, 0.27), placardMaterial(`ELEVATOR   ·   ${floorCode(floor)}`), -0.03, 2.48, front + 0.026, false);
  return casing;
}

function buildSwagItem(parent: THREE.Group, mats: OfficeMaterials, item: SwagItemId, x: number, y: number, z: number): void {
  if (item === "mug") {
    cyl(parent, 0.089, 0.061, 0.22, mats.fabricTeal, x, y + 0.112, z, true, 24);
    cyl(parent, 0.094, 0.094, 0.027, mats.darkMetal, x, y + 0.227, z, true, 24);
    addMesh(parent, new THREE.TorusGeometry(0.048, 0.012, 8, 16), mats.fabricTeal, x + 0.102, y + 0.145, z);
    addMesh(parent, new THREE.CircleGeometry(0.025, 16), mats.brandRed, x, y + 0.125, z + 0.077, false);
    return;
  }

  if (item === "shirt") {
    const shape = new THREE.Shape();
    shape.moveTo(-0.105, 0.31);
    shape.lineTo(-0.185, 0.23);
    shape.lineTo(-0.143, 0.166);
    shape.lineTo(-0.104, 0.193);
    shape.lineTo(-0.104, 0.028);
    shape.lineTo(0.104, 0.028);
    shape.lineTo(0.104, 0.193);
    shape.lineTo(0.143, 0.166);
    shape.lineTo(0.185, 0.23);
    shape.lineTo(0.105, 0.31);
    shape.lineTo(0.057, 0.32);
    shape.quadraticCurveTo(0, 0.244, -0.057, 0.32);
    shape.closePath();
    box(parent, 0.238, 0.027, 0.19, mats.darkMetal, x, y + 0.014, z, false);
    addMesh(parent, new THREE.ExtrudeGeometry(shape, { depth: 0.021, bevelEnabled: false }), mats.fabricGray, x, y, z);
    addMesh(parent, new THREE.CircleGeometry(0.023, 16), mats.brandRed, x, y + 0.183, z + 0.022, false);
    return;
  }

  rounded(parent, 0.166, 0.217, 0.029, 0.012, mats.brandBracket, x, y + 0.108, z, false);
  addMesh(parent, new THREE.CircleGeometry(0.04, 18), mats.brandRed, x - 0.013, y + 0.144, z + 0.016, false);
  box(parent, 0.053, 0.048, 0.008, mats.brandBracket, x + 0.027, y + 0.073, z + 0.017, false, 0, 0, 0.32);
  box(parent, 0.074, 0.013, 0.008, mats.darkMetal, x, y + 0.043, z + 0.017, false);
}

function buildDisplayShelf(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const shelf = new THREE.Group();
  shelf.position.set(prop.x, 0, prop.z);
  shelf.rotation.y = prop.rotation ?? 0;
  group.add(shelf);
  const swag = prop.kind === "swag-shelf";
  const w = prop.w ?? 1.75;
  const d = prop.d ?? 0.55;
  const h = prop.h ?? 1.9;
  const frame = swag ? mats.woodDark : mats.darkMetal;
  const surface = swag ? mats.woodLight : mats.metal;
  for (const x of [-w / 2 + 0.026, w / 2 - 0.026]) {
    for (const z of [-d / 2 + 0.026, d / 2 - 0.026]) {
      box(shelf, 0.052, h, 0.05, frame, x, h / 2, z);
    }
  }
  box(shelf, w, 0.04, d, surface, 0, h - 0.03, 0);
  const levels = h > 1.5 ? 3 : 2;
  const slots = Math.floor(w / 0.48);
  for (let rack = 0; rack < levels; rack++) {
    const y = 0.17 + rack * ((h - 0.35) / levels);
    box(shelf, w - 0.03, 0.04, d, surface, 0, y, 0);
    for (let slot = 0; slot < slots; slot++) {
      const x = (slot + 0.5) * w / slots - w / 2;
      if (swag) {
        buildSwagItem(shelf, mats, SWAG_ITEMS[(rack + slot) % SWAG_ITEMS.length].id, x, y + 0.02, 0.02);
      } else {
        addHardwareCase(shelf, mats, x, y + 0.02, -0.028, Math.min(0.4, w / slots - 0.08));
      }
    }
  }
}

function buildWorkbench(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const bench = new THREE.Group();
  bench.position.set(prop.x, 0, prop.z);
  group.add(bench);
  const w = prop.w ?? 2.4;
  const d = prop.d ?? 0.94;
  const top = 0.9;
  const swag = prop.kind === "swag-display";
  rounded(bench, w, 0.075, d, 0.021, mats.woodLight, 0, top - 0.0375, 0);
  if (swag) {
    box(bench, w - 0.07, 0.66, 0.12, mats.receptionTop, 0, 0.437, d / 2 - 0.07);
    for (const [index, item] of SWAG_ITEMS.entries()) {
      const x = (index - 1) * 0.62;
      box(bench, 0.4, 0.12, 0.35, mats.frame, x, top + 0.06, 0.04);
      buildSwagItem(bench, mats, item.id, x, top + 0.12, 0.04);
    }
    addMesh(bench, new THREE.PlaneGeometry(1.36, 0.22), placardMaterial("THIS DOT SWAG"), 0, 0.46, d / 2, false);
  } else {
    buildModernMonitor(bench, mats, -w * 0.2, top, -0.18);
    box(bench, 0.38, 0.026, 0.144, mats.fabricGray, -w * 0.2, top + 0.017, 0.11);
    addHardwareCase(bench, mats, w * 0.25, top, -0.08, 0.48);
  }
  box(bench, w - 0.08, 0.045, d - 0.07, mats.darkMetal, 0, 0.23, 0);
  for (const x of [-w / 2 + 0.075, w / 2 - 0.075]) {
    for (const z of [-d / 2 + 0.075, d / 2 - 0.075]) {
      box(bench, 0.069, top - 0.05, 0.069, mats.frame, x, (top - 0.05) / 2, z);
    }
  }
}

function buildTrophyCase(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const display = new THREE.Group();
  display.position.set(prop.x, 0, prop.z);
  group.add(display);
  const w = prop.w ?? 2.65;
  const d = prop.d ?? 0.52;
  box(display, w, 1.64, 0.045, mats.woodDark, 0, 0.85, -d / 2 + 0.024);
  for (const x of [-w / 2 + 0.025, w / 2 - 0.025]) {
    box(display, 0.05, 1.64, d, mats.woodDark, x, 0.85, 0);
  }
  for (const y of [0.14, 0.78, 1.61]) {
    box(display, w, 0.06, d, mats.wood, 0, y, 0);
  }
  for (const [i, x] of [-0.78, 0, 0.78].entries()) {
    buildDot(display, { id: `award-${i}`, kind: "dot", x, z: 0.045, y: 0.81 }, mats);
    box(display, 0.17, 0.045, 0.012, mats.gold, x, 0.795, d / 2 + 0.012, false);
  }
  buildSwagItem(display, mats, "mug", -0.65, 0.17, 0);
  buildSwagItem(display, mats, "stickers", 0.48, 0.17, 0.07);
}

function buildServerRack(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const rack = new THREE.Group();
  rack.position.set(prop.x, 0, prop.z);
  group.add(rack);
  const w = prop.w ?? 1.02;
  const d = prop.d ?? 1.12;
  const front = d / 2;
  const status = rackById(prop.id) ? mats.serverLed.clone() : null;
  if (status) status.userData.rackId = prop.id;
  if (status) box(rack, w - 0.18, 0.025, 0.012, status, 0, 2.025, front + 0.007, false);
  box(rack, w, 2.22, d - 0.12, mats.darkMetal, 0, 1.11, -0.06);
  box(rack, w - 0.13, 1.86, 0.035, mats.black, 0, 1.11, front - 0.095);
  for (const side of [-1, 1]) {
    box(rack, 0.064, 2.11, 0.16, mats.frame, side * (w / 2 - 0.041), 1.11, front - 0.08);
    box(rack, 0.012, 1.82, d - 0.25, mats.frame, side * (w / 2 + 0.003), 1.06, -0.046);
  }
  box(rack, w - 0.035, 0.12, 0.17, mats.frame, 0, 2.12, front - 0.085);
  addMesh(rack, new THREE.PlaneGeometry(0.29, 0.069), placardMaterial(prop.label ?? ""), 0, 2.123, front + 0.003, false);
  for (let slot = 0; slot < 9; slot += 1) {
    const y = 0.26 + slot * 0.193;
    box(rack, w - 0.18, 0.15, 0.065, slot % 3 === 0 ? mats.frame : mats.darkMetal, 0, y, front - 0.054);
    for (const slit of [-0.032, 0, 0.032]) {
      box(rack, 0.41, 0.014, 0.008, mats.black, -0.078, y + slit, front - 0.018, false);
    }
    box(rack, 0.06, 0.043, 0.018, mats.black, 0.257, y + 0.017, front - 0.013, false);
    box(rack, 0.022, 0.016, 0.012, status ?? (slot % 4 === 2 ? mats.amberLed : mats.serverLed), 0.24, y + 0.017, front, false);
    box(rack, 0.014, 0.012, 0.01, status ?? mats.serverLed, 0.278, y + 0.017, front, false);
  }
}

function buildCoolingUnit(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const unit = new THREE.Group();
  unit.position.set(prop.x, 0, prop.z);
  group.add(unit);
  const w = prop.w ?? 1.45;
  const d = prop.d ?? 1.0;
  const front = d / 2;
  rounded(unit, w, 2.19, d, 0.03, mats.metal, 0, 1.095, 0);
  box(unit, w - 0.18, 1.57, 0.04, mats.darkMetal, 0, 1.16, front, false);
  for (const y of [0.79, 1.52]) {
    cyl(unit, 0.295, 0.295, 0.034, mats.black, 0, y, front + 0.027, false, 20, Math.PI / 2);
    for (const angle of [0, Math.PI / 3, 2 * Math.PI / 3]) {
      box(unit, 0.48, 0.052, 0.018, mats.frame, 0, y, front + 0.052, false, 0, 0, angle);
    }
    cyl(unit, 0.084, 0.084, 0.03, mats.metal, 0, y, front + 0.065, false, 12, Math.PI / 2);
  }
  box(unit, 0.165, 0.072, 0.025, mats.screen, w / 2 - 0.27, 2.03, front + 0.012, false);
  box(unit, 0.031, 0.025, 0.015, mats.serverLed, w / 2 - 0.27, 2.03, front + 0.031, false);
}

function buildBreakerPanel(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const panel = new THREE.Group();
  panel.position.set(prop.x, 0, prop.z);
  group.add(panel);
  const w = prop.w ?? 0.62;
  const d = prop.d ?? 0.52;
  const h = prop.h ?? 1.82;
  rounded(panel, w, h, d, 0.02, mats.frame, 0, h / 2, 0);
  box(panel, w - 0.08, h - 0.18, 0.03, mats.darkMetal, 0, h / 2 + 0.01, d / 2 + 0.014);
  // Branch breakers: circuit 4 is the amber one on the second row.
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 2; col += 1) {
      const y = 0.64 + row * 0.16;
      const circuit4 = row === 1 && col === 0;
      box(panel, 0.075, 0.105, 0.04, circuit4 ? mats.amberLed : mats.metal,
        col ? 0.13 : -0.13, y, d / 2 + 0.045);
      if (circuit4) {
        addMesh(panel, new THREE.PlaneGeometry(0.075, 0.04), placardMaterial("4"),
          col ? 0.13 : -0.13, y + 0.085, d / 2 + 0.072, false);
      }
    }
  }
  // Main breaker: a red lever inside a dark surround.
  box(panel, 0.24, 0.19, 0.035, mats.black, 0, 1.43, d / 2 + 0.034);
  box(panel, 0.15, 0.11, 0.06, mats.red, 0, 1.43, d / 2 + 0.064);
  box(panel, 0.045, 0.17, 0.035, mats.metal, 0, 1.43, d / 2 + 0.092);
  box(panel, 0.018, 0.09, 0.012, mats.red, 0.1, 1.43, d / 2 + 0.052);
  addMesh(panel, new THREE.PlaneGeometry(0.36, 0.09), placardMaterial("POWER"), 0, 1.66, d / 2 + 0.038, false);
}

function buildServerConsole(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const console = new THREE.Group();
  console.position.set(prop.x, 0, prop.z);
  group.add(console);
  const w = prop.w ?? 2.65;
  const d = prop.d ?? 0.9;
  rounded(console, w, 0.075, d, 0.018, mats.darkMetal, 0, 0.8625, 0);
  box(console, w - 0.18, 0.79, 0.091, mats.frame, 0, 0.45, -d / 2 + 0.075);
  for (const x of [-w / 2 + 0.11, w / 2 - 0.11]) {
    box(console, 0.11, 0.84, d - 0.10, mats.darkMetal, x, 0.42, 0);
  }
  for (const x of [-0.39, 0.39]) {
    box(console, 0.19, 0.033, 0.15, mats.frame, x, 0.92, -0.16);
    box(console, 0.045, 0.17, 0.033, mats.metal, x, 1.016, -0.19);
    rounded(console, 0.64, 0.38, 0.079, 0.022, mats.black, x, 1.25, -0.16);
    addMesh(console, new THREE.PlaneGeometry(0.58, 0.32), mats.screenTexture, x, 1.25, -0.119, false);
  }
  box(console, 0.41, 0.027, 0.144, mats.fabricGray, 0, 0.915, 0.14);
  buildPaperwork(console, mats, -0.91, 0.9, 0.07, -0.16, mats.blue);
  buildPhone(console, mats, 0.95, 0.9, 0, 0);
}

function addBasementFixtures(group: THREE.Group, mats: OfficeMaterials): void {
  for (const [y, material] of [[2.47, mats.darkMetal], [2.28, mats.red]] as const) {
    cyl(group, 0.047, 0.047, 20.6, material, 0, y, -8.72, true, 10, 0, 0, Math.PI / 2);
  }
  for (const x of [-8.2, -3.05, 2.1, 7.7]) {
    box(group, 1.64, 0.121, 0.14, mats.frame, x, 2.63, -8.83);
    box(group, 1.47, 0.061, 0.033, mats.utilityLight, x, 2.62, -8.743, false);
  }
  for (const x of [-9.65, 3.35]) {
    box(group, 0.037, 0.004, 7.75, mats.amberLed, x, 0.012, -4.27, false);
  }
}

/**
 * The maintenance bay keeps the data hall cold, but the elevator/console/
 * workbench side gets warm practicals so it still feels like This Dot.
 */
function buildBasketball(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const court = new THREE.Group();
  court.position.set(prop.x, 0, prop.z);
  group.add(court);

  const rimX = BASKETBALL.rimX - prop.x;
  const boardX = BASKETBALL.boardX - prop.x;
  const wallX = BASKETBALL.wallX - prop.x;
  const { rimY, rimRadius, rimThickness } = BASKETBALL;
  const rimPaint = new THREE.MeshStandardMaterial({ color: 0xef5824, roughness: 0.37, metalness: 0.16 });
  const courtPaint = new THREE.MeshStandardMaterial({ color: 0x234147, roughness: 0.85 });
  box(court, boardX + 1.1, 0.012, 2.68, courtPaint, (boardX - 1.1) / 2, 0.006);
  for (let panel = -2.5; panel <= 2.5; panel += 1) {
    const pad = box(court, 0.02, 2.5, 0.44, courtPaint, wallX + 0.01, 1.25, panel * 0.45, false);
    pad.receiveShadow = true;
  }
  for (const z of [-1.06, 1.06]) {
    box(court, boardX, 0.004, 0.035, mats.white, boardX / 2, 0.015, z, false);
  }
  box(court, 0.043, 0.004, 2.15, mats.white, 0, 0.015, 0, false);
  addMesh(court, new THREE.TorusGeometry(1.06, 0.018, 4, 32, Math.PI), mats.white,
    0, 0.014, 0, false, -Math.PI / 2, 0, Math.PI / 2);

  box(court, 0.08, 0.64, 1.22, mats.frame, boardX + 0.04, rimY + 0.21);
  box(court, 0.027, 0.57, 1.15, mats.white, boardX - 0.014, rimY + 0.21);
  for (const z of [-0.25, 0.25]) {
    box(court, 0.009, 0.29, 0.023, rimPaint, boardX - 0.03, rimY + 0.146, z);
  }
  for (const y of [rimY + 0.013, rimY + 0.28]) {
    box(court, 0.009, 0.023, 0.51, rimPaint, boardX - 0.03, y);
  }
  box(court, 0.15, 0.045, 0.135, rimPaint, boardX - 0.075, rimY - 0.026);
  addMesh(court, new THREE.TorusGeometry(rimRadius, rimThickness, 10, 36), rimPaint,
    rimX, rimY, 0, true, -Math.PI / 2);

  const cords = 10;
  const ringPoint = (segment: number, radius: number, y: number) => {
    const angle = segment * 2 * Math.PI / cords;
    return new THREE.Vector3(rimX + radius * Math.cos(angle), y, radius * Math.sin(angle));
  };
  const thread = (start: THREE.Vector3, end: THREE.Vector3) => {
    const direction = end.clone().sub(start);
    const middle = start.clone().lerp(end, 0.5);
    const mesh = cyl(court, 0.005, 0.005, direction.length(), mats.white, middle.x, middle.y, middle.z, false, 5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  };
  for (let i = 0; i < cords; i += 1) {
    const top = ringPoint(i, rimRadius, rimY);
    const bottom = ringPoint(i, 0.16, rimY - 0.33);
    const middle = ringPoint(i + 0.5, 0.21, rimY - 0.18);
    thread(top, middle);
    thread(ringPoint(i + 1, rimRadius, rimY), middle);
    thread(middle, bottom);
    thread(middle, ringPoint(i + 1, 0.16, rimY - 0.33));
    thread(bottom, ringPoint(i + 1, 0.16, rimY - 0.33));
  }
}

function buildDeskGolf(group: THREE.Group, mats: OfficeMaterials): void {
  const { x, nearZ, farZ, halfWidth, holes } = DESK_GOLF;
  const length = nearZ - farZ;
  const middle = (nearZ + farZ) / 2;
  const felt = new THREE.MeshStandardMaterial({ color: 0x286443, roughness: 0.95 });
  box(group, halfWidth * 2, 0.018, length, felt, x, 0.009, middle);
  for (const side of [-1, 1]) box(group, 0.061, 0.082, length, mats.woodDark, x + halfWidth * side, 0.044, middle);
  for (const z of [nearZ, farZ]) box(group, halfWidth * 2, 0.082, 0.061, mats.woodDark, x, 0.044, z);
  for (const [index, { tee }] of holes.entries()) {
    box(group, 0.14, 0.006, 0.041, index === 0 ? mats.white : mats.orange, x + tee[0], 0.021, tee[1]);
  }
}

/** The idle deck is separate so a seated player's live board can replace it. */
function buildCardTableDisplay(group: THREE.Group, mats: OfficeMaterials): THREE.Group {
  const table = new THREE.Group();
  table.name = "card-table-idle-display";
  table.position.set(CARD_TABLE.x, CARD_TABLE.topY, CARD_TABLE.z);
  group.add(table);
  const felt = new THREE.MeshStandardMaterial({ color: "#214f40", roughness: 0.95 });
  rounded(table, CARD_TABLE.width - 0.24, 0.014, CARD_TABLE.depth - 0.24, 0.04, felt, 0, 0.007, 0, false);
  for (const side of [-1, 1]) {
    box(table, CARD_TABLE.width - 0.38, 0.003, 0.008, mats.gold, 0, 0.016, side * (CARD_TABLE.depth / 2 - 0.19), false);
    box(table, 0.008, 0.003, CARD_TABLE.depth - 0.38, mats.gold, side * (CARD_TABLE.width / 2 - 0.19), 0.016, 0, false);
  }

  const materials = new Map<string, { material: THREE.MeshStandardMaterial; load: () => void }>();
  function artwork(url: string) {
    const existing = materials.get(url);
    if (existing) return existing;
    const material = new THREE.MeshStandardMaterial({ color: "#e9dcb8", roughness: 0.9 });
    let loaded = false;
    let disposed = false;
    material.addEventListener("dispose", () => { disposed = true; });
    const load = () => {
      if (loaded || disposed) return;
      loaded = true;
      // Load thumbnails when the office camera first sees the table.
      loadCardArtwork(url, (texture) => {
        if (disposed) {
          texture.dispose();
          return;
        }
        material.color.set("#ffffff");
        material.map = texture;
        material.needsUpdate = true;
      });
    };
    const entry = { material, load };
    materials.set(url, entry);
    return entry;
  }

  function card(id: "dotsprout" | "dotember" | "card-back", x: number, z: number, angle: number, height = 0.027) {
    const parcel = new THREE.Group();
    parcel.position.set(x, height, z);
    parcel.rotation.y = angle;
    table.add(parcel);
    box(parcel, 0.32, 0.009, 0.48, mats.paper, 0, 0, 0, false);
    const { material, load } = artwork(`/cards/game/256/${id}.webp`);
    const face = addMesh(parcel, new THREE.PlaneGeometry(0.32, 0.48), material,
      0, 0.005, 0, false, -Math.PI / 2);
    face.onBeforeRender = load;
  }
  card("dotsprout", -0.48, 0.48, -0.16);
  card("dotember", 0.03, 0.45, 0.1);
  card("card-back", -0.46, -0.46, Math.PI + 0.13);
  card("card-back", 0.02, -0.49, Math.PI - 0.11);
  box(table, 0.32, 0.07, 0.48, mats.paper, 1.22, 0.053, 0.08, false);
  card("card-back", 1.22, 0.08, 0, 0.094);
  for (let i = 0; i < 4; i++) {
    cyl(table, 0.077, 0.077, 0.022, i % 2 ? mats.gold : mats.fabricTeal,
      1.22, 0.027 + i * 0.024, -0.52, true, 20);
  }
  return table;
}

function buildActivityBench(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const w = prop.w ?? 1.2;
  const d = prop.d ?? 0.6;
  const h = prop.h ?? 0.84;
  const { x, z } = prop;
  const id = prop.id.replace(/-bench$/, "");
  const legs = (material: Material, size = 0.048, inset = 0.075) => {
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
      box(group, size, h - 0.11, size, material,
        x + dx * (w / 2 - inset), (h - 0.11) / 2, z + dz * (d / 2 - inset));
    }
  };
  const shelf = (material: Material, height = 0.23, thickness = 0.045) =>
    box(group, w - 0.20, thickness, d - 0.14, material, x, height, z);

  if (id === "swag-sprint") {
    // Packing bench: warm wood top, teal apron and cardboard shipping boxes.
    rounded(group, w, 0.07, d, 0.02, mats.wood, x, h - 0.035, z);
    box(group, w - 0.06, 0.075, d - 0.08, mats.fabricTeal, x, h - 0.09, z);
    box(group, w - 0.1, 0.012, 0.014, mats.fabricTeal, x, h - 0.004, z + d / 2 - 0.007);
    box(group, w - 0.1, 0.012, 0.014, mats.fabricTeal, x, h - 0.004, z - d / 2 + 0.007);
    legs(mats.frame, 0.052, 0.08);
    shelf(mats.woodLight, 0.23, 0.04);
    for (const [bw, bh, bd, bx, bz] of [
      [0.24, 0.15, 0.17, -0.28, -0.04],
      [0.17, 0.11, 0.15, -0.04, 0.05],
      [0.14, 0.08, 0.13, 0.24, -0.03],
    ]) {
      box(group, bw, bh, bd, mats.woodLight, x + bx * w, 0.25 + bh / 2, z + bz * d, false);
      box(group, bw + 0.01, 0.014, 0.03, mats.paper, x + bx * w, 0.25 + bh - 0.01, z + bz * d, false, 0, 0.2);
    }
    const tape = addMesh(group, new THREE.TorusGeometry(0.052, 0.018, 8, 20), mats.orange,
      x + w * 0.3, 0.276, z + 0.15, false, Math.PI / 2);
    tape.rotation.z = 0.4;
    box(group, 0.2, 0.048, 0.012, mats.white, x - w * 0.18, h - 0.09, z + d / 2 - 0.035, false);
  } else if (id === "sticker-flick") {
    // Design table: white laminate, brick-red apron and thin black legs.
    rounded(group, w, 0.065, d, 0.02, mats.white, x, h - 0.0325, z);
    box(group, w - 0.07, 0.065, d - 0.08, mats.red, x, h - 0.0825, z);
    box(group, w - 0.1, 0.012, 0.014, mats.red, x, h - 0.004, z + d / 2 - 0.007);
    box(group, w - 0.1, 0.012, 0.014, mats.red, x, h - 0.004, z - d / 2 + 0.007);
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
      cyl(group, 0.028, 0.028, h - 0.09, mats.black,
        x + dx * (w / 2 - 0.08), (h - 0.09) / 2, z + dz * (d / 2 - 0.08), true, 10);
    }
    box(group, w - 0.16, 0.02, 0.02, mats.black, x, 0.17, z + d / 2 - 0.08);
    box(group, w - 0.16, 0.02, 0.02, mats.black, x, 0.17, z - d / 2 + 0.08);
    shelf(mats.white, 0.21, 0.028);
    for (const [sw, sd, sx, sz, material] of [
      [0.3, 0.21, -0.24, -0.03, mats.orange],
      [0.26, 0.18, 0.08, 0.05, mats.fabricTeal],
      [0.22, 0.16, 0.3, -0.04, mats.blue],
    ] as const) {
      box(group, sw, 0.012, sd, material, x + sx, 0.231, z + sz, false, 0, 0.2);
    }
  } else if (id === "find-bug") {
    // QA lab bench: grey metal top, dark frame and a drawer pedestal.
    rounded(group, w, 0.07, d, 0.02, mats.metal, x, h - 0.035, z);
    box(group, w - 0.07, 0.07, d - 0.08, mats.frame, x, h - 0.085, z);
    legs(mats.darkMetal, 0.05, 0.08);
    shelf(mats.frame, 0.22, 0.035);
    const pedestalW = w * 0.36;
    box(group, pedestalW, h - 0.1, d - 0.13, mats.fabricGray, x + w * 0.27, (h - 0.1) / 2, z);
    for (let i = 0; i < 3; i += 1) {
      const y = 0.2 + i * 0.18;
      box(group, pedestalW - 0.06, 0.15, 0.012, mats.white,
        x + w * 0.27, y, z + (d - 0.13) / 2 + 0.007, false);
      box(group, 0.085, 0.016, 0.018, mats.metal,
        x + w * 0.27, y, z + (d - 0.13) / 2 + 0.017, false);
    }
    cyl(group, 0.09, 0.075, 0.21, mats.darkMetal, x - w * 0.28, 0.335, z + 0.05, false, 14);
  } else if (id === "patch-panel") {
    // Network bench: dark metal frame, rack rails, cable spool and LED strip.
    rounded(group, w, 0.065, d, 0.018, mats.frame, x, h - 0.0325, z);
    box(group, w - 0.07, 0.07, d - 0.08, mats.darkMetal, x, h - 0.085, z);
    legs(mats.frame, 0.052, 0.075);
    for (const dx of [-1, 1]) {
      box(group, 0.03, h - 0.14, d - 0.09, mats.metal, x + dx * (w / 2 - 0.045), (h - 0.14) / 2, z);
    }
    box(group, w - 0.15, 0.012, 0.012, mats.amberLed, x, h - 0.074, z + d / 2 - 0.02, false);
    shelf(mats.darkMetal, 0.225, 0.04);
    addMesh(group, new THREE.TorusGeometry(0.085, 0.018, 8, 20), mats.black,
      x - w * 0.25, 0.292, z, false, Math.PI / 2);
    box(group, 0.2, 0.12, 0.16, mats.blue, x + w * 0.24, 0.335, z + 0.01, false);
    box(group, 0.15, 0.045, 0.1, mats.paper, x + w * 0.24, 0.418, z + 0.01, false);
  } else {
    // Card table: darker wood, thick legs, card box and cups on the shelf.
    rounded(group, w, 0.08, d, 0.03, mats.woodDark, x, h - 0.04, z);
    box(group, w - 0.07, 0.07, d - 0.09, mats.wood, x, h - 0.09, z);
    legs(mats.woodDark, 0.075, 0.09);
    shelf(mats.wood, 0.235, 0.035);
    box(group, 0.25, 0.07, 0.18, mats.paper, x - w * 0.24, 0.285, z);
    box(group, 0.17, 0.05, 0.13, mats.red, x + w * 0.06, 0.275, z + 0.03, false, 0, 0.18);
    box(group, 0.17, 0.045, 0.13, mats.blue, x + w * 0.06, 0.322, z + 0.03, false, 0, -0.12);
    for (const dx of [-0.05, 0.05]) {
      cyl(group, 0.045, 0.038, 0.085, mats.mug, x + w * 0.28 + dx, 0.295, z + 0.02, false, 14);
    }
    for (const dz of [-1, 1]) {
      box(group, 0.16, 0.035, 0.012, mats.gold, x, h - 0.085, z + dz * (d / 2 - 0.04), false);
    }
  }
}

function buildRcPit(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): THREE.Group {
  const w = prop.w ?? 1.72;
  const d = prop.d ?? 1.22;
  const pit = new THREE.Group();
  pit.position.set(prop.x, 0, prop.z);
  group.add(pit);

  // A low pit mat and a checkered start/finish line down its middle. The game
  // starts its car here, then sends it around the real office floor.
  rounded(pit, w, 0.012, d, 0.008, mats.pitMat, 0, 0.006, 0);
  for (const side of [-1, 1]) {
    box(pit, w - 0.08, 0.003, 0.032, mats.paper, 0, 0.014, side * (d / 2 - 0.04), false);
    box(pit, 0.032, 0.003, d - 0.08, mats.paper, side * (w / 2 - 0.04), 0.014, 0, false);
  }
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 2; col++) {
      box(pit, 0.085, 0.002, 0.082, (row + col) % 2 ? mats.black : mats.paper,
        -0.70 + (col ? 0.052 : -0.052), 0.016, -0.41 + row * 0.091, false);
    }
  }

  // Parked RC car on a low stand, nose pointing down the pit lane.
  const stand = new THREE.Group();
  stand.position.set(0.50, 0.03, 0.32);
  pit.add(stand);
  box(stand, 0.46, 0.032, 0.24, mats.darkMetal, 0, 0.018, 0, false);
  for (const side of [-1, 1]) {
    box(stand, 0.40, 0.012, 0.016, mats.frame, 0, 0.008, side * 0.10, false);
  }
  const carMount = new THREE.Group();
  carMount.position.y = 0.035;
  carMount.rotation.y = Math.PI / 2;
  stand.add(carMount);

  // Spare tires, a toolbox and a battery sit on the pit side.
  for (let index = 0; index < 3; index++) {
    cyl(pit, 0.092, 0.092, 0.032, mats.black, -0.66, 0.022 + index * 0.034, 0.38, false, 18);
    cyl(pit, 0.047, 0.047, 0.033, mats.paper, -0.66, 0.023 + index * 0.034, 0.38, false, 14);
  }
  box(pit, 0.29, 0.12, 0.17, mats.orange, -0.20, 0.076, 0.43, false);
  box(pit, 0.27, 0.012, 0.15, mats.black, -0.20, 0.142, 0.43, false);
  box(pit, 0.10, 0.018, 0.026, mats.frame, -0.20, 0.157, 0.43, false);
  box(pit, 0.08, 0.045, 0.12, mats.darkMetal, 0.02, 0.037, 0.48, false);
  box(pit, 0.05, 0.008, 0.012, mats.serverLed, 0.02, 0.062, 0.48, false);

  // Two pennants mark the pit box without putting anything on the racing line.
  for (const side of [-1, 1]) {
    const x = side * 0.80;
    cyl(pit, 0.006, 0.008, 0.33, mats.frame, x, 0.18, -0.51, false, 8);
    box(pit, 0.11, 0.065, 0.005, mats.orange, x + side * 0.05, 0.32, -0.51, false);
  }

  // A pit board stands behind the mat so the approach to the station sees the
  // cars first and the sign above them. Both faces fade like other placards.
  const sign = new THREE.Group();
  sign.position.set(0.45, 0, -0.63);
  pit.add(sign);
  for (const side of [-1, 1]) {
    box(sign, 0.032, 0.92, 0.032, mats.frame, side * 0.44, 0.46, 0);
  }
  box(sign, 0.98, 0.26, 0.035, mats.frame, 0, 0.86, 0, false);
  for (const [z, turn] of [[0.020, 0], [-0.020, Math.PI]] as const) {
    const face = addMesh(sign, new THREE.PlaneGeometry(0.94, 0.225), placardMaterial(SOLO_GAMES["rc-race"].sign),
      0, 0.86, z, false, 0, turn, 0);
    const signMaterial = face.material as THREE.MeshBasicMaterial;
    signMaterial.transparent = true;
    signMaterial.depthWrite = false;
    face.userData.signFace = true;
    face.renderOrder = 2;
  }
  return carMount;
}

function buildFirewallFloor(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const floor = new THREE.Group();
  floor.position.set(prop.x, 0, prop.z);
  group.add(floor);
  const width = FIREWALL_FLOOR.columns * FIREWALL_FLOOR.tile;
  const depth = FIREWALL_FLOOR.rows * FIREWALL_FLOOR.tile;

  box(floor, width + 0.24, 0.035, depth + 0.24, mats.darkMetal, 0, 0.0175, 0);
  for (let row = 0; row < FIREWALL_FLOOR.rows; row++) {
    for (let column = 0; column < FIREWALL_FLOOR.columns; column++) {
      const { x, z } = firewallTilePosition(column, row);
      const tile = box(floor, FIREWALL_FLOOR.tile - FIREWALL_FLOOR.gap, 0.018,
        FIREWALL_FLOOR.tile - FIREWALL_FLOOR.gap, mats.pitMat, x, 0.043, z, false);
      tile.receiveShadow = true;
      if ((row + column) % 2 === 0) {
        box(floor, 0.14, 0.004, 0.012, mats.serverLed, x, 0.054, z, false);
        box(floor, 0.012, 0.004, 0.11, mats.serverLed, x + 0.065, 0.054, z - 0.047, false);
      }
    }
  }
  for (const side of [-1, 1]) {
    box(floor, width + 0.28, 0.07, 0.07, mats.frame, 0, 0.045, side * (depth / 2 + 0.105));
    box(floor, 0.07, 0.07, depth + 0.16, mats.frame, side * (width / 2 + 0.105), 0.045, 0);
    box(floor, 0.045, 0.012, depth + 0.08, mats.serverLed,
      side * (width / 2 + 0.067), 0.085, 0, false);
  }
  box(floor, width + 0.12, 0.012, 0.035, mats.serverLed, 0, 0.083, -depth / 2 - 0.055, false);
}

function buildPhotoBooth(parent: THREE.Group, prop: PropDef): THREE.Group {
  const booth = new THREE.Group();
  booth.name = prop.id;
  booth.position.set(prop.x, 0, prop.z);
  booth.rotation.y = prop.rotation ?? 0;
  parent.add(booth);
  const { width, depth } = PHOTO_BOOTH;
  const enamel = new THREE.MeshStandardMaterial({ color: 0x284a44, roughness: 0.48 });
  const fabric = new THREE.MeshStandardMaterial({ color: 0x8d464c, roughness: 0.95 });
  const fold = new THREE.MeshStandardMaterial({ color: 0x71363e, roughness: 0.95 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd8b779, metalness: 0.44, roughness: 0.36 });
  const cream = new THREE.MeshStandardMaterial({ color: 0xf3dfb1, roughness: 0.65 });
  const lens = new THREE.MeshStandardMaterial({ color: 0x1a2729, metalness: 0.28, roughness: 0.23 });

  rounded(booth, width, 0.14, depth, 0.045, enamel, 0, 0.07);
  rounded(booth, width, 0.26, depth, 0.05, enamel, 0, 2.22);
  box(booth, width - 0.18, 0.03, depth + 0.01, brass, 0, 2.075);
  box(booth, width - 0.22, 1.93, 0.09, fabric, 0, 1.1, -0.57);
  for (const side of [-1, 1]) {
    const x = side * (width / 2 - 0.08);
    box(booth, 0.15, 1.97, depth - 0.12, enamel, x, 1.12);
    box(booth, 0.06, 1.95, 0.045, brass, x, 1.11, 0.64);
    sphere(booth, 0.045, cream, side * 0.86, 2.22, 0.70, false);
    for (let panel = 0; panel < 5; panel++) {
      const curtainX = side * (1.15 - panel * 0.079);
      rounded(booth, 0.09, 1.93 - panel * 0.04, 0.12, 0.037, panel % 2 ? fold : fabric, curtainX, 1.11 + panel * 0.02, 0.40);
    }
  }

  rounded(booth, 1.40, 0.34, 0.47, 0.045, enamel, 0, 0.31, -0.11);
  rounded(booth, 1.48, 0.11, 0.52, 0.038, fabric, 0, 0.53, -0.11);
  rounded(booth, 0.34, 0.23, 0.18, 0.035, cream, 0, 1.83, 0.56);
  cyl(booth, 0.085, 0.085, 0.045, lens, 0, 1.82, 0.665, false, 24, Math.PI / 2);
  cyl(booth, 0.045, 0.045, 0.048, brass, 0, 1.82, 0.682, false, 20, Math.PI / 2);

  const sign = placardMaterial("PHOTO BOOTH");
  for (const side of [-1, 1]) {
    addMesh(booth, new THREE.PlaneGeometry(1.58, 0.22), sign, 0, 2.22, side * 0.696, false, 0, side === 1 ? 0 : Math.PI);
  }
  return booth;
}

function buildProp(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  switch (prop.kind) {
    case "chair":
      buildChair(group, prop, mats);
      break;
    case "partition":
      buildPartition(group, prop, mats);
      break;
    case "reception":
      buildReception(group, prop, mats);
      break;
    case "build-console":
      buildCiConsole(group, prop, mats);
      break;
    case "copier":
      buildCopier(group, prop, mats);
      break;
    case "device-dock":
      buildDeviceDock(group, prop, mats);
      break;
    case "coffee-cart":
      buildCoffeeCart(group, prop, mats);
      break;
    case "water-cooler":
      buildWaterCooler(group, prop, mats);
      break;
    case "fridge":
      buildFridge(group, prop, mats);
      break;
    case "break-counter":
      buildBreakCounter(group, prop, mats);
      break;
    case "break-table":
      buildTable(group, prop, mats, "break");
      break;
    case "conference-table":
      buildTable(group, prop, mats, "conference");
      break;
    case "coffee-table":
      buildTable(group, prop, mats, "coffee");
      break;
    case "sofa":
      buildSofa(group, prop, mats);
      break;
    case "bookshelf":
      buildBookshelf(group, prop, mats);
      break;
    case "filing":
      buildFiling(group, prop, mats);
      break;
    case "plant":
      buildPlant(group, prop, mats, false);
      break;
    case "plant-small":
      buildPlant(group, prop, mats, true);
      break;
    case "whiteboard":
      buildWhiteboard(group, prop, mats);
      break;
    case "noticeboard":
      buildNoticeboard(group, prop, mats);
      break;
    case "poster":
      buildPoster(group, prop, mats);
      break;
    case "clock":
      buildClock(group, prop, mats);
      break;
    case "brand-emblem":
      buildBrandEmblem(group, prop, mats);
      break;
    case "trash":
      buildTrash(group, prop, mats);
      break;
    case "side-table":
      buildSideTable(group, prop, mats);
      break;
    case "hardware-case":
      buildHardwareCase(group, prop, mats);
      break;
    case "vending":
      buildVending(group, prop, mats);
      break;
    case "tv":
      buildTv(group, prop, mats);
      break;
    case "dot":
      buildDot(group, prop, mats);
      break;
    case "mug":
      buildMug(group, prop, mats);
      break;
    case "lamp":
      buildLamp(group, prop, mats);
      break;
    case "placard":
      buildPlacard(group, prop, mats);
      break;
    case "hardware-shelf":
    case "swag-shelf":
      buildDisplayShelf(group, prop, mats);
      break;
    case "tech-bench":
    case "swag-display":
      buildWorkbench(group, prop, mats);
      break;
    case "trophy-case":
      buildTrophyCase(group, prop, mats);
      break;
    case "basketball":
      buildBasketball(group, prop, mats);
      break;
    case "desk-golf":
      buildDeskGolf(group, mats);
      break;
    case "activity-bench":
      buildActivityBench(group, prop, mats);
      break;
    case "server-rack":
      buildServerRack(group, prop, mats);
      break;
    case "cooling-unit":
      buildCoolingUnit(group, prop, mats);
      break;
    case "server-console":
      buildServerConsole(group, prop, mats);
      break;
    case "breaker-panel":
      buildBreakerPanel(group, prop, mats);
      break;
    case "firewall-floor":
      buildFirewallFloor(group, prop, mats);
      break;
    default:
      break;
  }
}

function addLights(group: THREE.Group, basement: boolean): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(basement ? 0xc4def5 : 0xffe2b9, basement ? 1.55 : 2.85);
  sun.position.set(-5.5, 10.5, basement ? 6 : -14);
  sun.target.position.set(0, 0, 0.5);
  sun.castShadow = true;
  sun.shadow.camera.left = -18;
  sun.shadow.camera.right = 18;
  sun.shadow.camera.top = 18;
  sun.shadow.camera.bottom = -18;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 48;
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.025;
  group.add(sun, sun.target);

  // Fill from the camera side: the sun is at the north windows, so without
  // this the visible fronts of desks and people sit in shadow.
  const fill = new THREE.DirectionalLight(basement ? 0xd8edff : 0xfff0db, basement ? 0.64 : 1.10);
  fill.position.set(6, 9, 17);
  fill.target.position.set(0, 0.8, 0);
  group.add(fill, fill.target);

  const rim = new THREE.DirectionalLight(0xb4d8ed, 0.48);
  rim.position.set(-13, 7, 8);
  rim.target.position.set(0, 0.8, 0);
  group.add(rim, rim.target);

  group.add(new THREE.HemisphereLight(basement ? 0xd6e8ff : 0xf1f2e8, basement ? 0x56616e : 0x74725e, 1.34));

  const points: Array<[number, number, number, number, number]> = basement ? [
    [-5.4, 2.67, -4.73, 23, 7],
    [0.75, 2.67, -4.73, 24, 7],
    [7.46, 2.65, -5.8, 20, 6.4],
    [5.55, 2.62, 4.1, 15, 6.4],
  ] : [
    [1.5, 2.7, 6.6, 23, 6.4],
    [-5.0, 2.8, 1.6, 17, 7.0],
    [7.3, 2.8, 0.7, 16, 6.5],
    [8.4, 2.7, -6.0, 15, 5.5],
  ];
  for (const [x, y, z, intensity, distance] of points) {
    const light = new THREE.PointLight(basement ? 0xc5eaff : 0xffe0b6, intensity, distance, 2);
    light.position.set(x, y, z);
    group.add(light);
  }
  return sun;
}

function buildGround(group: THREE.Group): void {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(256, 256, 30, 256, 256, 300);
    gradient.addColorStop(0, "#303a36");
    gradient.addColorStop(0.55, "#1e2828");
    gradient.addColorStop(1, "#141c1d");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 512, 512);
    ctx.globalAlpha = 0.08;
    for (let i = 0; i < 2400; i += 1) {
      ctx.fillStyle = i % 2 ? "#8a7a5e" : "#070806";
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
    }
    ctx.globalAlpha = 1;
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  const ground = addMesh(
    group,
    new THREE.PlaneGeometry(70, 70),
    material,
    0,
    -0.46,
    0,
    false,
    -Math.PI / 2,
  );
  ground.receiveShadow = true;
}

/** Draw opaque furniture in material batches while keeping each area independently culled. */
function batchFurniture(furniture: THREE.Group, unbatched: ReadonlySet<THREE.Mesh>): void {
  furniture.updateMatrixWorld(true);
  const chunks = new Map<string, THREE.Mesh[]>();
  const position = new THREE.Vector3();
  furniture.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || unbatched.has(child) || Array.isArray(child.material) || child.material.transparent) return;
    child.getWorldPosition(position);
    const x = Math.floor((position.x + 11) / 7.4);
    const z = Math.floor((position.z + 9) / 6);
    const key = `${x}:${z}:${child.material.id}:${child.castShadow}:${child.receiveShadow}`;
    const chunk = chunks.get(key) ?? [];
    chunk.push(child);
    chunks.set(key, chunk);
  });
  for (const chunk of chunks.values()) {
    if (chunk.length < 2) continue;
    const geometries = chunk.map((mesh) => (
      mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()
    ).applyMatrix4(mesh.matrixWorld));
    const merged = mergeGeometries(geometries);
    for (const geometry of geometries) geometry.dispose();
    if (!merged) continue;
    const first = chunk[0];
    const mesh = new THREE.Mesh(merged, first.material);
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    furniture.add(mesh);
    for (const piece of chunk) {
      piece.removeFromParent();
      piece.geometry.dispose();
    }
  }
}

export function buildOffice(shared: OfficeMaterials, floor: FloorId): OfficeBuild {
  const palette: THREE.Material[] = [];
  const mats = floor === DISCO_FLOOR ? discoMaterials(shared, palette) : shared;
  const group = new THREE.Group();
  group.name = `office-floor-${floor}`;
  const occluders: THREE.Mesh[] = [];
  const computerScreens = new Map<string, ComputerScreen>();
  let copierScreenMesh: THREE.Mesh | null = null;
  const placards: Array<THREE.Mesh | THREE.Sprite> = [];
  let elevatorDoor: THREE.Mesh | null = null;
  let photoBooth: THREE.Group | null = null;
  let shuffleboardSign: THREE.Group | null = null;
  let golfSign: THREE.Group | null = null;
  let rcPitMount: THREE.Group | null = null;
  const rugTextures = new Map<string, THREE.Texture>();
  const level = OFFICE_LEVELS[floor];
  const kitchen = floor === GROUND_FLOOR ? new KitchenScene(level.props, mats) : null;
  const basement = floor === BASEMENT_FLOOR;

  buildGround(group);
  buildFloor(group, mats, level.surfaces, basement);
  buildCeiling(group, mats, basement);
  buildWalls(group, mats, level.walls, occluders, basement);
  const furniture = new THREE.Group();
  for (const entry of level.props) {
    if (floor === DISCO_FLOOR && ["disco-dj-booth", "disco-speaker-left", "disco-speaker-right"].includes(entry.id)) continue;
    const label = EVENT_LABELS[entry.id];
    const prop = label ? { ...entry, label } : entry;
    if (kitchen && (prop.id === "break-fridge" || prop.id === "break-vending")) continue;
    if ((kitchen && prop.id === "pizza-shuffle-sign") || prop.id === "desk-golf-sign") {
      const sign = new THREE.Group();
      sign.name = prop.id;
      buildPlacard(sign, prop, mats);
      group.add(sign);
      if (prop.id === "desk-golf-sign") golfSign = sign;
      else shuffleboardSign = sign;
    } else if (prop.kind === "elevator") {
      elevatorDoor = buildElevator(group, prop, mats, floor);
      occluders.push(elevatorDoor);
    } else if (prop.kind === "photo-booth") {
      photoBooth = buildPhotoBooth(group, prop);
    } else if (prop.kind === "rc-pit") {
      rcPitMount = buildRcPit(furniture, prop, mats);
    } else if (prop.kind === "rug") {
      buildRug(furniture, prop, rugTextures);
    } else if (prop.kind === "desk") {
      const screen = buildDesk(furniture, prop, mats);
      screen.updateWorldMatrix(true, false);
      computerScreens.set(prop.id, {
        mesh: screen,
        center: screen.getWorldPosition(new THREE.Vector3()),
        normal: new THREE.Vector3(0, 0, 1).transformDirection(screen.matrixWorld),
        right: new THREE.Vector3(1, 0, 0).transformDirection(screen.matrixWorld),
      });
    } else {
      buildProp(furniture, prop, mats);
    }
  }
  if (basement) addBasementFixtures(furniture, mats);
  furniture.traverse((child) => {
    if (child instanceof THREE.Mesh && child.userData.copierScreen === true) copierScreenMesh = child;
  });
  let copierScreen: CopierScreen | null = null;
  if (copierScreenMesh) {
    const mesh = copierScreenMesh as THREE.Mesh;
    mesh.updateWorldMatrix(true, false);
    copierScreen = {
      mesh,
      center: mesh.getWorldPosition(new THREE.Vector3()),
      normal: new THREE.Vector3(0, 0, 1).transformDirection(mesh.matrixWorld),
      right: new THREE.Vector3(1, 0, 0).transformDirection(mesh.matrixWorld),
    };
  }
  const keepWhole = new Set([...computerScreens.values()].map(({ mesh }) => mesh));
  if (copierScreen) keepWhole.add(copierScreen.mesh);
  batchFurniture(furniture, keepWhole);
  // The drill rack gets a real hinged door. It is added after batching so the
  // door can swing independently of the merged rack shell.
  const serverDoors = new Map<string, THREE.Group>();
  if (basement) {
    const rack = SERVER_RACKS.find((entry) => entry.id === DRILL_RACK_ID);
    if (rack) {
      const pivot = new THREE.Group();
      pivot.position.set(rack.x - 0.46, 0, rack.z + 0.56);
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.88, 0.028), mats.darkMetal);
      door.position.set(0.46, 1.08, 0);
      door.castShadow = true;
      pivot.add(door);
      for (let slot = 0; slot < 5; slot += 1) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.018, 0.034), mats.black);
        vent.position.set(0.46, 1.5 - slot * 0.16, 0.006);
        pivot.add(vent);
      }
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.15, 0.04), mats.metal);
      handle.position.set(0.85, 1.06, 0.04);
      pivot.add(handle);
      group.add(pivot);
      serverDoors.set(rack.id, pivot);
    }
  }
  group.add(furniture);
  const cardTableDisplay = floor === CARD_TABLE.floor ? buildCardTableDisplay(group, mats) : null;
  group.traverse((child) => {
    if (child.userData.signFace && (child instanceof THREE.Mesh || child instanceof THREE.Sprite)) {
      placards.push(child);
    }
  });
  if (kitchen) group.add(kitchen.group);
  const rackLights = new Map<string, THREE.MeshBasicMaterial>();
  group.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
      if (material.userData.rackId && material instanceof THREE.MeshBasicMaterial) rackLights.set(material.userData.rackId, material);
    }
  });
  const maintenance = new MaintenanceScene(group, floor, rackLights);
  const disco = floor === DISCO_FLOOR ? new DiscoScene(group, level.props) : null;
  const shadowLight = disco?.shadowLight ?? addLights(group, basement);

  return {
    group, shadowLight, occluders, computerScreens, copierScreen, elevatorDoor, photoBooth, placards,
    kitchen, shuffleboardSign, golfSign, cardTableDisplay, rcPitMount, serverDoors, maintenance, disco,
    dispose() {
      group.removeFromParent();
      kitchen?.dispose();
      maintenance.dispose();
      disco?.dispose();
      disposeFloorMeshes(group, shared, palette);
    },
  };
}

function disposeFloorMeshes(group: THREE.Group, shared: OfficeMaterials, palette: readonly THREE.Material[]): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set(palette);
  const textures = new Set<THREE.Texture>();
  group.traverse((child) => {
    if (child instanceof THREE.DirectionalLight || child instanceof THREE.PointLight) child.dispose();
    if (child instanceof THREE.Mesh) {
      geometries.add(child.geometry);
      for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
        materials.add(material);
      }
    } else if (child instanceof THREE.Sprite) {
      materials.add(child.material);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) {
    if (shared.allMaterials.includes(material)) continue;
    for (const value of Object.values(material)) {
      if (value instanceof THREE.Texture && !shared.allTextures.includes(value)) textures.add(value);
    }
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
  group.clear();
}
