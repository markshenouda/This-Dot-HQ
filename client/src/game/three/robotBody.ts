import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { createAvatarParts, type Arm } from "./avatarBody";

const { addHand } = createAvatarParts();

type Material = THREE.MeshStandardMaterial;

export interface RobotMaterials {
  /** Pearl shell used for the chest, limb segments and boots. */
  shell: Material;
  /** A slightly lighter shell for replaceable panels. */
  panel: Material;
  /** Exposed rubber joints and the mechanical waist. */
  joint: Material;
  /** Coral pinstripes and cuffs. */
  accent: Material;
  /** Dark soles. */
  sole: Material;
}

export interface RobotLimb {
  pivot: THREE.Group;
  joint: THREE.Group;
}

function addRounded(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  radius: number,
  material: Material,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, radius), material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

function addSphere(parent: THREE.Object3D, radius: number, material: Material, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 12), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function addCylinder(
  parent: THREE.Object3D,
  radiusTop: number,
  radiusBottom: number,
  height: number,
  material: Material,
  x: number,
  y: number,
  z: number,
  segments = 18,
) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/** Narrow a rounded box toward one end without rebuilding its geometry. */
function taper(mesh: THREE.Mesh, bottomX: number, bottomZ: number, topX: number, topZ: number) {
  mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox!;
  const height = box.max.y - box.min.y;
  const position = mesh.geometry.getAttribute("position");
  for (let i = 0; i < position.count; i += 1) {
    const t = THREE.MathUtils.clamp((position.getY(i) - box.min.y) / height, 0, 1);
    position.setX(i, position.getX(i) * THREE.MathUtils.lerp(bottomX, topX, t));
    position.setZ(i, position.getZ(i) * THREE.MathUtils.lerp(bottomZ, topZ, t));
  }
  position.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}

function makeArm(side: number, m: RobotMaterials): Arm {
  const arm = new THREE.Group();
  arm.position.set(side * 0.247, 1.36, 0);
  const elbow = new THREE.Group();
  elbow.position.y = -0.24;
  arm.add(elbow);

  // Exposed ball socket, then the shoulder shell. The cap rotates with the arm
  // so the socket opens up naturally as DOT-01 lifts a hand.
  addSphere(arm, 0.074, m.joint, 0, 0, 0);
  addRounded(arm, 0.16, 0.15, 0.185, 0.062, m.shell, side * 0.012, -0.052, 0);
  addRounded(arm, 0.132, 0.014, 0.152, 0.007, m.joint, side * 0.021, -0.126, 0.002);
  const upper = addRounded(arm, 0.123, 0.168, 0.14, 0.044, m.shell, side * 0.027, -0.204, 0.004);
  taper(upper, 0.94, 0.95, 1.02, 1.02);

  // Elbow hinge: rubber ball, a graphite disc on the outside, and a short
  // forearm shell that leaves the joint visible.
  addSphere(elbow, 0.062, m.joint, side * 0.028, 0, 0.004);
  const hinge = addCylinder(elbow, 0.046, 0.046, 0.022, m.joint, side * 0.089, 0, 0.004, 14);
  hinge.rotation.z = Math.PI / 2;
  const forearm = addRounded(elbow, 0.116, 0.196, 0.13, 0.042, m.shell, side * 0.038, -0.137, 0.009);
  taper(forearm, 0.9, 0.9, 1.03, 1.03);
  addRounded(elbow, 0.129, 0.031, 0.142, 0.012, m.accent, side * 0.041, -0.226, 0.01);
  addSphere(elbow, 0.034, m.joint, side * 0.045, -0.248, 0.022);

  const { hand, poseHand } = addHand(arm, elbow, side, m.shell, m.joint);
  hand.position.set(side * 0.045, -0.298, 0.022);
  return { pivot: arm, joint: elbow, poseHand };
}

function makeLeg(side: number, m: RobotMaterials): RobotLimb {
  const leg = new THREE.Group();
  leg.position.set(side * 0.125, 0.855, 0);
  const knee = new THREE.Group();
  knee.position.y = -0.36;
  leg.add(knee);

  addSphere(leg, 0.068, m.joint, 0, 0, 0);
  const thigh = addRounded(leg, 0.166, 0.334, 0.183, 0.058, m.shell, 0, -0.181, 0);
  taper(thigh, 0.85, 0.88, 1, 1.01);
  addSphere(knee, 0.061, m.joint, 0, 0, 0.005);
  const hinge = addCylinder(knee, 0.045, 0.045, 0.022, m.joint, side * 0.077, 0, 0.005, 14);
  hinge.rotation.z = Math.PI / 2;
  const shin = addRounded(knee, 0.14, 0.306, 0.156, 0.048, m.shell, 0, -0.171, 0.007);
  taper(shin, 0.86, 0.87, 1.02, 1.02);
  addCylinder(knee, 0.048, 0.054, 0.062, m.joint, 0, -0.342, 0.012);
  addRounded(knee, 0.168, 0.106, 0.282, 0.036, m.shell, 0, -0.417, 0.05);
  addRounded(knee, 0.157, 0.06, 0.092, 0.024, m.panel, 0, -0.401, 0.146);
  addRounded(knee, 0.174, 0.026, 0.289, 0.012, m.sole, 0, -0.478, 0.05);
  return { pivot: leg, joint: knee };
}

/** Build DOT-01's robot shell around the same joint hierarchy player avatars
 * use, so the reception poses and camera framing keep working unchanged. */
export function buildRobotBody(root: THREE.Group, body: THREE.Group, m: RobotMaterials) {
  // Chest: broad at the shoulder yoke, fitted at the waist, with a lighter
  // replaceable front panel and a short mechanical neck.
  const chest = addRounded(body, 0.5, 0.42, 0.295, 0.098, m.shell, 0, 1.25, 0);
  taper(chest, 0.73, 0.82, 1, 1.02);
  const plate = addRounded(body, 0.31, 0.175, 0.032, 0.048, m.panel, 0, 1.303, 0.132);
  taper(plate, 0.9, 1, 1.02, 1);
  addCylinder(body, 0.092, 0.121, 0.062, m.shell, 0, 1.447, 0);
  addCylinder(body, 0.057, 0.071, 0.15, m.joint, 0, 1.49, 0);
  addCylinder(body, 0.067, 0.067, 0.012, m.accent, 0, 1.47, 0);

  // Exposed waist and pelvis. The coral pinstripe is the body's tie-in to the
  // helmet ring and wrist cuffs.
  const waist = addCylinder(body, 0.116, 0.13, 0.085, m.joint, 0, 1.008, 0);
  waist.scale.z = 0.8;
  const waistRing = addCylinder(body, 0.121, 0.121, 0.012, m.accent, 0, 1.046, 0);
  waistRing.scale.z = 0.8;
  const pelvis = addRounded(root, 0.34, 0.18, 0.24, 0.07, m.shell, 0, 0.9, 0);
  taper(pelvis, 0.86, 0.92, 0.98, 1);

  // Flank vents and a vented service panel on the back break up the large
  // uninterrupted shell without adding noisy greebles.
  for (const side of [-1, 1]) {
    for (let vent = 0; vent < 3; vent += 1) {
      addRounded(body, 0.008, 0.014, 0.076, 0.004, m.joint, side * (0.202 + vent * 0.004),
        1.15 + vent * 0.033, 0.018);
    }
  }
  addRounded(body, 0.25, 0.2, 0.014, 0.032, m.panel, 0, 1.27, -0.145);
  for (let vent = 0; vent < 3; vent += 1) {
    addRounded(body, 0.16, 0.014, 0.008, 0.006, m.joint, 0, 1.225 + vent * 0.045, -0.154);
  }

  const arms = [-1, 1].map((side) => {
    const arm = makeArm(side, m);
    body.add(arm.pivot);
    return arm;
  });
  const legs = [-1, 1].map((side) => {
    const leg = makeLeg(side, m);
    root.add(leg.pivot);
    return leg;
  });

  return { arms, legs };
}
