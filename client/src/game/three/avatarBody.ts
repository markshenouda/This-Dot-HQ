import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { BodyShape } from "@shared/avatar";

type Material = THREE.MeshStandardMaterial;
type HandGesture = "heart" | "thumbsup" | "shrug" | "raised";

// Name, offset, length and spread of each finger on the open hand.
const OPEN_FINGERS = [
  ["index", 0.039, 0.075, 0.12],
  ["middle", 0.013, 0.083, 0.035],
  ["ring", -0.013, 0.073, -0.045],
  ["pinky", -0.039, 0.056, -0.15],
] as const;

// Widths relative to the original model. The shoulder and hem can vary
// independently without changing the joint heights used by seats and mounts.
export const BODY_PROPORTIONS = {
  a: { shoulders: 1,    hem: 1,    hips: 1,    stance: 1,    arm: 1,    thigh: 1,    calf: 1 },
  b: { shoulders: 0.86, hem: 1.08, hips: 1.12, stance: 1,    arm: 0.92, thigh: 1.11, calf: 0.96 },
  c: { shoulders: 1.14, hem: 1.1,  hips: 1.21, stance: 1.08, arm: 1.13, thigh: 1.24, calf: 1.07 },
} satisfies Record<BodyShape, Record<string, number>>;

/** Fit clothing and seams in the limb's local frame. Keep the joints themselves
 * unscaled so rotating hands, held props and feet retain their proportions. */
export function fitLimb(limb: THREE.Group, top: number, bottom = top) {
  if (top === 1 && bottom === 1) return;
  for (const mesh of limb.children) {
    if (!(mesh instanceof THREE.Mesh)) continue;
    if (top === bottom) {
      mesh.position.x *= top;
      mesh.scale.x *= top;
      continue;
    }
    const vertices = mesh.geometry.getAttribute("position");
    for (let i = 0; i < vertices.count; i++) {
      const y = mesh.position.y + vertices.getY(i);
      const scale = THREE.MathUtils.lerp(bottom, top, THREE.MathUtils.smoothstep(y, -0.35, 0));
      vertices.setX(i, (vertices.getX(i) + mesh.position.x) * scale - mesh.position.x);
    }
  }
}

export interface Arm {
  pivot: THREE.Group;
  joint: THREE.Group;
  poseHand(): void;
}

export interface PlayerArm extends Arm {
  poseForPhoto(gesture?: HandGesture): void;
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

  function addTorso(body: THREE.Group, jacket: Material, shoulders: number, hem: number, relaxed: boolean, overshirt: boolean) {
    const torsoW = (relaxed ? 0.50 : 0.475) * shoulders;
    const torso = addRounded(body, torsoW, overshirt ? 0.58 : 0.555,
      relaxed ? 0.285 : 0.263, 0.079, jacket, 0, 1.16, 0);
    const vertices = torso.geometry.getAttribute("position");
    for (let i = 0; i < vertices.count; i += 1) {
      const height = vertices.getY(i) / 0.2775;
      const width = THREE.MathUtils.lerp(0.82 * hem / shoulders, 1.06, (height + 1) / 2);
      vertices.setX(i, vertices.getX(i) * width);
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
    hand.add(fingers);
    const fingerLength = 0.075;
    const fingerGeometry = new RoundedBoxGeometry(0.022, fingerLength, 0.031, 2, 0.011);
    track?.(fingerGeometry, material);
    for (const [name, x] of OPEN_FINGERS) {
      const finger = new THREE.Mesh(fingerGeometry, material);
      finger.name = name;
      finger.position.set(x, 0, 0.004);
      finger.rotation.x = -0.1;
      fingers.add(finger);
    }

    let stacked: boolean | undefined;
    let lastLift = -1;
    function poseHand(gesture?: HandGesture) {
      const stack = gesture === "thumbsup";
      if (stack !== stacked) {
        stacked = stack;
        // Curl all four fingers to the same length and remove the open hand's fan.
        for (const [i, finger] of fingers.children.entries()) {
          const [, , openLength, spread] = OPEN_FINGERS[i];
          const length = stack ? fingerLength : openLength;
          finger.position.y = -length / 2;
          finger.scale.y = length / fingerLength;
          finger.rotation.z = stack ? 0 : spread;
        }
      }
      if (gesture) {
        // Pose the wrists in body space, independent of elbow and shoulder angles.
        hand.quaternion.multiplyQuaternions(arm.quaternion, elbow.quaternion).invert();
        palm.scale.set(1, 1, 1);
        fingers.visible = true;
        fingers.position.set(0, -0.036, 0);
        fingers.scale.set(1, 1, 1);
        fingers.rotation.set(0, 0, 0);
        thumb.scale.set(1, 1, 1);
        if (gesture === "heart") {
          // Mirrored fingertips form the top lobes, thumbs meet at the point.
          hand.rotateZ(-side * Math.PI / 2);
          fingers.position.set(-0.052, -0.027, 0);
          fingers.rotation.set(0, 1.32, 0.47, "ZYX");
          thumb.position.set(0.046, -0.058, 0.01);
          thumb.rotation.z = 0.86;
          thumb.scale.y = 1.48;
        } else if (gesture === "thumbsup") {
          // Show the fist in profile, with four curled fingers stacked below the thumb.
          palm.scale.x = 1.45;
          fingers.rotation.set(-0.25, 0, Math.PI / 2, "ZYX");
          fingers.position.set(-0.075, 0, 0.02);
          fingers.scale.z = 1.9;
          thumb.position.set(0.007, 0.069, 0.015);
          thumb.rotation.z = -0.1;
          thumb.scale.set(1.6, 1.64, 1.32);
        } else {
          if (gesture === "raised") hand.rotateZ(side * (Math.PI - 0.12));
          else {
            hand.rotateX(-1.95);
            hand.rotateZ(side * 0.45);
          }
          thumb.position.set(0.055, -0.016, 0.02);
          thumb.rotation.z = 0.77;
        }
        lastLift = -1;
        return;
      }
      // Turn the palms from facing the hips to facing forward as the arms rise.
      const lift = THREE.MathUtils.smoothstep(side * (arm.rotation.z + elbow.rotation.z), 1, 2);
      if (lift === lastLift) return;
      lastLift = lift;
      hand.rotation.set(0, -side * (1 - lift) * (knuckles ? 1.1 : Math.PI / 2), 0);
      // DOT-01's fingers stay extended. Players keep a compact grip at rest.
      const open = knuckles ? 1 : lift;
      fingers.visible = open > 0;
      fingers.position.set(0, knuckles ? -0.048 : -0.036, 0);
      fingers.rotation.set(0, 0, 0);
      fingers.scale.set(1, open, 1);
      palm.scale.set(1, 1, THREE.MathUtils.lerp(1.38, 1, open));
      thumb.scale.set(1, 1, 1);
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
  ): PlayerArm {
    const arm = new THREE.Group();
    arm.position.set(side * 0.235 * widthScale, 1.371, 0);
    const elbow = new THREE.Group();
    elbow.position.y = -0.25;
    arm.add(elbow);
    arm.rotation.z = side * 0.105;
    let upperSleeve: THREE.Mesh;
    if (shortSleeves) {
      upperSleeve = addRounded(arm, 0.154, 0.22, 0.169, 0.049, sleeve, side * 0.027, -0.107, 0);
      addRounded(elbow, 0.122, 0.33, 0.13, 0.048, skin, side * 0.045, -0.086, 0);
    } else {
      upperSleeve = addRounded(arm, relaxed ? 0.176 : 0.155, 0.272, relaxed ? 0.179 : 0.162, 0.051,
        sleeve, side * 0.026, -0.12, 0);
      addRounded(elbow, relaxed ? 0.15 : 0.13, 0.263, relaxed ? 0.157 : 0.14, 0.038,
        sleeve, side * 0.039, -0.087, 0.015, -0.07);
      addRounded(elbow, relaxed ? 0.136 : 0.127, relaxed ? 0.049 : 0.038,
        relaxed ? 0.148 : 0.138, 0.012, cuff, side * 0.04, -0.205, 0.021);
    }
    const { hand, poseHand } = addHand(arm, elbow, side, skin);
    hand.position.set(side * 0.043, -0.261, 0.029);
    const sleeveY = upperSleeve.position.y;
    function poseForPhoto(gesture?: HandGesture) {
      // Keep the rounded sleeve ends overlapping as the shoulder turns.
      // Short sleeves extend only toward the shoulder, leaving the elbow bare.
      const lift = THREE.MathUtils.smoothstep(-arm.rotation.x, 1.3, 2.5);
      upperSleeve.scale.y = 1 + 0.16 * lift;
      if (shortSleeves) upperSleeve.position.y = sleeveY + 0.018 * lift;
      hand.position.z = THREE.MathUtils.lerp(0.029, shortSleeves ? 0 : 0.012, lift);
      poseHand(lift > 0.6 ? "raised" : gesture);
    }
    return { pivot: arm, joint: elbow, poseHand, poseForPhoto };
  }

  function addHips(body: THREE.Group, pants: Material, widthScale: number, skirt = false) {
    // Tuck the corners of the hip block inside the skirt's oval waistband.
    addRounded(body, (skirt ? 0.3 : 0.345) * widthScale, 0.18, skirt ? 0.20 : 0.242, 0.047, pants, 0, 0.87, 0);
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
