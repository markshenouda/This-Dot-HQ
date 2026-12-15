import * as THREE from "three";
import { BODY_PROPORTIONS, createAvatarParts, fitLimb, type PlayerArm } from "./avatarBody";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { isHolidaySweater, isHolidayTop, type HolidayTop } from "@shared/avatar";
import type { Direction, EmoteId } from "@shared/constants";
import { DOT_BADGES, type DotId } from "@shared/dots";
import { dotArtwork } from "../dotArtwork";
import type { PersonalMountKind as MountKind } from "@shared/personalMounts";
import { DANCE_OFF, type DanceDirection } from "@shared/danceOff";
import type { PhotoPose, PhotoReaction } from "@shared/photoBooth";
import { EMOTE_EMOJI } from "../emotes";
import type { AvatarLook } from "./avatarConfigs";
import { FOOD, type FoodItem } from "@shared/food";
import { FoodProp } from "./foodProps";
import { createPaperPlaneModel } from "./PaperPlanes3D";
import { holidayTopTexture } from "./holidayTopTextures";

const DOWN = 0;
const UP = Math.PI;
const LEFT = -Math.PI / 2;
const RIGHT = Math.PI / 2;

const HAT_CLEARANCE: Partial<Record<NonNullable<AvatarLook["accessory"]>, number>> = {
  santaHat: 0.16,
  witchHat: 0.29,
  pumpkinBeanie: 0.07,
  batCap: 0.16,
};

// Fit the legs and, when worn, the skirt to each saddle blanket.
const RIDING_POSES = {
  reindeer: { hipAngle: 0.94, skirtWidth: 0.90 },
  unicorn: { hipAngle: 1.09, skirtWidth: 0.96 },
  camel: { hipAngle: 1.22, skirtWidth: 1 },
} satisfies Record<MountKind, { hipAngle: number; skirtWidth: number }>;

function angleForDirection(direction: Direction): number {
  if (direction === "up") return UP;
  if (direction === "left") return LEFT;
  if (direction === "right") return RIGHT;
  return DOWN;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = (target - current + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  diff -= Math.PI;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

/** Shared radial blob shadow. */
let shadowTexture: THREE.Texture | null = null;
function getShadowTexture(): THREE.Texture {
  if (shadowTexture) return shadowTexture;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    gradient.addColorStop(0, "rgba(12,10,7,0.55)");
    gradient.addColorStop(0.55, "rgba(12,10,7,0.3)");
    gradient.addColorStop(1, "rgba(12,10,7,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  }
  shadowTexture = new THREE.CanvasTexture(canvas);
  shadowTexture.colorSpace = THREE.SRGBColorSpace;
  return shadowTexture;
}

export interface AvatarOptions {
  look: AvatarLook;
  name: string;
  isLocal?: boolean;
}

interface Limb {
  pivot: THREE.Group;
  joint: THREE.Group;
}

interface AvatarLimbs {
  legL: Limb;
  legR: Limb;
  armL: PlayerArm;
  armR: PlayerArm;
  skirt: THREE.Mesh | null;
  cup: THREE.Group | null;
}

interface PhotoFace {
  eyes: [number, number];
  brows: [number, number];
  browTilt: [number, number];
  mouth: [width: number, corner: number, upper: number, lower: number];
  tilt?: number;
  teeth?: boolean;
}

const PHOTO_FACES: Record<PhotoReaction, PhotoFace> = {
  smile:     { eyes: [.92, .92], brows: [.004, .004], browTilt: [-.04, .04], mouth: [.055, .010, -.014, -.038], teeth: true },
  laugh:     { eyes: [.19, .19], brows: [.011, .011], browTilt: [-.12, .12], mouth: [.064, .010, .015, -.072], tilt: -.09, teeth: true },
  wink:      { eyes: [.12, 1.15], brows: [-.004, .018], browTilt: [.17, .28], mouth: [.052, .010, -.009, -.036], tilt: .12, teeth: true },
  surprise:  { eyes: [1.5, 1.5], brows: [.027, .027], browTilt: [-.10, .10], mouth: [.026, 0, .045, -.048] },
  pout:      { eyes: [1.05, 1.05], brows: [.001, .001], browTilt: [-.27, .27], mouth: [.024, -.003, .022, -.022], tilt: -.10 },
  sleepy:    { eyes: [.22, .22], brows: [-.012, -.012], browTilt: [-.08, .08], mouth: [.026, 0, .016, -.030], tilt: -.14 },
  sad:       { eyes: [.68, .68], brows: [.005, .005], browTilt: [.43, -.43], mouth: [.052, -.021, .019, .001], tilt: .05 },
  skeptical: { eyes: [.67, 1.19], brows: [-.007, .025], browTilt: [-.29, .37], mouth: [.048, 0, .009, -.009], tilt: .14 },
};

// Turn the upper arm to orient the elbow hinge. A raised palm should be
// slightly in front of the elbow, with enough room for the next person's face.
type PhotoArm = [pitch: number, spread: number, twist: number, bend: number];
const PHOTO_ARMS: Record<PhotoPose, PhotoArm> = {
  relaxed:  [0, 0.105, 0, 0],
  wave:     [-2.59, 0.56, -1.22, 0.64],
  handsUp:  [-2.77, 0.43, -1.41, 0.43],
  heart:    [-0.66, 0.12, -0.89, 1.74],
  thumbsup: [-0.65, 0.46, -1.04, 1.84],
  laugh:    [-0.42, 0.28, -0.35, 1.4],
  shrug:    [-0.22, 0.27, 0.13, 1.95],
  flex:     [-1.18, 0.33, -0.1, 1.63],
};

/** Owns the coworker's model, facing, and name/dialogue/emote labels. */
export class Avatar3D {
  readonly root: THREE.Group;
  readonly body: THREE.Group;
  readonly name: string;
  readonly isLocal: boolean;

  private readonly look: AvatarLook;
  private readonly limbs: AvatarLimbs;
  private readonly nameEl: HTMLDivElement;
  private readonly nameText: Text;
  private dotPin?: DotId | null;
  private readonly bubbleEl: HTMLDivElement;
  private readonly bubbleObject: CSS2DObject;
  private readonly nameObject: CSS2DObject;
  private readonly shadowMaterial: THREE.MeshBasicMaterial;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly bodyMaterials = new Set<THREE.MeshStandardMaterial>();
  private readonly parts = createAvatarParts((geometry, material) => {
    this.trackGeo(geometry);
    this.bodyMaterials.add(material);
  });
  private readonly addRounded = this.parts.addRounded;
  private readonly addSphere = this.parts.addSphere;
  private readonly head = new THREE.Group();
  private readonly eyes: THREE.Group[] = [];
  private readonly brows: THREE.Mesh[] = [];
  private readonly restingMouth = new THREE.Group();
  private photoMouth: THREE.Group | null = null;
  private photoReaction: PhotoReaction | null = null;
  private lipMaterial!: THREE.MeshStandardMaterial;
  private teethMaterial!: THREE.MeshStandardMaterial;
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  private walkPhase = Math.random() * Math.PI * 2;
  private readonly phaseOffset = Math.random() * Math.PI * 2;
  private targetAngle = DOWN;
  private currentAngle = DOWN;
  private moving = false;
  private riding = false;
  private ridingPose = RIDING_POSES.camel;
  private rideAmount = 0;
  private rideBob = 0;
  private rideRoll = 0;
  private seatAngle: number | null = null;
  private drinking = false;
  private sleeping = false;
  private seatAmount = 0;
  private seatDrop = 0.26;
  private drinkAmount = 0;
  private usingComputer = false;
  private food: FoodProp | null = null;
  private spoon = new THREE.Group();
  private eatingUntil = 0;
  private computerAmount = 0;
  private away = false;
  private bubbleTimer: number | undefined;
  private emoteTimer: number | undefined;
  private emote: { id: EmoteId; startedAt: number } | null = null;
  private emoteObject: CSS2DObject | null = null;
  private discoStartedAt: number | null = null;
  private discoServerTime = 0;
  private discoMove: { direction: DanceDirection; at: number } | null = null;
  private discoCrown: THREE.Group | null = null;
  private crowned = false;
  private crownServerTime = 0;
  private paperPlaneReady = false;
  private paperPlaneModel: ReturnType<typeof createPaperPlaneModel> | null = null;
  private planeThrowAt: number | null = null;
  private planeHit: { at: number; dx: number; dz: number } | null = null;

  constructor(options: AvatarOptions) {
    this.look = options.look;
    this.name = options.name;
    this.isLocal = options.isLocal === true;

    this.root = new THREE.Group();
    this.root.name = `avatar-${options.name}`;
    this.body = new THREE.Group();
    this.root.add(this.body);

    this.shadowMaterial = new THREE.MeshBasicMaterial({
      map: getShadowTexture(),
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(1.05, 1.05)), this.shadowMaterial);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.012;
    shadow.renderOrder = 2;
    this.root.add(shadow);

    if (this.isLocal) {
      const ring = new THREE.Mesh(
        this.trackGeo(new THREE.TorusGeometry(0.4, 0.018, 6, 36)),
        this.mat(0xe5c274, {
          emissive: 0x9c6d25,
          emissiveIntensity: 0.8,
          roughness: 0.35,
          metalness: 0.6,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.018;
      this.root.add(ring);
    }

    this.limbs = this.buildModel(options.look);
    this.spoon.position.set(0.025, -0.30, 0.08);
    const utensil = this.mat(0xbec9c4, { metalness: 0.7, roughness: 0.3 });
    this.addBox(this.spoon, 0.012, 0.13, 0.012, utensil, 0, 0.045, 0);
    this.addSphere(this.spoon, 0.025, utensil, 0, 0.125, 0).scale.set(0.65, 1, 0.3);
    this.limbs.armR.joint.add(this.spoon);
    this.spoon.visible = false;

    // Labels.
    this.nameEl = document.createElement("div");
    this.nameEl.className = `scene-name${this.isLocal ? " is-local" : ""}`;
    this.nameText = document.createTextNode(this.name);
    this.nameEl.append(this.nameText);
    this.nameObject = new CSS2DObject(this.nameEl);
    this.nameObject.position.set(0, 1.98, 0);
    this.root.add(this.nameObject);

    this.bubbleEl = document.createElement("div");
    this.bubbleEl.className = "scene-bubble";
    this.bubbleObject = new CSS2DObject(this.bubbleEl);
    this.bubbleObject.position.set(0, 2.15, 0);
    this.bubbleObject.visible = false;
    this.root.add(this.bubbleObject);

    // Avatars cast shadows into the office. Light the animated meshes directly
    // because the shared shadow map can still contain their previous pose.
    this.body.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = false;
      }
    });
    shadow.castShadow = false;
    shadow.receiveShadow = false;
  }

  dressGuard(): void {
    this.nameObject.visible = false;
    this.root.name = "security-guard";
    const gear = new THREE.Group();
    gear.position.y = -this.head.position.y;
    this.head.add(gear);
    const black = this.mat(0x10161f, { roughness: 0.2 });
    const navy = this.mat(0x173566, { roughness: 0.8 });
    const gold = this.mat(0xffcd51, { metalness: 0.25, roughness: 0.4, emissive: 0x573000 });
    const glint = this.mat(0x607b93);

    const shield = new THREE.Shape();
    shield.moveTo(0, 0.052);
    shield.lineTo(0.044, 0.035);
    shield.quadraticCurveTo(0.046, -0.032, 0, -0.055);
    shield.quadraticCurveTo(-0.046, -0.032, -0.044, 0.035);
    shield.closePath();
    const badge = this.trackGeo(new THREE.ExtrudeGeometry(shield, {
      depth: 0.009, bevelSegments: 1, bevelSize: 0.002, bevelThickness: 0.002, curveSegments: 5,
    }));
    const pin = (parent: THREE.Group, x: number, y: number, z: number, tilt = 0) => {
      const emblem = new THREE.Mesh(badge, gold);
      emblem.position.set(x, y, z);
      emblem.rotation.x = tilt;
      parent.add(emblem);
      this.addCylinder(emblem, 0.018, 0.018, 0.005, navy, 0, 0.006, 0.012, Math.PI / 2);
    };

    // The flared crown rises at the front above a shiny, downturned peak.
    const cap = new THREE.Group();
    cap.name = "peaked-cap";
    gear.add(cap);
    this.addCylinder(cap, 0.195, 0.188, 0.065, black, 0, 1.73, -0.008);
    this.addCylinder(cap, 0.199, 0.198, 0.017, gold, 0, 1.745, -0.008);
    const peak = this.addSphere(cap, 0.171, black, 0, 1.707, 0.17);
    peak.scale.set(1, 0.092, 0.79);
    peak.rotation.x = 0.18;
    const crown = this.addCylinder(cap, 0.244, 0.194, 0.108, navy, 0, 1.814, -0.008);
    const rim = crown.geometry.getAttribute("position");
    for (let i = 0; i < rim.count; i++) {
      if (rim.getY(i) > 0) rim.setY(i, rim.getY(i) + rim.getZ(i) * 0.19);
    }
    crown.geometry.computeVertexNormals();
    pin(cap, 0, 1.811, 0.212, 0.35);
    cap.traverse(part => { if (part instanceof THREE.Mesh) part.castShadow = true; });

    for (const side of [-1, 1]) {
      // Shoulder boards and sleeve patches keep the uniform visible from the office camera.
      this.addRounded(this.body, 0.154, 0.03, 0.099, 0.011, navy, side * 0.201, 1.434, 0, 0, 0, -side * 0.24);
      this.addBox(this.body, 0.024, 0.013, 0.101, gold, side * 0.238, 1.444, 0, 0, 0, -side * 0.24);
      const sleeve = side < 0 ? this.limbs.armL.pivot : this.limbs.armR.pivot;
      this.addRounded(sleeve, 0.014, 0.115, 0.097, 0.007, navy, side * 0.102, -0.104, 0);
      this.addCylinder(sleeve, 0.031, 0.031, 0.009, gold, side * 0.11, -0.1, 0, 0, 0, Math.PI / 2);
      this.addRounded(gear, 0.105, 0.067, 0.025, 0.012, black, side * 0.061, 1.631, 0.175);
      this.addBox(gear, 0.055, 0.007, 0.005, glint, side * 0.064, 1.649, 0.188);
      this.addBox(gear, 0.018, 0.016, 0.17, black, side * 0.119, 1.638, 0.091);
    }
    this.addBox(gear, 0.042, 0.014, 0.015, black, 0, 1.634, 0.18);
    this.addSphere(gear, 0.037, black, 0.176, 1.603, 0.005);
    this.addRounded(gear, 0.016, 0.016, 0.132, 0.006, black, 0.17, 1.564, 0.067, 0.38);
    this.addSphere(gear, 0.021, black, 0.17, 1.54, 0.137);
    pin(this.body, 0.142, 1.292, 0.138);
    this.addRounded(this.body, 0.443, 0.065, 0.27, 0.024, black, 0, 0.938, 0);
    this.addRounded(this.body, 0.095, 0.054, 0.015, 0.006, gold, 0, 0.938, 0.139);
    const patch = document.createElement("canvas");
    patch.width = 256;
    patch.height = 64;
    const ctx = patch.getContext("2d")!;
    ctx.fillStyle = "#10161f";
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = "#ffdb74";
    ctx.font = "bold 48px sans-serif";
    ctx.fillText("SECURITY", 6, 49, 244);
    const map = new THREE.CanvasTexture(patch);
    map.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(0.43, 0.11)), this.mat(0xffffff, { map }));
    label.position.set(0, 1.29, -0.15);
    label.rotation.y = Math.PI;
    this.body.add(label);
  }

  /** Applied after the normal walk cycle. Keep both feet trailing and the elbows out. */
  dragged(angle: number, amount: number, now: number): void {
    const { legL, legR, armL, armR } = this.limbs;
    this.currentAngle = this.body.rotation.y = angle;
    const swing = this.reducedMotion.matches ? 0 : Math.sin(now * 0.012);
    this.body.position.y -= amount * 0.10;
    this.body.rotation.order = "YXZ";
    this.body.rotation.x = 0.13 * amount;
    this.head.rotation.x = -0.19 * amount;
    for (const side of [-1, 1]) {
      const leg = side < 0 ? legL : legR;
      leg.pivot.rotation.x = amount * (0.21 + side * swing * 0.09);
      leg.joint.rotation.x = 0.29 * amount;
      const arm = side < 0 ? armL : armR;
      arm.pivot.rotation.set(-0.3 * amount, 0, side * (0.12 + 0.78 * amount));
      arm.joint.rotation.set(-1.05 * amount, 0, -side * 0.22 * amount);
    }
  }

  /** Bend the guard's inside arm to the coworker's elbow, in the guard's local frame. */
  holdArm(player: Avatar3D, side: number, angle: number, weight: number): void {
    this.currentAngle = this.body.rotation.y = angle;
    const arm = side < 0 ? this.limbs.armR : this.limbs.armL;
    const elbow = side < 0 ? player.limbs.armL : player.limbs.armR;
    const target = elbow.joint.getWorldPosition(new THREE.Vector3());
    const reach = this.body.worldToLocal(target).sub(arm.pivot.position);
    const bend = Math.acos(THREE.MathUtils.clamp(reach.length() / 0.51, 0.01, 1));
    const down = new THREE.Vector3(0, -1, 0);
    const turn = new THREE.Quaternion().setFromUnitVectors(down, reach.normalize());
    turn.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), bend));
    arm.pivot.rotation.y = 0;
    arm.pivot.quaternion.slerp(turn, weight);
    arm.joint.rotation.x = THREE.MathUtils.lerp(arm.joint.rotation.x, -2 * bend, weight);
  }

  setPosition(x: number, z: number): void {
    this.root.position.set(x, 0, z);
  }

  get x(): number {
    return this.root.position.x;
  }

  get z(): number {
    return this.root.position.z;
  }

  setDirection(direction: Direction): void {
    this.targetAngle = angleForDirection(direction);
  }

  setTargetAngle(angle: number): void {
    this.targetAngle = angle;
  }

  faceToward(x: number, z: number): void {
    this.targetAngle = Math.atan2(x - this.root.position.x, z - this.root.position.z);
  }

  setMoving(moving: boolean): void {
    this.moving = moving;
  }

  /** Input timestamps put the same move at the same point for every observer. */
  setDiscoDance(startedAt: number | null, serverTime: number,
    move?: { direction: DanceDirection; at: number } | null): void {
    this.discoStartedAt = startedAt;
    this.discoServerTime = serverTime;
    this.discoMove = startedAt === null ? null : move ?? null;
  }

  /** Advance the shared dance clock without rebuilding pose state. */
  setDiscoClock(serverTime: number): void {
    this.discoServerTime = serverTime;
    this.crownServerTime = serverTime;
  }

  setDiscoCrown(active: boolean, serverTime: number): void {
    this.crowned = active;
    this.crownServerTime = serverTime;
    if (active && !this.discoCrown) this.discoCrown = this.buildDiscoCrown();
    if (this.discoCrown) this.discoCrown.visible = active;
  }

  private buildDiscoCrown(): THREE.Group {
    const crown = new THREE.Group();
    crown.name = "disco-winner-crown";
    const gold = this.mat(0xffd45c, {
      metalness: 0.65, roughness: 0.25, emissive: 0xffaa20,
      emissiveIntensity: 0.55, side: THREE.DoubleSide,
    });
    const band = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.30, 0.28, 0.13, 24, 1, true)), gold);
    band.position.y = 0.02;
    crown.add(band);
    const rim = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.28, 0.022, 6, 32)), gold);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -0.045;
    crown.add(rim);

    const points: number[] = [];
    const pink = this.mat(0xff57ca, { emissive: 0xff269b, emissiveIntensity: 1, metalness: 0.3, roughness: 0.2 });
    const cyan = this.mat(0x5ae9ff, { emissive: 0x18c5ed, emissiveIntensity: 1, metalness: 0.3, roughness: 0.2 });
    const gemGeometry = this.trackGeo(new THREE.OctahedronGeometry(0.045));
    const tipGeometry = this.trackGeo(new THREE.SphereGeometry(0.025, 8, 6));
    for (let i = 0; i < 8; i++) {
      const angle = i / 8 * Math.PI * 2;
      const left = angle - Math.PI / 8, right = angle + Math.PI / 8;
      points.push(
        Math.sin(left) * 0.30, 0.085, Math.cos(left) * 0.30,
        Math.sin(angle) * 0.34, 0.29, Math.cos(angle) * 0.34,
        Math.sin(right) * 0.30, 0.085, Math.cos(right) * 0.30,
      );
      const gem = new THREE.Mesh(gemGeometry, i % 2 ? pink : cyan);
      gem.position.set(Math.sin(angle) * 0.303, 0.025, Math.cos(angle) * 0.303);
      gem.rotation.y = angle;
      crown.add(gem);
      const tip = new THREE.Mesh(tipGeometry, gold);
      tip.position.set(Math.sin(angle) * 0.34, 0.29, Math.cos(angle) * 0.34);
      crown.add(tip);
    }
    const geometry = this.trackGeo(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    geometry.computeVertexNormals();
    crown.add(new THREE.Mesh(geometry, gold));
    this.root.add(crown);
    return crown;
  }

  setPaperPlaneReady(ready: boolean): void {
    this.paperPlaneReady = ready;
    if (ready && !this.paperPlaneModel) {
      this.paperPlaneModel = createPaperPlaneModel();
      this.paperPlaneModel.root.scale.setScalar(0.68);
      this.paperPlaneModel.root.position.set(0.015, -0.30, 0.12);
      this.limbs.armR.joint.add(this.paperPlaneModel.root);
    }
    if (this.paperPlaneModel) this.paperPlaneModel.root.visible = ready;
  }

  showPlaneThrow(): void {
    this.planeThrowAt = performance.now();
  }

  showPlaneHit(directionX: number, directionZ: number): void {
    const length = Math.hypot(directionX, directionZ) || 1;
    this.planeHit = { at: performance.now(), dx: directionX / length, dz: directionZ / length };
  }

  /** Mount and rider use the same smoothed heading, including diagonal movement. */
  get facingAngle(): number {
    return this.currentAngle;
  }

  setRiding(mount: MountKind | null): void {
    // The server places the rider at the saddle immediately, so seat them in the same frame.
    if (mount && !this.riding) this.rideAmount = 1;
    this.riding = mount !== null;
    if (mount) this.ridingPose = RIDING_POSES[mount];
    else this.rideBob = this.rideRoll = 0;
  }

  setRideMotion(bob: number, roll: number): void {
    this.rideBob = bob;
    this.rideRoll = roll;
  }

  setSeated(angle: number | null, drop = 0.26, sleeping = false): void {
    this.sleeping = sleeping;
    this.nameEl.classList.toggle("is-sleeping", sleeping);
    this.seatAngle = angle;
    if (angle !== null) this.seatDrop = drop;
  }

  setDrinking(drinking: boolean): void {
    this.drinking = drinking;
  }

  setUsingComputer(usingComputer: boolean): void {
    this.usingComputer = usingComputer;
  }

  setFood(food: FoodItem | null, eatingUntil = 0): void {
    this.eatingUntil = eatingUntil;
    if (food?.id === this.food?.food.id && food?.heated === this.food?.food.heated) return;
    this.food?.dispose();
    this.food = food ? new FoodProp(food) : null;
    if (this.food) {
      this.food.root.position.set(-0.035, -0.30, 0.07);
      this.limbs.armL.joint.add(this.food.root);
    }
  }

  setDotPin(id?: DotId | null): void {
    if (this.dotPin === id) return;
    this.dotPin = id;
    this.nameEl.querySelector("img")?.remove();
    const badge = id && DOT_BADGES.find((dot) => dot.id === id);
    if (!badge) return;
    const pin = new Image(25, 25);
    pin.alt = badge.name + " pin";
    pin.src = dotArtwork(badge.id);
    this.nameEl.prepend(pin);
  }

  setAway(away: boolean): void {
    if (this.away === away) return;
    this.away = away;
    this.nameText.data = away ? `${this.name} · away` : this.name;
    this.nameEl.classList.toggle("is-away", away);
    for (const material of this.bodyMaterials) {
      material.transparent = away;
      material.opacity = away ? 0.48 : 1;
      material.depthWrite = !away;
    }
  }

  showBubble(text: string, duration = 6500): void {
    this.bubbleEl.textContent = text;
    this.bubbleObject.visible = true;
    this.bubbleEl.classList.remove("is-visible");
    // restart the little entrance animation
    void this.bubbleEl.offsetWidth;
    this.bubbleEl.classList.add("is-visible");
    window.clearTimeout(this.bubbleTimer);
    this.bubbleTimer = window.setTimeout(() => {
      this.bubbleEl.classList.remove("is-visible");
      this.bubbleObject.visible = false;
    }, duration);
  }

  showEmote(emote: EmoteId): void {
    window.clearTimeout(this.emoteTimer);
    this.emoteObject?.removeFromParent();
    this.emote = { id: emote, startedAt: performance.now() };
    const el = document.createElement("div");
    el.className = "scene-emote";
    const glyph = document.createElement("span");
    glyph.textContent = EMOTE_EMOJI[emote] ?? "✨";
    el.appendChild(glyph);
    const object = new CSS2DObject(el);
    this.emoteObject = object;
    object.position.set(0, 2.32 - this.seatAmount * this.seatDrop, 0);
    this.root.add(object);
    this.emoteTimer = window.setTimeout(() => {
      object.removeFromParent();
      this.emoteObject = null;
      this.emote = null;
    }, 2500);
  }

  /** Start from the current joints, so changing poses mid-gesture stays smooth. */
  preparePhotoPose(pose: PhotoPose) {
    const { armL, armR } = this.limbs;
    const move = (arm: PlayerArm, side: number, target: PhotoArm) => {
      const shoulder = arm.pivot.rotation;
      const elbow = arm.joint.rotation;
      // Twist around the upper arm's local length after pitching and spreading.
      shoulder.order = "XZY";
      const start = shoulder.clone();
      const startBend = elbow.x;
      const [pitch, spread, twist, bend] = target;
      // Open folded arms partway while passing the face in either direction.
      const clearance = Math.abs(start.x - pitch) > 1.3 && Math.max(-startBend, bend) > 1;
      // With the elbow folded for the heart, a radian of shoulder spread
      // moves the fingertips about 0.196 m horizontally.
      const inset = pose === "heart" ? (Math.abs(arm.pivot.position.x) - 0.235) / 0.196 : 0;
      return (amount: number) => {
        shoulder.set(
          THREE.MathUtils.lerp(start.x, pitch, amount),
          THREE.MathUtils.lerp(start.y, side * twist, amount),
          THREE.MathUtils.lerp(start.z, side * (spread - inset), amount),
        );
        const reach = clearance ? 2 * amount * (1 - amount) : 0;
        elbow.set(THREE.MathUtils.lerp(startBend, -bend, amount) * (1 - reach), 0, 0);
        const gesture = pose === "heart" || pose === "shrug" || (pose === "thumbsup" && side > 0);
        arm.poseForPhoto(gesture && amount > 0.75 ? pose : undefined);
      };
    };
    const single = pose === "wave" || pose === "thumbsup";
    const left = move(armL, -1, single ? PHOTO_ARMS.relaxed : PHOTO_ARMS[pose]);
    const right = move(armR, 1, PHOTO_ARMS[pose]);
    return (amount: number) => { left(amount); right(amount); };
  }

  /** Give the booth's portrait avatar a steady expression for the shutter. */
  poseForPhoto(reaction: PhotoReaction): void {
    if (this.photoReaction === reaction) return;
    this.photoReaction = reaction;
    const pose = PHOTO_FACES[reaction];
    this.eyes.forEach((eye, i) => { eye.scale.y = pose.eyes[i]; });
    this.brows.forEach((brow, i) => {
      brow.position.y = 1.671 - this.head.position.y + pose.brows[i];
      brow.rotation.z = pose.browTilt[i];
    });
    this.head.rotation.z = pose.tilt ?? 0;
    this.restingMouth.visible = false;
    this.clearPhotoMouth();
    const mouth = new THREE.Group();
    mouth.position.set(0, 1.539 - this.head.position.y, 0.186);
    if (reaction === "skeptical") mouth.rotation.z = -0.19;
    this.head.add(mouth);
    this.photoMouth = mouth;

    const [width, corner, upper, lower] = pose.mouth;
    const shape = new THREE.Shape();
    shape.moveTo(-width, corner);
    shape.bezierCurveTo(-width * 0.55, upper, width * 0.55, upper, width, corner);
    shape.bezierCurveTo(width * 0.59, lower, -width * 0.59, lower, -width, corner);
    mouth.add(new THREE.Mesh(new THREE.ShapeGeometry(shape, 10), this.lipMaterial));
    if (pose.teeth) {
      const teeth = new THREE.Shape();
      teeth.moveTo(-width * 0.77, corner - 0.002);
      teeth.quadraticCurveTo(0, upper - 0.008, width * 0.77, corner - 0.002);
      teeth.quadraticCurveTo(0, Math.max(lower + 0.010, upper - 0.026), -width * 0.77, corner - 0.002);
      const grin = new THREE.Mesh(new THREE.ShapeGeometry(teeth, 10), this.teethMaterial);
      grin.position.z = 0.002;
      mouth.add(grin);
    }
  }

  private clearPhotoMouth(): void {
    if (!this.photoMouth) return;
    for (const mesh of this.photoMouth.children as THREE.Mesh[]) mesh.geometry.dispose();
    this.photoMouth.removeFromParent();
    this.photoMouth = null;
  }

  tick(dt: number, time: number): void {
    this.currentAngle = dampAngle(this.currentAngle, this.seatAngle ?? this.targetAngle, 12, dt);
    this.body.rotation.order = "XYZ";
    this.body.rotation.y = this.currentAngle;
    const { legL, legR, armL, armR, skirt, cup } = this.limbs;
    const sitting = this.seatAngle !== null;
    const emoteTime = this.emote ? Math.max(0, (time - this.emote.startedAt) / 1000) : 0;
    const eating = Boolean(this.eatingUntil);
    this.spoon.visible = eating && Boolean(this.food && FOOD[this.food.food.id].kind === "lunch") && !this.drinking && !this.usingComputer;
    const expressionWeight = this.reducedMotion.matches || this.sleeping || this.away || this.drinking || this.usingComputer || eating ? 0 :
      THREE.MathUtils.smoothstep(emoteTime, 0, 0.18) * (1 - THREE.MathUtils.smoothstep(emoteTime, 2.05, 2.5));
    const walking = this.moving && !sitting && !this.drinking && !this.riding;
    if (walking) this.walkPhase += dt * 8.6;
    const stride = walking ? Math.sin(this.walkPhase) : 0;
    this.seatAmount = this.sleeping ? 0 : THREE.MathUtils.damp(this.seatAmount, sitting ? 1 : 0, 15, dt);
    this.rideAmount = THREE.MathUtils.damp(this.rideAmount, this.riding ? 1 : 0, 15, dt);
    this.drinkAmount = THREE.MathUtils.damp(this.drinkAmount, this.drinking ? 1 : 0, 12, dt);
    this.computerAmount = THREE.MathUtils.damp(this.computerAmount, sitting && this.usingComputer ? 1 : 0, 14, dt);
    const expression = expressionWeight * (1 - this.drinkAmount) * (1 - this.computerAmount);
    const seat = this.seatAmount;
    const ride = this.rideAmount;
    const drink = Math.max(this.drinkAmount, this.emote?.id === "coffee" ? expression : 0);
    const computer = this.computerAmount;
    const kneeAngle = (1.31 - (0.26 - this.seatDrop) * 2.5) * seat;
    const legSwing = stride * (skirt ? 0.32 : 0.5);
    legL.pivot.rotation.x = THREE.MathUtils.damp(legL.pivot.rotation.x, legSwing - kneeAngle, 17, dt);
    legR.pivot.rotation.x = THREE.MathUtils.damp(legR.pivot.rotation.x, -legSwing - kneeAngle, 17, dt);
    legL.joint.rotation.x = legR.joint.rotation.x = kneeAngle;
    // Knees spread around the saddle; lower legs hang beside the blanket.
    const hipSpread = this.ridingPose.hipAngle * ride;
    const kneeReturn = hipSpread - 0.21 * ride;
    legL.pivot.rotation.z = -hipSpread;
    legR.pivot.rotation.z = hipSpread;
    legL.joint.rotation.z = kneeReturn;
    legR.joint.rotation.z = -kneeReturn;
    legL.pivot.rotation.x = THREE.MathUtils.lerp(legL.pivot.rotation.x, -0.62, ride);
    legR.pivot.rotation.x = THREE.MathUtils.lerp(legR.pivot.rotation.x, -0.62, ride);
    legL.joint.rotation.x = THREE.MathUtils.lerp(legL.joint.rotation.x, 0.78, ride);
    legR.joint.rotation.x = THREE.MathUtils.lerp(legR.joint.rotation.x, 0.78, ride);
    if (skirt) {
      skirt.rotation.x = -kneeAngle;
      skirt.scale.x = THREE.MathUtils.lerp(1, this.ridingPose.skirtWidth, ride);
      skirt.morphTargetInfluences![0] = ride;
    }

    const typing = Math.sin(time * 0.018 + this.phaseOffset);
    const leftArm = THREE.MathUtils.lerp(-stride * 0.42 - seat * 0.08, -0.69 + typing * 0.04, computer);
    armL.pivot.rotation.x = THREE.MathUtils.damp(armL.pivot.rotation.x, leftArm, 17, dt);
    armL.pivot.rotation.z = -0.105 + seat * 0.06;
    armL.joint.rotation.x = THREE.MathUtils.lerp(-0.36 * seat, -0.91 - typing * 0.08, computer);
    armL.joint.rotation.z = 0;
    const restingArm = this.look.mug ? -0.28 + stride * 0.04 : stride * 0.42 - seat * 0.08;
    const armSwing = THREE.MathUtils.lerp(restingArm, -0.69 - typing * 0.04, computer);
    armR.pivot.rotation.x = THREE.MathUtils.damp(armR.pivot.rotation.x, THREE.MathUtils.lerp(armSwing, -0.48, drink), 17, dt);
    armR.pivot.rotation.z = THREE.MathUtils.lerp(0.105 - seat * 0.06, -0.24, drink);
    armR.joint.rotation.x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(-0.36 * seat, -0.91 + typing * 0.08, computer), -2.02, drink);
    armR.joint.rotation.z = -0.64 * drink;
    if (ride > 0.001 && drink < 0.06) {
      armL.pivot.rotation.x = THREE.MathUtils.lerp(armL.pivot.rotation.x, -0.55, ride);
      armR.pivot.rotation.x = THREE.MathUtils.lerp(armR.pivot.rotation.x, -0.55, ride);
      armL.joint.rotation.x = THREE.MathUtils.lerp(armL.joint.rotation.x, -0.95, ride);
      armR.joint.rotation.x = THREE.MathUtils.lerp(armR.joint.rotation.x, -0.95, ride);
    }
    if (cup) {
      cup.visible = drink > 0.06;
      cup.rotation.x = -armR.pivot.rotation.x - armR.joint.rotation.x - drink * 0.37;
      cup.rotation.z = -armR.pivot.rotation.z - armR.joint.rotation.z;
    }

    this.body.position.y = Math.abs(stride) * 0.025 * (1 - seat) - seat * this.seatDrop;
    // Hip height is 0.852 and the mounts have a 1.55 m saddle.
    const rideLift = (0.70 + this.rideBob) * ride;
    this.body.position.y += rideLift;
    this.body.position.z = Math.cos(this.currentAngle) * computer * 0.1;
    this.body.position.x = Math.sin(this.currentAngle) * computer * 0.1;
    this.body.rotation.z = stride * 0.025 + this.rideRoll * ride;
    this.body.rotation.x = 0;
    const breathe = walking || this.reducedMotion.matches ? 1 : 1 + Math.sin(time * 0.0016 + this.phaseOffset) * 0.004;
    this.body.scale.set(1, breathe, 1);
    this.head.rotation.set(0, 0, this.reducedMotion.matches ? 0 : Math.sin(time * 0.0007 + this.phaseOffset) * 0.012);
    const blinkPhase = (time * 0.001 + this.phaseOffset) % 4.7;
    const blink = this.reducedMotion.matches ? 1 : 1 - 0.94 * Math.max(0, 1 - Math.abs(blinkPhase - 0.12) / 0.1);
    for (const eye of this.eyes) eye.scale.y = blink;
    const discoDancing = this.discoStartedAt !== null && this.discoServerTime >= this.discoStartedAt &&
      !this.away && !sitting && !this.riding && !this.drinking && !this.usingComputer && !eating && !this.food;
    if (discoDancing) {
      this.applyDiscoDance();
    } else if (this.emote && expression > 0 && this.emote.id !== "coffee") {
      this.applyExpression(this.emote.id, emoteTime, expression, sitting || this.riding, walking);
    }
    if (this.food) {
      const holding = !this.sleeping && drink < 0.06 && computer < 0.06;
      this.food.root.visible = holding;
      if (holding) {
        const lunch = FOOD[this.food.food.id].kind === "lunch";
        const bite = eating ? 0.5 + Math.sin(time * 0.008) * 0.5 : 0;
        armL.pivot.rotation.x = THREE.MathUtils.damp(armL.pivot.rotation.x, eating && !lunch ? -0.48 : -0.65, 12, dt);
        armL.pivot.rotation.z = -0.12;
        armL.joint.rotation.x = eating && !lunch ? -1.7 - bite * 0.4 : -0.95;
        armL.joint.rotation.z = 0;
        this.food.root.rotation.set(-armL.pivot.rotation.x - armL.joint.rotation.x, 0, -armL.pivot.rotation.z);
        if (eating && lunch) {
          armR.pivot.rotation.x = -0.55;
          armR.pivot.rotation.z = -0.14;
          armR.joint.rotation.x = -0.8 - bite * 1.2;
          armR.joint.rotation.z = -bite * 0.45;
        }
        if (eating && !this.reducedMotion.matches) this.head.rotation.x = Math.sin(time * 0.012) * 0.035;
        this.food.tick(time);
      }
    }
    this.applyPaperPlanePose(time);
    armL.poseHand();
    armR.poseHand();
    const hatLift = HAT_CLEARANCE[this.look.accessory ?? "none"] ?? 0;
    if (this.discoCrown?.visible) {
      const crownTime = this.crownServerTime / 1000;
      const bob = this.reducedMotion.matches ? 0 : Math.sin(crownTime * Math.PI * 2 * DANCE_OFF.bpm / 60 / 4) * 0.025;
      this.discoCrown.position.y = 1.99 - seat * this.seatDrop + rideLift + bob + hatLift;
      this.discoCrown.rotation.y = this.reducedMotion.matches ? 0 : (crownTime % 8) * Math.PI / 4;
    }
    if (this.sleeping) {
      const breath = this.reducedMotion.matches ? 0 : Math.sin(time * 0.0019 + this.phaseOffset);
      this.body.rotation.set(-Math.PI / 2, 0, 0);
      this.body.position.set(0, 0.79 + breath * 0.006, 0.94);
      this.head.rotation.y = 0.15;
      for (const eye of this.eyes) eye.scale.y = 0.08;
      armL.pivot.rotation.x = armR.pivot.rotation.x = -0.06;
    }
    const labelLift = this.sleeping ? -0.21 : (this.crowned ? 0.56 : 0) + hatLift;
    this.nameObject.position.y = 1.98 - seat * this.seatDrop + rideLift + labelLift;
    this.bubbleObject.position.y = (this.nameObject.visible ? 2.15 : 2.65) - seat * this.seatDrop + rideLift + labelLift;
    if (this.emoteObject) this.emoteObject.position.y = 2.32 - seat * this.seatDrop + rideLift + labelLift;
  }

  private applyDiscoDance(): void {
    const { legL, legR, armL, armR, skirt } = this.limbs;
    const reduced = this.reducedMotion.matches;
    const beat = (this.discoServerTime - this.discoStartedAt!) / 1000 * (DANCE_OFF.bpm / 60) * Math.PI;
    const bounce = reduced ? 0 : Math.abs(Math.sin(beat));
    // A small ready groove leaves the bigger silhouettes to the actual inputs.
    this.body.position.y += bounce * 0.018;
    this.body.rotation.z = reduced ? 0 : Math.sin(beat) * 0.018;
    legL.pivot.rotation.x = legR.pivot.rotation.x = -bounce * 0.045;
    legL.joint.rotation.x = legR.joint.rotation.x = bounce * 0.08;
    armL.pivot.rotation.x = armR.pivot.rotation.x = -0.18;
    armL.pivot.rotation.z = -0.18;
    armR.pivot.rotation.z = 0.18;
    armL.joint.rotation.x = armR.joint.rotation.x = -0.35;

    const move = this.discoMove;
    if (!move) return;
    const age = (this.discoServerTime - move.at) / 1000;
    if (age < 0 || age >= 0.82) return;
    const weight = THREE.MathUtils.smoothstep(age, 0, 0.12) *
      (1 - THREE.MathUtils.smoothstep(age, 0.60, 0.82));
    const arm = (limb: Limb, x: number, z: number, elbow: number, elbowZ = 0) => {
      limb.pivot.rotation.x = THREE.MathUtils.lerp(limb.pivot.rotation.x, x, weight);
      limb.pivot.rotation.z = THREE.MathUtils.lerp(limb.pivot.rotation.z, z, weight);
      limb.joint.rotation.x = THREE.MathUtils.lerp(limb.joint.rotation.x, elbow, weight);
      limb.joint.rotation.z = THREE.MathUtils.lerp(limb.joint.rotation.z, elbowZ, weight);
    };
    switch (move.direction) {
      case "left": { // Side shuffle: a lateral step, sweeping arms and alternating knees.
        const step = reduced ? -0.55 : Math.sin(age / 0.82 * Math.PI * 2 - Math.PI / 2);
        const shift = reduced ? 0 : step * 0.18 * weight;
        this.body.position.x += Math.cos(this.currentAngle) * shift;
        this.body.position.z -= Math.sin(this.currentAngle) * shift;
        this.body.rotation.z -= (reduced ? 0.035 : step * 0.10) * weight;
        legL.pivot.rotation.z = -0.24 * weight;
        legR.pivot.rotation.z = 0.14 * weight;
        legL.pivot.rotation.x = -Math.max(0, -step) * 0.28 * weight;
        legR.pivot.rotation.x = -Math.max(0, step) * 0.28 * weight;
        legL.joint.rotation.x = Math.max(0, -step) * 0.42 * weight;
        legR.joint.rotation.x = Math.max(0, step) * 0.42 * weight;
        arm(armL, -0.45, -1.05, -0.70);
        arm(armR, -0.28, 0.50, -1.10);
        break;
      }
      case "down": // Low dip: wide knees and both hands pushing outward at waist level.
        this.body.position.y -= (reduced ? 0.10 : 0.23) * weight;
        this.body.rotation.x += 0.18 * weight;
        legL.pivot.rotation.x = legR.pivot.rotation.x = -0.68 * weight;
        legL.joint.rotation.x = legR.joint.rotation.x = 1.22 * weight;
        legL.pivot.rotation.z = -0.19 * weight;
        legR.pivot.rotation.z = 0.19 * weight;
        arm(armL, -0.90, -0.55, -0.18);
        arm(armR, -0.90, 0.55, -0.18);
        this.head.rotation.x -= 0.15 * weight;
        if (skirt) skirt.rotation.x = -0.32 * weight;
        break;
      case "up": // Disco point: one arm reaches skyward; the other plants at the hip.
        arm(armR, -0.38, 2.92, -0.10);
        arm(armL, -0.15, -0.40, -1.65, 0.32);
        this.body.rotation.z -= 0.10 * weight;
        this.head.rotation.z += 0.11 * weight;
        this.body.position.y += (reduced ? 0 : 0.035) * weight;
        legL.pivot.rotation.z = -0.13 * weight;
        legR.pivot.rotation.x = -0.16 * weight;
        legR.joint.rotation.x = 0.24 * weight;
        break;
      case "right": { // Spin: a complete turn ends at the original facing angle.
        const turn = THREE.MathUtils.smoothstep(age, 0.06, 0.76);
        if (!reduced) this.body.rotation.y += turn * Math.PI * 2;
        arm(armL, -0.28, -1.45, -0.28);
        arm(armR, -0.28, 1.45, -0.28);
        this.body.position.y += (reduced ? 0 : Math.sin(turn * Math.PI) * 0.045);
        legL.pivot.rotation.x = -0.18 * weight;
        legL.joint.rotation.x = 0.32 * weight;
        legR.pivot.rotation.z = 0.15 * weight;
        break;
      }
    }
  }

  private applyPaperPlanePose(time: number): void {
    const { armL, armR } = this.limbs;
    const available = this.seatAngle === null && !this.riding && !this.drinking && !this.usingComputer && !this.food && !this.away;
    const ready = this.paperPlaneReady && available;
    const throwAge = this.planeThrowAt === null ? Infinity : (time - this.planeThrowAt) / 1000;
    const throwing = available && throwAge >= 0 && throwAge < 0.48;
    if (throwAge >= 0.48) this.planeThrowAt = null;

    if (ready) {
      armR.pivot.rotation.x = THREE.MathUtils.lerp(armR.pivot.rotation.x, -0.67, 0.9);
      armR.pivot.rotation.z = 0.14;
      armR.joint.rotation.x = -0.94;
      armR.joint.rotation.z = 0;
    }
    if (throwing && !this.reducedMotion.matches) {
      const release = THREE.MathUtils.smoothstep(throwAge, 0.045, 0.18);
      const recover = 1 - THREE.MathUtils.smoothstep(throwAge, 0.22, 0.48);
      armR.pivot.rotation.x = THREE.MathUtils.lerp(armR.pivot.rotation.x, -1.98 + release * 0.88, recover);
      armR.pivot.rotation.z = THREE.MathUtils.lerp(armR.pivot.rotation.z, 0.25 * (1 - release), recover);
      armR.joint.rotation.x = THREE.MathUtils.lerp(armR.joint.rotation.x, -1.05 * (1 - release) - 0.12, recover);
      this.body.rotation.x += 0.045 * release * recover;
    }
    if (this.paperPlaneModel) {
      this.paperPlaneModel.root.visible = ready && !throwing;
      // Keep the dart level as the elbow changes pose; it is held at its fold.
      this.paperPlaneModel.root.rotation.set(
        -armR.pivot.rotation.x - armR.joint.rotation.x,
        0,
        -armR.pivot.rotation.z - armR.joint.rotation.z,
      );
    }

    if (!this.planeHit) return;
    const age = (time - this.planeHit.at) / 1000;
    if (age >= 0.62) { this.planeHit = null; return; }
    if (age < 0 || this.reducedMotion.matches) return;
    const recoil = THREE.MathUtils.smoothstep(age, 0, 0.055) *
      (1 - THREE.MathUtils.smoothstep(age, 0.12, 0.62));
    const side = Math.cos(this.currentAngle) * this.planeHit.dx - Math.sin(this.currentAngle) * this.planeHit.dz;
    const forward = Math.sin(this.currentAngle) * this.planeHit.dx + Math.cos(this.currentAngle) * this.planeHit.dz;
    // Add recoil to this frame's normal pose, without moving the network position.
    this.body.rotation.z -= side * 0.16 * recoil;
    this.body.rotation.x += forward * 0.13 * recoil;
    this.head.rotation.z -= side * 0.12 * recoil;
    this.head.rotation.x += forward * 0.12 * recoil;
    this.body.position.x += this.planeHit.dx * 0.04 * recoil;
    this.body.position.z += this.planeHit.dz * 0.04 * recoil;
    if (!this.drinking && !this.usingComputer && !this.food) {
      const arm = side > 0 ? armR : armL;
      arm.pivot.rotation.x = THREE.MathUtils.lerp(arm.pivot.rotation.x, -0.7, recoil);
      arm.joint.rotation.x = THREE.MathUtils.lerp(arm.joint.rotation.x, -1.45, recoil);
    }
    for (const eye of this.eyes) eye.scale.y *= 1 - recoil * 0.6;
  }

  /** Blend gestures over locomotion; gameplay poses (typing/drinking) take priority. */
  private applyExpression(emote: EmoteId, time: number, weight: number, sitting: boolean, walking: boolean): void {
    const { armL, armR } = this.limbs;
    const arm = (limb: Limb, x: number, z: number, elbowX: number, elbowZ = 0) => {
      limb.pivot.rotation.x = THREE.MathUtils.lerp(limb.pivot.rotation.x, x, weight);
      limb.pivot.rotation.z = THREE.MathUtils.lerp(limb.pivot.rotation.z, z, weight);
      limb.joint.rotation.x = THREE.MathUtils.lerp(limb.joint.rotation.x, elbowX, weight);
      limb.joint.rotation.z = THREE.MathUtils.lerp(limb.joint.rotation.z, elbowZ, weight);
    };
    switch (emote) {
      case "wave":
        // Leave room for the extended thumb beside fuller hairstyles.
        arm(armR, -0.2, 2.35 + Math.sin(time * 12) * 0.1, -0.4, 0.52 + Math.sin(time * 12) * 0.28);
        this.head.rotation.z -= 0.07 * weight;
        break;
      case "laugh":
        arm(armL, -0.42, -0.28, -1.4, 0.35);
        arm(armR, -0.42, 0.28, -1.4, -0.35);
        this.body.rotation.x = (0.09 + Math.sin(time * 15) * 0.025) * weight;
        this.head.rotation.x = -0.12 * weight;
        break;
      case "shrug":
        arm(armL, -0.15, -0.65, -1.8, -0.4);
        arm(armR, -0.15, 0.65, -1.8, 0.4);
        this.head.rotation.z += 0.13 * weight;
        break;
      case "thumbsup":
        arm(armR, -0.5, 0.35, -1.9);
        this.head.rotation.x = Math.sin(time * 7) * 0.075 * weight;
        break;
      case "dance":
        arm(armL, -0.4 + Math.sin(time * 7) * 0.4, -2.25 + Math.sin(time * 7) * 0.2, -0.55);
        arm(armR, -0.4 - Math.sin(time * 7) * 0.4, 2.25 + Math.sin(time * 7) * 0.2, -0.55);
        this.body.rotation.z += Math.sin(time * 7) * 0.08 * weight;
        this.head.rotation.z -= Math.sin(time * 7) * 0.07 * weight;
        if (!sitting && !walking) this.body.position.y += Math.abs(Math.sin(time * 8)) * 0.065 * weight;
        break;
      case "heart":
        arm(armL, -0.6, -0.18, -1.7, 0.55);
        arm(armR, -0.6, 0.18, -1.7, -0.55);
        this.head.rotation.z += 0.12 * weight;
        break;
      case "cry":
        arm(armL, -0.8, -0.12, -2.05, -0.15);
        arm(armR, -0.8, 0.12, -2.05, 0.15);
        this.head.rotation.x = 0.12 * weight;
        this.body.rotation.x = (0.05 + Math.sin(time * 15) * 0.015) * weight;
        break;
    }
  }

  destroy(): void {
    this.clearPhotoMouth();
    this.food?.dispose(); this.food = null;
    this.paperPlaneModel?.dispose(); this.paperPlaneModel = null;
    window.clearTimeout(this.bubbleTimer);
    window.clearTimeout(this.emoteTimer);
    this.emoteObject?.removeFromParent();
    this.emoteObject = null;
    this.emote = null;
    this.root.removeFromParent();
    this.root.remove(this.nameObject, this.bubbleObject);
    this.nameEl.remove();
    this.bubbleEl.remove();
    this.shadowMaterial.dispose();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
      material.dispose();
    }
  }

  private buildModel(look: AvatarLook): AvatarLimbs {
    const outfitStyle = look.outfitStyle;
    const style = outfitStyle === "ghostHoodie" ? "hoodie" : outfitStyle;
    const patterned = isHolidayTop(outfitStyle);
    const patternedSweater = isHolidaySweater(outfitStyle);
    const skin = this.mat(look.skin, { roughness: 0.78 });
    const hair = this.mat(look.hair, { roughness: 0.82 });
    const shirt = this.mat(look.shirt, { roughness: 0.82 });
    const jacket = look.jacket
      ? this.mat(look.jacket, { roughness: 0.78 })
      : shirt;
    const pants = this.mat(look.pants, { roughness: 0.84 });
    const accent = look.accent
      ? this.mat(look.accent, { roughness: 0.7 })
      : null;
    const shoe = this.mat(look.shoes, { roughness: 0.5 });
    const white = this.mat(0xf3ede0, { roughness: 0.7 });
    const dark = this.mat(0x1b1714, { roughness: 0.6 });
    const lip = this.mat(0x8a4a44, { roughness: 0.7 });
    const detail = this.mat(look.detailColor ?? 0xe7ddc4, { roughness: 0.85 });

    const shape = BODY_PROPORTIONS[look.bodyShape ?? "a"];
    const build = look.build === "broad" ? 1.1 : look.build === "slim" ? 0.93 : 1;
    const widthScale = build * shape.shoulders;
    const hem = build * shape.hem;
    const hips = build * shape.hips;

    const contrast = this.mat(
      new THREE.Color(look.jacket ?? look.shirt).multiplyScalar(0.7).getHex(),
      { roughness: 0.9 },
    );
    const brass = this.mat(0xd8b46a, { roughness: 0.34, metalness: 0.48 });
    this.parts.addHips(this.body, pants, look.skirt ? hem : hips, look.skirt);
    let skirt: THREE.Mesh | null = null;
    if (look.skirt) {
      skirt = this.makeSkirt(hem, look.pants);
      skirt.position.y = 0.852;
      this.body.add(skirt);
    } else if (look.bottomStyle === "joggers") {
      const waistband = this.mat(pants.color.clone().multiplyScalar(0.72).getHex(), { roughness: 0.9 });
      this.addRounded(this.body, 0.35 * hips, 0.045, 0.25, 0.012, waistband, 0, 0.92, 0);
      for (const side of [-1, 1]) this.addRounded(this.body, 0.007, 0.064, 0.007, 0.003, white, side * 0.015, 0.895, 0.13, 0, 0, side * 0.10);
    } else if (!look.crewneck || look.bottomStyle === "jeans") {
      this.addRounded(this.body, 0.352 * hips, 0.031, 0.251, 0.009, dark, 0, 0.908, 0);
      this.addBox(this.body, 0.043, 0.028, 0.009, brass, 0, 0.908, 0.13);
    }

    const legMat = look.skirt ? skin : pants;
    const stance = 0.11 * build * shape.stance;
    const legL = this.makeLeg(-stance, legMat, shoe, dark, skin);
    const legR = this.makeLeg(stance, legMat, shoe, dark, skin);
    this.body.add(legL.pivot, legR.pivot);

    // Shape the shoulders and waist of the jacket or shirt.
    const relaxed = style === "hoodie" || style === "bomber";
    this.parts.addTorso(this.body, jacket, widthScale, hem, relaxed, style === "overshirt");
    if (!look.crewneck) {
      this.addRounded(this.body, 0.009, 0.34, 0.012, 0.004, contrast, 0, 1.15, -0.129, 0.044);
    }
    this.addRounded(this.body, 0.31 * hem, 0.027, 0.022, 0.008, contrast, 0, 0.948, -0.112);

    if (style && ["hoodie", "polo", "buttonDown", "overshirt", "bomber", "graphicTee", "stripedTee"].includes(style)) {
      this.buildOutfitDetails(style, widthScale, hem, shirt, jacket, contrast, detail, dark, white);
    } else if (look.crewneck) {
      const edge = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.078, 1.431, 0.058),
        new THREE.Vector3(-0.056, 1.407, 0.111),
        new THREE.Vector3(0, 1.395, 0.126),
        new THREE.Vector3(0.056, 1.407, 0.111),
        new THREE.Vector3(0.078, 1.431, 0.058),
      ]);
      this.body.add(new THREE.Mesh(this.trackGeo(new THREE.TubeGeometry(edge, 14, 0.008, 7)), contrast));
    } else {
      if (look.jacket) {
        this.addRounded(this.body, 0.175 * widthScale, 0.365, 0.019, 0.008, shirt, 0, 1.213, 0.127);
        for (const side of [-1, 1]) {
          this.addRounded(this.body, 0.057, 0.268, 0.024, 0.009, contrast, side * 0.098 * widthScale, 1.245, 0.138, 0, 0, side * -0.26);
          this.addRounded(this.body, 0.075, 0.014, 0.02, 0.006, contrast, side * 0.125 * widthScale, 1.054, 0.126);
        }
        for (const height of [1.011, 1.071, 1.131]) {
          this.addCylinder(this.body, 0.009, 0.009, 0.007, dark, 0.025, height, 0.142, Math.PI / 2);
        }
      } else {
        this.addBox(this.body, 0.021, 0.36, 0.005, contrast, 0, 1.15, 0.132);
        this.addRounded(this.body, 0.079, 0.067, 0.012, 0.007, contrast, -0.128 * widthScale, 1.263, 0.132);
        this.addBox(this.body, 0.012, 0.059, 0.008, dark, -0.147 * widthScale, 1.293, 0.143, 0, 0, 0.1);
      }
      for (const side of [-1, 1]) {
        this.addRounded(this.body, 0.071, 0.074, 0.019, 0.008, look.jacket ? shirt : white, side * 0.053, 1.395, 0.139, 0, 0, side * 0.37);
      }
      if (accent) {
        const tie = this.addRounded(this.body, 0.056, 0.224, 0.016, 0.007, accent, 0, 1.249, 0.151);
        const points = tie.geometry.getAttribute("position");
        for (let i = 0; i < points.count; i += 1) {
          points.setX(i, points.getX(i) * (0.8 - points.getY(i) * 2.4));
        }
        this.addRounded(this.body, 0.045, 0.043, 0.019, 0.007, accent, 0, 1.368, 0.151, 0, 0, Math.PI / 4);
      } else {
        this.addRounded(this.body, 0.066, 0.035, 0.013, 0.005, brass, -0.136 * widthScale, 1.299, 0.146);
      }
    }

    if (patterned) this.buildHolidayTopPattern(outfitStyle, widthScale, detail);
    if (patternedSweater) this.addRounded(this.body, 0.38 * hem, 0.047, 0.243, 0.014, contrast, 0, 0.944, 0);

    const cuff = style === "buttonDown" || patternedSweater ? detail : contrast;
    const armL = this.parts.makeArm(-1, jacket, cuff, skin, widthScale, look.shortSleeves, relaxed);
    const armR = this.parts.makeArm(1, jacket, cuff, skin, widthScale, look.shortSleeves, relaxed);
    this.body.add(armL.pivot, armR.pivot);
    if (outfitStyle === "skeletonShirt") {
      for (const arm of [armL, armR]) {
        const side = Math.sign(arm.pivot.position.x);
        this.addRounded(arm.pivot, 0.023, 0.149, 0.008, 0.004, detail, side * 0.027, -0.125, 0.082);
        for (const y of [-0.056, -0.194]) {
          this.addRounded(arm.pivot, 0.041, 0.026, 0.009, 0.004, detail, side * 0.027, y, 0.082);
        }
        for (const offset of [-0.014, 0.014]) {
          this.addRounded(arm.joint, 0.014, 0.149, 0.008, 0.004, detail, side * 0.039 + offset, -0.099, 0.085, -0.07);
        }
      }
    }
    if (style === "polo" || style === "stripedTee") {
      for (const arm of [armL, armR]) {
        const side = Math.sign(arm.pivot.position.x);
        this.addRounded(arm.pivot, 0.151, style === "polo" ? 0.018 : 0.026, 0.008, 0.004,
          detail, side * 0.027, style === "polo" ? -0.20 : -0.14, 0.086);
      }
    }
    if (style === "bomber") {
      this.addRounded(armL.pivot, 0.02, 0.085, 0.075, 0.008, contrast, -0.073, -0.11, 0.018);
      this.addRounded(armL.pivot, 0.024, 0.056, 0.006, 0.002, white, -0.085, -0.11, 0.057);
    }
    for (const arm of [armL, armR]) {
      fitLimb(arm.pivot, shape.arm);
      fitLimb(arm.joint, shape.arm);
    }
    if (look.mug) {
      const ceramic = this.mat(0xf1e8d6, { roughness: 0.4 });
      this.addCylinder(armR.joint, 0.049, 0.037, 0.096, ceramic, 0, -0.295, 0.115);
      this.addCylinder(armR.joint, 0.042, 0.042, 0.006, dark, 0, -0.245, 0.115);
      const handle = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.031, 0.009, 6, 12)), ceramic);
      handle.position.set(0.049, -0.295, 0.115);
      armR.joint.add(handle);
    }

    this.addCylinder(this.body, 0.068, 0.083, 0.13, skin, 0, 1.467, 0);
    this.head.name = "head";
    this.body.add(this.head);
    const head = this.addSphere(this.head, 0.17, skin, 0, 1.611, 0);
    head.scale.set(0.98, 1.11, 0.99);
    const headVertices = head.geometry.getAttribute("position");
    for (let i = 0; i < headVertices.count; i += 1) {
      const height = headVertices.getY(i) / 0.17;
      const jaw = THREE.MathUtils.smoothstep(height, -0.95, -0.13);
      headVertices.setX(i, headVertices.getX(i) * (0.80 + 0.2 * jaw));
      headVertices.setZ(i, headVertices.getZ(i) + 0.025 * (1 - jaw));
    }
    this.buildFace(skin, hair, dark, white, lip);
    const hairStart = this.head.children.length;
    this.buildHair(hair);
    if (look.accessory && look.accessory !== "none" && look.accessory !== "headphones") {
      for (const part of this.head.children.slice(hairStart)) {
        if (part.position.y >= 1.7) part.visible = false;
      }
    }

    if (look.earrings) {
      for (const side of [-1, 1]) {
        this.addSphere(this.head, 0.012, brass, side * 0.166, 1.567, 0.023);
        const hoop = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.025, 0.005, 5, 12)), brass);
        hoop.position.set(side * 0.166, 1.544, 0.021);
        this.head.add(hoop);
      }
    }

    this.buildHeadAccessory(look);
    // Keep the existing sculpted geometry, with a neck pivot for head gestures.
    this.head.position.y = 1.47;
    for (const part of this.head.children) part.position.y -= 1.47;

    const cup = this.buildWaterCup(armR.joint);
    return { legL, legR, armL, armR, skirt, cup };
  }

  private buildOutfitDetails(
    style: NonNullable<AvatarLook["outfitStyle"]>,
    width: number,
    hem: number,
    shirt: THREE.MeshStandardMaterial,
    outer: THREE.MeshStandardMaterial,
    seam: THREE.MeshStandardMaterial,
    detail: THREE.MeshStandardMaterial,
    dark: THREE.MeshStandardMaterial,
    white: THREE.MeshStandardMaterial,
  ): void {
    const collar = (fabric: THREE.MeshStandardMaterial) => {
      for (const side of [-1, 1]) this.addRounded(this.body, 0.077, 0.065, 0.02, 0.008,
        fabric, side * 0.051, 1.406, 0.135, 0, 0, side * 0.48);
    };
    const crew = (fabric: THREE.MeshStandardMaterial) => {
      const line = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.078, 1.431, 0.058), new THREE.Vector3(-0.056, 1.407, 0.111),
        new THREE.Vector3(0, 1.395, 0.126), new THREE.Vector3(0.056, 1.407, 0.111),
        new THREE.Vector3(0.078, 1.431, 0.058),
      ]);
      this.body.add(new THREE.Mesh(this.trackGeo(new THREE.TubeGeometry(line, 14, 0.009, 7)), fabric));
      this.bodyMaterials.add(fabric);
    };
    const button = (x: number, y: number, fabric = detail) =>
      this.addCylinder(this.body, 0.006, 0.006, 0.007, fabric, x, y, 0.151, Math.PI / 2);
    const innerLayer = (rows: [number, number][], halfHeight: number, halfDepth: number, necklineDip: number) => {
      // Follow the rounded chest instead of placing a thick box on its front.
      const front = (y: number) => {
        const offset = Math.max(0, Math.abs(y - 1.16) - (halfHeight - 0.079));
        const rounded = halfDepth - 0.079 + Math.sqrt(Math.max(0, 0.079 ** 2 - offset ** 2));
        return rounded * (1 + (y - 1.16) / 0.2775 * 0.07) + 0.0015;
      };
      const positions: number[] = [];
      const indices: number[] = [];
      const columns = 10;
      const surfaceRows: [number, number, number][] = [[rows[0][0], rows[0][1], 0]];
      for (let row = 1; row < rows.length; row += 1) {
        const [fromY, fromWidth] = rows[row - 1];
        const [toY, toWidth] = rows[row];
        const steps = Math.ceil((toY - fromY) / 0.007);
        for (let step = 1; step <= steps; step += 1) {
          const t = step / steps;
          surfaceRows.push([THREE.MathUtils.lerp(fromY, toY, t), THREE.MathUtils.lerp(fromWidth, toWidth, t),
            row === rows.length - 1 ? necklineDip * t : 0]);
        }
      }
      surfaceRows.forEach(([height, halfWidth, dip], row) => {
        for (let column = 0; column <= columns; column += 1) {
          const across = column / columns * 2 - 1;
          const y = height - (1 - across ** 2) * dip;
          positions.push(across * halfWidth * width, y, front(y));
          if (row < surfaceRows.length - 1 && column < columns) {
            const a = row * (columns + 1) + column;
            const b = a + columns + 1;
            indices.push(a, a + 1, b, b, a + 1, b + 1);
          }
        }
      });
      const geometry = this.trackGeo(new THREE.BufferGeometry());
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      this.body.add(new THREE.Mesh(geometry, shirt));
      this.bodyMaterials.add(shirt);
      for (const side of [-1, 1]) {
        const edge = surfaceRows.map(([y, halfWidth]) => new THREE.Vector3(side * halfWidth * width, y, front(y) + 0.002));
        this.body.add(new THREE.Mesh(this.trackGeo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge), 24, 0.004, 5)), seam));
      }
      this.bodyMaterials.add(seam);
    };

    if (style === "hoodie") {
      const hoodPath = new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => {
        const angle = -Math.PI / 2 + i / 12 * Math.PI;
        return new THREE.Vector3(Math.sin(angle) * 0.105, 1.451 + Math.cos(angle) * 0.045, -0.025 - Math.cos(angle) * 0.075);
      }));
      this.body.add(new THREE.Mesh(this.trackGeo(new THREE.TubeGeometry(hoodPath, 24, 0.038, 10)), outer));
      this.bodyMaterials.add(outer);
      crew(seam);
      this.addRounded(this.body, 0.27 * width, 0.115, 0.02, 0.022, seam, 0, 1.09, 0.148);
      this.addRounded(this.body, 0.25 * width, 0.098, 0.014, 0.02, outer, 0, 1.092, 0.16);
      const stringLength = this.look.outfitStyle === "ghostHoodie" ? 0.074 : 0.13;
      for (const side of [-1, 1]) {
        this.addRounded(this.body, 0.008, stringLength, 0.009, 0.003, detail, side * 0.048, 1.403 - stringLength / 2, 0.15, 0, 0, side * 0.055);
        this.addRounded(this.body, 0.012, 0.019, 0.012, 0.003, detail, side * 0.052, 1.404 - stringLength, 0.15);
        this.addRounded(this.body, 0.008, 0.065, 0.007, 0.003, seam, side * 0.109 * width, 1.104, 0.17, 0, 0, side * -0.36);
      }
      this.addRounded(this.body, 0.43 * hem, 0.042, 0.272, 0.018, seam, 0, 0.941, 0);
    } else if (style === "polo") {
      collar(detail);
      this.addRounded(this.body, 0.046, 0.104, 0.01, 0.004, seam, 0, 1.348, 0.14);
      button(0, 1.375); button(0, 1.338);
      this.addCylinder(this.body, 0.012, 0.012, 0.004, detail, -0.128 * width, 1.291, 0.137, Math.PI / 2);
    } else if (style === "buttonDown") {
      collar(shirt);
      this.addRounded(this.body, 0.022, 0.43, 0.009, 0.003, seam, 0, 1.18, 0.138);
      for (const y of [1.37, 1.29, 1.21, 1.13, 1.05]) button(0, y);
      this.addRounded(this.body, 0.084, 0.08, 0.01, 0.006, seam, -0.125 * width, 1.273, 0.137);
      this.addRounded(this.body, 0.077, 0.006, 0.009, 0.002, detail, -0.125 * width, 1.311, 0.145);
    } else if (style === "overshirt") {
      innerLayer([[0.905, 0.108], [0.94, 0.103], [1.05, 0.095], [1.2, 0.087], [1.34, 0.087], [1.38, 0.082], [1.431, 0.073]],
        0.29, 0.1315, 0.03);
      collar(outer);
      for (const side of [-1, 1]) {
        this.addRounded(this.body, 0.087, 0.089, 0.021, 0.008, seam, side * 0.16 * width, 1.271, 0.133);
        this.addRounded(this.body, 0.088, 0.027, 0.012, 0.005, outer, side * 0.16 * width, 1.306, 0.147);
      }
      for (const y of [1.31, 1.22, 1.13, 1.04]) button(0.104 * width, y, white);
    } else if (style === "bomber") {
      // The open collar shows the inner tee; a zipper and ribbing distinguish
      // the cropped jacket from the longer overshirt and tailored jacket.
      innerLayer([[1.327, 0.004], [1.35, 0.02], [1.38, 0.04], [1.406, 0.057], [1.435, 0.072]],
        0.2775, 0.1425, 0.024);
      this.addRounded(this.body, 0.012, 0.35, 0.014, 0.003, dark, 0, 1.154, 0.152);
      this.addRounded(this.body, 0.004, 0.344, 0.008, 0.002, white, 0, 1.154, 0.162);
      this.addRounded(this.body, 0.019, 0.029, 0.008, 0.005, white, 0.008, 1.318, 0.166);
      this.addRounded(this.body, 0.43 * hem, 0.05, 0.273, 0.018, seam, 0, 0.945, 0);
      for (const side of [-1, 1]) this.addRounded(this.body, 0.018, 0.105, 0.012, 0.005,
        seam, side * 0.146 * width, 1.092, 0.145, 0, 0, side * -0.38);
    } else if (style === "graphicTee") {
      crew(seam);
      // A simple geometric screen print reads clearly at game scale.
      this.addCylinder(this.body, 0.045, 0.045, 0.005, detail, 0.025, 1.277, 0.145, Math.PI / 2);
      this.addRounded(this.body, 0.165, 0.015, 0.007, 0.003, detail, 0, 1.197, 0.142);
      this.addRounded(this.body, 0.115, 0.011, 0.007, 0.003, detail, -0.025, 1.168, 0.141);
      this.addRounded(this.body, 0.026, 0.06, 0.007, 0.003, detail, -0.066, 1.267, 0.143, 0, 0, -0.28);
    } else if (style === "stripedTee") {
      crew(detail);
      for (const y of [1.037, 1.105, 1.173, 1.241, 1.309]) {
        const breadth = (0.32 + (y - 1.037) * 0.15) * width;
        this.addRounded(this.body, breadth, 0.025, 0.008, 0.004, detail, 0, y, 0.14);
        this.addRounded(this.body, breadth, 0.025, 0.008, 0.004, detail, 0, y, -0.136);
      }
    }
  }

  private buildHolidayTopPattern(style: HolidayTop, width: number, detail: THREE.MeshStandardMaterial): void {
    const print = this.mat(0xffffff, { map: holidayTopTexture(style, detail.color), alphaTest: 0.2, roughness: 0.95 });
    const hoodie = style === "ghostHoodie";
    for (const side of [1, -1]) {
      const panel = this.trackGeo(new THREE.PlaneGeometry((hoodie ? 0.29 : 0.37) * width, hoodie ? 0.22 : 0.37));
      const uv = panel.getAttribute("uv");
      // The chest and back patterns sit side by side in the same texture.
      for (let i = 0; i < uv.count; i += 1) uv.setX(i, uv.getX(i) / 2 + (side === -1 ? 0.5 : 0));
      const motif = new THREE.Mesh(panel, print);
      motif.position.set(0, hoodie ? 1.226 : 1.17, side * (hoodie ? 0.15 : 0.136));
      motif.rotation.set(side * 0.033, side === -1 ? Math.PI : 0, 0);
      this.body.add(motif);
    }
    this.bodyMaterials.add(print);
  }

  private buildHeadAccessory(look: AvatarLook): void {
    if (look.accessory === "headphones") {
      const shell = this.mat(look.accessoryColor ?? 0x263735, { roughness: 0.55 });
      const metal = this.mat(0xba956b, { roughness: 0.5, metalness: 0.35 });
      const band = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.206, 0.014, 7, 28, Math.PI)), shell);
      band.position.set(0, 1.655, -0.008);
      this.head.add(band);
      this.bodyMaterials.add(shell);
      for (const side of [-1, 1]) {
        this.addSphere(this.head, 0.066, shell, side * 0.197, 1.609, 0.009).scale.set(0.42, 1, 0.84);
        this.addCylinder(this.head, 0.041, 0.041, 0.018, metal, side * 0.223, 1.609, 0.009, 0, 0, Math.PI / 2);
      }
    } else if (look.accessory === "beanie" || look.accessory === "pumpkinBeanie") {
      const knit = this.mat(look.accessoryColor ?? look.shirt, { roughness: 0.95 });
      const rib = this.mat(knit.color.clone().multiplyScalar(0.82).getHex(), { roughness: 0.95 });
      const cap = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.204, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2)), knit);
      cap.position.set(0, 1.715, -0.023);
      cap.scale.y = 0.78;
      this.head.add(cap);
      this.bodyMaterials.add(knit);
      this.addCylinder(this.head, 0.207, 0.21, 0.064, rib, 0, 1.715, -0.023);
      if (look.accessory === "pumpkinBeanie") {
        const points = cap.geometry.getAttribute("position");
        for (let i = 0; i < points.count; i += 1) {
          const x = points.getX(i);
          const z = points.getZ(i);
          const lobe = 1 + 0.07 * Math.sin(8 * Math.atan2(z, x));
          points.setX(i, x * lobe);
          points.setZ(i, z * lobe);
        }
        cap.geometry.computeVertexNormals();
        const stem = this.mat(0x516a35, { roughness: 0.89 });
        this.addCylinder(this.head, 0.017, 0.031, 0.072, stem, 0.01, 1.899, -0.024, 0, 0, -0.25);
        const leaf = this.addSphere(this.head, 0.039, stem, -0.035, 1.872, -0.005);
        leaf.scale.set(1.23, 0.27, 0.66);
        leaf.rotation.z = 0.32;
      } else {
        this.addSphere(this.head, 0.041, knit, 0, 1.889, -0.023);
      }
    } else if (look.accessory === "santaHat") {
      const velvet = this.mat(0xb92531, { roughness: 0.93 });
      const fleece = this.mat(0xf5eee1, { roughness: 1 });
      const brim = this.trackGeo(new THREE.LatheGeometry([
        new THREE.Vector2(0.189, -0.038), new THREE.Vector2(0.206, -0.029), new THREE.Vector2(0.214, -0.013),
        new THREE.Vector2(0.214, 0.015), new THREE.Vector2(0.204, 0.034), new THREE.Vector2(0.184, 0.039),
      ], 28));
      const cuff = new THREE.Mesh(brim, fleece);
      cuff.position.set(0, 1.716, -0.014);
      cuff.scale.z = 0.97;
      const crown = this.trackGeo(new THREE.LatheGeometry([
        new THREE.Vector2(0.201, 0), new THREE.Vector2(0.19, 0.07), new THREE.Vector2(0.152, 0.15),
        new THREE.Vector2(0.112, 0.223), new THREE.Vector2(0.073, 0.288), new THREE.Vector2(0.039, 0.355),
        new THREE.Vector2(0, 0.414),
      ], 28));
      const points = crown.getAttribute("position");
      for (let i = 0; i < points.count; i += 1) {
        const t = points.getY(i) / 0.414;
        points.setXYZ(i, points.getX(i) + 0.277 * t ** 2, points.getY(i) - 0.194 * t ** 4, points.getZ(i) * 0.97);
      }
      crown.computeVertexNormals();
      const cap = new THREE.Mesh(crown, velvet);
      cap.position.copy(cuff.position);
      this.head.add(cuff, cap);
      this.bodyMaterials.add(velvet);
      this.addSphere(this.head, 0.058, fleece, 0.278, 1.938, -0.01);
    } else if (look.accessory === "witchHat") {
      this.buildWitchHat(look.accessoryColor ?? 0x26282d);
    } else if (look.accessory === "cap" || look.accessory === "batCap") {
      const fabric = this.mat(look.accessoryColor ?? look.shirt, { roughness: 0.87 });
      const seam = this.mat(fabric.color.clone().multiplyScalar(0.76).getHex(), { roughness: 0.9 });
      const crown = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.201, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2)), fabric);
      crown.position.set(0, 1.714, -0.019);
      crown.scale.y = 0.7;
      this.head.add(crown);
      this.bodyMaterials.add(fabric);
      this.addCylinder(this.head, 0.201, 0.202, 0.025, seam, 0, 1.714, -0.019);
      // A thin curved visor leaves the eyes visible from the preview angle.
      const visor = this.addSphere(this.head, 0.158, fabric, 0, 1.704, 0.163);
      visor.scale.set(1.18, 0.075, 0.97);
      visor.rotation.x = 0.065;
      this.addSphere(this.head, 0.012, seam, 0, 1.857, -0.019).scale.y = 0.6;
      for (const angle of [-0.62, 0.62]) {
        const stitch = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 1.855, -0.019),
          new THREE.Vector3(Math.sin(angle) * 0.105, 1.821, Math.cos(angle) * 0.13 - 0.019),
          new THREE.Vector3(Math.sin(angle) * 0.2, 1.727, Math.cos(angle) * 0.2 - 0.019),
        ]);
        this.head.add(new THREE.Mesh(this.trackGeo(new THREE.TubeGeometry(stitch, 12, 0.002, 4)), seam));
      }
      if (look.accessory === "batCap") this.buildBatEars(fabric);
    }
  }

  private buildWitchHat(color: number): void {
    const felt = this.mat(color, { roughness: 0.93 });
    const ribbon = this.mat(0x765685, { roughness: 0.75 });
    const gold = this.mat(0xe0ae53, { roughness: 0.5, metalness: 0.38 });
    const brim = this.addSphere(this.head, 0.285, felt, 0, 1.731, -0.018);
    brim.scale.set(1.11, 0.105, 0.96);
    brim.rotation.x = 0.12;

    const cone = this.trackGeo(new THREE.LatheGeometry([
      new THREE.Vector2(0.207, 0), new THREE.Vector2(0.197, 0.031), new THREE.Vector2(0.17, 0.087),
      new THREE.Vector2(0.119, 0.174), new THREE.Vector2(0.071, 0.263), new THREE.Vector2(0.038, 0.34),
      new THREE.Vector2(0.018, 0.399), new THREE.Vector2(0, 0.439),
    ], 28));
    const points = cone.getAttribute("position");
    for (let i = 0; i < points.count; i += 1) {
      const t = points.getY(i) / 0.439;
      points.setXYZ(i, points.getX(i) - 0.169 * t ** 2, points.getY(i) - 0.046 * t ** 3, points.getZ(i) - 0.045 * t);
    }
    cone.computeVertexNormals();
    // Keep the front edge of the brim above the eyes.
    const crown = new THREE.Mesh(cone, felt);
    crown.position.set(0, 1.736, -0.018);
    this.head.add(crown);
    this.addCylinder(this.head, 0.178, 0.205, 0.057, ribbon, 0, 1.771, -0.02);
    this.addRounded(this.head, 0.083, 0.061, 0.017, 0.007, gold, 0, 1.775, 0.178);
    this.addRounded(this.head, 0.047, 0.031, 0.012, 0.004, ribbon, 0, 1.775, 0.187);
  }

  private buildBatEars(fabric: THREE.MeshStandardMaterial): void {
    const inner = this.mat(0xab7c9c, { roughness: 0.88 });
    const shape = new THREE.Shape();
    shape.moveTo(-0.063, 0);
    shape.quadraticCurveTo(-0.055, 0.075, 0.012, 0.164);
    shape.quadraticCurveTo(0.035, 0.147, 0.046, 0.079);
    shape.lineTo(0.07, -0.014);
    shape.closePath();
    const geometry = this.trackGeo(new THREE.ExtrudeGeometry(shape, {
      depth: 0.031, bevelThickness: 0.008, bevelSize: 0.009, bevelSegments: 1, steps: 1,
    }));
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(geometry, fabric);
      ear.position.set(side * 0.122, 1.823, -0.02);
      ear.scale.x = side;
      ear.rotation.z = -side * 0.27;
      const lining = new THREE.Mesh(geometry, inner);
      lining.position.set(0, 0.013, 0.024);
      lining.scale.set(0.57, 0.64, 0.44);
      ear.add(lining);
      this.head.add(ear);
    }
    const bat = new THREE.Shape();
    bat.moveTo(0, 0.01);
    bat.lineTo(-0.009, 0.02);
    bat.lineTo(-0.013, 0.004);
    bat.quadraticCurveTo(-0.039, 0.021, -0.056, 0.016);
    bat.lineTo(-0.044, -0.016);
    bat.quadraticCurveTo(-0.027, -0.006, -0.021, -0.021);
    bat.quadraticCurveTo(-0.01, -0.014, 0, -0.026);
    bat.quadraticCurveTo(0.01, -0.014, 0.021, -0.021);
    bat.quadraticCurveTo(0.027, -0.006, 0.044, -0.016);
    bat.lineTo(0.056, 0.016);
    bat.quadraticCurveTo(0.039, 0.021, 0.013, 0.004);
    bat.lineTo(0.009, 0.02);
    bat.closePath();
    const patch = new THREE.Mesh(this.trackGeo(new THREE.ShapeGeometry(bat)), inner);
    patch.position.set(0, 1.752, 0.18);
    patch.rotation.x = -0.22;
    this.head.add(patch);
    this.bodyMaterials.add(inner);
  }

  // -----------------------------------------------------------------------
  private buildFace(
    skin: THREE.MeshStandardMaterial,
    hair: THREE.MeshStandardMaterial,
    dark: THREE.MeshStandardMaterial,
    white: THREE.MeshStandardMaterial,
    lip: THREE.MeshStandardMaterial,
  ): void {
    this.lipMaterial = lip;
    this.teethMaterial = white;
    const round = this.look.glasses === "round";
    const frame = this.look.glasses ? this.mat(round ? 0x283838 : 0x302a24, { roughness: 0.43 }) : null;
    for (const side of [-1, 1]) {
      const x = side * 0.061;
      const eye = new THREE.Group();
      eye.position.set(x, 1.629, 0);
      this.head.add(eye);
      this.eyes.push(eye);
      this.addSphere(eye, 0.026, white, 0, 0, 0.153).scale.set(1.04, 0.77, 0.59);
      this.addSphere(eye, 0.0155, dark, 0, 0, 0.169).scale.set(0.91, 1, 0.59);
      this.addSphere(eye, 0.005, white, -0.005, 0.006, 0.177);
      this.brows.push(this.addRounded(this.head, 0.05, 0.011, 0.011, 0.004, hair, x, 1.671, 0.154, 0, side * 0.29, side * 0.12));
      this.addSphere(this.head, 0.032, skin, side * 0.152, 1.597, 0.004).scale.set(0.83, 1.15, 0.77);
      if (frame) {
        const lens = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.033, 0.0045, 6, 18)), frame);
        lens.position.set(x, 1.629, 0.183);
        lens.scale.set(1.25, round ? 1.09 : 0.82, 1);
        lens.rotation.y = side * 0.1;
        this.head.add(lens);
        this.bodyMaterials.add(frame);
        if (round) {
          const temple = new THREE.CatmullRomCurve3([
            new THREE.Vector3(side * 0.103, 1.629, 0.180),
            new THREE.Vector3(side * 0.142, 1.631, 0.138),
            new THREE.Vector3(side * 0.165, 1.618, 0.035),
          ]);
          this.head.add(new THREE.Mesh(this.trackGeo(new THREE.TubeGeometry(temple, 7, 0.004, 6)), frame));
        } else {
          this.addBox(this.head, 0.009, 0.008, 0.139, frame, side * 0.124, 1.637, 0.108, 0, side * -0.37);
        }
      }
    }
    if (frame) this.addRounded(this.head, 0.042, 0.008, 0.01, 0.003, frame, 0, 1.638, 0.184);

    this.addSphere(this.head, 0.027, skin, 0, 1.593, 0.174).scale.set(0.77, 1.26, 0.85);
    this.buildFacialHair(hair);
    this.head.add(this.restingMouth);
    if (this.look.smile) {
      this.buildSmile(lip, white);
    } else {
      this.addRounded(this.restingMouth, 0.058, 0.009, 0.011, 0.004, lip, 0, 1.539, 0.164, 0, 0, 0.07);
    }
  }

  private buildFacialHair(hair: THREE.MeshStandardMaterial): void {
    const style = this.look.facialHair ?? (this.look.mustache ? "mustache" : "none");
    if (style === "none") return;
    const stubble = style === "stubble";
    const skinColor = new THREE.Color(this.look.skin);
    const beardColor = hair.color.clone().lerp(skinColor, stubble ? 0.62 : 0.04);
    const mustache = this.mat(beardColor.getHex(), { roughness: 0.96 });
    for (const side of [-1, 1]) {
      const tuft = this.addSphere(this.head, 0.026, mustache, side * 0.022, 1.562, 0.172);
      tuft.scale.set(1.06, stubble ? 0.20 : 0.34, stubble ? 0.18 : 0.30);
      tuft.rotation.z = side * -0.12;
    }
    if (style === "mustache") return;

    // One continuous surface follows the sculpted cheeks and chin. Keeping it
    // on the front of the face avoids a beard band around the back of the head.
    // Longer styles extend this surface, rather than attaching a second blob.
    const long = style === "longBeard";
    const goatee = style === "goatee";
    const halfArc = goatee ? 0.46 : 1.72;
    const segments = goatee ? 20 : 48;
    const rows = 22;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const thickness = stubble ? 0.0015 : long ? 0.012 : 0.0035;
    const length = long ? 0.095 : 0;
    const forward = long ? 0.14 : 0;
    for (let row = 0; row <= rows; row += 1) {
      const v = row / rows;
      // The first strip blends into the cheek instead of forming a hard rim.
      const edge = THREE.MathUtils.smoothstep(v, 0, 0.16);
      const color = beardColor.clone().lerp(skinColor, (1 - edge) * (stubble ? 0.45 : 0.32));
      for (let column = 0; column <= segments; column += 1) {
        const azimuth = -halfArc + column / segments * halfArc * 2;
        const side = Math.abs(azimuth);
        const mouthOpening = 1 - Math.exp(-((side / 0.28) ** 4));
        const topY = 1.514 + 0.038 * mouthOpening +
          (goatee ? 0 : 0.055 * THREE.MathUtils.smoothstep(side, 0.55, 1.65));
        const top = Math.acos((topY - 1.611) / (0.17 * 1.11));
        const theta = THREE.MathUtils.lerp(top, Math.PI, v);
        const height = Math.cos(theta);
        const jaw = THREE.MathUtils.smoothstep(height, -0.95, -0.13);
        const lower = THREE.MathUtils.smoothstep(-height, 0.48, 1);
        const radius = 0.17 + thickness * (0.2 + 0.8 * edge);
        positions.push(
          radius * Math.sin(azimuth) * Math.sin(theta) * 0.98 * (0.80 + 0.2 * jaw) * (1 + (long ? 0.08 : 0) * lower),
          1.611 + radius * height * 1.11 - length * lower,
          (radius * Math.cos(azimuth) * Math.sin(theta) + 0.025 * (1 - jaw)) * 0.99 + forward * lower,
        );
        const sideBlend = THREE.MathUtils.smoothstep(side, halfArc - 0.14, halfArc);
        const surfaceColor = color.clone().lerp(skinColor, sideBlend * (stubble ? 0.9 : 0.35));
        colors.push(surfaceColor.r, surfaceColor.g, surfaceColor.b);
        if (row < rows && column < segments) {
          const a = row * (segments + 1) + column;
          const b = a + segments + 1;
          indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    const geometry = this.trackGeo(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const material = this.mat(0xffffff, { roughness: 0.96, vertexColors: true, side: THREE.DoubleSide });
    this.head.add(new THREE.Mesh(geometry, material));
    this.bodyMaterials.add(material);
  }

  private buildSmile(lip: THREE.MeshStandardMaterial, teeth: THREE.MeshStandardMaterial): void {
    const mouth = new THREE.Shape();
    mouth.moveTo(-0.047, 0.009);
    mouth.quadraticCurveTo(-0.004, -0.006, 0.047, 0.009);
    mouth.bezierCurveTo(0.030, -0.023, -0.032, -0.024, -0.047, 0.009);
    const grin = new THREE.Shape();
    grin.moveTo(-0.036, 0.004);
    grin.quadraticCurveTo(-0.002, -0.006, 0.036, 0.004);
    grin.bezierCurveTo(0.021, -0.015, -0.018, -0.015, -0.036, 0.004);
    for (const [shape, material, z] of [[mouth, lip, 0.170], [grin, teeth, 0.172]] as const) {
      const geometry = this.trackGeo(new THREE.ShapeGeometry(shape, 10));
      const points = geometry.getAttribute("position");
      for (let i = 0; i < points.count; i += 1) {
        points.setZ(i, -3.3 * points.getX(i) ** 2);
      }
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(0, 1.540, z);
      this.restingMouth.add(mesh);
      this.bodyMaterials.add(material);
    }
  }

  private buildHair(hair: THREE.MeshStandardMaterial): void {
    const style = this.look.hairStyle;
    if (style === "bald") return;
    const covered = this.look.accessory === "beanie" || this.look.accessory === "cap";
    if (style === "slickedBack" || style === "crewCut" || style === "closeShave") {
      this.buildCroppedHair(hair, style, covered);
      return;
    }
    if (style === "buzz") {
      const geometry = this.trackGeo(new THREE.SphereGeometry(0.172, 24, 12, 0, Math.PI * 2, 0, 1.43));
      const crop = new THREE.Mesh(geometry, hair);
      crop.position.set(0, 1.611, 0);
      crop.scale.set(0.98, 1.11, 0.99);
      if (covered) crop.visible = false;
      this.head.add(crop);
      this.bodyMaterials.add(hair);
      return;
    }
    if (style === "receding") {
      const back = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.176, 24, 12, Math.PI, Math.PI, 0.55, 1.12)), hair);
      back.position.set(0, 1.611, -0.004);
      back.scale.set(0.98, covered ? 0.65 : 1.11, 0.99);
      this.head.add(back);
      this.bodyMaterials.add(hair);
      for (const side of [-1, 1]) {
        this.addSphere(this.head, 0.057, hair, side * 0.142, 1.673, -0.041).scale.set(0.38, 1.12, 1.23);
      }
      return;
    }
    const cap = this.addSphere(this.head, 0.184, hair, 0, 1.713, style === "quiff" ? -0.045 : -0.024);
    cap.scale.set(0.97, 0.57, 1.02);
    this.addSphere(this.head, 0.173, hair, 0, covered ? 1.615 : 1.638, -0.085).scale.set(1.01, covered ? 0.55 : 0.79, 0.72);

    if (style === "longStraight") {
      this.addRounded(this.head, 0.285, 0.39, 0.116, 0.05, hair, 0, 1.529, -0.12);
      for (const side of [-1, 1]) {
        const lock = this.addSphere(this.head, 0.077, hair, side * 0.144, 1.53, -0.012);
        lock.scale.set(0.56, 2.35, 0.82);
        lock.rotation.z = side * -0.07;
        const fringe = this.addSphere(this.head, 0.097, hair, side * 0.083, 1.737, 0.027);
        fringe.scale.set(0.89, 0.56, 1.19);
        fringe.rotation.z = side * 0.3;
      }
    } else if (style === "quiff") {
      const crest = this.addSphere(this.head, 0.11, hair, -0.027, 1.763, 0.041);
      crest.scale.set(1.35, 0.66, 1.2);
      crest.rotation.set(-0.18, -0.34, -0.18);
      const highlight = this.mat(hair.color.clone().lerp(new THREE.Color(0x595160), 0.14).getHex(), {
        roughness: 0.79,
      });
      for (const [x, y, z, radius] of [[-0.095, 1.771, 0.064, 0.069], [-0.047, 1.781, 0.072, 0.080], [0.015, 1.769, 0.063, 0.073]]) {
        const lock = this.addSphere(this.head, radius, highlight, x, y, z);
        lock.scale.set(0.77, 0.68, 1.15);
        lock.rotation.set(-0.24, -0.52, -0.17);
      }
      for (const side of [-1, 1]) {
        const temple = this.addSphere(this.head, 0.061, hair, side * 0.138, 1.667, -0.036);
        temple.scale.set(0.66, 1.19, 0.85);
      }
    } else if (style === "short" || style === "side" || style === "wavy") {
      const swept = style !== "short";
      const locks = style === "wavy" ? 5 : 4;
      for (let i = 0; i < locks; i += 1) {
        const x = -0.11 + i * (0.22 / (locks - 1));
        const lock = this.addSphere(this.head, style === "wavy" ? 0.078 : 0.071, hair,
          x, 1.745 + Math.sin(i * 1.04) * 0.012, 0.048 + Math.sin(i * 0.91) * 0.028);
        lock.scale.set(swept ? 0.91 : 0.76, 0.66, 1.27);
        lock.rotation.set(-0.25, swept ? 0.56 : 0.16, 0.28);
      }
      for (const side of [-1, 1]) {
        const temple = this.addSphere(this.head, 0.069, hair, side * 0.138, 1.668, -0.023);
        temple.scale.set(0.63, 1.12, 0.74);
      }
    } else {
      const long = style === "curlyLong";
      for (let i = 0; i < 13; i += 1) {
        const angle = i * (Math.PI * 2 / 13);
        const lock = this.addSphere(this.head, 0.047 + (i % 3) * 0.009, hair,
          Math.sin(angle) * 0.126, 1.735 + (i % 3) * 0.024, Math.cos(angle) * 0.115 - 0.016);
        lock.scale.set(1.02, 0.87, 0.97);
      }
      if (long) {
        for (const side of [-1, 1]) {
          for (let i = 0; i < 5; i += 1) {
            const lock = this.addSphere(this.head, 0.074, hair,
              side * (0.115 + Math.sin(i * 1.9) * 0.019), 1.67 - i * 0.073, -0.109 - i * 0.011);
            lock.scale.set(1, 1.16, 0.91);
          }
        }
      } else if (style === "ponytail") {
        this.addSphere(this.head, 0.065, hair, 0.025, 1.586, -0.181);
        this.addSphere(this.head, 0.092, hair, 0.045, 1.464, -0.201).scale.set(0.74, 1.52, 0.82);
        this.addSphere(this.head, 0.069, hair, 0.07, 1.35, -0.171).scale.set(0.66, 1.22, 0.79);
      }
    }
  }

  private buildCroppedHair(
    hair: THREE.MeshStandardMaterial,
    style: "slickedBack" | "crewCut" | "closeShave",
    covered: boolean,
  ): void {
    const shaved = style === "closeShave";
    const brushed = style === "slickedBack";
    const rows = 32;
    const segments = 72;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const skin = new THREE.Color(this.look.skin);
    const point = (theta: number, azimuth: number, lift = 0) => {
      const height = Math.cos(theta);
      const crown = THREE.MathUtils.smoothstep(height, 0.28, 1);
      const texture = Math.sin(azimuth * 18 + theta * 3) * Math.sin(theta) * crown;
      const thickness = shaved ? 0.0009 : brushed ? 0.004 + crown * 0.018 : 0.003 + crown * 0.007;
      const radius = 0.17 + thickness + (shaved ? 0 : texture * 0.0008) + lift;
      const jaw = THREE.MathUtils.smoothstep(height, -0.95, -0.13);
      return new THREE.Vector3(
        radius * Math.sin(azimuth) * Math.sin(theta) * 0.98 * (0.80 + 0.2 * jaw),
        1.611 + radius * height * 1.11,
        (radius * Math.cos(azimuth) * Math.sin(theta) + 0.025 * (1 - jaw)) * 0.99 - (brushed ? crown * 0.014 : 0),
      );
    };
    for (let row = 0; row <= rows; row += 1) {
      const v = row / rows;
      for (let column = 0; column <= segments; column += 1) {
        const azimuth = column / segments * Math.PI * 2;
        const side = Math.acos(Math.cos(azimuth));
        const frontLine = shaved ? 1.04 : brushed ? 1.0 : 0.95;
        const recession = shaved ? 0.045 : brushed ? 0.10 : 0.15;
        const templeLine = frontLine - recession;
        const hairline = side < 0.65
          ? THREE.MathUtils.lerp(frontLine, templeLine, THREE.MathUtils.smoothstep(side, 0, 0.65))
          : side < 1.5
            ? THREE.MathUtils.lerp(templeLine, 1.66, THREE.MathUtils.smoothstep(side, 0.65, 1.5))
            : THREE.MathUtils.lerp(1.66, 1.86, THREE.MathUtils.smoothstep(side, 1.5, Math.PI));
        const theta = v * hairline;
        const position = point(theta, azimuth);
        positions.push(position.x, position.y, position.z);
        const fade = THREE.MathUtils.smoothstep(v, shaved ? 0.82 : 0.92, 1);
        const grain = Math.sin(column * 12.9898 + row * 78.233) * 0.025;
        const skinBlend = shaved ? 0.44 + fade * 0.32 + grain : 0.05 + fade * 0.22;
        const color = hair.color.clone().lerp(skin, skinBlend);
        colors.push(color.r, color.g, color.b);
        if (row < rows && column < segments) {
          const a = row * (segments + 1) + column;
          const b = a + segments + 1;
          indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    const geometry = this.trackGeo(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const material = this.mat(0xffffff, { vertexColors: true, roughness: 0.94 });
    const scalp = new THREE.Mesh(geometry, material);
    scalp.visible = !covered;
    this.head.add(scalp);
    this.bodyMaterials.add(material);

    if (brushed && !covered) {
      // Fine comb lines follow the crown backward without a hanging fringe.
      const strand = this.mat(hair.color.clone().lerp(skin, 0.10).getHex(), { roughness: 0.9 });
      this.bodyMaterials.add(strand);
      for (const offset of [-0.105, -0.072, -0.039, -0.006, 0.027, 0.060, 0.093]) {
        const points: THREE.Vector3[] = [];
        for (let step = 0; step <= 18; step += 1) {
          const t = step / 18;
          const x = offset + Math.sin(t * Math.PI) * 0.012;
          const z = THREE.MathUtils.lerp(0.075, -0.115, t);
          const y = Math.sqrt(Math.max(0.001, 0.17 ** 2 - x * x - z * z));
          const theta = Math.acos(y / 0.17);
          points.push(point(theta, Math.atan2(x, z), 0.0008));
        }
        this.head.add(new THREE.Mesh(this.trackGeo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, 0.0012, 4)), strand));
      }
    }
  }

  private makeSkirt(widthScale: number, color: number): THREE.Mesh {
    // Matching rings let the standing hem drape over the thighs as the rider mounts.
    // The waistband stays fitted; the fabric hangs lower on either side of the saddle.
    const rings = [
      // standing radius, height, mounted half-width, depth, side height
      [0.286, -0.371, 0.564, 0.308, -0.259],
      [0.293, -0.350, 0.565, 0.307, -0.243],
      [0.286, -0.285, 0.552, 0.296, -0.155],
      [0.263, -0.170, 0.520, 0.269, -0.052],
      [0.230, -0.055, 0.393, 0.215,  0.025],
      [0.202,  0.035, 0.235, 0.159,  0.052],
      [0.195,  0.0765, 0.195, 0.1404, 0.0765],
    ];
    const geometry = this.trackGeo(new THREE.LatheGeometry(rings.map(([r, y]) => new THREE.Vector2(r, y)), 32));
    const standing = geometry.getAttribute("position");
    const mounted = standing.clone();
    for (let i = 0; i < standing.count; i++) {
      const [radius, y, width, depth, sideY] = rings[i % rings.length];
      const side = standing.getX(i) / radius;
      const front = standing.getZ(i) / radius;
      const fullness = THREE.MathUtils.smoothstep(-y, -0.04, 0.3);
      standing.setXYZ(i, standing.getX(i) * widthScale, y, standing.getZ(i) * (0.72 + fullness * 0.26));

      const drape = THREE.MathUtils.smoothstep(-y, -0.0765, 0.28);
      const sideWeight = THREE.MathUtils.smoothstep(Math.abs(side), 0.73, 0.97);
      const exponent = 1 - 0.34 * drape;
      const fittedWidth = width + (widthScale - 1) * 0.195;
      const lapY = sideY < 0 ? sideY * 0.22 : sideY;
      mounted.setXYZ(i,
        Math.sign(side) * Math.pow(Math.abs(side), exponent) * fittedWidth,
        THREE.MathUtils.lerp(lapY, sideY, sideWeight),
        Math.sign(front) * Math.pow(Math.abs(front), exponent) * depth + 0.082 * drape * sideWeight,
      );
    }
    geometry.setAttribute("position", mounted);
    geometry.computeVertexNormals();
    geometry.morphAttributes.normal = [geometry.getAttribute("normal").clone()];
    geometry.setAttribute("position", standing);
    geometry.computeVertexNormals();
    geometry.morphAttributes.position = [mounted];
    const material = this.mat(color, { roughness: 0.84, side: THREE.DoubleSide });
    this.bodyMaterials.add(material);
    return new THREE.Mesh(geometry, material);
  }

  private makeLeg(
    x: number,
    legMaterial: THREE.MeshStandardMaterial,
    shoeMaterial: THREE.MeshStandardMaterial,
    soleMaterial: THREE.MeshStandardMaterial,
    skinMaterial: THREE.MeshStandardMaterial,
  ): Limb {
    const skirt = this.look.skirt === true;
    const shorts = this.look.bottomStyle === "shorts";
    const joggers = this.look.bottomStyle === "joggers";
    const jeans = this.look.bottomStyle === "jeans";
    const { pivot: leg, joint: knee } = this.parts.makeLeg(x, shorts ? skinMaterial : legMaterial, skirt || shorts, joggers);
    if (shorts || joggers || jeans) {
      const seam = this.mat(legMaterial.color.clone().multiplyScalar(0.72).getHex(), { roughness: 0.92 });
      const side = Math.sign(x);
      if (shorts) {
        this.addRounded(leg, 0.178, 0.257, 0.181, 0.044, legMaterial, 0, -0.105, 0);
        this.addRounded(leg, 0.18, 0.026, 0.183, 0.011, seam, 0, -0.221, 0);
        this.addRounded(leg, 0.009, 0.082, 0.008, 0.003, seam, side * 0.056, -0.044, 0.089, 0, 0, side * -0.27);
      } else if (joggers) {
        this.addRounded(knee, 0.126, 0.048, 0.145, 0.014, seam, 0, -0.36, 0.016);
        this.addRounded(leg, 0.008, 0.104, 0.008, 0.003, seam, side * 0.06, -0.075, 0.089, 0, 0, side * -0.29);
      } else {
        const stitch = this.mat(legMaterial.color.clone().lerp(new THREE.Color(0xd8b885), 0.38).getHex(), { roughness: 0.94 });
        this.addRounded(leg, 0.005, 0.285, 0.008, 0.002, stitch, side * 0.072, -0.18, 0.068);
        this.addRounded(knee, 0.005, 0.297, 0.008, 0.002, stitch, side * 0.06, -0.166, 0.069);
        this.addRounded(knee, 0.149, 0.035, 0.151, 0.012, seam, 0, -0.366, 0.014);
        this.addRounded(leg, 0.085, 0.088, 0.011, 0.009, seam, 0, -0.057, -0.087);
        this.addRounded(leg, 0.076, 0.006, 0.007, 0.002, stitch, 0, -0.017, -0.095);
      }
    }
    const shape = BODY_PROPORTIONS[this.look.bodyShape ?? "a"];
    fitLimb(leg, shape.thigh, shape.calf);
    fitLimb(knee, shape.calf);
    this.buildShoes(knee, shoeMaterial, soleMaterial);
    if (skirt && (!this.look.shoeStyle || this.look.shoeStyle === "loafers")) {
      this.addRounded(knee, 0.125, 0.025, 0.173, 0.009, shoeMaterial, 0, -0.39, 0.018);
    }
    return { pivot: leg, joint: knee };
  }

  private buildShoes(
    knee: THREE.Group,
    shoe: THREE.MeshStandardMaterial,
    sole: THREE.MeshStandardMaterial,
  ): void {
    if (this.look.shoeStyle === "sneakers") {
      const rubber = this.mat(0xf3ede0, { roughness: 0.88 });
      this.addRounded(knee, 0.174, 0.084, 0.266, 0.035, shoe, 0, -0.427, 0.052);
      this.addRounded(knee, 0.177, 0.033, 0.275, 0.011, rubber, 0, -0.479, 0.052);
      this.addRounded(knee, 0.15, 0.028, 0.025, 0.009, rubber, 0, -0.424, 0.175);
      this.addRounded(knee, 0.089, 0.018, 0.122, 0.008, shoe, 0, -0.381, 0.037, 0.13);
      for (const z of [0.015, 0.044, 0.073]) {
        this.addRounded(knee, 0.078, 0.009, 0.009, 0.004, rubber, 0, -0.369 - z * 0.12, z);
      }
      this.addRounded(knee, 0.112, 0.028, 0.011, 0.005, rubber, 0, -0.406, -0.077);
    } else if (this.look.shoeStyle === "boots") {
      const stitch = this.mat(shoe.color.clone().lerp(new THREE.Color(0xc8b18b), 0.38).getHex(), { roughness: 0.83 });
      this.addRounded(knee, 0.147, 0.151, 0.165, 0.028, shoe, 0, -0.355, 0.011);
      this.addRounded(knee, 0.17, 0.095, 0.263, 0.032, shoe, 0, -0.426, 0.047);
      this.addRounded(knee, 0.176, 0.03, 0.271, 0.009, sole, 0, -0.48, 0.047);
      this.addRounded(knee, 0.149, 0.021, 0.168, 0.008, stitch, 0, -0.288, 0.011);
      for (const y of [-0.325, -0.351, -0.377]) {
        this.addRounded(knee, 0.064, 0.007, 0.008, 0.003, stitch, 0, y, 0.096);
      }
    } else {
      this.parts.addLoafers(knee, shoe, sole);
    }
  }

  private buildWaterCup(hand: THREE.Group): THREE.Group {
    const cup = new THREE.Group();
    cup.name = "water-cup";
    cup.position.set(0.032, -0.31, 0.092);
    const shell = this.mat(0xc6e6eb, { roughness: 0.27 });
    const water = this.mat(0x669dad, { roughness: 0.24 });
    this.addCylinder(cup, 0.049, 0.035, 0.106, shell, 0, 0.028, 0);
    this.addCylinder(cup, 0.042, 0.043, 0.006, water, 0, 0.082, 0);
    const rim = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.047, 0.0035, 6, 18)), shell);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.084;
    cup.add(rim);
    cup.visible = false;
    hand.add(cup);
    return cup;
  }

  private addBox(
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    material: THREE.MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): THREE.Mesh {
    const geo = this.trackGeo(new THREE.BoxGeometry(w, h, d));
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    parent.add(mesh);
    this.bodyMaterials.add(material);
    return mesh;
  }

  private addCylinder(
    parent: THREE.Object3D,
    top: number,
    bottom: number,
    height: number,
    material: THREE.MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): THREE.Mesh {
    const geo = this.trackGeo(new THREE.CylinderGeometry(top, bottom, height, 12));
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    parent.add(mesh);
    this.bodyMaterials.add(material);
    return mesh;
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private mat(
    color: number,
    options: THREE.MeshStandardMaterialParameters = {},
  ): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ color, ...options });
    this.materials.push(material);
    return material;
  }
}
