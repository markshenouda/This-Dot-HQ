import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { GroupPhoto, PhotoBoothSubject, PhotoPose } from "@shared/photoBooth";
import { Avatar3D } from "./Avatar3D";
import { lookForPlayer } from "./avatarConfigs";

export const BOOTH_IMAGE = { width: 720, height: 396 };
const FRONT_ROW_SIZE = 3;
interface PortraitAvatar {
  avatar: Avatar3D;
  look: string;
  pose: PhotoPose;
  motion?: { start: number; move: (amount: number) => void };
}

const DATE_FORMAT = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});

export function photoDate(timestamp: number): string {
  return DATE_FORMAT.format(timestamp);
}

function buildInterior(): THREE.Group {
  const booth = new THREE.Group();
  const enamel = new THREE.MeshStandardMaterial({ color: 0x1e3933, roughness: 0.62 });
  const velvet = new THREE.MeshStandardMaterial({ color: 0x803d48, roughness: 1 });
  const seat = new THREE.MeshStandardMaterial({ color: 0x763440, roughness: 0.94 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb18c50, roughness: 0.38, metalness: 0.46 });
  const floor = new THREE.MeshStandardMaterial({ color: 0x35473a, roughness: 0.96 });
  const box = (w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    booth.add(mesh);
  };

  const folds = new THREE.PlaneGeometry(3.48, 2.72, 160, 18);
  const points = folds.getAttribute("position");
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i);
    const y = points.getY(i);
    const pleat = x * 37 + 0.58 * Math.sin(y * 2 + x * 3);
    points.setZ(i, 0.042 * Math.cos(pleat) + 0.014 * Math.cos(pleat * 2));
  }
  folds.computeVertexNormals();
  const curtain = new THREE.Mesh(folds, velvet);
  curtain.position.set(0, 1.40, -0.94);
  booth.add(curtain);

  box(3.69, 0.09, 2.70, floor, 0, -0.05, 0.24);
  box(3.64, 0.19, 0.47, enamel, 0, 2.70, -0.74);
  box(3.52, 0.035, 0.04, brass, 0, 2.58, -0.49);
  for (const side of [-1, 1]) {
    box(0.18, 2.68, 1.94, enamel, side * 1.78, 1.34, -0.05);
    box(0.028, 2.63, 0.036, brass, side * 1.68, 1.32, 0.91);
    box(0.051, 0.082, 1.92, brass, side * 1.68, 0.045, -0.04);
  }

  box(2.18, 0.32, 0.44, enamel, 0, 0.16, -0.60);
  box(2.22, 0.026, 0.024, brass, 0, 0.30, -0.367);
  const cushion = new THREE.Mesh(new RoundedBoxGeometry(2.30, 0.115, 0.49, 3, 0.047), seat);
  cushion.position.set(0, 0.38, -0.60);
  booth.add(cushion);
  return booth;
}

export class PhotoBoothCamera {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 12);
  private readonly interior = buildInterior();
  private readonly avatars = new Map<string, PortraitAvatar>();
  private signature: string | null = null;
  private frame = 0;

  constructor() {
    this.renderer.setSize(BOOTH_IMAGE.width, BOOTH_IMAGE.height, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.scene.background = new THREE.Color("#151e19");
    this.scene.add(this.interior);
    this.scene.add(new THREE.HemisphereLight("#ffe7d2", "#7d5966", 2.25));
    const key = new THREE.DirectionalLight("#fff0d9", 3.0);
    key.position.set(-3, 4, 4);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight("#efbfb9", 1.4);
    fill.position.set(3, 2, 3);
    this.scene.add(fill);
  }

  preview(canvas: HTMLCanvasElement, subjects: PhotoBoothSubject[]): void {
    const signature = JSON.stringify(subjects);
    if (signature === this.signature) return;
    const animate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const entering = this.signature === null && animate;
    this.signature = signature;
    cancelAnimationFrame(this.frame);
    this.poseGroup(subjects, animate);

    const startedAt = performance.now();
    const glide = (now: number) => {
      const time = entering ? Math.min(1, (now - startedAt) / 480) : 1;
      let moving = false;
      for (const entry of this.avatars.values()) {
        if (!entry.motion) continue;
        const amount = THREE.MathUtils.smoothstep(now - entry.motion.start, 0, 320);
        entry.motion.move(amount);
        if (amount === 1) entry.motion = undefined;
        else moving = true;
      }
      this.draw(canvas, subjects.length, 1 - (1 - time) ** 3);
      if (time < 1 || moving) this.frame = requestAnimationFrame(glide);
    };
    glide(startedAt);
  }

  capture(photo: GroupPhoto): string {
    const { width, height } = BOOTH_IMAGE;
    const portrait = document.createElement("canvas");
    portrait.width = width;
    portrait.height = height;
    // Every copy uses the final pose, even if a gesture just started locally.
    this.poseGroup(photo.subjects, false);
    this.draw(portrait, photo.subjects.length);

    const print = document.createElement("canvas");
    const border = 22;
    print.width = width + border * 2;
    print.height = height + 122;
    const ctx = print.getContext("2d");
    if (!ctx) throw new Error("Photo export is unavailable.");
    ctx.fillStyle = "#fbefda";
    ctx.fillRect(0, 0, print.width, print.height);
    ctx.drawImage(portrait, border, border);
    ctx.strokeStyle = "#ac796d";
    ctx.strokeRect(border - 0.5, border - 0.5, width + 1, height + 1);

    const names = photo.subjects.map(({ name }) => name);
    const frontRow = names.slice(0, FRONT_ROW_SIZE);
    const backRow = names.slice(FRONT_ROW_SIZE);
    const rows = backRow.length ? [backRow, frontRow] : [frontRow];
    ctx.fillStyle = "#492d32";
    ctx.textAlign = "center";
    ctx.font = "bold 24px Georgia, serif";
    rows.forEach((row, index) => {
      const y = height + (rows.length === 1 ? 64 : 53 + index * 24);
      ctx.fillText(row.join("   ·   "), print.width / 2, y, width - 24);
    });
    ctx.font = "14px monospace";
    ctx.fillText(`THIS DOT HQ  /  ${photoDate(photo.capturedAt).toUpperCase()}`, print.width / 2, height + 102);
    return print.toDataURL("image/png");
  }

  private draw(canvas: HTMLCanvasElement, count: number, arrived = 1): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Photo preview is unavailable.");
    const empty = count === 0;
    const group = count > FRONT_ROW_SIZE;
    const center = empty ? 1.40 : group ? 1.72 : 1.49;
    const halfHeight = empty ? 1.42 : group ? 0.79 : count === FRONT_ROW_SIZE ? 0.68 : 0.56;
    const halfWidth = halfHeight * BOOTH_IMAGE.width / BOOTH_IMAGE.height;
    this.camera.left = -halfWidth;
    this.camera.right = halfWidth;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
    this.camera.zoom = 0.81 + 0.19 * arrived;
    this.camera.position.set(0.65 * (1 - arrived), center + (empty ? 0.55 : 0) + 0.26 * (1 - arrived), 6);
    this.camera.lookAt(0, center, 0);
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    ctx.drawImage(this.renderer.domElement, 0, 0);
  }

  private poseGroup(subjects: PhotoBoothSubject[], animate: boolean): void {
    const ids = new Set(subjects.map(({ id }) => id));
    for (const [id, { avatar }] of this.avatars) {
      if (ids.has(id)) continue;
      avatar.destroy();
      this.avatars.delete(id);
    }

    const frontCount = Math.min(FRONT_ROW_SIZE, subjects.length);
    const rearCount = subjects.length - frontCount;

    subjects.forEach((subject, index) => {
      const look = JSON.stringify([subject.preset, subject.appearance]);
      let entry = this.avatars.get(subject.id);
      if (!entry || entry.look !== look) {
        entry?.avatar.destroy();
        const avatar = new Avatar3D({ look: lookForPlayer(subject.preset, subject.appearance), name: subject.name });
        this.scene.add(avatar.root);
        entry = { avatar, look, pose: "relaxed" };
        this.avatars.set(subject.id, entry);
      }
      const rear = index >= frontCount;
      const place = rear ? index - frontCount : index;
      const rowCount = rear ? rearCount : frontCount;
      const stagger = rearCount === 3 ? (rear ? 0.11 : -0.11) : 0;
      const x = (place - (rowCount - 1) / 2) * 0.80 + stagger;
      entry.avatar.root.position.set(x, rear ? 0.47 : 0, rear ? -0.35 : 0.40);
      entry.avatar.poseForPhoto(subject.reaction);
      if (entry.pose !== subject.pose) {
        entry.pose = subject.pose;
        entry.motion = { start: performance.now(), move: entry.avatar.preparePhotoPose(subject.pose) };
      }
      if (!animate && entry.motion) {
        entry.motion.move(1);
        entry.motion = undefined;
      }
    });
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    for (const { avatar } of this.avatars.values()) avatar.destroy();
    this.avatars.clear();
    const materials = new Set<THREE.Material>();
    this.interior.traverse((item) => {
      if (!(item instanceof THREE.Mesh)) return;
      item.geometry.dispose();
      materials.add(item.material as THREE.Material);
    });
    for (const material of materials) material.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
