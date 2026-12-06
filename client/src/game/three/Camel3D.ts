import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";

interface CamelLeg {
  hip: THREE.Group;
  knee: THREE.Group;
  side: number;
  front: boolean;
}

/** The office's one very enthusiastic, slightly uncoordinated company camel. */
export class Camel3D {
  readonly root = new THREE.Group();
  private readonly heading = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly neck = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly tail = new THREE.Group();
  private readonly ears: THREE.Group[] = [];
  private readonly eyes: THREE.Mesh[] = [];
  private readonly legs: CamelLeg[] = [];
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly materials = new Set<THREE.Material>();
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private stride = 0;
  private pace = 0;

  /** Share this saddle movement with the rider instead of animating them separately. */
  get riderBob(): number { return this.body.position.y; }
  get riderRoll(): number { return this.body.rotation.z; }

  constructor() {
    this.root.name = "office-camel";
    this.root.add(this.heading);
    this.heading.add(this.body);

    const sand = this.material(0xc99b61);
    const lightSand = this.material(0xe0b87c);
    const muzzle = this.material(0xefd1a0);
    const darkSand = this.material(0x8b623d);
    const hoof = this.material(0x564333);
    const teal = this.material(0x316f70);
    const gold = this.material(0xe2bc69);
    const leather = this.material(0x77503b);
    const cream = this.material(0xfff4d9);
    const ink = this.material(0x302b27);

    this.ellipsoid(this.body, sand, [0, 1.14, -0.12], [0.44, 0.35, 0.65]);
    this.ellipsoid(this.body, lightSand, [0, 1.04, 0.30], [0.33, 0.28, 0.28]);
    // A proud single hump stays visible behind the saddle and rider.
    this.ellipsoid(this.body, sand, [0, 1.47, -0.38], [0.29, 0.39, 0.32]);
    this.ellipsoid(this.body, lightSand, [0, 1.68, -0.41], [0.18, 0.16, 0.19]);

    for (const front of [false, true]) {
      for (const side of [-1, 1]) {
        const hip = new THREE.Group();
        hip.position.set(side * 0.29, 1.01, front ? 0.34 : -0.55);
        this.body.add(hip);
        this.ellipsoid(hip, sand, [0, -0.13, 0], [0.115, 0.24, 0.13]);
        this.segment(hip, sand, [0, -0.08, 0], [0, -0.43, 0], 0.065);
        const knee = new THREE.Group();
        knee.position.y = -0.43;
        hip.add(knee);
        this.ellipsoid(knee, darkSand, [0, 0, 0], [0.074, 0.078, 0.073]);
        this.segment(knee, lightSand, [0, -0.015, 0], [0, -0.43, 0.035], 0.046);
        this.ellipsoid(knee, hoof, [0, -0.49, 0.075], [0.115, 0.085, 0.15]);
        // Split toes make the feet read as camel pads, even at office scale.
        this.segment(knee, darkSand, [0, -0.45, 0.16], [0, -0.53, 0.17], 0.009);
        this.legs.push({ hip, knee, side, front });
      }
    }

    this.neck.position.set(0, 1.19, 0.41);
    this.body.add(this.neck);
    const neckCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.06, 0),
      new THREE.Vector3(0, 0.18, 0.18),
      new THREE.Vector3(0, 0.53, 0.22),
      new THREE.Vector3(0, 0.79, 0.34),
    ]);
    this.mesh(this.neck, new THREE.TubeGeometry(neckCurve, 12, 0.145, 7, false), sand);
    this.ellipsoid(this.neck, lightSand, [0, 0.37, 0.19], [0.12, 0.31, 0.12]);
    this.head.position.set(0, 0.82, 0.34);
    this.neck.add(this.head);
    this.ellipsoid(this.head, sand, [0, 0, 0.04], [0.22, 0.20, 0.27]);
    this.ellipsoid(this.head, muzzle, [0, -0.095, 0.25], [0.22, 0.125, 0.23]);
    this.ellipsoid(this.head, lightSand, [0, -0.19, 0.22], [0.16, 0.035, 0.18]);
    for (const side of [-1, 1]) {
      this.ellipsoid(this.head, darkSand, [side * 0.107, -0.052, 0.438], [0.027, 0.019, 0.014]);
      const eye = this.ellipsoid(this.head, cream, [side * 0.19, 0.055, 0.17], [0.077, 0.086, 0.065]);
      const pupil = this.ellipsoid(this.head, ink, [side * 0.214, 0.047, 0.217], [0.039, 0.048, 0.025]);
      this.ellipsoid(this.head, cream, [side * 0.213 - 0.008, 0.067, 0.239], [0.011, 0.013, 0.009]);
      this.eyes.push(eye, pupil);
      const brow = this.ellipsoid(this.head, darkSand, [side * 0.19, 0.144, 0.16], [0.081, 0.023, 0.042]);
      brow.rotation.z = side * -0.16;
      const ear = new THREE.Group();
      ear.position.set(side * 0.17, 0.15, -0.06);
      ear.rotation.z = side * -0.65;
      this.head.add(ear);
      this.ellipsoid(ear, sand, [0, 0.10, 0], [0.085, 0.16, 0.055]);
      this.ellipsoid(ear, muzzle, [0, 0.11, 0.044], [0.045, 0.10, 0.012]);
      this.ears.push(ear);
    }
    const tuft = this.mesh(this.head, new THREE.ConeGeometry(0.09, 0.17, 5), darkSand);
    tuft.position.set(0, 0.22, -0.015);
    tuft.rotation.x = -0.28;

    // A teal saddle blanket with gold trim and a tiny employee badge.
    this.box(this.body, gold, [0, 1.36, 0.025], [0.85, 0.10, 0.63]);
    this.box(this.body, teal, [0, 1.43, 0.025], [0.78, 0.10, 0.56]);
    this.ellipsoid(this.body, leather, [0, 1.50, 0.025], [0.27, 0.09, 0.25]);
    for (const side of [-1, 1]) {
      this.box(this.body, teal, [side * 0.414, 1.19, 0.025], [0.045, 0.34, 0.57]);
      this.box(this.body, gold, [side * 0.44, 1.04, 0.025], [0.025, 0.043, 0.59]);
      for (const z of [-0.15, 0.025, 0.20]) {
        const tassel = this.mesh(this.body, new THREE.ConeGeometry(0.029, 0.10, 5), gold);
        tassel.position.set(side * 0.44, 0.975, z);
        tassel.rotation.z = Math.PI;
      }
      this.box(this.body, cream, [side * 0.443, 1.23, 0.03], [0.018, 0.17, 0.22]);
      this.box(this.body, gold, [side * 0.454, 1.32, 0.03], [0.02, 0.035, 0.06]);
      // Three dots form a readable company motif without a tiny illegible label.
      for (const z of [-0.035, 0.03, 0.095]) {
        this.ellipsoid(this.body, teal, [side * 0.458, 1.24, z], [0.012, 0.021, 0.021]);
      }
      this.segment(this.body, leather, [side * 0.31, 1.48, 0.17], [side * 0.42, 0.84, 0.17], 0.02);
      const stirrup = this.mesh(this.body, new THREE.TorusGeometry(0.078, 0.013, 5, 10), gold);
      stirrup.rotation.y = Math.PI / 2;
      stirrup.position.set(side * 0.42, 0.81, 0.17);
    }
    // Halter follows the moving neck; its gold noseband frames the long muzzle.
    const noseband = this.mesh(this.head, new THREE.TorusGeometry(0.19, 0.022, 5, 12), teal);
    noseband.position.set(0, -0.09, 0.25);
    noseband.scale.y = 0.65;
    for (const side of [-1, 1]) {
      this.segment(this.head, leather, [side * 0.19, -0.09, 0.25], [side * 0.18, 0.14, -0.06], 0.016);
    }
    this.tail.position.set(0, 1.20, -0.73);
    this.body.add(this.tail);
    this.segment(this.tail, sand, [0, 0, 0], [0, -0.36, -0.19], 0.034);
    this.ellipsoid(this.tail, darkSand, [0, -0.39, -0.20], [0.07, 0.12, 0.065]);

    const shadow = this.mesh(this.root, new THREE.CircleGeometry(0.72, 24), new THREE.MeshBasicMaterial({
      color: 0x31291e, transparent: true, opacity: 0.13, depthWrite: false,
    }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.017;
    shadow.scale.y = 1.35;
    shadow.castShadow = shadow.receiveShadow = false;
  }

  setPosition(x: number, z: number): void { this.root.position.set(x, 0, z); }
  setAngle(angle: number): void { this.heading.rotation.y = angle; }

  tick(dt: number, time: number, moving: boolean): void {
    const reduced = this.reducedMotion.matches;
    this.pace = THREE.MathUtils.damp(this.pace, moving ? 1 : 0, 9, dt);
    this.stride += dt * 7.2 * this.pace;
    const wobble = reduced ? 0 : this.pace;
    const sway = Math.sin(this.stride);
    this.body.position.y = Math.abs(Math.sin(this.stride * 2)) * 0.055 * wobble;
    this.body.rotation.z = sway * 0.055 * wobble;
    this.body.rotation.x = Math.cos(this.stride * 2) * 0.025 * wobble;
    for (const leg of this.legs) {
      // Both feet on a side swing together: an exaggerated camel pacing gait.
      const phase = this.stride + (leg.side < 0 ? Math.PI : 0) + (leg.front ? 0 : 0.28);
      const step = Math.sin(phase) * this.pace;
      leg.hip.rotation.x = step * (reduced ? 0.18 : 0.43);
      leg.hip.rotation.z = leg.side * (0.035 + Math.max(0, step) * (reduced ? 0 : 0.10));
      leg.knee.rotation.x = -Math.max(0, step) * (reduced ? 0.15 : 0.48);
    }
    this.neck.rotation.x = Math.sin(this.stride - 0.65) * 0.075 * wobble;
    this.neck.rotation.z = -sway * 0.035 * wobble;
    this.head.rotation.x = reduced ? 0 : Math.sin(time * 0.0018) * 0.035 + Math.cos(this.stride) * 0.04 * this.pace;
    this.tail.rotation.z = reduced ? 0 : Math.sin(time * 0.0038) * 0.30;
    this.tail.rotation.x = reduced ? 0 : Math.cos(time * 0.0026) * 0.12;
    this.ears.forEach((ear, index) => {
      ear.rotation.x = reduced ? 0 : Math.sin(time * 0.002 + index) * 0.13;
    });
    const blink = reduced ? 1 : 1 - 0.9 * Math.max(0, 1 - Math.abs((time * 0.001 % 5.2) - 0.12) / 0.10);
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

  private material(color: number): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.88, flatShading: true });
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
    // Bake dimensions into geometry so animation can scale the eyes independently.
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
