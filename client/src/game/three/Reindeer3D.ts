import * as THREE from "three";
import { Mount3D } from "./Mount3D";

export class Reindeer3D extends Mount3D {
  override readonly labelHeight = 2.95;

  constructor(saddleColor = 0x215646) {
    super("office-reindeer");
    const chestnut = this.material(0x995837);
    const cinnamon = this.material(0xc58250);
    const cream = this.material(0xffe6bb);
    const dark = this.material(0x41312e);
    const antler = this.material(0xe3b880);
    const saddle = this.material(saddleColor);
    const cranberry = this.material(0xaa2636);
    const brass = this.material(0xf1be56, { metalness: 0.38, roughness: 0.38 });
    const ruby = this.material(0xff3545, { emissive: 0xfd132a, emissiveIntensity: 0.9, roughness: 0.32 });

    this.ellipsoid(this.body, chestnut, [0, 1.15, -0.06], [0.35, 0.32, 0.66]);
    this.ellipsoid(this.body, cinnamon, [0, 1.17, -0.47], [0.33, 0.31, 0.32]);
    this.tail.position.set(0, 1.3, -0.71);
    this.body.add(this.tail);
    this.ellipsoid(this.tail, cream, [0, 0.045, -0.07], [0.093, 0.12, 0.13]);

    for (const front of [false, true]) {
      for (const side of [-1, 1]) {
        const hip = new THREE.Group();
        hip.position.set(side * 0.23, 1.03, front ? 0.36 : -0.48);
        this.body.add(hip);
        this.ellipsoid(hip, chestnut, [0, -0.12, 0], [0.105, 0.24, front ? 0.11 : 0.15]);
        const bend = front ? 0.012 : -0.09;
        this.segment(hip, cinnamon, [0, -0.12, 0], [0, -0.46, bend], 0.083, 0.054);
        const knee = new THREE.Group();
        hip.add(knee);
        knee.position.set(0, -0.46, bend);
        this.segment(knee, dark, [0, 0.018, 0], [0, -0.44, 0.035], 0.057, 0.043);
        this.ellipsoid(knee, cream, [0, -0.43, 0.035], [0.061, 0.066, 0.07]);
        for (const toe of [-1, 1]) {
          this.ellipsoid(knee, dark, [toe * 0.035, -0.50, 0.055], [0.044, 0.065, 0.106]);
        }
        this.legs.push({ hip, knee, side, front });
      }
    }

    this.neck.position.set(0, 1.17, 0.39);
    this.body.add(this.neck);
    const ruff = this.ellipsoid(this.neck, cream, [0, 0.23, 0.11], [0.25, 0.46, 0.27]);
    ruff.rotation.x = 0.32;
    const collar = this.mesh(this.neck, new THREE.CylinderGeometry(0.213, 0.24, 0.094, 12), cranberry);
    collar.position.set(0, 0.47, 0.19);
    collar.rotation.x = 0.32;
    for (const angle of [-1.30, 0, 1.30]) {
      const x = Math.sin(angle) * 0.236;
      const z = Math.cos(angle) * 0.236;
      this.ellipsoid(collar, brass, [x, -0.046, z], [0.058, 0.065, 0.058]);
      this.ellipsoid(collar, dark, [x * 1.18, -0.069, z * 1.18], [0.022, 0.011, 0.022]);
    }

    this.head.position.set(0, 0.66, 0.29);
    this.neck.add(this.head);
    this.ellipsoid(this.head, cinnamon, [0, 0, 0.06], [0.20, 0.22, 0.255]);
    this.ellipsoid(this.head, cream, [0, -0.09, 0.28], [0.15, 0.115, 0.218]);
    this.ellipsoid(this.head, ruby, [0, -0.04, 0.47], [0.108, 0.088, 0.088]);
    for (const side of [-1, 1]) {
      const eye = this.ellipsoid(this.head, dark, [side * 0.174, 0.054, 0.165], [0.044, 0.059, 0.058]);
      this.ellipsoid(eye, cream, [side * 0.036, 0.019, 0.022], [0.011, 0.013, 0.011]);
      this.eyes.push(eye);
      const ear = new THREE.Group();
      ear.position.set(side * 0.145, 0.13, -0.06);
      ear.rotation.z = -side * 0.95;
      this.head.add(ear);
      this.ellipsoid(ear, cinnamon, [0, 0.12, 0], [0.084, 0.17, 0.055]);
      this.ellipsoid(ear, cream, [0, 0.13, 0.041], [0.053, 0.112, 0.021]);
      this.ears.push(ear);

      // Sweep the main beam back, then turn the tips forward above the ears.
      const rack = new THREE.Group();
      rack.position.set(side * 0.098, 0.15, -0.045);
      rack.scale.x = side;
      this.head.add(rack);
      const fork: [number, number, number] = [0.17, 0.29, -0.10];
      const crown: [number, number, number] = [0.31, 0.48, -0.26];
      this.segment(rack, antler, [0, 0, 0], fork, 0.052, 0.043);
      this.segment(rack, antler, fork, crown, 0.045, 0.035);
      this.segment(rack, antler, crown, [0.49, 0.65, -0.30], 0.036, 0.009);
      this.segment(rack, antler, crown, [0.21, 0.70, -0.12], 0.033, 0.008);
      this.segment(rack, antler, fork, [0.12, 0.49, 0.12], 0.035, 0.009);
    }

    this.box(this.body, saddle, [0, 1.42, -0.06], [0.68, 0.08, 0.58]);
    this.ellipsoid(this.body, dark, [0, 1.49, -0.04], [0.25, 0.075, 0.23]);
    for (const side of [-1, 1]) {
      this.box(this.body, saddle, [side * 0.34, 1.28, -0.06], [0.044, 0.31, 0.58]);
      this.box(this.body, cranberry, [side * 0.35, 1.14, -0.06], [0.048, 0.061, 0.58]);
      for (const z of [-0.21, -0.06, 0.09]) {
        const diamond = this.box(this.body, cream, [side * 0.366, 1.27, z], [0.012, 0.063, 0.063]);
        diamond.rotation.x = Math.PI / 4;
      }
    }
    this.addShadow(0.62, 1.45, 0x402d28, 0.12);
  }

  tick(dt: number, time: number, moving: boolean): void {
    const reduced = this.reducedMotion.matches;
    this.pace = THREE.MathUtils.damp(this.pace, moving ? 1 : 0, 10, dt);
    this.stride += dt * 8.6 * this.pace;
    const bounce = reduced ? 0 : this.pace;
    this.body.position.y = (1 - Math.cos(this.stride * 2)) * 0.045 * bounce;
    this.body.rotation.z = Math.sin(this.stride) * 0.018 * bounce;
    for (const leg of this.legs) {
      const diagonal = leg.front ? leg.side : -leg.side;
      const step = Math.sin(this.stride) * diagonal * this.pace;
      leg.hip.rotation.x = step * (reduced ? 0.15 : 0.46);
      leg.knee.rotation.x = -Math.max(0, -step) * (reduced ? 0.16 : 0.74);
    }
    this.neck.rotation.x = reduced ? 0 : Math.sin(time * 0.0016) * 0.021 + Math.sin(this.stride * 2) * 0.045 * bounce;
    this.tail.rotation.z = reduced ? 0 : Math.sin(time * 0.003) * 0.20;
    this.ears.forEach((ear, index) => { ear.rotation.x = reduced ? 0 : Math.sin(time * 0.002 + index * 2) * 0.085; });
    const blink = Math.max(0, 1 - Math.abs((time * 0.001 % 5.1) - 0.12) / 0.10);
    this.eyes.forEach((eye) => { eye.scale.y = reduced ? 1 : 1 - blink * 0.9; });
  }
}
