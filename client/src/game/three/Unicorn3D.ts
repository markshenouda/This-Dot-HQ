import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";

interface UnicornLeg {
  hip: THREE.Group;
  knee: THREE.Group;
  side: number;
  front: boolean;
}

/** A small office unicorn, with a springy trot and a saddle matching the camel. */
export class Unicorn3D {
  readonly root = new THREE.Group();
  private readonly heading = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly neck = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly mane = new THREE.Group();
  private readonly tail = new THREE.Group();
  private readonly ears: THREE.Group[] = [];
  private readonly eyes: THREE.Mesh[] = [];
  private readonly legs: UnicornLeg[] = [];
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly materials = new Set<THREE.Material>();
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private stride = 0;
  private pace = 0;

  get riderBob(): number { return this.body.position.y; }
  get riderRoll(): number { return this.body.rotation.z; }

  constructor() {
    this.root.name = "office-unicorn";
    this.root.add(this.heading);
    this.heading.add(this.body);

    const pearl = this.material(0xf4eee8);
    const cream = this.material(0xfffaf0);
    const rose = this.material(0xe5bacd);
    const lavender = this.material(0xa78ace);
    const lilac = this.material(0xcdb4e6);
    const turquoise = this.material(0x87d0ce);
    const pink = this.material(0xe7a7c2);
    const violet = this.material(0x695385);
    const hoof = this.material(0x62576e);
    const gold = this.material(0xe9c77f, { metalness: 0.32, roughness: 0.42 });
    const hornGold = this.material(0xffe5a3, { emissive: 0xb98d32, emissiveIntensity: 0.18, metalness: 0.25, roughness: 0.4 });
    const ink = this.material(0x343047);

    this.ellipsoid(this.body, pearl, [0, 1.17, -0.06], [0.38, 0.30, 0.65]);
    this.ellipsoid(this.body, cream, [0, 1.12, 0.35], [0.31, 0.33, 0.28]);
    this.ellipsoid(this.body, pearl, [0, 1.19, -0.48], [0.33, 0.30, 0.31]);
    this.ellipsoid(this.body, cream, [0, 1.0, 0.02], [0.29, 0.18, 0.48]);

    for (const front of [false, true]) {
      for (const side of [-1, 1]) {
        const hip = new THREE.Group();
        hip.position.set(side * 0.255, 1.04, front ? 0.39 : -0.48);
        this.body.add(hip);
        this.ellipsoid(hip, pearl, [0, -0.15, 0], [0.115, 0.25, 0.13]);
        this.segment(hip, pearl, [0, -0.12, 0], [0, -0.46, 0], 0.064);
        const knee = new THREE.Group();
        knee.position.y = -0.46;
        hip.add(knee);
        this.ellipsoid(knee, cream, [0, 0, 0], [0.073, 0.075, 0.077]);
        this.segment(knee, pearl, [0, -0.02, 0], [0, -0.43, 0.025], 0.046);
        this.ellipsoid(knee, lilac, [0, -0.39, 0.024], [0.064, 0.065, 0.068]);
        const foot = this.mesh(knee, new THREE.CylinderGeometry(0.071, 0.094, 0.12, 7), hoof);
        foot.position.set(0, -0.505, 0.055);
        foot.scale.z = 1.25;
        this.legs.push({ hip, knee, side, front });
      }
    }

    this.neck.position.set(0, 1.19, 0.40);
    this.body.add(this.neck);
    const neck = this.ellipsoid(this.neck, pearl, [0, 0.29, 0.09], [0.21, 0.44, 0.25]);
    neck.rotation.x = 0.27;
    const throat = this.ellipsoid(this.neck, cream, [0, 0.25, 0.25], [0.16, 0.31, 0.13]);
    throat.rotation.x = 0.25;
    this.head.position.set(0, 0.66, 0.28);
    this.neck.add(this.head);
    this.ellipsoid(this.head, pearl, [0, 0.025, 0.07], [0.18, 0.22, 0.235]);
    const face = this.ellipsoid(this.head, cream, [0, -0.105, 0.25], [0.145, 0.205, 0.27]);
    face.rotation.x = 0.3;
    this.ellipsoid(this.head, rose, [0, -0.22, 0.4], [0.155, 0.10, 0.135]);
    for (const side of [-1, 1]) {
      this.ellipsoid(this.head, violet, [side * 0.085, -0.195, 0.51], [0.025, 0.017, 0.012]);
      const eye = this.ellipsoid(this.head, cream, [side * 0.158, 0.065, 0.15], [0.060, 0.072, 0.064]);
      const pupil = this.ellipsoid(this.head, ink, [side * 0.184, 0.065, 0.191], [0.030, 0.044, 0.024]);
      this.ellipsoid(this.head, cream, [side * 0.19, 0.084, 0.212], [0.009, 0.011, 0.007]);
      this.eyes.push(eye, pupil);
      const brow = this.ellipsoid(this.head, lilac, [side * 0.167, 0.134, 0.144], [0.059, 0.018, 0.037]);
      brow.rotation.z = side * -0.13;
      const ear = new THREE.Group();
      ear.position.set(side * 0.12, 0.18, -0.04);
      ear.rotation.z = side * -0.22;
      this.head.add(ear);
      this.ellipsoid(ear, pearl, [0, 0.105, 0], [0.066, 0.16, 0.065]);
      this.ellipsoid(ear, rose, [0, 0.11, 0.05], [0.032, 0.10, 0.018]);
      this.ears.push(ear);
    }

    // A tapered spiral makes the horn legible even in the wide office camera.
    const horn = new THREE.Group();
    horn.position.set(0, 0.19, 0.165);
    horn.rotation.x = 0.22;
    this.head.add(horn);
    const cone = this.mesh(horn, new THREE.ConeGeometry(0.072, 0.42, 9), hornGold);
    cone.position.y = 0.21;
    const spiral: THREE.Vector3[] = [];
    for (let i = 0; i <= 64; i++) {
      const t = i / 64;
      const radius = 0.073 * (1 - t) + 0.002;
      const angle = t * Math.PI * 8;
      spiral.push(new THREE.Vector3(Math.cos(angle) * radius, t * 0.415, Math.sin(angle) * radius));
    }
    this.mesh(horn, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spiral), 64, 0.007, 4, false), gold);
    const hornRing = this.mesh(horn, new THREE.TorusGeometry(0.075, 0.014, 5, 12), gold);
    hornRing.rotation.x = Math.PI / 2;

    this.neck.add(this.mane);
    const maneColors = [lavender, turquoise, pink];
    for (let strand = 0; strand < 3; strand++) {
      const x = (strand - 1) * 0.075;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x, 0.85, 0.19),
        new THREE.Vector3(x * 1.2, 0.67, -0.015),
        new THREE.Vector3(x * 1.4, 0.40, -0.16),
        new THREE.Vector3(x * 1.55, 0.12, -0.23),
        new THREE.Vector3(x * 1.7, -0.02, -0.32),
      ]);
      this.mesh(this.mane, new THREE.TubeGeometry(curve, 10, 0.065, 6, false), maneColors[strand]);
    }
    const fringe = this.ellipsoid(this.head, lavender, [-0.055, 0.20, 0.10], [0.13, 0.075, 0.16]);
    fringe.rotation.z = -0.3;
    this.ellipsoid(this.head, turquoise, [-0.10, 0.135, 0.19], [0.047, 0.10, 0.047]);

    // The same 1.55 m seat height lets both creatures share the avatar's riding pose.
    this.box(this.body, gold, [0, 1.405, -0.01], [0.77, 0.065, 0.62]);
    this.box(this.body, lavender, [0, 1.455, -0.01], [0.72, 0.065, 0.56]);
    this.ellipsoid(this.body, violet, [0, 1.51, 0.01], [0.25, 0.07, 0.25]);
    for (const side of [-1, 1]) {
      this.box(this.body, lavender, [side * 0.374, 1.22, -0.01], [0.04, 0.34, 0.56]);
      this.box(this.body, gold, [side * 0.397, 1.065, -0.01], [0.022, 0.04, 0.57]);
      const emblem = this.mesh(this.body, new THREE.OctahedronGeometry(0.085), gold);
      emblem.position.set(side * 0.402, 1.24, -0.06);
      emblem.scale.set(0.22, 1, 1);
      this.segment(this.body, violet, [side * 0.29, 1.48, 0.17], [side * 0.41, 0.86, 0.17], 0.018);
      const stirrup = this.mesh(this.body, new THREE.TorusGeometry(0.075, 0.012, 5, 10), gold);
      stirrup.rotation.y = Math.PI / 2;
      stirrup.position.set(side * 0.41, 0.82, 0.17);
    }
    const noseband = this.mesh(this.head, new THREE.TorusGeometry(0.15, 0.018, 5, 12), lavender);
    noseband.position.set(0, -0.20, 0.38);
    noseband.scale.y = 0.63;
    for (const side of [-1, 1]) {
      this.segment(this.head, violet, [side * 0.15, -0.20, 0.38], [side * 0.15, 0.15, -0.04], 0.013);
    }

    this.tail.position.set(0, 1.33, -0.69);
    this.body.add(this.tail);
    for (let strand = 0; strand < 3; strand++) {
      const x = (strand - 1) * 0.075;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x * 0.4, 0, 0),
        new THREE.Vector3(x, -0.12, -0.19),
        new THREE.Vector3(x * 1.4, -0.37, -0.29),
        new THREE.Vector3(x * 1.2, -0.63, -0.22),
        new THREE.Vector3(x * 0.6, -0.77, -0.29),
      ]);
      this.mesh(this.tail, new THREE.TubeGeometry(curve, 12, 0.073, 6, false), maneColors[strand]);
    }

    const shadow = this.mesh(this.root, new THREE.CircleGeometry(0.67, 24), new THREE.MeshBasicMaterial({
      color: 0x393046, transparent: true, opacity: 0.12, depthWrite: false,
    }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.017;
    shadow.scale.y = 1.4;
    shadow.castShadow = shadow.receiveShadow = false;
  }

  setPosition(x: number, z: number): void { this.root.position.set(x, 0, z); }
  setAngle(angle: number): void { this.heading.rotation.y = angle; }

  tick(dt: number, time: number, moving: boolean): void {
    const reduced = this.reducedMotion.matches;
    this.pace = THREE.MathUtils.damp(this.pace, moving ? 1 : 0, 10, dt);
    this.stride += dt * 8.2 * this.pace;
    const bounce = reduced ? 0 : this.pace;
    this.body.position.y = (0.5 - 0.5 * Math.cos(this.stride * 2)) * 0.065 * bounce;
    this.body.rotation.z = Math.sin(this.stride) * 0.018 * bounce;
    this.body.rotation.x = Math.cos(this.stride * 2) * 0.015 * bounce;
    for (const leg of this.legs) {
      // Front-left/rear-right alternate with front-right/rear-left.
      const diagonal = (leg.front && leg.side < 0) || (!leg.front && leg.side > 0);
      const phase = this.stride + (diagonal ? 0 : Math.PI);
      const swing = Math.sin(phase) * this.pace;
      const lift = Math.max(0, -Math.sin(phase)) * this.pace;
      leg.hip.rotation.x = swing * (reduced ? 0.16 : 0.40);
      leg.hip.rotation.z = leg.side * 0.025;
      leg.knee.rotation.x = lift * (reduced ? 0.18 : 0.62);
    }
    this.neck.rotation.x = Math.cos(this.stride * 2 - 0.4) * 0.033 * bounce;
    this.head.rotation.x = reduced ? 0 : Math.sin(time * 0.0015) * 0.025 + Math.sin(this.stride * 2) * 0.025 * this.pace;
    this.mane.rotation.z = reduced ? 0 : Math.sin(time * 0.0028) * 0.024 + Math.sin(this.stride) * 0.035 * this.pace;
    this.tail.rotation.x = reduced ? 0 : -0.06 + Math.sin(this.stride * 2) * 0.08 * this.pace;
    this.tail.rotation.z = reduced ? 0 : Math.sin(time * 0.0023) * 0.18 + Math.sin(this.stride) * 0.075 * this.pace;
    this.ears.forEach((ear, index) => { ear.rotation.x = reduced ? 0 : Math.sin(time * 0.0018 + index * 1.7) * 0.09; });
    const blink = reduced ? 1 : 1 - 0.92 * Math.max(0, 1 - Math.abs(((time * 0.001 + 1.3) % 5.7) - 0.12) / 0.10);
    this.eyes.forEach((eye) => { eye.scale.y = blink; });
  }

  destroy(): void {
    this.root.traverse((child) => {
      if (child instanceof CSS2DObject) child.element.remove();
    });
    this.root.removeFromParent();
    this.geometries.forEach((geometry) => geometry.dispose());
    this.materials.forEach((material) => material.dispose());
  }

  private material(color: number, options: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.82, flatShading: true, ...options });
    this.materials.add(material);
    return material;
  }

  private mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
    this.geometries.add(geometry);
    this.materials.add(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private ellipsoid(parent: THREE.Object3D, material: THREE.Material, position: [number, number, number], size: [number, number, number]): THREE.Mesh {
    const geometry = new THREE.SphereGeometry(1, 10, 7);
    geometry.scale(...size);
    const mesh = this.mesh(parent, geometry, material);
    mesh.position.set(...position);
    return mesh;
  }

  private box(parent: THREE.Object3D, material: THREE.Material, position: [number, number, number], size: [number, number, number]): THREE.Mesh {
    const mesh = this.mesh(parent, new THREE.BoxGeometry(...size), material);
    mesh.position.set(...position);
    return mesh;
  }

  private segment(parent: THREE.Object3D, material: THREE.Material, from: [number, number, number], to: [number, number, number], radius: number): void {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const delta = b.clone().sub(a);
    const mesh = this.mesh(parent, new THREE.CylinderGeometry(radius, radius, delta.length(), 7), material);
    mesh.position.copy(a.add(b).multiplyScalar(0.5));
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  }
}
