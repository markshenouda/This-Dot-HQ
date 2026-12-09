import * as THREE from "three";
import { FIREWALL_FLOOR } from "@shared/firewallFloor";

const CYAN = 0x59eee5;
const VIOLET = 0xd46fe8;
const CORE_POSITION = new THREE.Vector3(5.3, 0, -3.55);

interface TracePath {
  points: THREE.Vector3[];
  lengths: number[];
  total: number;
}

interface Pulse {
  mesh: THREE.Mesh;
  path: TracePath;
  offset: number;
  speed: number;
}

interface Mote {
  mesh: THREE.Mesh;
  angle: number;
  radius: number;
  offset: number;
  speed: number;
}

function point(x: number, z: number, y = 0): THREE.Vector3 {
  return new THREE.Vector3(x, y, z);
}

/**
 * B1's animated identity: circuit traces carry packets across the floor and
 * feed a central data core. The core changes to an alert state with the racks.
 */
export class DataCoreScene {
  private readonly group = new THREE.Group();
  private readonly rotor = new THREE.Group();
  private readonly orb: THREE.Mesh;
  private readonly orbMaterial: THREE.MeshStandardMaterial;
  private readonly beamMaterial: THREE.MeshBasicMaterial;
  private readonly light: THREE.PointLight;
  private readonly ringMaterials: THREE.MeshBasicMaterial[] = [];
  private readonly pulses: Pulse[] = [];
  private readonly motes: Mote[] = [];
  private faultCount = -1;

  constructor(parent: THREE.Group) {
    this.group.name = "b1-data-core";
    parent.add(this.group);
    this.buildCircuitTraces();

    const core = new THREE.Group();
    core.position.copy(CORE_POSITION);
    this.group.add(core);

    const baseMaterial = new THREE.MeshStandardMaterial({
      color: 0x17282e,
      roughness: 0.34,
      metalness: 0.72,
    });
    const darkMaterial = new THREE.MeshStandardMaterial({
      color: 0x0c1519,
      roughness: 0.42,
      metalness: 0.65,
    });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.17, 1.28, 0.16, 40), baseMaterial);
    base.position.y = 0.08;
    base.receiveShadow = true;
    core.add(base);
    const inset = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.94, 0.09, 32), darkMaterial);
    inset.position.y = 0.205;
    core.add(inset);

    for (let index = 0; index < 4; index++) {
      const angle = index * Math.PI / 2 + Math.PI / 4;
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.32, 0.32), baseMaterial);
      foot.position.set(Math.cos(angle) * 0.91, 0.31, Math.sin(angle) * 0.91);
      foot.rotation.y = -angle;
      core.add(foot);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.11), this.glowMaterial(CYAN));
      lamp.position.set(Math.cos(angle) * 0.93, 0.49, Math.sin(angle) * 0.93);
      lamp.rotation.y = -angle;
      core.add(lamp);
    }

    for (const [radius, tube, color] of [
      [1.08, 0.018, CYAN],
      [0.72, 0.012, VIOLET],
    ] as const) {
      const material = new THREE.MeshBasicMaterial({ color, toneMapped: false });
      this.ringMaterials.push(material);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 64), material);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.18;
      core.add(ring);
    }

    this.beamMaterial = new THREE.MeshBasicMaterial({
      color: CYAN,
      transparent: true,
      opacity: 0.11,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.55, 2.65, 20, 1, true), this.beamMaterial);
    beam.position.y = 1.46;
    core.add(beam);

    this.rotor.position.y = 1.38;
    core.add(this.rotor);
    this.orbMaterial = new THREE.MeshStandardMaterial({
      color: CYAN,
      emissive: CYAN,
      emissiveIntensity: 1.65,
      roughness: 0.22,
      metalness: 0.32,
    });
    this.orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.43, 2), this.orbMaterial);
    this.rotor.add(this.orb);
    const inner = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xe8ffff, toneMapped: false }),
    );
    this.rotor.add(inner);

    for (const [radius, rotation] of [
      [0.64, new THREE.Euler(Math.PI / 2.4, 0.2, 0)],
      [0.79, new THREE.Euler(Math.PI / 1.7, 0.8, 0.4)],
    ] as const) {
      const material = new THREE.MeshBasicMaterial({ color: CYAN, toneMapped: false });
      this.ringMaterials.push(material);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.014, 6, 56), material);
      ring.rotation.copy(rotation);
      this.rotor.add(ring);
    }

    this.light = new THREE.PointLight(CYAN, 7, 7, 2);
    this.light.position.y = 1.55;
    core.add(this.light);

    const moteGeometry = new THREE.SphereGeometry(0.025, 6, 5);
    const moteMaterial = new THREE.MeshBasicMaterial({ color: 0xb9fff7, toneMapped: false });
    for (let index = 0; index < 14; index++) {
      const mesh = new THREE.Mesh(moteGeometry, moteMaterial);
      core.add(mesh);
      this.motes.push({
        mesh,
        angle: index * 2.4,
        radius: 0.34 + (index % 4) * 0.13,
        offset: index / 14,
        speed: 0.12 + (index % 3) * 0.025,
      });
    }
  }

  private glowMaterial(color: number): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ color, toneMapped: false });
  }

  private addPath(points: Array<[number, number]>, color: number): void {
    const path: TracePath = {
      points: points.map(([x, z]) => point(x, z)),
      lengths: [],
      total: 0,
    };
    for (let index = 0; index < path.points.length - 1; index++) {
      const length = path.points[index].distanceTo(path.points[index + 1]);
      path.lengths.push(length);
      path.total += length;
      this.traceSegment(path.points[index], path.points[index + 1], color);
    }
    for (const node of path.points) this.traceNode(node, color);

    const pulseMaterial = this.glowMaterial(color);
    const pulseGeometry = new THREE.SphereGeometry(0.04, 8, 6);
    const count = Math.max(1, Math.floor(path.total / 5));
    for (let index = 0; index < count; index++) {
      const mesh = new THREE.Mesh(pulseGeometry, pulseMaterial);
      this.group.add(mesh);
      this.pulses.push({
        mesh,
        path,
        offset: path.total * index / count,
        speed: 0.85 + (index % 3) * 0.16,
      });
    }
  }

  private traceSegment(a: THREE.Vector3, b: THREE.Vector3, color: number): void {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.01) return;
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      toneMapped: false,
    });
    const trace = new THREE.Mesh(new THREE.BoxGeometry(length, 0.006, 0.018), material);
    trace.position.set((a.x + b.x) / 2, 0.018, (a.z + b.z) / 2);
    trace.rotation.y = Math.atan2(-dz, dx);
    this.group.add(trace);
  }

  private traceNode(position: THREE.Vector3, color: number): void {
    const node = new THREE.Mesh(
      new THREE.CircleGeometry(0.055, 12),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    node.rotation.x = -Math.PI / 2;
    node.position.set(position.x, 0.022, position.z);
    this.group.add(node);
  }

  private buildCircuitTraces(): void {
    const routes: Array<{ points: Array<[number, number]>; color: number }> = [
      { points: [[9.55, 6.75], [8.25, 6.75], [8.25, 4.65], [6.55, 4.65], [6.55, 2.55]], color: CYAN },
      { points: [[9.55, 6.75], [9.3, 4.2], [7.65, 3.3], [6.55, 3.3], [CORE_POSITION.x, CORE_POSITION.z]], color: VIOLET },
      { points: [[CORE_POSITION.x, CORE_POSITION.z], [5.3, -1.25], [3.65, -1.25], [3.65, 2.02]], color: CYAN },
      { points: [[CORE_POSITION.x, CORE_POSITION.z], [3.25, -2.25], [2.0, -0.47], [2.0, -1.94], [2.34, -1.94]], color: VIOLET },
      { points: [[5.3, -1.25], [2.85, 0.55], [2.85, 2.7], [FIREWALL_FLOOR.x, FIREWALL_FLOOR.z]], color: CYAN },
      { points: [[-8.65, -4.75], [-4.0, -4.75], [-1.3, -4.75], [2.34, -4.75]], color: CYAN },
      { points: [[-8.65, -1.94], [-5.9, -1.94], [-5.9, -0.9], [-2.0, -0.9], [-2.0, 2.4]], color: VIOLET },
      { points: [[5.55, 2.52], [5.55, 3.8], [3.15, 4.0], [FIREWALL_FLOOR.x, FIREWALL_FLOOR.z]], color: CYAN },
    ];
    for (const route of routes) this.addPath(route.points, route.color);
  }

  private sample(path: TracePath, distance: number): THREE.Vector3 {
    let remaining = distance;
    for (let index = 0; index < path.lengths.length; index++) {
      const length = path.lengths[index];
      if (remaining <= length) {
        return path.points[index].clone().lerp(path.points[index + 1], length ? remaining / length : 0);
      }
      remaining -= length;
    }
    return path.points[path.points.length - 1].clone();
  }

  update(time: number, faults: number): void {
    this.rotor.position.y = 1.38 + Math.sin(time * 1.4) * 0.07;
    this.rotor.rotation.y = time * 0.42;
    this.orb.rotation.x = time * 0.31;
    this.orb.rotation.z = time * 0.19;
    for (const pulse of this.pulses) {
      const position = this.sample(pulse.path, (time * pulse.speed + pulse.offset) % pulse.path.total);
      pulse.mesh.position.set(position.x, 0.055, position.z);
      pulse.mesh.scale.setScalar(0.8 + Math.sin(time * 5 + pulse.offset) * 0.2);
    }
    for (const mote of this.motes) {
      const progress = (time * mote.speed + mote.offset) % 1;
      const angle = mote.angle + time * 0.35;
      mote.mesh.position.set(
        Math.cos(angle) * mote.radius,
        0.35 + progress * 2.25,
        Math.sin(angle) * mote.radius,
      );
      mote.mesh.scale.setScalar(0.55 + Math.sin(progress * Math.PI) * 0.8);
    }

    if (faults !== this.faultCount) {
      this.faultCount = faults;
      const color = new THREE.Color(faults > 0 ? 0xff6658 : CYAN);
      this.orbMaterial.color.copy(color);
      this.orbMaterial.emissive.copy(color);
      this.beamMaterial.color.copy(color);
      this.light.color.copy(color);
      for (const material of this.ringMaterials) material.color.copy(color);
    }
    const alert = faults > 0;
    this.orbMaterial.emissiveIntensity = alert ? 1.55 + Math.sin(time * 7) * 0.55 : 1.65;
    this.orb.scale.setScalar(alert ? 1 + Math.sin(time * 7) * 0.035 : 1);
    this.light.intensity = alert ? 8 + Math.sin(time * 7) * 2 : 7;
  }
}