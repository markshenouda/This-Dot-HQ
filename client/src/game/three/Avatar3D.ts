import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { Direction, EmoteId } from "@shared/constants";
import { EMOTE_EMOJI } from "../emotes";
import type { AvatarLook } from "./avatarConfigs";
import { FOOD, type FoodItem } from "@shared/food";
import { FoodProp } from "./foodProps";

const DOWN = 0;
const UP = Math.PI;
const LEFT = -Math.PI / 2;
const RIGHT = Math.PI / 2;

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
  armL: Limb;
  armR: Limb;
  skirt: THREE.Group | null;
  cup: THREE.Group | null;
}

/** Owns the coworker's model, facing, and name/dialogue/emote labels. */
export class Avatar3D {
  readonly root: THREE.Group;
  readonly body: THREE.Group;
  readonly name: string;
  readonly isLocal: boolean;

  private readonly look: AvatarLook;
  private readonly limbs: AvatarLimbs;
  private readonly nameEl: HTMLDivElement;
  private readonly bubbleEl: HTMLDivElement;
  private readonly bubbleObject: CSS2DObject;
  private readonly nameObject: CSS2DObject;
  private readonly shadowMaterial: THREE.MeshBasicMaterial;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly bodyMaterials = new Set<THREE.MeshStandardMaterial>();
  private readonly head = new THREE.Group();
  private readonly eyes: THREE.Group[] = [];
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  private walkPhase = Math.random() * Math.PI * 2;
  private readonly phaseOffset = Math.random() * Math.PI * 2;
  private targetAngle = DOWN;
  private currentAngle = DOWN;
  private moving = false;
  private seatAngle: number | null = null;
  private drinking = false;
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
    this.nameEl.textContent = this.name;
    this.nameObject = new CSS2DObject(this.nameEl);
    this.nameObject.position.set(0, 1.98, 0);
    this.root.add(this.nameObject);

    this.bubbleEl = document.createElement("div");
    this.bubbleEl.className = "scene-bubble";
    this.bubbleObject = new CSS2DObject(this.bubbleEl);
    this.bubbleObject.position.set(0, 2.15, 0);
    this.bubbleObject.visible = false;
    this.root.add(this.bubbleObject);

    this.body.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    shadow.castShadow = false;
    shadow.receiveShadow = false;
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

  setSeated(angle: number | null, drop = 0.26): void {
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

  setAway(away: boolean): void {
    if (this.away === away) return;
    this.away = away;
    this.nameEl.textContent = away ? `${this.name} · away` : this.name;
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

  tick(dt: number, time: number): void {
    this.currentAngle = dampAngle(this.currentAngle, this.seatAngle ?? this.targetAngle, 12, dt);
    this.body.rotation.y = this.currentAngle;
    const { legL, legR, armL, armR, skirt, cup } = this.limbs;
    const sitting = this.seatAngle !== null;
    const emoteTime = this.emote ? Math.max(0, (time - this.emote.startedAt) / 1000) : 0;
    const eating = Boolean(this.eatingUntil);
    this.spoon.visible = eating && Boolean(this.food && FOOD[this.food.food.id].kind === "lunch") && !this.drinking && !this.usingComputer;
    const expressionWeight = this.reducedMotion.matches || this.away || this.drinking || this.usingComputer || eating ? 0 :
      THREE.MathUtils.smoothstep(emoteTime, 0, 0.18) * (1 - THREE.MathUtils.smoothstep(emoteTime, 2.05, 2.5));
    const walking = this.moving && !sitting && !this.drinking;
    if (walking) this.walkPhase += dt * 8.6;
    const stride = walking ? Math.sin(this.walkPhase) : 0;
    this.seatAmount = THREE.MathUtils.damp(this.seatAmount, sitting ? 1 : 0, 15, dt);
    this.drinkAmount = THREE.MathUtils.damp(this.drinkAmount, this.drinking ? 1 : 0, 12, dt);
    this.computerAmount = THREE.MathUtils.damp(this.computerAmount, sitting && this.usingComputer ? 1 : 0, 14, dt);
    const expression = expressionWeight * (1 - this.drinkAmount) * (1 - this.computerAmount);
    const seat = this.seatAmount;
    const drink = Math.max(this.drinkAmount, this.emote?.id === "coffee" ? expression : 0);
    const computer = this.computerAmount;
    const kneeAngle = (1.31 - (0.26 - this.seatDrop) * 2.5) * seat;
    const legSwing = stride * (skirt ? 0.32 : 0.5);
    legL.pivot.rotation.x = THREE.MathUtils.damp(legL.pivot.rotation.x, legSwing - kneeAngle, 17, dt);
    legR.pivot.rotation.x = THREE.MathUtils.damp(legR.pivot.rotation.x, -legSwing - kneeAngle, 17, dt);
    legL.joint.rotation.x = legR.joint.rotation.x = kneeAngle;
    if (skirt) skirt.rotation.x = -kneeAngle;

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
    if (cup) {
      cup.visible = drink > 0.06;
      cup.rotation.x = -armR.pivot.rotation.x - armR.joint.rotation.x - drink * 0.37;
      cup.rotation.z = -armR.pivot.rotation.z - armR.joint.rotation.z;
    }

    this.body.position.y = Math.abs(stride) * 0.025 * (1 - seat) - seat * this.seatDrop;
    this.body.position.z = Math.cos(this.currentAngle) * computer * 0.1;
    this.body.position.x = Math.sin(this.currentAngle) * computer * 0.1;
    this.body.rotation.z = stride * 0.025;
    this.body.rotation.x = 0;
    const breathe = walking || this.reducedMotion.matches ? 1 : 1 + Math.sin(time * 0.0016 + this.phaseOffset) * 0.004;
    this.body.scale.set(1, breathe, 1);
    this.head.rotation.set(0, 0, this.reducedMotion.matches ? 0 : Math.sin(time * 0.0007 + this.phaseOffset) * 0.012);
    const blinkPhase = (time * 0.001 + this.phaseOffset) % 4.7;
    const blink = this.reducedMotion.matches ? 1 : 1 - 0.94 * Math.max(0, 1 - Math.abs(blinkPhase - 0.12) / 0.1);
    for (const eye of this.eyes) eye.scale.y = blink;
    if (this.emote && expression > 0 && this.emote.id !== "coffee") {
      this.applyExpression(this.emote.id, emoteTime, expression, sitting, walking);
    }
    if (this.food) {
      const holding = drink < 0.06 && computer < 0.06;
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
    this.nameObject.position.y = 1.98 - seat * this.seatDrop;
    this.bubbleObject.position.y = 2.15 - seat * this.seatDrop;
    if (this.emoteObject) this.emoteObject.position.y = 2.32 - seat * this.seatDrop;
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
        arm(armR, -0.2, 2.35 + Math.sin(time * 12) * 0.1, -0.4, 0.65 + Math.sin(time * 12) * 0.28);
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
    this.food?.dispose(); this.food = null;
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

    const widthScale =
      look.build === "broad" ? 1.1 : look.build === "slim" ? 0.93 : 1;

    const contrast = this.mat(
      new THREE.Color(look.jacket ?? look.shirt).multiplyScalar(0.7).getHex(),
      { roughness: 0.9 },
    );
    const brass = this.mat(0xd8b46a, { roughness: 0.34, metalness: 0.48 });
    this.addRounded(this.body, 0.345 * widthScale, 0.18, 0.242, 0.047, pants, 0, 0.87, 0);
    let skirt: THREE.Group | null = null;
    if (look.skirt) {
      // A rounded flare leaves room for both thighs through the full stride.
      // Keep the waist fitted, with more depth toward the open hem.
      const profile = [
        new THREE.Vector2(0.286, -0.371),
        new THREE.Vector2(0.293, -0.35),
        new THREE.Vector2(0.286, -0.285),
        new THREE.Vector2(0.263, -0.17),
        new THREE.Vector2(0.23, -0.055),
        new THREE.Vector2(0.202, 0.035),
        new THREE.Vector2(0.195, 0.0765),
      ];
      const skirtGeo = this.trackGeo(new THREE.LatheGeometry(profile, 32));
      const points = skirtGeo.getAttribute("position");
      for (let i = 0; i < points.count; i += 1) {
        const fullness = THREE.MathUtils.smoothstep(-points.getY(i), -0.04, 0.3);
        points.setX(i, points.getX(i) * widthScale);
        points.setZ(i, points.getZ(i) * (0.72 + fullness * 0.26));
      }
      skirtGeo.computeVertexNormals();
      const fabricMaterial = this.mat(look.pants, { roughness: 0.84, side: THREE.DoubleSide });
      const fabric = new THREE.Mesh(skirtGeo, fabricMaterial);
      skirt = new THREE.Group();
      skirt.position.y = 0.852;
      skirt.add(fabric);
      this.body.add(skirt);
      this.bodyMaterials.add(fabricMaterial);
    } else if (!look.crewneck) {
      this.addRounded(this.body, 0.352 * widthScale, 0.031, 0.251, 0.009, dark, 0, 0.908, 0);
      this.addBox(this.body, 0.043, 0.028, 0.009, brass, 0, 0.908, 0.13);
    }

    const legMat = look.skirt ? skin : pants;
    const legL = this.makeLeg(-0.11 * widthScale, legMat, shoe, dark);
    const legR = this.makeLeg(0.11 * widthScale, legMat, shoe, dark);
    this.body.add(legL.pivot, legR.pivot);

    // Shape the shoulders and waist of the jacket or shirt.
    const torsoW = 0.475 * widthScale;
    const torso = this.addRounded(this.body, torsoW, 0.555, 0.263, 0.079, jacket, 0, 1.16, 0);
    const vertices = torso.geometry.getAttribute("position");
    for (let i = 0; i < vertices.count; i += 1) {
      const height = vertices.getY(i) / 0.2775;
      vertices.setX(i, vertices.getX(i) * (0.94 + height * 0.12));
      vertices.setZ(i, vertices.getZ(i) * (1 + height * 0.07));
    }
    if (!look.crewneck) {
      this.addRounded(this.body, 0.009, 0.34, 0.012, 0.004, contrast, 0, 1.15, -0.129, 0.044);
    }
    this.addRounded(this.body, 0.31 * widthScale, 0.027, 0.022, 0.008, contrast, 0, 0.948, -0.112);

    if (look.crewneck) {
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

    const armL = this.makeArm(-0.235 * widthScale, jacket, contrast, skin, look.shortSleeves === true);
    const armR = this.makeArm(0.235 * widthScale, jacket, contrast, skin, look.shortSleeves === true);
    this.body.add(armL.pivot, armR.pivot);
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
    if (look.accessory === "beanie") {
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

  private buildHeadAccessory(look: AvatarLook): void {
    if (look.accessory === "headphones") {
      const shell = this.mat(0x263735, { roughness: 0.55 });
      const metal = this.mat(0xba956b, { roughness: 0.5, metalness: 0.35 });
      const band = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.206, 0.014, 7, 28, Math.PI)), shell);
      band.position.set(0, 1.655, -0.008);
      this.head.add(band);
      this.bodyMaterials.add(shell);
      for (const side of [-1, 1]) {
        this.addSphere(this.head, 0.066, shell, side * 0.197, 1.609, 0.009).scale.set(0.42, 1, 0.84);
        this.addCylinder(this.head, 0.041, 0.041, 0.018, metal, side * 0.223, 1.609, 0.009, 0, 0, Math.PI / 2);
      }
    } else if (look.accessory === "beanie") {
      const knit = this.mat(look.accessoryColor ?? look.shirt, { roughness: 0.95 });
      const rib = this.mat(knit.color.clone().multiplyScalar(0.82).getHex(), { roughness: 0.95 });
      const cap = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.204, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2)), knit);
      cap.position.set(0, 1.715, -0.023);
      cap.scale.y = 0.78;
      this.head.add(cap);
      this.bodyMaterials.add(knit);
      this.addCylinder(this.head, 0.207, 0.21, 0.064, rib, 0, 1.715, -0.023);
      this.addSphere(this.head, 0.041, knit, 0, 1.889, -0.023);
    }
  }

  // -----------------------------------------------------------------------
  private buildFace(
    skin: THREE.MeshStandardMaterial,
    hair: THREE.MeshStandardMaterial,
    dark: THREE.MeshStandardMaterial,
    white: THREE.MeshStandardMaterial,
    lip: THREE.MeshStandardMaterial,
  ): void {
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
      this.addRounded(this.head, 0.05, 0.011, 0.011, 0.004, hair, x, 1.671, 0.154, 0, side * 0.29, side * 0.12);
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
    if (this.look.mustache) {
      for (const side of [-1, 1]) {
        this.addSphere(this.head, 0.029, hair, side * 0.024, 1.559, 0.171).scale.set(1.07, 0.44, 0.32);
      }
    }
    if (this.look.smile) {
      this.buildSmile(lip, white);
    } else {
      this.addRounded(this.head, 0.058, 0.009, 0.011, 0.004, lip, 0, 1.539, 0.164, 0, 0, 0.07);
    }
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
      this.head.add(mesh);
      this.bodyMaterials.add(material);
    }
  }

  private buildHair(hair: THREE.MeshStandardMaterial): void {
    const style = this.look.hairStyle;
    const cap = this.addSphere(this.head, 0.184, hair, 0, 1.713, style === "quiff" ? -0.045 : -0.024);
    cap.scale.set(0.97, 0.57, 1.02);
    this.addSphere(this.head, 0.173, hair, 0, 1.638, -0.085).scale.set(1.01, 0.79, 0.72);

    if (style === "quiff") {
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

  private makeLeg(
    x: number,
    legMaterial: THREE.MeshStandardMaterial,
    shoeMaterial: THREE.MeshStandardMaterial,
    soleMaterial: THREE.MeshStandardMaterial,
  ): Limb {
    const leg = new THREE.Group();
    leg.position.set(x, 0.852, 0);
    const knee = new THREE.Group();
    knee.position.y = -0.35;
    leg.add(knee);
    const skirt = this.look.skirt === true;
    this.addRounded(leg, skirt ? 0.126 : 0.166, 0.395, 0.172, 0.055, legMaterial, 0, -0.182, 0);
    this.addRounded(knee, skirt ? 0.11 : 0.143, 0.398, 0.143, 0.045, legMaterial, 0, -0.183, 0.009, -0.024);
    this.addRounded(knee, 0.162, 0.086, 0.254, 0.028, shoeMaterial, 0, -0.431, 0.047);
    this.addRounded(knee, 0.164, 0.024, 0.259, 0.008, soleMaterial, 0, -0.483, 0.047);
    if (skirt) this.addRounded(knee, 0.125, 0.025, 0.173, 0.009, shoeMaterial, 0, -0.39, 0.018);
    return { pivot: leg, joint: knee };
  }

  private makeArm(
    x: number,
    sleeve: THREE.MeshStandardMaterial,
    cuff: THREE.MeshStandardMaterial,
    skin: THREE.MeshStandardMaterial,
    shortSleeves: boolean,
  ): Limb {
    const arm = new THREE.Group();
    arm.position.set(x, 1.371, 0);
    const elbow = new THREE.Group();
    elbow.position.y = -0.25;
    arm.add(elbow);
    const side = Math.sign(x);
    arm.rotation.z = side * 0.105;
    if (shortSleeves) {
      this.addRounded(arm, 0.154, 0.22, 0.169, 0.049, sleeve, side * 0.027, -0.107, 0);
      this.addRounded(elbow, 0.122, 0.33, 0.13, 0.048, skin, side * 0.045, -0.086, 0);
    } else {
      this.addRounded(arm, 0.155, 0.272, 0.162, 0.051, sleeve, side * 0.026, -0.12, 0);
      this.addRounded(elbow, 0.13, 0.263, 0.14, 0.038, sleeve, side * 0.039, -0.087, 0.015, -0.07);
      this.addRounded(elbow, 0.127, 0.038, 0.138, 0.012, cuff, side * 0.04, -0.205, 0.021);
    }
    this.addRounded(elbow, 0.105, 0.115, 0.102, 0.036, skin, side * 0.043, -0.261, 0.029);
    this.addSphere(elbow, 0.028, skin, side * 0.003, -0.252, 0.059).scale.set(0.86, 1.18, 0.82);
    return { pivot: arm, joint: elbow };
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

  private addRounded(
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    radius: number,
    material: THREE.MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): THREE.Mesh {
    const geo = this.trackGeo(new RoundedBoxGeometry(w, h, d, 2, radius));
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    parent.add(mesh);
    this.bodyMaterials.add(material);
    return mesh;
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

  private addSphere(
    parent: THREE.Object3D,
    radius: number,
    material: THREE.MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh {
    const geo = this.trackGeo(new THREE.SphereGeometry(radius, 14, 10));
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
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
