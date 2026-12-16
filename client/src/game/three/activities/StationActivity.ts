import * as THREE from "three";
import { ACTIVITY_MOUNTS, type ActivityMount, type StationGameId } from "@shared/soloGames";
import type { HoldPhase } from "../../bus";
import type { SwagRound } from "@shared/swagSprint";

export interface StationRound {
  progress: string;
  score: string;
  feedback?: string;
  hint: string;
  action?: string;
  holding?: boolean;
  busy?: boolean;
  finished?: boolean;
  driving?: boolean;
  lives?: number;
  countdown?: string;
  raceTimeLeft?: number;
  bumps?: number;
  swag?: SwagRound;
  repair?: { rack: string; stage: number; connected: number[]; source: number; mistakes: number };
}

type Gesture = "down" | "move" | "up" | "cancel";
type Selectable = { object: THREE.Object3D; select: () => void };

export interface ActivityControls {
  dispose?: () => void;
  update?: (dt: number) => void;
  primary?: () => void;
  pointer?: (phase: Gesture, ray: THREE.Ray) => void;
  key?: (key: string, down: boolean) => boolean;
  joystick?: (x: number, y: number, active: boolean) => void;
  hold?: (phase: HoldPhase) => void;
  replay?: () => void;
  /** Lets a game own the first-person camera (the RC car follows the floor). */
  frameCamera?: (camera: THREE.PerspectiveCamera) => void;
}

export type BuildActivity = (station: StationActivity) => ActivityControls;
export const clamp = THREE.MathUtils.clamp;

export class StationActivity {
  readonly mount: ActivityMount;
  readonly group = new THREE.Group();
  private readonly selections: Selectable[] = [];
  private readonly materials = new Set<THREE.Material>();
  private readonly textures = new Set<THREE.Texture>();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly viewPoint = new THREE.Vector3();
  private readonly destination = new THREE.Vector3();
  private controls: ActivityControls = {};
  private round: StationRound = { score: "", progress: "", hint: "" };
  private yaw = 0;
  private pitch = 0;

  constructor(
    scene: THREE.Object3D,
    id: StationGameId,
    private readonly build: BuildActivity,
    private readonly onRound: (round: StationRound) => void,
  ) {
    this.mount = ACTIVITY_MOUNTS[id];
    this.group.name = id;
    this.group.position.set(this.mount.x, this.mount.height, this.mount.z);
    this.group.rotation.y = this.mount.yaw ?? 0;
    scene.add(this.group);
    this.controls = this.build(this);
  }

  publish(patch: Partial<StationRound>): void {
    const keys = Object.keys(patch) as Array<keyof StationRound>;
    if (keys.every((key) => this.round[key] === patch[key])) return;
    this.round = { ...this.round, ...patch };
    this.onRound(this.round);
  }

  finish(score: string, feedback?: string): void {
    this.publish({ score, feedback, finished: true, busy: false, action: "Play again", driving: false });
  }

  primary(camera: THREE.PerspectiveCamera): void {
    if (this.round.finished) {
      if (!this.round.action) return;
      if (this.controls.replay) { this.controls.replay(); return; }
      this.clear();
      this.round = { score: "", progress: "", hint: "" };
      this.yaw = 0;
      this.pitch = 0;
      this.controls = this.build(this);
    } else if (!this.round.busy) {
      if (this.controls.primary) this.controls.primary();
      else this.tap(camera, 0, 0);
    }
  }

  get canHold(): boolean {
    return Boolean(this.controls.hold) && !this.round.finished && !this.round.busy;
  }

  hold(phase: HoldPhase): void {
    if (this.canHold) this.controls.hold?.(phase);
  }

  joystick(x: number, y: number, active: boolean): void {
    if (!this.round.finished) this.controls.joystick?.(x, y, active);
  }

  key(key: string, down: boolean): boolean {
    if (!this.round.finished && this.controls.key?.(key, down)) return true;
    const dx = key === "arrowright" ? 0.028 : key === "arrowleft" ? -0.028 : 0;
    const dy = key === "arrowdown" ? 0.025 : key === "arrowup" ? -0.025 : 0;
    if (!dx && !dy) return false;
    if (down) this.aim(dx, dy);
    return true;
  }

  aim(dx: number, dy: number): void {
    this.yaw = clamp(this.yaw + dx, -0.60, 0.60);
    this.pitch = clamp(this.pitch + dy, -0.37, 0.43);
  }

  update(dt: number): void {
    this.controls.update?.(dt);
  }

  frameCamera(camera: THREE.PerspectiveCamera): void {
    if (this.controls.frameCamera) {
      this.controls.frameCamera(camera);
      return;
    }
    const eye = this.mount.eye ?? [0, 0.68, 1.03];
    const focus = this.mount.focus ?? [0, 0.12, 0];
    this.viewPoint.set(...eye);
    this.destination.set(focus[0] + Math.sin(this.yaw) * 1.5,
      focus[1] - Math.sin(this.pitch) * 1.4, focus[2]);
    camera.position.copy(this.group.localToWorld(this.viewPoint));
    camera.lookAt(this.group.localToWorld(this.destination));
    camera.updateMatrixWorld();
    const zoom = Math.min(1, camera.aspect / (this.mount.framingAspect ?? 1.12));
    if (camera.zoom !== zoom) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }
  }

  get capturesPointer(): boolean {
    return Boolean(this.controls.pointer) && !this.round.finished;
  }

  pointer(phase: Gesture, camera: THREE.PerspectiveCamera, x: number, y: number): void {
    if (!this.capturesPointer) return;
    this.raycaster.setFromCamera(this.pointerNdc.set(x, y), camera);
    const inverse = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    this.controls.pointer?.(phase, this.raycaster.ray.clone().applyMatrix4(inverse));
  }

  tap(camera: THREE.PerspectiveCamera, x: number, y: number): void {
    if (this.round.finished) return;
    this.raycaster.setFromCamera(this.pointerNdc.set(x, y), camera);
    const targets = this.selections.filter(({ object }) => {
      for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) return false;
      return true;
    });
    const hit = this.raycaster.intersectObjects(targets.map(({ object }) => object), true)[0];
    if (!hit) return;
    for (let node: THREE.Object3D | null = hit.object; node; node = node.parent) {
      const target = targets.find(({ object }) => object === node);
      if (target) { target.select(); return; }
    }
  }

  choose(object: THREE.Object3D, select: () => void): void {
    this.selections.push({ object, select });
  }

  /** Tracks a material built elsewhere so `clear` disposes it with the rest. */
  own(material: THREE.Material): void {
    this.materials.add(material);
  }

  color(color: THREE.ColorRepresentation, options: THREE.MeshStandardMaterialParameters = {}) {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.68, ...options });
    this.materials.add(material);
    return material;
  }

  mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number,
    parent: THREE.Object3D = this.group) {
    const object = new THREE.Mesh(geometry, material);
    object.position.set(x, y, z);
    object.castShadow = true;
    object.receiveShadow = true;
    parent.add(object);
    return object;
  }

  box(w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number,
    parent?: THREE.Object3D) {
    return this.mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z, parent);
  }

  cylinder(radius: number, bottom: number, height: number, material: THREE.Material, x: number, y: number, z: number,
    parent?: THREE.Object3D, sides = 24) {
    return this.mesh(new THREE.CylinderGeometry(radius, bottom, height, sides), material, x, y, z, parent);
  }

  torus(radius: number, thickness: number, material: THREE.Material, x: number, y: number, z: number,
    parent?: THREE.Object3D) {
    return this.mesh(new THREE.TorusGeometry(radius, thickness, 8, 32), material, x, y, z, parent);
  }

  label(lines: readonly string[], width: number, height: number, x: number, y: number, z: number,
    options: { parent?: THREE.Object3D; background?: string; color?: string; flat?: boolean } = {}) {
    const texture = this.texture(512, 192, (ctx) => {
      ctx.fillStyle = options.background ?? "#182b2a";
      ctx.fillRect(0, 0, 512, 192);
      ctx.fillStyle = options.color ?? "#fff2d0";
      const size = lines.length > 1 ? 51 : lines[0].length < 3 ? 131 : 79;
      ctx.font = `750 ${size}px Inter, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      lines.forEach((line, index) => ctx.fillText(line, 256, 96 + (index - (lines.length - 1) / 2) * 63, 484));
    });
    const label = this.mesh(new THREE.PlaneGeometry(width, height),
      this.color(0xffffff, { map: texture, emissive: "#222020" }), x, y, z, options.parent);
    label.castShadow = false;
    if (options.flat) label.rotation.x = -Math.PI / 2;
    return label;
  }

  texture(width: number, height: number, paint: (context: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (context) paint(context);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    this.textures.add(texture);
    return texture;
  }

  clear(): void {
    this.controls.dispose?.();
    const geometries = new Set<THREE.BufferGeometry>();
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) geometries.add(object.geometry);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    for (const texture of this.textures) texture.dispose();
    this.group.clear();
    this.materials.clear();
    this.textures.clear();
    this.selections.length = 0;
  }

  dispose(): void {
    this.clear();
    this.group.removeFromParent();
  }
}

export function horizontalPoint(ray: THREE.Ray, height: number): THREE.Vector3 | null {
  return ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -height), new THREE.Vector3());
}

export function frontPoint(ray: THREE.Ray, depth: number): THREE.Vector3 | null {
  return ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -depth), new THREE.Vector3());
}

export function shuffle<T>(items: readonly T[]): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
