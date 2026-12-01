import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { Direction, EmoteId } from "@shared/constants";
import { EMOTE_EMOJI } from "../emotes";
import type { AvatarLook } from "./avatarConfigs";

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
  isNpc?: boolean;
}

/**
 * A low-poly office coworker assembled from rounded primitives, with a
 * procedural walk cycle and floating name/chat/emote labels.
 */
export class Avatar3D {
  readonly root: THREE.Group;
  readonly body: THREE.Group;
  readonly name: string;
  readonly isLocal: boolean;
  readonly isNpc: boolean;

  private readonly look: AvatarLook;
  private readonly legL: THREE.Group;
  private readonly legR: THREE.Group;
  private readonly armL: THREE.Group;
  private readonly armR: THREE.Group;
  private readonly torso: THREE.Mesh;
  private readonly skirt?: THREE.Mesh;
  private readonly nameEl: HTMLDivElement;
  private readonly bubbleEl: HTMLDivElement;
  private readonly bubbleObject: CSS2DObject;
  private readonly nameObject: CSS2DObject;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly bodyMaterials: THREE.MeshStandardMaterial[] = [];

  private walkPhase = Math.random() * Math.PI * 2;
  private readonly phaseOffset = Math.random() * Math.PI * 2;
  private targetAngle = DOWN;
  private currentAngle = DOWN;
  private moving = false;
  private away = false;
  private bubbleTimer: number | undefined;
  private emoteTimer: number | undefined;

  constructor(options: AvatarOptions) {
    this.look = options.look;
    this.name = options.name;
    this.isLocal = options.isLocal === true;
    this.isNpc = options.isNpc === true;

    this.root = new THREE.Group();
    this.root.name = `avatar-${options.name}`;
    this.body = new THREE.Group();
    this.root.add(this.body);

    const shadow = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(1.05, 1.05)),
      new THREE.MeshBasicMaterial({
        map: getShadowTexture(),
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.012;
    shadow.renderOrder = 2;
    this.root.add(shadow);

    if (this.isLocal) {
      const ring = new THREE.Mesh(
        this.trackGeo(new THREE.TorusGeometry(0.4, 0.018, 6, 36)),
        new THREE.MeshStandardMaterial({
          color: 0xe5c274,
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

    const skin = this.mat(options.look.skin, { roughness: 0.78 });
    const hair = this.mat(options.look.hair, { roughness: 0.82 });
    const shirt = this.mat(options.look.shirt, { roughness: 0.82 });
    const jacket = options.look.jacket
      ? this.mat(options.look.jacket, { roughness: 0.78 })
      : shirt;
    const pants = this.mat(options.look.pants, { roughness: 0.84 });
    const accent = options.look.accent
      ? this.mat(options.look.accent, { roughness: 0.7 })
      : null;
    const shoe = this.mat(options.look.shoes, { roughness: 0.5 });
    const white = this.mat(0xf3ede0, { roughness: 0.7 });
    const dark = this.mat(0x1b1714, { roughness: 0.6 });
    const lip = this.mat(0x8a4a44, { roughness: 0.7 });

    const widthScale =
      options.look.build === "broad" ? 1.1 : options.look.build === "slim" ? 0.93 : 1;

    // Hips / belt / skirt.
    const hip = this.addRounded(this.body, 0.34 * widthScale, 0.18, 0.24, 0.05, pants, 0, 0.87, 0);
    this.addBox(
      this.body,
      0.36 * widthScale,
      0.045,
      0.255,
      options.look.skirt ? jacket : dark,
      0,
      0.925,
      0,
    );
    this.addBox(this.body, 0.055, 0.035, 0.01, this.mat(0xd8b46a, { roughness: 0.3, metalness: 0.6 }), 0, 0.925, 0.132);

    if (options.look.skirt) {
      const skirtGeo = this.trackGeo(new THREE.CylinderGeometry(0.23, 0.37, 0.5, 16, 1, true));
      this.skirt = new THREE.Mesh(skirtGeo, pants);
      this.skirt.position.y = 0.68;
      this.skirt.castShadow = true;
      this.skirt.receiveShadow = true;
      this.body.add(this.skirt);
      this.bodyMaterials.push(pants);
    }

    // Legs.
    const legMat = options.look.skirt ? skin : pants;
    this.legL = this.makeLeg(-0.115 * widthScale, legMat, shoe, options.look.skirt ? skin : null);
    this.legR = this.makeLeg(0.115 * widthScale, legMat, shoe, options.look.skirt ? skin : null);
    this.body.add(this.legL, this.legR);

    // Torso.
    const torsoW = 0.46 * widthScale;
    this.torso = this.addRounded(this.body, torsoW, 0.58, 0.27, 0.055, jacket, 0, 1.15, 0);
    if (options.look.jacket) {
      // Shirt opening and lapels.
      this.addBox(this.body, 0.15 * widthScale, 0.34, 0.02, shirt, 0, 1.17, 0.14);
      this.addBox(this.body, 0.06, 0.36, 0.015, jacket, -0.14 * widthScale, 1.19, 0.152, 0, 0, 0.12);
      this.addBox(this.body, 0.06, 0.36, 0.015, jacket, 0.14 * widthScale, 1.19, 0.152, 0, 0, -0.12);
    }
    // Collar.
    this.addBox(this.body, 0.21, 0.035, 0.02, white, 0, 1.43, 0.13);
    if (accent) {
      this.addBox(this.body, 0.052, 0.28, 0.015, accent, 0, 1.21, 0.155);
      this.addBox(this.body, 0.06, 0.055, 0.02, accent, 0, 1.365, 0.155);
    }

    // Arms.
    const armsMat =
      options.look.shortSleeves
        ? skin
        : options.look.jacket
          ? jacket
          : shirt;
    this.armL = this.makeArm(-0.27 * widthScale, armsMat, skin, options.look.shortSleeves === true);
    this.armR = this.makeArm(0.27 * widthScale, armsMat, skin, options.look.shortSleeves === true);
    this.body.add(this.armL, this.armR);
    if (options.look.mug) {
      const mug = this.addCylinder(this.armR, 0.055, 0.085, 0.115, this.mat(0xf1e8d6, { roughness: 0.4 }), 0, -0.63, 0.11);
      this.addCylinder(this.armR, 0.024, 0.024, 0.075, white, 0.07, -0.62, 0.11, 0, 0, Math.PI / 2);
      void mug;
    }

    // Neck and head.
    this.addCylinder(this.body, 0.07, 0.085, 0.1, skin, 0, 1.46, 0);
    const head = this.addSphere(this.body, 0.17, skin, 0, 1.6, 0);
    head.scale.set(0.98, 1.05, 0.98);

    this.buildFace(skin, hair, dark, white, lip);
    this.buildHair(hair);

    if (options.look.earrings) {
      this.addSphere(this.body, 0.022, this.mat(0xd8b46a, { roughness: 0.3, metalness: 0.6 }), -0.165, 1.57, 0);
      this.addSphere(this.body, 0.022, this.mat(0xd8b46a, { roughness: 0.3, metalness: 0.6 }), 0.165, 1.57, 0);
    }

    // Labels.
    this.nameEl = document.createElement("div");
    this.nameEl.className = `scene-name${this.isLocal ? " is-local" : ""}${this.isNpc ? " is-npc" : ""}`;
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

    this.root.traverse((child) => {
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
    const el = document.createElement("div");
    el.className = "scene-emote";
    const glyph = document.createElement("span");
    glyph.textContent = EMOTE_EMOJI[emote] ?? "✨";
    el.appendChild(glyph);
    const object = new CSS2DObject(el);
    object.position.set(0, 2.32, 0);
    this.root.add(object);
    window.setTimeout(() => {
      this.root.remove(object);
      el.remove();
    }, 2500);
  }

  tick(dt: number, time: number): void {
    this.currentAngle = dampAngle(this.currentAngle, this.targetAngle, 12, dt);
    this.body.rotation.y = this.currentAngle;

    if (this.moving) {
      this.walkPhase += dt * 8.6;
      const swing = Math.sin(this.walkPhase);
      this.legL.rotation.x = swing * 0.5;
      this.legR.rotation.x = -swing * 0.5;
      this.armL.rotation.x = -swing * 0.42;
      if (!this.look.mug) this.armR.rotation.x = swing * 0.42;
      else this.armR.rotation.x = -0.28 + swing * 0.04;
      this.body.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.025;
      this.body.scale.set(1, 1, 1);
    } else {
      const ease = Math.min(1, dt * 10);
      this.legL.rotation.x += (0 - this.legL.rotation.x) * ease;
      this.legR.rotation.x += (0 - this.legR.rotation.x) * ease;
      this.armL.rotation.x += (0 - this.armL.rotation.x) * ease;
      const targetArm = this.look.mug ? -0.28 : 0;
      this.armR.rotation.x += (targetArm - this.armR.rotation.x) * ease;
      this.body.position.y += (0 - this.body.position.y) * ease;
      const breathe = 1 + Math.sin(time * 0.0016 + this.phaseOffset) * 0.004;
      this.body.scale.set(1, breathe, 1);
    }
  }

  destroy(): void {
    window.clearTimeout(this.bubbleTimer);
    window.clearTimeout(this.emoteTimer);
    this.root.removeFromParent();
    this.root.remove(this.nameObject, this.bubbleObject);
    this.nameEl.remove();
    this.bubbleEl.remove();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
      material.dispose();
    }
  }

  // -----------------------------------------------------------------------
  private buildFace(
    skin: THREE.MeshStandardMaterial,
    _hair: THREE.MeshStandardMaterial,
    dark: THREE.MeshStandardMaterial,
    white: THREE.MeshStandardMaterial,
    lip: THREE.MeshStandardMaterial,
  ): void {
    for (const side of [-1, 1]) {
      // eye whites + pupils
      this.addSphere(this.body, 0.031, white, side * 0.058, 1.625, 0.147).scale.set(1, 0.9, 0.65);
      this.addSphere(this.body, 0.019, dark, side * 0.058, 1.625, 0.17);
      this.addBox(this.body, 0.058, 0.009, 0.012, dark, side * 0.058, 1.675, 0.153, 0, 0, side * 0.08);
      this.addSphere(this.body, 0.027, skin, side * 0.17, 1.59, -0.005);
    }
    // nose
    this.addSphere(this.body, 0.024, skin, 0, 1.585, 0.175).scale.set(0.8, 0.9, 1.1);
    // mouth
    if (this.look.mustache) {
      this.addBox(this.body, 0.105, 0.026, 0.026, dark, 0, 1.555, 0.165, 0.05);
      this.addBox(this.body, 0.052, 0.01, 0.015, lip, 0, 1.522, 0.163);
    } else {
      this.addBox(this.body, 0.062, 0.013, 0.015, this.look.skirt ? lip : dark, 0, 1.542, 0.164);
    }

    if (this.look.glasses) {
      const frame = this.mat(0x23211d, { roughness: 0.45, metalness: 0.25 });
      for (const side of [-1, 1]) {
        const torus = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.043, 0.006, 5, 14)), frame);
        torus.position.set(side * 0.058, 1.625, 0.177);
        torus.scale.set(2.0, 1.35, 1);
        this.body.add(torus);
        this.bodyMaterials.push(frame);
        this.addBox(this.body, 0.012, 0.012, 0.12, frame, side * 0.165, 1.63, 0.11);
      }
      this.addBox(this.body, 0.032, 0.008, 0.012, frame, 0, 1.633, 0.185);
    }
  }

  private buildHair(hair: THREE.MeshStandardMaterial): void {
    const style = this.look.hairStyle;
    // A top cap and a back mass leave the face open.
    const cap = this.addSphere(this.body, 0.185, hair, 0, 1.745, -0.012);
    cap.scale.set(1.02, 0.52, 1.04);
    this.addRounded(this.body, 0.3, 0.24, 0.19, 0.075, hair, 0, 1.61, -0.09);

    if (style === "short" || style === "side") {
      this.addRounded(this.body, 0.3, 0.17, 0.2, 0.06, hair, 0, 1.62, -0.075);
      if (style === "side") {
        this.addSphere(this.body, 0.13, hair, -0.06, 1.72, 0.01).scale.set(1.1, 0.55, 1.2);
      }
    } else if (style === "curlyShort") {
      const curls: Array<[number, number, number, number]> = [
        [-0.12, 1.72, 0.03, 0.075],
        [-0.06, 1.76, 0.06, 0.07],
        [0.02, 1.77, 0.05, 0.075],
        [0.1, 1.74, 0.02, 0.08],
        [0.14, 1.68, -0.02, 0.075],
        [-0.16, 1.66, -0.03, 0.08],
        [-0.04, 1.72, -0.13, 0.085],
        [0.08, 1.71, -0.12, 0.085],
      ];
      for (const [x, y, z, r] of curls) this.addSphere(this.body, r, hair, x, y, z);
    } else if (style === "curlyLong" || style === "ponytail") {
      this.addRounded(this.body, 0.3, 0.42, 0.17, 0.07, hair, 0, 1.45, -0.13);
      const curls: Array<[number, number, number, number]> = [
        [-0.13, 1.7, 0.01, 0.08],
        [0.02, 1.76, 0.04, 0.085],
        [0.14, 1.69, 0.0, 0.075],
        [-0.16, 1.58, -0.1, 0.08],
        [0.16, 1.52, -0.11, 0.085],
        [-0.1, 1.44, -0.16, 0.09],
        [0.1, 1.4, -0.17, 0.085],
      ];
      for (const [x, y, z, r] of curls) this.addSphere(this.body, r, hair, x, y, z);
      if (style === "ponytail") {
        this.addSphere(this.body, 0.085, hair, 0.02, 1.5, -0.26);
        this.addSphere(this.body, 0.075, hair, 0.04, 1.36, -0.25);
        this.addSphere(this.body, 0.06, hair, 0.06, 1.24, -0.22);
      }
    } else if (style === "wavy") {
      this.addRounded(this.body, 0.31, 0.23, 0.2, 0.07, hair, 0, 1.65, -0.06);
      this.addSphere(this.body, 0.1, hair, -0.13, 1.7, -0.02).scale.set(1, 0.8, 1.2);
      this.addSphere(this.body, 0.09, hair, 0.14, 1.68, -0.03).scale.set(1, 0.75, 1.2);
      this.addSphere(this.body, 0.09, hair, 0.1, 1.56, -0.15);
    }
  }

  private makeLeg(
    x: number,
    legMaterial: THREE.MeshStandardMaterial,
    shoeMaterial: THREE.MeshStandardMaterial,
    lowerSkin: THREE.MeshStandardMaterial | null,
  ): THREE.Group {
    const leg = new THREE.Group();
    leg.position.set(x, 0.84, 0);
    const thigh = this.addRounded(leg, 0.16, 0.34, 0.17, 0.055, legMaterial, 0, -0.17, 0);
    void thigh;
    if (lowerSkin) {
      this.addRounded(leg, 0.145, 0.28, 0.16, 0.05, lowerSkin, 0, -0.48, 0);
    } else {
      this.addRounded(leg, 0.15, 0.3, 0.165, 0.05, legMaterial, 0, -0.47, 0);
    }
    this.addRounded(leg, 0.17, 0.09, 0.29, 0.035, shoeMaterial, 0, -0.775, 0.055);
    return leg;
  }

  private makeArm(
    x: number,
    sleeve: THREE.MeshStandardMaterial,
    skin: THREE.MeshStandardMaterial,
    shortSleeves: boolean,
  ): THREE.Group {
    const arm = new THREE.Group();
    arm.position.set(x, 1.38, 0);
    if (shortSleeves) {
      this.addRounded(arm, 0.17, 0.18, 0.18, 0.055, sleeve, 0, -0.08, 0);
      this.addRounded(arm, 0.135, 0.36, 0.145, 0.05, skin, 0, -0.3, 0);
    } else {
      this.addRounded(arm, 0.15, 0.5, 0.16, 0.055, sleeve, 0, -0.26, 0);
      this.addSphere(arm, 0.075, skin, 0, -0.53, 0);
    }
    return arm;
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
    this.bodyMaterials.push(material);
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
    this.bodyMaterials.push(material);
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
    this.bodyMaterials.push(material);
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
    this.bodyMaterials.push(material);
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
