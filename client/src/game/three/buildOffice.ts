import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { type FloorId } from "@shared/constants";
import { ELEVATOR, OFFICE_LEVELS, wallSegments, type FloorDef, type PropDef, type WallRun } from "@shared/world";
import type { OfficeMaterials } from "./officeAssets";

export interface OfficeBuild {
  group: THREE.Group;
  occluders: THREE.Mesh[];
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

function buildWalls(
  group: THREE.Group,
  mats: OfficeMaterials,
  walls: readonly WallRun[],
  occluders: THREE.Mesh[],
): void {
  for (const wall of walls) {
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
          wallPiece(width - 0.05, 0.29, 0.045, mats.wallSage, position, 0.19);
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
      const material = reception || wall.style === "half" ? mats.wallSage : mats.wall;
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
      wallPiece(length, 0.066, wall.thickness + 0.036, mats.wallWarm, mid, wall.height);
      if (wall.style === "wall") {
        const paneling = reception ? mats.wood : mats.wallSage;
        wallPiece(length - 0.015, 0.68, wall.thickness + 0.021, paneling, mid, 0.437);
        wallPiece(length - 0.015, 0.032, wall.thickness + 0.045, reception ? mats.woodDark : mats.wallWarm, mid, 0.79);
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

function buildFloor(group: THREE.Group, mats: OfficeMaterials, surfaces: readonly FloorDef[]): void {
  // Diorama base.
  rounded(group, 23.6, 0.32, 19.0, 0.07, mats.stage, 0, -0.2, 0.15);
  box(group, 22.22, 0.073, 0.079, mats.woodDark, 0, -0.031, 8.5);

  // Carpet plane.
  const materials = { carpet: mats.carpetFloor, wood: mats.woodFloor, lino: mats.linoFloor, operations: mats.operationsFloor };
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

/** A CRT and keyboard with the working side facing local -Z. */
function buildComputer(
  parent: THREE.Group,
  mats: OfficeMaterials,
  x: number,
  y: number,
  z: number,
  rotation = 0,
  dark = false,
): void {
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
  addMesh(g, new THREE.PlaneGeometry(0.344, 0.228), mats.desktop, 0, 0.263, -0.185, false, 0, Math.PI);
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

function buildDesk(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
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
  const darkComputer = jim || prop.variant === "shipping" || prop.variant === "support";
  buildComputer(g, mats, boss ? -0.38 : -0.15, top, 0.07, jim ? -0.18 : 0.13, darkComputer);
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
  } else if (prop.variant === "shipping") {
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
}

function buildCopier(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  rounded(g, 0.91, 0.1, 0.72, 0.024, mats.darkMetal, 0, 0.063, 0);
  rounded(g, 0.96, 0.69, 0.73, 0.035, mats.white, 0, 0.451, 0);
  rounded(g, 0.958, 0.31, 0.69, 0.022, mats.darkMetal, 0, 0.857, -0.015);
  rounded(g, 0.97, 0.164, 0.72, 0.026, mats.white, 0, 1.037, -0.01);
  rounded(g, 0.72, 0.082, 0.49, 0.026, mats.paper, -0.035, 1.148, -0.085, true, -0.055);
  box(g, 0.186, 0.027, 0.041, mats.darkMetal, -0.035, 1.151, 0.171);
  for (let i = 0; i < 3; i += 1) {
    const y = 0.244 + i * 0.173;
    rounded(g, 0.824, 0.153, 0.044, 0.012, mats.paper, 0, y, 0.369);
    box(g, 0.211, 0.024, 0.029, mats.darkMetal, 0, y + 0.037, 0.39);
  }
  box(g, 0.61, 0.117, 0.017, mats.black, 0.109, 0.865, 0.339);
  box(g, 0.609, 0.028, 0.17, mats.white, 0.11, 0.807, 0.313);
  box(g, 0.29, 0.008, 0.18, mats.paper, 0.16, 0.826, 0.308, false, 0, 0.1);
  rounded(g, 0.286, 0.028, 0.155, 0.009, mats.darkMetal, 0.25, 1.117, 0.243, true, 0.17);
  box(g, 0.103, 0.012, 0.068, mats.screen, 0.187, 1.131, 0.244, false, 0.17);
  for (const [x, material] of [[0.26, mats.white], [0.31, mats.red], [0.36, mats.plant]] as const) {
    cyl(g, 0.014, 0.014, 0.01, material, x, 1.133, 0.254, false, 8);
  }
}

function buildPrinter(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  const w = prop.solid ? prop.solid.w : 0.7;
  const d = prop.solid ? prop.solid.d : 0.6;
  buildSideTable(g, { ...prop, x: 0, z: 0, w, d }, mats, false);
  rounded(g, w - 0.09, 0.222, d - 0.12, 0.035, mats.white, 0, 0.726, -0.024);
  box(g, 0.31, 0.046, 0.018, mats.darkMetal, 0, 0.753, 0.216);
  box(g, 0.34, 0.027, 0.127, mats.metal, 0, 0.712, 0.239);
  box(g, 0.24, 0.007, 0.112, mats.paper, -0.021, 0.728, 0.242, false, 0, 0.13);
  box(g, 0.219, 0.012, 0.141, mats.darkMetal, 0, 0.841, -0.079);
  cyl(g, 0.013, 0.013, 0.008, mats.plant, 0.196, 0.84, 0.137, false, 8);
}

function buildCoffeeCart(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  rounded(g, 1.05, 0.1, 0.62, 0.025, mats.wood, 0, 0.87, 0);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(g, 0.07, 0.82, 0.07, mats.woodDark, sx * 0.44, 0.44, sz * 0.24);
      cyl(g, 0.06, 0.06, 0.04, mats.black, sx * 0.44, 0.035, sz * 0.24, true, 10, 0, 0, Math.PI / 2);
    }
  }
  box(g, 0.92, 0.035, 0.52, mats.woodDark, 0, 0.36, 0);
  box(g, 0.72, 0.52, 0.42, mats.woodLight, 0, 0.62, 0);
  buildCoffeeMaker(g, mats, -0.22, 0.92, 0.012);
  buildCup(g, mats, 0.23, 0.92, 0.142, mats.mug);
  buildCup(g, mats, 0.37, 0.92, 0.091, mats.fabricTeal);
  box(g, 0.25, 0.071, 0.16, mats.woodDark, 0.284, 0.956, -0.138);
  for (let i = 0; i < 5; i += 1) {
    box(g, 0.022, 0.078, 0.084, i % 2 ? mats.paper : mats.orange, 0.203 + i * 0.042, 1.001, -0.13, false, 0, 0, 0.2);
  }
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
  rounded(g, 0.59, 0.314, 0.352, 0.026, mats.darkMetal, -0.93, 1.079, -0.054);
  rounded(g, 0.42, 0.226, 0.024, 0.013, mats.black, -0.984, 1.079, 0.128);
  box(g, 0.025, 0.143, 0.035, mats.metal, -0.81, 1.077, 0.147);
  box(g, 0.075, 0.021, 0.011, mats.screen, -0.715, 1.167, 0.127, false);
  for (let i = 0; i < 6; i += 1) {
    box(g, 0.021, 0.018, 0.009, mats.paper, -0.733 + (i % 2) * 0.034, 1.128 - Math.floor(i / 2) * 0.032, 0.128, false);
  }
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
  rounded(g, w, 0.09, d, 0.03, mats.wood, 0, topY, 0);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(g, 0.1, topY, 0.1, mats.woodDark, sx * (w / 2 - 0.2), topY / 2, sz * (d / 2 - 0.15));
    }
  }
  if (kind === "conference") {
    const surface = topY + 0.045;
    buildPaperwork(g, mats, -0.7, surface, 0.24, 0.1, mats.blue);
    buildPaperwork(g, mats, 0.6, surface, -0.29, -0.15, mats.red);
    buildCup(g, mats, -1.45, surface, -0.2, mats.mug);
    buildCup(g, mats, 1.46, surface, -0.2, mats.fabricTeal);
    rounded(g, 0.21, 0.073, 0.22, 0.032, mats.darkMetal, 0, surface + 0.036, 0);
    cyl(g, 0.065, 0.065, 0.012, mats.black, 0, surface + 0.077, 0, false, 12);
    for (const side of [-1, 1]) {
      box(g, 0.032, 0.007, 0.027, mats.fabricGray, side * 0.07, surface + 0.073, 0.055, false);
    }
  } else {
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
  addMesh(g, new THREE.PlaneGeometry(w, h), mats.poster, 0, 0, 0.025, false);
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

function buildSign(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, prop.y ?? 1.9, prop.z);
  g.rotation.y = prop.rotation ?? 0;
  group.add(g);
  const w = prop.w ?? 3.8;
  const h = prop.h ?? 0.82;
  box(g, w + 0.1, h + 0.1, 0.04, mats.frame, 0, 0, 0, false);
  addMesh(g, new THREE.PlaneGeometry(w, h), mats.sign, 0, 0, 0.03, false);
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

function buildPaperBox(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  rounded(g, 0.55, 0.45, 0.45, 0.02, mats.woodLight, 0, 0.23, 0);
  box(g, 0.3, 0.012, 0.2, mats.paper, 0, 0.47, 0, false, 0, 0.2);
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

function buildDundie(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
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

function buildRug(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const variant = prop.variant ?? "reception";
  const texture = mats.rugTextures[variant] ?? mats.rugTextures.reception;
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
      transparent: false,
    }));
    face.name = prop.id;
    face.position.z = 0.045;
    face.scale.set(w, h, 1);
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
  addMesh(sign, new THREE.PlaneGeometry(w - 0.035, 0.254), placardMaterial(prop.label ?? ""), 0, 0, 0.024, false);
}

function buildElevator(group: THREE.Group, prop: PropDef, mats: OfficeMaterials, floor: FloorId): THREE.Mesh {
  const shell = new THREE.Group();
  shell.position.set(prop.x, 0, prop.z);
  shell.rotation.y = prop.rotation ?? 0;
  group.add(shell);
  const w = prop.w ?? 2.24;
  const d = prop.d ?? 0.64;
  const front = d / 2;
  const casing = box(shell, w, 2.75, d, mats.wall, 0, 1.375, 0);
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
  addMesh(shell, new THREE.PlaneGeometry(1.48, 0.27), placardMaterial(`ELEVATOR   ·   ${floor}`), -0.03, 2.48, front + 0.026, false);
  return casing;
}

function buildCarton(group: THREE.Group, mats: OfficeMaterials, x: number, y: number, z: number, w: number): void {
  rounded(group, w, 0.25, 0.36, 0.013, mats.woodLight, x, y + 0.125, z);
  box(group, 0.053, 0.006, 0.364, mats.gold, x, y + 0.252, z, false);
  box(group, 0.135, 0.055, 0.006, mats.paper, x - 0.059, y + 0.14, z + 0.182, false);
  box(group, 0.07, 0.009, 0.003, mats.blue, x - 0.077, y + 0.145, z + 0.186, false);
}

function buildStockShelf(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const shelf = new THREE.Group();
  shelf.position.set(prop.x, 0, prop.z);
  shelf.rotation.y = prop.rotation ?? 0;
  group.add(shelf);
  const w = prop.w ?? 1.75;
  const d = prop.d ?? 0.55;
  const h = prop.h ?? 1.9;
  for (const x of [-w / 2 + 0.026, w / 2 - 0.026]) {
    for (const z of [-d / 2 + 0.026, d / 2 - 0.026]) {
      box(shelf, 0.052, h, 0.05, mats.darkMetal, x, h / 2, z);
    }
  }
  box(shelf, w, 0.04, d, mats.metal, 0, h - 0.03, 0);
  const levels = h > 1.5 ? 3 : 2;
  const slots = Math.floor(w / 0.48);
  for (let rack = 0; rack < levels; rack += 1) {
    const y = 0.17 + rack * ((h - 0.35) / levels);
    box(shelf, w - 0.03, 0.04, d, mats.metal, 0, y, 0);
    for (let slot = 0; slot < slots; slot += 1) {
      if ((slot + rack) % 5 === 4) continue;
      buildCarton(shelf, mats, (slot + 0.5) * w / slots - w / 2, y + 0.02, -0.028, Math.min(0.43, w / slots - 0.08));
    }
  }
}

function buildPackingBench(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const bench = new THREE.Group();
  bench.position.set(prop.x, 0, prop.z);
  group.add(bench);
  const w = prop.w ?? 2.4;
  const d = prop.d ?? 0.94;
  const top = 0.9;
  rounded(bench, w, 0.075, d, 0.021, mats.woodLight, 0, top - 0.0375, 0);
  box(bench, w - 0.08, 0.045, d - 0.07, mats.darkMetal, 0, 0.23, 0);
  for (const x of [-w / 2 + 0.075, w / 2 - 0.075]) {
    for (const z of [-d / 2 + 0.075, d / 2 - 0.075]) {
      box(bench, 0.069, top - 0.05, 0.069, mats.frame, x, (top - 0.05) / 2, z);
    }
  }
  if (prop.variant === "archive") {
    buildPaperwork(bench, mats, -0.33, top, 0.1, -0.13, mats.blue);
    buildPaperwork(bench, mats, 0.33, top, -0.15, 0.18, mats.red);
    buildPaperwork(bench, mats, 0.33, top + 0.035, -0.12, -0.03, mats.fabricTeal);
  } else {
    buildCarton(bench, mats, -w / 2 + 0.35, top, -0.11, 0.54);
    buildCarton(bench, mats, w / 2 - 0.36, 0.25, -0.03, 0.54);
    buildPaperwork(bench, mats, w / 2 - 0.27, top, 0.11, -0.08, mats.blue);
    const tape = addMesh(bench, new THREE.TorusGeometry(0.053, 0.016, 8, 16), mats.gold, 0.24, top + 0.019, 0.13);
    tape.rotation.x = Math.PI / 2;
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
    buildDundie(display, { id: `award-${i}`, kind: "dundie", x, z: 0.045, y: 0.81 }, mats);
    box(display, 0.17, 0.045, 0.012, mats.gold, x, 0.795, d / 2 + 0.012, false);
  }
  buildCarton(display, mats, -0.65, 0.17, 0, 0.51);
  buildPaperwork(display, mats, 0.48, 0.17, 0.07, 0.16, mats.red);
}

function buildProp(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  switch (prop.kind) {
    case "desk":
      buildDesk(group, prop, mats);
      break;
    case "chair":
      buildChair(group, prop, mats);
      break;
    case "partition":
      buildPartition(group, prop, mats);
      break;
    case "reception":
      buildReception(group, prop, mats);
      break;
    case "copier":
      buildCopier(group, prop, mats);
      break;
    case "printer":
      buildPrinter(group, prop, mats);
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
    case "sign":
      buildSign(group, prop, mats);
      break;
    case "trash":
      buildTrash(group, prop, mats);
      break;
    case "side-table":
      buildSideTable(group, prop, mats);
      break;
    case "paper-box":
      buildPaperBox(group, prop, mats);
      break;
    case "vending":
      buildVending(group, prop, mats);
      break;
    case "tv":
      buildTv(group, prop, mats);
      break;
    case "dundie":
      buildDundie(group, prop, mats);
      break;
    case "mug":
      buildMug(group, prop, mats);
      break;
    case "rug":
      buildRug(group, prop, mats);
      break;
    case "lamp":
      buildLamp(group, prop, mats);
      break;
    case "placard":
      buildPlacard(group, prop, mats);
      break;
    case "stock-shelf":
      buildStockShelf(group, prop, mats);
      break;
    case "packing-bench":
      buildPackingBench(group, prop, mats);
      break;
    case "trophy-case":
      buildTrophyCase(group, prop, mats);
      break;
    default:
      break;
  }
}

function addLights(group: THREE.Group): void {
  const sun = new THREE.DirectionalLight(0xffe2b9, 2.85);
  sun.position.set(-5.5, 10.5, -14);
  sun.target.position.set(0, 0, 0.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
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
  const fill = new THREE.DirectionalLight(0xfff0db, 1.10);
  fill.position.set(6, 9, 17);
  fill.target.position.set(0, 0.8, 0);
  group.add(fill, fill.target);

  const rim = new THREE.DirectionalLight(0xb4d8ed, 0.48);
  rim.position.set(-13, 7, 8);
  rim.target.position.set(0, 0.8, 0);
  group.add(rim, rim.target);

  group.add(new THREE.HemisphereLight(0xf1f2e8, 0x74725e, 1.34));

  const points: Array<[number, number, number, number, number]> = [
    [1.5, 2.7, 6.6, 23, 6.4],
    [-5.0, 2.8, 1.6, 17, 7.0],
    [7.3, 2.8, 0.7, 16, 6.5],
    [8.4, 2.7, -6.0, 15, 5.5],
  ];
  for (const [x, y, z, intensity, distance] of points) {
    const light = new THREE.PointLight(0xffe0b6, intensity, distance, 2);
    light.position.set(x, y, z);
    group.add(light);
  }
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
function batchFurniture(furniture: THREE.Group): void {
  furniture.updateMatrixWorld(true);
  const chunks = new Map<string, THREE.Mesh[]>();
  const position = new THREE.Vector3();
  furniture.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || Array.isArray(child.material) || child.material.transparent) return;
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

export function buildOffice(mats: OfficeMaterials, floor: FloorId): OfficeBuild {
  const group = new THREE.Group();
  group.name = `office-floor-${floor}`;
  const occluders: THREE.Mesh[] = [];
  const level = OFFICE_LEVELS[floor];

  buildGround(group);
  buildFloor(group, mats, level.surfaces);
  buildWalls(group, mats, level.walls, occluders);
  const furniture = new THREE.Group();
  for (const prop of level.props) {
    if (prop.kind === "elevator") {
      occluders.push(buildElevator(group, prop, mats, floor));
    } else {
      buildProp(furniture, prop, mats);
    }
  }
  batchFurniture(furniture);
  group.add(furniture);
  addLights(group);

  return { group, occluders };
}
