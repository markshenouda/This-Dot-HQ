import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

type Material = THREE.MeshStandardMaterial;

export interface Arm {
  pivot: THREE.Group;
  joint: THREE.Group;
  poseHand(): void;
}

/** Build player avatars around a shared body and joint hierarchy.
 * Players track individual resources and the office disposes its whole scene. */
export function createAvatarParts(track?: (geometry: THREE.BufferGeometry, material: Material) => void) {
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
    const geo = new RoundedBoxGeometry(w, h, d, 2, radius);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    parent.add(mesh);
    track?.(geo, material);
    return mesh;
  }

  function addSphere(
    parent: THREE.Object3D,
    radius: number,
    material: Material,
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh {
    const geo = new THREE.SphereGeometry(radius, 14, 10);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    track?.(geo, material);
    return mesh;
  }

  function addTorso(body: THREE.Group, jacket: Material, widthScale = 1, relaxed = false, overshirt = false) {
    const torsoW = (relaxed ? 0.50 : 0.475) * widthScale;
    const torso = addRounded(body, torsoW, overshirt ? 0.58 : 0.555,
      relaxed ? 0.285 : 0.263, 0.079, jacket, 0, 1.16, 0);
    const vertices = torso.geometry.getAttribute("position");
    for (let i = 0; i < vertices.count; i += 1) {
      const height = vertices.getY(i) / 0.2775;
      vertices.setX(i, vertices.getX(i) * (0.94 + height * 0.12));
      vertices.setZ(i, vertices.getZ(i) * (1 + height * 0.07));
    }
  }

  /** Model one open palm facing +Z, with the fingers pointing down. Mirror the
   * whole hand so the index finger always stays next to the thumb. */
  function addHand(
    arm: THREE.Group, elbow: THREE.Group, side: number, material: Material, knuckles?: Material,
  ) {
    const hand = new THREE.Group();
    hand.name = side > 0 ? "left-hand" : "right-hand";
    hand.scale.x = side;
    elbow.add(hand);
    const palm = addRounded(hand, 0.105, 0.11, 0.074, 0.032, material, 0, 0, 0);
    if (knuckles) addRounded(hand, 0.096, 0.021, 0.077, 0.008, knuckles, 0, -0.051, 0);
    const thumb = addRounded(hand, 0.033, 0.07, 0.038, 0.015, material, 0, 0, 0, -0.21);
    thumb.name = "thumb";
    const fingers = new THREE.Group();
    fingers.position.y = knuckles ? -0.048 : -0.036;
    hand.add(fingers);
    const fingerGeometry = new RoundedBoxGeometry(0.022, 0.075, 0.031, 2, 0.011);
    track?.(fingerGeometry, material);
    for (const [name, x, length, spread] of [
      ["index", 0.039, 0.075, 0.12],
      ["middle", 0.013, 0.083, 0.035],
      ["ring", -0.013, 0.073, -0.045],
      ["pinky", -0.039, 0.056, -0.15],
    ] as const) {
      const finger = new THREE.Mesh(fingerGeometry, material);
      finger.name = name;
      finger.position.set(x, -length / 2, 0.004);
      finger.scale.y = length / 0.075;
      finger.rotation.set(-0.1, 0, spread);
      fingers.add(finger);
    }

    let lastLift = -1;
    function poseHand() {
      // Turn the palms from facing the hips to facing forward as the arms rise.
      const lift = THREE.MathUtils.smoothstep(side * (arm.rotation.z + elbow.rotation.z), 1, 2);
      if (lift === lastLift) return;
      lastLift = lift;
      hand.rotation.y = -side * (1 - lift) * (knuckles ? 1.1 : Math.PI / 2);
      // DOT-01's fingers stay extended. Players keep a compact grip at rest.
      const open = knuckles ? 1 : lift;
      fingers.visible = open > 0;
      fingers.scale.y = open;
      palm.scale.z = THREE.MathUtils.lerp(1.38, 1, open);
      thumb.position.set(0.035 + 0.022 * open, 0.009 - 0.032 * open, 0.04 - 0.021 * open);
      thumb.rotation.z = 0.77 * open;
    }
    poseHand();
    return { hand, poseHand };
  }

  function makeArm(
    side: number,
    sleeve: Material,
    cuff: Material,
    skin: Material,
    widthScale = 1,
    shortSleeves = false,
    relaxed = false,
  ): Arm {
    const arm = new THREE.Group();
    arm.position.set(side * 0.235 * widthScale, 1.371, 0);
    const elbow = new THREE.Group();
    elbow.position.y = -0.25;
    arm.add(elbow);
    arm.rotation.z = side * 0.105;
    if (shortSleeves) {
      addRounded(arm, 0.154, 0.22, 0.169, 0.049, sleeve, side * 0.027, -0.107, 0);
      addRounded(elbow, 0.122, 0.33, 0.13, 0.048, skin, side * 0.045, -0.086, 0);
    } else {
      addRounded(arm, relaxed ? 0.176 : 0.155, 0.272, relaxed ? 0.179 : 0.162, 0.051,
        sleeve, side * 0.026, -0.12, 0);
      addRounded(elbow, relaxed ? 0.15 : 0.13, 0.263, relaxed ? 0.157 : 0.14, 0.038,
        sleeve, side * 0.039, -0.087, 0.015, -0.07);
      addRounded(elbow, relaxed ? 0.136 : 0.127, relaxed ? 0.049 : 0.038,
        relaxed ? 0.148 : 0.138, 0.012, cuff, side * 0.04, -0.205, 0.021);
    }
    const { hand, poseHand } = addHand(arm, elbow, side, skin);
    hand.position.set(side * 0.043, -0.261, 0.029);
    return { pivot: arm, joint: elbow, poseHand };
  }

  function addHips(body: THREE.Group, pants: Material, widthScale = 1) {
    addRounded(body, 0.345 * widthScale, 0.18, 0.242, 0.047, pants, 0, 0.87, 0);
  }

  function makeLeg(x: number, fabric: Material, bare = false, joggers = false) {
    const leg = new THREE.Group();
    leg.position.set(x, 0.852, 0);
    const knee = new THREE.Group();
    knee.position.y = -0.35;
    leg.add(knee);
    // Unroll the hip spread at the knee so the shin hangs down the saddle.
    knee.rotation.order = "ZXY";
    addRounded(leg, bare ? 0.126 : joggers ? 0.182 : 0.166, 0.395,
      joggers ? 0.183 : 0.172, 0.055, fabric, 0, -0.182, 0);
    addRounded(knee, bare ? 0.11 : joggers ? 0.137 : 0.143, 0.398, 0.143, 0.045,
      fabric, 0, -0.183, 0.009, -0.024);
    return { pivot: leg, joint: knee };
  }

  function addLoafers(knee: THREE.Group, shoe: Material, sole: Material) {
    addRounded(knee, 0.162, 0.086, 0.254, 0.028, shoe, 0, -0.431, 0.047);
    addRounded(knee, 0.164, 0.024, 0.259, 0.008, sole, 0, -0.483, 0.047);
  }

  return { addRounded, addSphere, addTorso, addHand, makeArm, addHips, makeLeg, addLoafers };
}
