import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { Arm } from "./avatarBody";
import { buildRobotBody } from "./robotBody";
import type { EmoteId } from "@shared/constants";
import type { PropDef } from "@shared/world";

const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;

function finish(color: number, roughness = 0.5, metalness = 0.08) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function part(parent: THREE.Group, shape: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(shape, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function shell(profile: [number, number][], segments = 14) {
  return new THREE.LatheGeometry(profile.map(([radius, y]) => new THREE.Vector2(radius, y)), segments);
}

function display(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

type Expression = "smile" | "sleep" | "blink" | "heart" | "blackout" | "split" | "dropout";

// Paint only on a change of expression. The glass itself is a curved shell.
function drawVisor(texture: THREE.CanvasTexture, expression: Expression) {
  const ctx = texture.image.getContext("2d")!;
  const glass = ctx.createLinearGradient(0, 0, 110, 360);
  glass.addColorStop(0, "#232333");
  glass.addColorStop(0.5, "#080c18");
  glass.addColorStop(1, "#100e12");
  ctx.fillStyle = glass;
  ctx.fillRect(0, 0, 384, 384);
  ctx.fillStyle = "#deeaff2b";
  ctx.beginPath();
  ctx.ellipse(112, 43, 74, 15, -0.46, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 15;
  ctx.lineCap = "round";
  ctx.fillStyle = ctx.strokeStyle = ctx.shadowColor = expression === "blackout" || expression === "split" ? "#ffb35c" :
    expression === "heart" ? "#ff697c" : "#61f5ff";
  ctx.shadowBlur = 18;
  for (const x of [119, 265]) {
    ctx.beginPath();
    if (expression === "dropout") continue;
    if (expression === "split") {
      // One frozen eye and a second row of offset pixels on the robot's visor.
      ctx.fillRect(x - 38, x === 119 ? 173 : 196, 68, 12);
      ctx.fillRect(x - 10, x === 119 ? 196 : 153, 55, 7);
      ctx.fillStyle = "#62f8f2";
      ctx.fillRect(x - 56, 219, 86, 5);
    } else if (expression === "heart") {
      ctx.moveTo(x, 216);
      ctx.bezierCurveTo(x - 80, 162, x - 22, 131, x, 161);
      ctx.bezierCurveTo(x + 22, 131, x + 80, 162, x, 216);
      ctx.fill();
    } else {
      ctx.moveTo(x - 33, 196);
      ctx.quadraticCurveTo(x, expression === "sleep" ? 218 : expression === "blink" ? 196 : 139, x + 33, 196);
      ctx.stroke();
    }
  }
  ctx.shadowBlur = 0;
  texture.needsUpdate = true;
}

function buildHead(head: THREE.Group, white: THREE.Material, coral: THREE.Material, face: THREE.CanvasTexture) {
  const housing = new THREE.Group();
  housing.rotation.x = Math.PI / 2;
  housing.scale.z = 1.22;
  head.add(housing);
  part(housing, shell([[0, -0.193], [0.08, -0.18], [0.147, -0.138], [0.195, -0.071],
    [0.22, 0], [0.225, 0.064], [0.224, 0.091]], 24), white);
  part(housing, shell([[0.224, 0.091], [0.216, 0.118]], 24), coral);
  part(housing, shell([[0.216, 0.118], [0.205, 0.148],
    [0.196, 0.16], [0.181, 0.164], [0.176, 0.156]], 24), white);
  const lens = shell([[0.18, 0.155], [0.175, 0.166], [0.156, 0.18], [0.12, 0.193],
    [0.07, 0.203], [0, 0.208]], 24);
  // Project the display onto the front, avoiding the lathe's polar UV seam.
  const { position, uv } = lens.attributes;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, 0.5 + position.getX(i) / 0.36, 0.5 - position.getZ(i) / 0.36);
  }
  part(housing, lens, new THREE.MeshPhysicalMaterial({
    color: 0x040407, roughness: 0.32, specularIntensity: 0.05, emissive: 0xffffff, emissiveMap: face, toneMapped: false,
  })).receiveShadow = false;
}

function buildBadge(body: THREE.Group, white: THREE.Material) {
  const ribbon = finish(0x475fae, 0.8);
  for (const side of [-1, 1]) {
    const strap = new THREE.BufferGeometry();
    const points: number[] = [];
    for (const [x, y, z] of [[0.108, 1.429, -0.05], [0.108, 1.444, 0.068],
      [0.102, 1.425, 0.142], [0.077, 1.385, 0.159], [0.009, 1.256, 0.164]]) {
      points.push(side * x - 0.016, y, z, side * x + 0.016, y, z);
    }
    strap.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    strap.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5, 4, 6, 5, 5, 6, 7, 6, 8, 7, 7, 8, 9]);
    strap.computeVertexNormals();
    part(body, strap, ribbon);
  }
  part(body, new RoundedBoxGeometry(0.135, 0.151, 0.014, 2, 0.008), white, 0, 1.161, 0.171);
  part(body, new RoundedBoxGeometry(0.03, 0.052, 0.016, 1, 0.004), finish(0xb6a581, 0.38, 0.55), 0, 1.249, 0.181);
  const badge = display(256, 256);
  const ctx = badge.image.getContext("2d")!;
  ctx.fillStyle = "#25232a";
  ctx.font = "bold 59px Arial";
  ctx.textAlign = "center";
  ctx.fillText("DOT-01", 128, 119, 228);
  ctx.fillStyle = "#e94037";
  ctx.beginPath();
  ctx.arc(128, 188, 29, 0, Math.PI * 2);
  ctx.fill();
  part(body, new THREE.PlaneGeometry(0.13, 0.131),
    new THREE.MeshBasicMaterial({ map: badge, alphaTest: 0.4 }), 0, 1.161, 0.179).castShadow = false;
}

export class ReceptionRobot {
  readonly root = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly face = display(384, 384);
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly arms: Arm[];
  private expression: Expression = "smile";
  private awake = false;
  private waveUntil = 0;
  private danceUntil = 0;
  private heartUntil = 0;
  private wave = 0;
  private dance = 0;

  constructor(prop: PropDef) {
    this.root.name = "DOT-01";
    this.root.position.set(prop.x, 0, prop.z);
    const white = finish(0xe6d7c6, 0.33);
    const coral = finish(0xf04436, 0.42, 0.05);
    this.root.add(this.body);
    const { arms } = buildRobotBody(this.root, this.body, {
      shell: white,
      panel: finish(0xefe6da, 0.42, 0.03),
      joint: finish(0x2f2b33, 0.62, 0.22),
      accent: coral,
      sole: finish(0x1e1b20, 0.72, 0.18),
    });
    this.arms = arms;
    this.root.traverse(child => {
      if (child instanceof THREE.Mesh) child.castShadow = child.receiveShadow = true;
    });
    buildBadge(this.body, white);
    this.head.position.set(0, 1.704, 0.034);
    this.head.scale.setScalar(0.89);
    this.body.add(this.head);
    drawVisor(this.face, this.expression);
    buildHead(this.head, white, coral, this.face);
    this.poseArms(0);
  }

  react(emote: EmoteId, x: number, z: number, now: number) {
    if (z < this.root.position.z || Math.hypot(x - this.root.position.x, z - this.root.position.z) > 3.6) return;
    if (emote === "wave") this.waveUntil = now + 2350;
    if (emote === "dance") this.danceUntil = now + 2600;
    if (emote === "heart") this.heartUntil = now + 2400;
  }

  greet() {
    this.waveUntil = performance.now() + 3250;
  }

  update(dt: number, now: number, x: number, z: number, closeUp: boolean, outageMs: number | null) {
    const dx = x - this.root.position.x, dz = z - this.root.position.z;
    const near = dz > 0.4 && Math.hypot(dx, dz) < (this.awake ? 4.7 : 4.2);
    if (near && !this.awake) this.waveUntil = now + 2350;
    this.awake = near;
    const t = this.reducedMotion.matches ? 0 : now / 1000;
    const dance = smoothstep(this.danceUntil - now, 0, 330);
    this.dance = damp(this.dance, dance, 10, dt);
    this.wave = damp(this.wave, smoothstep(this.waveUntil - now, 0, 430), 9, dt);
    const smiling = near || closeUp || now < Math.max(this.waveUntil, this.danceUntil, this.heartUntil);
    const blackout = outageMs !== null;
    const cycle = blackout && !this.reducedMotion.matches ? outageMs % 4750 : Infinity;
    const stall = cycle < 330 || (cycle >= 660 && cycle < 1080) || (cycle >= 2840 && cycle < 3100);
    const expression = stall ? "split" : cycle < 540 ? "dropout" : blackout ? "blackout" :
      now < this.heartUntil ? "heart" : !smiling ? "sleep" :
      now % 4200 < 120 ? "blink" : "smile";
    if (this.expression !== expression) {
      drawVisor(this.face, expression);
      this.expression = expression;
    }
    const yaw = closeUp ? 0.22 : near ? clamp(Math.atan2(dx, dz) * 0.72, -0.8, 0.8) : 0;
    const tilt = 0.045 * Math.sin(t * 2.1) + (closeUp ? 0.14 : 0) + this.wave * 0.23;
    const jerk = stall ? (cycle < 330 ? 0.34 : -0.29) : 0;
    const nod = this.dance * Math.sin(t * 12) * 0.12 + (stall ? 0.17 : 0);
    this.head.rotation.set(
      damp(this.head.rotation.x, (closeUp ? -0.065 : smiling ? -0.22 : 0.34) + nod, 6, dt),
      damp(this.head.rotation.y, yaw + jerk, stall ? 23 : 7, dt), damp(this.head.rotation.z, tilt + jerk, stall ? 19 : 6, dt), "YXZ");
    this.head.position.x = -0.165 * Math.sin(this.head.rotation.z);
    this.body.position.y = 0.004 * Math.sin(t * 2.5) + this.dance * 0.033 * (1 + Math.cos(t * 12));
    this.body.rotation.z = this.dance * 0.065 * Math.sin(t * 6);
    this.poseArms(t);
  }

  private poseArms(t: number) {
    const swing = Math.sin(t * 10);
    for (const { pivot, joint, poseHand } of this.arms) {
      const side = Math.sign(pivot.position.x);
      // Keep the waving hand outside the tilted helmet, even at the inner extreme.
      const wave = side < 0 ? this.wave : 0;
      const beat = side * Math.sin(t * 7);
      const shoulder = lerp(0.105, 2.01 + swing * 0.07, wave);
      const elbow = lerp(0, 0.83 + swing * 0.30, wave);
      pivot.rotation.set(
        lerp(-0.2 * wave, -0.4 - beat * 0.4, this.dance), 0,
        side * lerp(shoulder, 2.25 - beat * 0.2, this.dance));
      joint.rotation.set(
        lerp(-0.4 * wave, -0.55, this.dance), 0,
        side * lerp(elbow, 0, this.dance));
      poseHand();
    }
  }

  frameCamera(camera: THREE.PerspectiveCamera) {
    const { x, z } = this.root.position;
    const portrait = camera.aspect < 1;
    const distance = Math.max(2.78, 1.69 / camera.aspect);
    const center = x + (portrait ? -0.085 : 0.06);
    camera.position.set(center, 2.15, z + distance);
    camera.lookAt(center, portrait ? 1.2 : 1.33, z);
  }
}
