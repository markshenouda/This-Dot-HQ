import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import {
  FLOORS,
  PROPS,
  STATIONS,
  WALLS,
  wallSegments,
  type PropDef,
} from "@shared/world";
import type { OfficeMaterials } from "./officeAssets";

export interface OfficeBuild {
  group: THREE.Group;
  occluders: THREE.Mesh[];
  taskStation: { x: number; z: number };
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

/** Wall pieces with door gaps. Solid wall meshes are camera occluders. */
function buildWalls(
  group: THREE.Group,
  mats: OfficeMaterials,
  occluders: THREE.Mesh[],
): void {
  for (const wall of WALLS) {
    const segments = wallSegments(wall);
    for (const segment of segments) {
      const length = segment.end - segment.start;
      if (length <= 0.01) continue;
      const midX = wall.axis === "x" ? (segment.start + segment.end) / 2 : wall.at;
      const midZ = wall.axis === "x" ? wall.at : (segment.start + segment.end) / 2;
      const w = wall.axis === "x" ? length : wall.thickness;
      const d = wall.axis === "x" ? wall.thickness : length;

      if (wall.style === "glass") {
        const glass = box(
          group,
          w,
          wall.height - 0.08,
          Math.max(0.025, wall.thickness * 0.25),
          mats.glass,
          midX,
          (wall.height - 0.08) / 2 + 0.02,
          midZ,
          false,
        );
        glass.castShadow = false;
        glass.receiveShadow = false;

        // Frame posts and rails.
        const postCount = Math.max(1, Math.round(length / 2.2));
        for (let i = 0; i <= postCount; i += 1) {
          const t = i / postCount;
          const px = wall.axis === "x" ? segment.start + length * t : wall.at;
          const pz = wall.axis === "x" ? wall.at : segment.start + length * t;
          box(group, 0.055, wall.height, 0.065, mats.frame, px, wall.height / 2, pz);
        }
        if (wall.axis === "x") {
          box(group, length, 0.07, 0.07, mats.frame, midX, wall.height, midZ);
          box(group, length, 0.07, 0.07, mats.frame, midX, 0.04, midZ);
        } else {
          box(group, 0.07, 0.07, length, mats.frame, midX, wall.height, midZ);
          box(group, 0.07, 0.07, length, mats.frame, midX, 0.04, midZ);
        }
        continue;
      }

      const material = wall.style === "half" ? mats.wallWarm : mats.wall;
      const mesh = box(group, w, wall.height, d, material, midX, wall.height / 2, midZ);
      if (wall.style === "wall") occluders.push(mesh);

      // Baseboard and top cap.
      if (wall.axis === "x") {
        box(group, length, 0.09, wall.thickness + 0.035, mats.trim, midX, 0.045, midZ);
        box(group, length, 0.07, wall.thickness + 0.03, mats.wallWarm, midX, wall.height, midZ);
      } else {
        box(group, wall.thickness + 0.035, 0.09, length, mats.trim, midX, 0.045, midZ);
        box(group, wall.thickness + 0.03, 0.07, length, mats.wallWarm, midX, wall.height, midZ);
      }
    }

    // Door frames.
    for (const [from, to] of wall.doors ?? []) {
      const frameMat = wall.style === "glass" ? mats.frame : mats.trim;
      const a = wall.axis === "x" ? { x: from, z: wall.at } : { x: wall.at, z: from };
      const b = wall.axis === "x" ? { x: to, z: wall.at } : { x: wall.at, z: to };
      box(group, 0.08, wall.height - 0.1, 0.16, frameMat, a.x, (wall.height - 0.1) / 2, a.z);
      box(group, 0.08, wall.height - 0.1, 0.16, frameMat, b.x, (wall.height - 0.1) / 2, b.z);
      if (wall.axis === "x") {
        box(group, to - from, 0.1, 0.16, frameMat, (from + to) / 2, wall.height - 0.06, wall.at);
        box(group, to - from, 0.018, 0.42, mats.gold, (from + to) / 2, 0.012, wall.at, false);
      } else {
        box(group, 0.16, 0.1, to - from, frameMat, wall.at, wall.height - 0.06, (from + to) / 2);
        box(group, 0.42, 0.018, to - from, mats.gold, wall.at, 0.012, (from + to) / 2, false);
      }
    }

    // Windows are inset sky panels on the north wall (the wall stays solid).
    for (const [from, to] of wall.windows ?? []) {
      const width = to - from;
      const cx = wall.axis === "x" ? (from + to) / 2 : wall.at;
      const cz = wall.axis === "x" ? wall.at : (from + to) / 2;
      const skyZ = wall.axis === "x" ? wall.at + wall.thickness / 2 + 0.002 : cz;
      const skyX = wall.axis === "x" ? cx : wall.at + 0.002;
      const sky = addMesh(
        group,
        new THREE.PlaneGeometry(width - 0.18, 1.55),
        mats.sky,
        skyX,
        1.62,
        skyZ,
        false,
        0,
        wall.axis === "x" ? 0 : Math.PI / 2,
      );
      sky.castShadow = false;
      sky.receiveShadow = false;
      const frontZ = skyZ + 0.035;
      const frontX = skyX + 0.035;
      const frameMat = mats.trim;
      if (wall.axis === "x") {
        box(group, width - 0.08, 0.08, 0.1, frameMat, cx, 2.42, frontZ);
        box(group, width - 0.08, 0.08, 0.1, frameMat, cx, 0.82, frontZ);
        box(group, 0.08, 1.65, 0.1, frameMat, from + 0.05, 1.62, frontZ);
        box(group, 0.08, 1.65, 0.1, frameMat, to - 0.05, 1.62, frontZ);
        for (let y = 0.95; y < 2.35; y += 0.2) {
          box(group, width - 0.25, 0.025, 0.04, mats.paper, cx, y, frontZ + 0.04, false);
        }
      } else {
        box(group, 0.1, 0.08, width - 0.08, frameMat, frontX, 2.42, cz);
        box(group, 0.1, 0.08, width - 0.08, frameMat, frontX, 0.82, cz);
      }
    }
  }
}

function buildFloor(group: THREE.Group, mats: OfficeMaterials): void {
  // Diorama base.
  rounded(group, 23.6, 0.32, 19.0, 0.07, mats.stage, 0, -0.2, 0.15);
  box(group, 23.8, 0.035, 0.1, mats.gold, 0, 0.013, 8.15, false);

  // Carpet plane.
  const carpet = addMesh(
    group,
    new THREE.PlaneGeometry(22.2, 17.6),
    mats.carpetFloor,
    0,
    0,
    0,
    false,
    -Math.PI / 2,
  );
  carpet.receiveShadow = true;

  for (const floor of FLOORS) {
    if (floor.id === "main") continue;
    const material =
      floor.material === "wood"
        ? mats.woodFloor
        : floor.material === "lino"
          ? mats.linoFloor
          : mats.carpetFloor;
    const plane = addMesh(
      group,
      new THREE.PlaneGeometry(floor.w, floor.d),
      material,
      floor.x + floor.w / 2,
      0.007,
      floor.z + floor.d / 2,
      false,
      -Math.PI / 2,
    );
    plane.receiveShadow = true;
  }
}

function buildDesk(
  group: THREE.Group,
  prop: PropDef,
  mats: OfficeMaterials,
): void {
  const w = prop.w ?? 2.0;
  const d = prop.d ?? 1.0;
  const boss = prop.variant === "boss";
  const topMat = boss ? mats.woodLight : mats.wood;
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  g.rotation.y = prop.rotation ?? 0;
  group.add(g);

  rounded(g, w, 0.075, d, 0.02, topMat, 0, 0.755, 0);
  box(g, w - 0.08, 0.5, 0.035, mats.woodDark, 0, 0.5, d / 2 - 0.025);
  for (const side of [-1, 1]) {
    box(g, 0.075, 0.74, d - 0.1, mats.woodDark, side * (w / 2 - 0.075), 0.37, 0);
  }
  // Drawer bank.
  box(g, 0.52, 0.55, d - 0.16, mats.woodLight, -w / 2 + 0.32, 0.36, 0.02);
  for (let i = 0; i < 3; i += 1) {
    box(g, 0.42, 0.12, 0.02, mats.wood, -w / 2 + 0.32, 0.19 + i * 0.16, d / 2 - 0.055);
    box(g, 0.14, 0.02, 0.03, mats.metal, -w / 2 + 0.32, 0.19 + i * 0.16, d / 2 - 0.04);
  }

  // Bulky 2005 monitor, screen facing the worker (north).
  rounded(g, 0.46, 0.36, 0.34, 0.025, mats.white, 0, 0.96, -0.08);
  box(g, 0.32, 0.23, 0.02, mats.screen, 0, 0.98, -0.255);
  box(g, 0.24, 0.04, 0.2, mats.white, 0, 0.78, -0.08);
  box(g, 0.08, 0.16, 0.08, mats.white, 0, 0.77, -0.08);
  box(g, 0.36, 0.025, 0.14, mats.darkMetal, 0, 0.795, 0.15);
  // Papers, mug, desk plant.
  box(g, 0.3, 0.012, 0.22, mats.paper, 0.52, 0.798, 0.18, false, 0, 0.18);
  box(g, 0.24, 0.012, 0.18, mats.paper, -0.36, 0.808, 0.24, false, 0, -0.12);
  cyl(g, 0.045, 0.04, 0.1, mats.mug, 0.7, 0.84, 0.14);
  if (prop.variant === "dwight") {
    cyl(g, 0.05, 0.045, 0.12, mats.red, 0.5, 0.85, -0.12);
  }
  if (prop.variant === "jim") {
    cyl(g, 0.036, 0.036, 0.06, mats.blue, 0.55, 0.82, 0.24);
  }
}

function buildChair(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  g.rotation.y = prop.rotation ?? 0;
  group.add(g);
  const fabric =
    prop.variant === "teal"
      ? mats.fabricTeal
      : prop.variant === "green"
        ? mats.fabricGreen
        : mats.fabricGray;
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2;
    box(g, 0.045, 0.035, 0.34, mats.darkMetal, Math.sin(a) * 0.16, 0.05, Math.cos(a) * 0.16, true, 0, a, 0);
  }
  cyl(g, 0.035, 0.035, 0.34, mats.darkMetal, 0, 0.23, 0);
  rounded(g, 0.42, 0.09, 0.42, 0.04, fabric, 0, 0.44, 0);
  rounded(g, 0.4, 0.46, 0.09, 0.04, fabric, 0, 0.68, -0.18, true, -0.08);
  for (const side of [-1, 1]) {
    box(g, 0.05, 0.05, 0.3, mats.darkMetal, side * 0.23, 0.63, 0.02);
  }
}

function buildPartition(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const w = prop.w ?? 2.1;
  const d = prop.d ?? 0.08;
  const h = prop.h ?? 1.35;
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  rounded(g, w, h, d, 0.025, mats.fabricGray, 0, h / 2, 0);
  box(g, w + 0.04, 0.055, d + 0.02, mats.metal, 0, h + 0.02, 0);
  for (const side of [-1, 1]) {
    box(g, 0.06, h, d + 0.02, mats.darkMetal, side * w / 2, h / 2, 0);
  }
}

function buildReception(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  const w = prop.w ?? 4.4;
  const d = prop.d ?? 1.0;
  // Curved-ish front: a wide center and two angled wings.
  rounded(g, w, 0.98, d, 0.03, mats.wood, 0, 0.5, 0);
  rounded(g, w + 0.22, 0.095, d + 0.16, 0.03, mats.receptionTop, 0, 1.02, 0);
  box(g, w - 0.12, 0.12, 0.035, mats.woodDark, 0, 0.12, d / 2 + 0.01);
  // Desktop monitor, phone, bell, papers, flowers.
  rounded(g, 0.44, 0.34, 0.3, 0.025, mats.white, -0.55, 1.2, -0.05);
  box(g, 0.32, 0.22, 0.02, mats.screen, -0.55, 1.22, -0.215);
  box(g, 0.2, 0.15, 0.2, mats.darkMetal, 0.5, 1.13, 0.02);
  box(g, 0.24, 0.05, 0.17, mats.black, 0.5, 1.22, 0.02);
  sphere(g, 0.055, mats.gold, 0.05, 1.1, 0.24);
  box(g, 0.5, 0.03, 0.34, mats.paper, 1.35, 1.08, 0.16, false, 0, 0.06);
  cyl(g, 0.045, 0.035, 0.08, mats.white, -1.45, 1.11, 0.2);
  cyl(g, 0.09, 0.065, 0.23, mats.terracotta, -1.9, 1.16, 0.16);
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2;
    sphere(g, 0.055, mats.paper, -1.9 + Math.sin(a) * 0.08, 1.32 + (i % 2) * 0.04, 0.16 + Math.cos(a) * 0.08);
  }
}

function buildCopier(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  rounded(g, 0.95, 1.0, 0.72, 0.035, mats.paper, 0, 0.52, 0);
  rounded(g, 0.86, 0.19, 0.62, 0.025, mats.paper, 0, 1.1, -0.02);
  box(g, 0.76, 0.04, 0.52, mats.darkMetal, 0, 1.21, -0.02);
  box(g, 0.46, 0.12, 0.32, mats.paper, 0.05, 0.95, 0.28);
  box(g, 0.24, 0.18, 0.02, mats.darkMetal, -0.18, 0.83, 0.365);
  box(g, 0.11, 0.075, 0.012, mats.screen, -0.18, 0.86, 0.378);
  for (let i = 0; i < 4; i += 1) {
    box(g, 0.04, 0.025, 0.015, mats.black, -0.33 + i * 0.07, 0.8, 0.376);
  }
  box(g, 0.4, 0.12, 0.015, mats.white, 0.25, 0.22, 0.36);
  box(g, 0.42, 0.035, 0.015, mats.darkMetal, 0.25, 0.28, 0.36);
  // output paper
  box(g, 0.4, 0.012, 0.25, mats.paper, 0.04, 0.97, 0.36, false, 0, 0.04);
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
  // Coffee machine.
  rounded(g, 0.34, 0.38, 0.28, 0.02, mats.black, -0.22, 1.1, -0.03);
  box(g, 0.22, 0.06, 0.2, mats.darkMetal, -0.22, 1.28, -0.03);
  cyl(g, 0.1, 0.085, 0.17, mats.glass, -0.15, 0.98, 0.11, false, 12);
  box(g, 0.1, 0.025, 0.04, mats.black, -0.22, 0.92, 0.14);
  // Cups and condiments.
  for (let i = 0; i < 4; i += 1) {
    cyl(g, 0.04, 0.03, 0.09, mats.paper, 0.15 + (i % 2) * 0.08, 0.99 + Math.floor(i / 2) * 0.09, 0.1);
  }
  box(g, 0.2, 0.1, 0.16, mats.woodDark, 0.3, 0.95, -0.02);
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
  // Backsplash, microwave, coffee machine, sink.
  box(g, w, 1.15, 0.06, mats.wallWarm, 0, 1.5, -d / 2 + 0.03);
  rounded(g, 0.55, 0.32, 0.36, 0.02, mats.darkMetal, -0.7, 1.09, -0.04);
  box(g, 0.34, 0.22, 0.02, mats.black, -0.7, 1.1, 0.15);
  rounded(g, 0.34, 0.38, 0.28, 0.02, mats.black, 0.85, 1.12, -0.04);
  cyl(g, 0.1, 0.085, 0.17, mats.glass, 0.95, 1.0, 0.1, false, 12);
  box(g, 0.52, 0.025, 0.34, mats.metal, 0.05, 0.93, 0.02);
  cyl(g, 0.028, 0.028, 0.2, mats.metal, 0.05, 1.02, -0.04, false, 8);
  box(g, w - 0.2, 0.03, 0.04, mats.paper, 0, 0.93, -d / 2 + 0.13, false);
}

function buildTable(
  group: THREE.Group,
  prop: PropDef,
  mats: OfficeMaterials,
  kind: "break" | "conference" | "coffee",
): void {
  const g = new THREE.Group();
  g.position.set(0, 0, 0);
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
    box(g, 0.42, 0.025, 0.3, mats.paper, -0.7, topY + 0.055, 0.1, false, 0, 0.1);
    box(g, 0.34, 0.02, 0.24, mats.paper, 0.6, topY + 0.055, -0.15, false, 0, -0.08);
    cyl(g, 0.08, 0.07, 0.18, mats.glass, 1.35, topY + 0.13, 0.16, false, 12);
    cyl(g, 0.05, 0.04, 0.1, mats.mug, -1.45, topY + 0.1, -0.2);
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
  rounded(g, w, 0.42, d, 0.08, mats.leather, 0, 0.25, 0);
  rounded(g, w - 0.2, 0.16, d - 0.16, 0.07, mats.leather, 0, 0.5, 0.02);
  rounded(g, w, 0.65, 0.15, 0.06, mats.leather, 0, 0.6, -d / 2 + 0.07);
  for (const side of [-1, 1]) {
    rounded(g, 0.16, 0.5, d, 0.05, mats.leather, side * (w / 2 - 0.04), 0.4, 0);
  }
}

function buildBookshelf(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  const h = 2.0;
  const w = 0.5;
  const d = prop.d ?? 1.2;
  box(g, w, h, d, mats.woodDark, 0, h / 2, 0);
  for (let shelf = 1; shelf < 5; shelf += 1) {
    box(g, w - 0.04, 0.035, d - 0.06, mats.wood, 0, shelf * (h / 5), 0);
    const count = 5;
    for (let i = 0; i < count; i += 1) {
      const colors = [mats.red, mats.blue, mats.gold, mats.plant, mats.orange, mats.paper];
      box(
        g,
        0.05,
        0.14 + ((i * 13) % 5) * 0.03,
        d / count - 0.03,
        colors[(shelf + i) % colors.length],
        w / 2 + 0.02,
        shelf * (h / 5) + 0.09,
        -d / 2 + 0.08 + i * (d / count),
        false,
      );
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

function buildPlant(
  group: THREE.Group,
  prop: PropDef,
  mats: OfficeMaterials,
  small: boolean,
): void {
  const g = new THREE.Group();
  g.position.set(prop.x, 0, prop.z);
  group.add(g);
  const scale = small ? 0.65 : 1.0;
  cyl(g, 0.2 * scale, 0.15 * scale, 0.3 * scale, mats.terracotta, 0, 0.15 * scale, 0);
  cyl(g, 0.17 * scale, 0.17 * scale, 0.03 * scale, mats.plantDark, 0, 0.31 * scale, 0, false);
  const leafCount = small ? 5 : 9;
  for (let i = 0; i < leafCount; i += 1) {
    const a = (i / leafCount) * Math.PI * 2;
    const r = (0.16 + (i % 3) * 0.08) * scale;
    const y = (0.5 + (i % 4) * 0.14) * scale;
    const leaf = sphere(g, (0.15 + (i % 2) * 0.06) * scale, i % 3 === 0 ? mats.plantDark : mats.plant, Math.sin(a) * r, y, Math.cos(a) * r);
    leaf.scale.set(0.8, 1.3, 0.55);
  }
  cyl(g, 0.03 * scale, 0.04 * scale, 0.7 * scale, mats.woodDark, 0, 0.55 * scale, 0, false, 8);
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

function buildSideTable(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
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
  box(g, 0.4, 0.025, 0.28, mats.paper, 0, 0.63, 0, false, 0, 0.16);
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

function buildMug(group: THREE.Group, prop: PropDef, mats: OfficeMaterials): void {
  const g = new THREE.Group();
  g.position.set(prop.x, prop.y ?? 0.8, prop.z);
  group.add(g);
  cyl(g, 0.06, 0.05, 0.12, mats.white, 0, 0.06, 0);
  const handle = addMesh(g, new THREE.TorusGeometry(0.045, 0.012, 6, 12, Math.PI), mats.white, 0.06, 0.06, 0, false);
  handle.rotation.z = -Math.PI / 2;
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
  light.position.set(prop.x, 1.55, prop.z);
  g.add(light);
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
    default:
      break;
  }
}

function addLights(group: THREE.Group): void {
  const sun = new THREE.DirectionalLight(0xffd9a6, 2.9);
  sun.position.set(-8.5, 14, -12);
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
  const fill = new THREE.DirectionalLight(0xffe4c4, 1.25);
  fill.position.set(6, 9, 17);
  fill.target.position.set(0, 0.8, 0);
  group.add(fill, fill.target);

  const rim = new THREE.DirectionalLight(0x9fc4d6, 0.45);
  rim.position.set(-13, 7, 8);
  rim.target.position.set(0, 0.8, 0);
  group.add(rim, rim.target);

  group.add(new THREE.HemisphereLight(0xffefd8, 0x54483a, 1.1));
  group.add(new THREE.AmbientLight(0x8b7e69, 0.55));

  const points: Array<[number, number, number, number, number]> = [
    [1.5, 2.7, 6.1, 38, 8],
    [-4.5, 2.8, 1.6, 34, 9],
    [5.8, 2.8, 1.2, 28, 8],
    [-8.0, 2.7, -5.8, 24, 7],
    [0.0, 2.7, -5.5, 22, 7],
    [8.4, 2.7, -6.0, 18, 6.5],
    [9.4, 2.6, 0.2, 12, 5],
  ];
  for (const [x, y, z, intensity, distance] of points) {
    const light = new THREE.PointLight(0xffe0b6, intensity, distance, 2);
    light.position.set(x, y, z);
    group.add(light);
  }
}

function buildGround(group: THREE.Group, mats: OfficeMaterials): void {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(256, 256, 30, 256, 256, 300);
    gradient.addColorStop(0, "#151612");
    gradient.addColorStop(0.55, "#0c0d0a");
    gradient.addColorStop(1, "#060706");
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
  // Unlit so the stage falls away into the vignette instead of reading as a
  // second, brighter floor in the foreground.
  const material = new THREE.MeshBasicMaterial({ map: texture, color: 0xffffff });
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
  void mats;
}

export function buildOffice(mats: OfficeMaterials): OfficeBuild {
  const group = new THREE.Group();
  const occluders: THREE.Mesh[] = [];

  buildGround(group, mats);
  buildFloor(group, mats);
  buildWalls(group, mats, occluders);
  for (const prop of PROPS) buildProp(group, prop, mats);
  addLights(group);

  const copier = STATIONS.find((station) => station.id === "copier");
  return {
    group,
    occluders,
    taskStation: { x: copier?.x ?? 8.8, z: copier?.z ?? 0.7 },
  };
}
