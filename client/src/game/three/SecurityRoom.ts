import * as THREE from "three";
import { DOT9_CRT } from "../computerView";
import type { Avatar3D } from "./Avatar3D";
import { rounded, screenFrame, type ScreenFrame } from "./buildOffice";
import { makeGuard } from "./SecurityEscort";
import type { OfficeMaterials } from "./officeAssets";

const furniture = [
  { x: -1.96, z: -1.68, w: 2.12, d: 1.24 },
  { x: -1.94, z: -0.58, w: 0.58, d: 0.58 },
  { x: 1.87, z: -1.54, w: 2.38, d: 1.65 },
  { x: 2.93, z: 1.73, w: 0.66, d: 0.7 },
];

function clear(x: number, z: number) {
  return Math.abs(x) < 3.04 && Math.abs(z) < 2.04 &&
    !furniture.some(b => Math.abs(x - b.x) < b.w / 2 + 0.26 && Math.abs(z - b.z) < b.d / 2 + 0.26);
}

/** A private diorama. Coordinates never become office moves or elevator destinations. */
export class SecurityRoom {
  readonly scene = new THREE.Scene();
  readonly screen: ScreenFrame;
  readonly overview = new THREE.Vector3(0, 1.4, 0);
  private readonly guard = makeGuard(true);
  private readonly cameraHead = new THREE.Group();
  private readonly clockHand = new THREE.Group();
  private readonly light = new THREE.PointLight(0xfff7de, 15, 7);
  private readonly materials: THREE.MeshBasicMaterial[] = [];
  private readonly reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private readonly terminal = new THREE.Group();
  private readonly geometry = new THREE.BoxGeometry();
  private x = 0;
  private z = 0.8;
  private seated = false;

  constructor(m: OfficeMaterials) {
    this.scene.background = new THREE.Color(0x000000);
    const scene = this.scene;
    const box = (x: number, y: number, z: number, w: number, h: number, d: number,
      material: THREE.Material, parent: THREE.Object3D = scene) => {
      const mesh = new THREE.Mesh(this.geometry, material);
      mesh.scale.set(w, h, d);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const sign = (x: number, y: number, z: number, w: number, h: number,
      lines: string[], bg: string, ink: string, parent: THREE.Object3D = scene) => {
      const canvas = document.createElement("canvas");
      canvas.width = 768;
      canvas.height = Math.round(768 * h / w);
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = ctx.fillStyle = ink;
      ctx.lineWidth = 5;
      ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const step = canvas.height / (lines.length + 0.6);
      ctx.font = 'bold ' + Math.min(step * 0.78, 94) + 'px monospace';
      lines.forEach((line, i) => ctx.fillText(line, 384, (i + 0.8) * step, 680));
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      const material = new THREE.MeshBasicMaterial({ map, toneMapped: false });
      this.materials.push(material);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    // A cutaway floor with the same wood, wall trim and fabric as the office.
    box(0, -0.16, 0, 7, 0.28, 5, m.darkMetal);
    for (let i = 0; i < 10; i++) {
      for (let j = 0; j < 7; j++)
        box(j - 3, -0.04, i * 0.5 - 2.25, 0.992, 0.08, 0.492, (j + i) % 2 ? m.wallWarm : m.wall);
    }
    for (const [y, h, mat] of [[1.53, 3.06, m.wallSage], [0.6, 1.2, m.fabricTeal],
      [1.23, 0.075, m.gold], [0.085, 0.17, m.frame], [3.06, 0.12, m.frame]] as const) {
      const trim = mat === m.wallSage ? 0 : 0.04;
      box(0, y, -2.43 + trim, 7, h, 0.16, mat);
      box(-3.42 + trim, y, 0, 0.16, h, 5, mat);
      box(3.42 - trim, y, -1.59, 0.16, h, 1.68, mat);
    }
    for (const x of [-3.4, 3.4]) box(x, 1.52, x < 0 ? 2.45 : -0.74, 0.21, 3.12, 0.14, m.frame);
    box(0, 1.23, -2.29, 1.41, 2.46, 0.15, m.darkMetal);
    for (const x of [-0.32, 0.32]) box(x, 1.08, -2.18, 0.625, 2.16, 0.08, m.metal);
    sign(0, 2.32, -2.196, 1.12, 0.21, ["LOCKED"], "#301f1b", "#ffa866");
    sign(1.98, 2.48, -2.326, 1.94, 0.43, ["SECURITY"], "#122d31", "#ffe1a1");
    sign(-2.55, 2.57, -2.32, 1.34, 0.76, ["LET’S REFLECT", "ON OUR CHOICES."], "#ffe6b6", "#a03e25");
    sign(-3.31, 2.1, 0.85, 1.48, 0.37, ["QUIET PLEASE"], "#122d31", "#f5e5bd").rotation.y = Math.PI / 2;
    const clock = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.76), m.clock);
    clock.position.set(-1.28, 2.61, -2.31);
    scene.add(clock, this.clockHand);
    this.clockHand.position.set(-1.28, 2.61, -2.29);
    box(0, 0.145, 0, 0.014, 0.29, 0.024, m.red, this.clockHand);
    box(0, 3.12, -2.08, 2.44, 0.10, 0.42, m.darkMetal);
    for (const x of [-1.1, 1.1]) box(x, 3.08, -2.28, 0.1, 0.13, 0.35, m.darkMetal);
    for (const z of [-1.89, -2.08]) box(0, 3.06, z, 2.34, 0.10, 0.14, m.utilityLight);
    this.light.position.set(0, 2.84, -0.6);
    scene.add(this.light, new THREE.HemisphereLight(0xfff8ed, 0xb3bed3, 1.5));
    const sun = new THREE.DirectionalLight(0xffefdb, 1.75);
    sun.position.set(3, 7, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(1024);
    sun.shadow.normalBias = 0.022;
    sun.shadow.bias = -0.0004;
    scene.add(sun);
    // The only working monitor is a beige CRT on the left desk.
    box(-1.96, 0.76, -1.68, 2.1, 0.11, 1.12, m.wood);
    for (const x of [-2.87, -1.05]) box(x, 0.35, -1.68, 0.11, 0.70, 1, m.darkMetal);
    this.terminal.position.set(-1.94, 0.81, -1.81);
    scene.add(this.terminal);
    box(0, 0.06, 0, 0.59, 0.12, 0.45, m.frame, this.terminal);
    rounded(this.terminal, 1.12, 0.92, 0.61, 0.046, m.white, 0, 0.57, 0);
    rounded(this.terminal, 0.99, 0.74, 0.042, 0.019, m.black, 0, 0.604, 0.31);
    this.screen = screenFrame(sign(0, 0.604, 0.335, DOT9_CRT.width, DOT9_CRT.height,
      ["DOT/OS", "TRAINING", "> START"], "#133536", "#8fffd9", this.terminal));
    this.screen.mesh.name = "conduct-screen";
    sign(-0.37, 0.17, 0.306, 0.23, 0.059, ["DOT-9"], "#313e3e", "#e1e4d2", this.terminal);
    for (let i = -6; i <= 6; i++) box(i * 0.02, 0.17, 0.306, 0.009, 0.048, 0.004, m.metal, this.terminal);
    box(0.38, 0.17, 0.31, 0.05, 0.018, 0.02, m.serverLed, this.terminal);
    rounded(this.terminal, 0.061, 0.055, 0.025, 0.007, m.metal, 0.46, 0.17, 0.31);
    box(0, 0.036, 0.538, 0.78, 0.058, 0.21, m.white, this.terminal);
    for (let i = -5; i <= 5; i++) box(i * 0.065, 0.07, 0.538, 0.055, 0.024, 0.14, m.metal, this.terminal);
    box(-1.94, 0.49, -0.58, 0.57, 0.09, 0.58, m.wood);
    box(-1.94, 0.83, -0.29, 0.57, 0.35, 0.07, m.wood);
    for (const x of [-2.18, -1.70]) for (const z of [-0.81, -0.35])
      box(x, z > -0.5 ? 0.42 : 0.23, z, 0.048, z > -0.5 ? 0.84 : 0.46, 0.048, m.darkMetal);
    // Desk clerk, forms, a mug and a decidedly full in-tray.
    box(1.87, 0.43, -1.14, 2.24, 0.86, 0.72, m.woodDark);
    box(1.87, 0.91, -1.14, 2.38, 0.10, 0.86, m.receptionTop);
    sign(1.87, 0.58, -0.77, 1.29, 0.29, ["ON DUTY"], "#23343b", "#ffdc8b");
    for (let i = 0; i < 9; i++) box(2.63, 0.975 + i * 0.027, -1.20, 0.42, 0.026, 0.51, i % 3 ? m.paper : m.cork).rotation.y = Math.sin(i) * 0.08;
    box(1.78, 0.968, -1.17, 0.36, 0.014, 0.41, m.paper).rotation.y = -0.2;
    box(1.23, 1.071, -1.05, 0.17, 0.22, 0.17, m.mug);
    box(1.13, 1.072, -1.05, 0.1, 0.12, 0.04, m.mug);
    this.guard.setPosition(1.86, -1.89);
    this.guard.setSeated(-0.12, 0.21);
    scene.add(this.guard.root);
    box(2.92, 0.45, 1.73, 0.68, 0.9, 0.7, m.metal);
    for (const y of [0.25, 0.68]) {
      box(2.92, y, 2.09, 0.60, 0.38, 0.04, m.darkMetal);
      box(2.92, y, 2.132, 0.24, 0.06, 0.05, m.metal);
    }
    box(3.01, 2.73, -0.98, 0.69, 0.08, 0.1, m.darkMetal);
    this.cameraHead.position.set(2.75, 2.67, -0.98);
    scene.add(this.cameraHead);
    box(0, 0, 0, 0.28, 0.26, 0.54, m.white, this.cameraHead);
    box(0, 0, 0.28, 0.22, 0.19, 0.06, m.black, this.cameraHead);
    box(0, 0, 0.32, 0.09, 0.09, 0.04, m.brandRed, this.cameraHead);
  }

  overviewPosition(camera: THREE.PerspectiveCamera) {
    const height = Math.max(8.95, 8.85 / camera.aspect);
    const distance = height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    return new THREE.Vector3(3, 7.1, 12).setLength(distance).add(this.overview);
  }

  hitsTerminal(point: THREE.Vector2, camera: THREE.Camera) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(point, camera);
    return ray.intersectObject(this.terminal, true).length > 0;
  }

  update(player: Avatar3D, dx: number, dz: number, seated: boolean, dt: number, time: number, now: number) {
    if (player.root.parent !== this.scene) {
      this.scene.add(player.root);
      player.setTargetAngle(-0.3);
    }
    if (seated !== this.seated) {
      this.seated = seated;
      player.setSeated(seated ? Math.PI : null);
      this.x = -1.94;
      this.z = seated ? -0.58 : 0.19;
    }
    const length = Math.hypot(dx, dz);
    const moving = !seated && length > 0.18;
    if (moving) {
      const step = dt * 3 / length;
      const nextX = this.x + (dx * 0.97 + dz * 0.24) * step;
      const nextZ = this.z + (dz * 0.97 - dx * 0.24) * step;
      if (clear(nextX, this.z)) this.x = nextX;
      if (clear(this.x, nextZ)) this.z = nextZ;
      player.setTargetAngle(Math.atan2(dx, dz) + 0.245);
    }
    player.setPosition(this.x, this.z);
    player.setMoving(moving);
    player.tick(dt, time);
    this.guard.tick(dt, time);
    this.guard.body.rotation.x = 0.065 + (this.reduced ? 0 : Math.sin(time / 1300) * 0.045);
    this.cameraHead.lookAt(this.x, 1.25, this.z);
    this.clockHand.rotation.z = -Math.floor(now / 1000) * Math.PI / 30;
    this.light.intensity = !this.reduced && time % 9300 < 95 ? 10 : 15;
  }

  dispose() {
    this.guard.destroy();
    this.scene.traverse(obj => {
      if (obj instanceof THREE.Mesh && obj.geometry !== this.geometry) obj.geometry.dispose();
      if (obj instanceof THREE.DirectionalLight) obj.dispose();
    });
    this.geometry.dispose();
    for (const material of this.materials) { material.map?.dispose(); material.dispose(); }
  }
}
