import * as THREE from "three";
import type { FloorId } from "@shared/constants";
import { PAPER_PLANE, planePosition, type PaperPlaneImpact, type PaperPlaneView } from "@shared/paperPlanes";

/** A folded dart, with its pointed nose along local +z. */
export function createPaperPlaneModel(): { root: THREE.Group; dispose: () => void } {
  const root = new THREE.Group();
  root.name = "paper-airplane";
  const geometry = new THREE.BufferGeometry();
  // Each wing has a raised outer edge and a deep central fold underneath.
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([
    0, 0, 0.39, -0.29, 0.035, -0.23, -0.035, 0.01, -0.17,
    0, 0, 0.39, 0.035, 0.01, -0.17, 0.29, 0.035, -0.23,
    0, 0, 0.39, -0.035, 0.01, -0.17, 0, -0.08, -0.23,
    0, 0, 0.39, 0, -0.08, -0.23, 0.035, 0.01, -0.17,
  ], 3));
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    color: 0xfffcf1, roughness: 0.86, side: THREE.DoubleSide,
  });
  const paper = new THREE.Mesh(geometry, material);
  paper.castShadow = true;
  paper.receiveShadow = true;
  root.add(paper);
  const creaseGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-0.29, 0.037, -0.23), new THREE.Vector3(0, 0.003, 0.39),
    new THREE.Vector3(0, 0.003, 0.39), new THREE.Vector3(0.29, 0.037, -0.23),
    new THREE.Vector3(0, 0.003, 0.39), new THREE.Vector3(-0.035, 0.013, -0.17),
    new THREE.Vector3(0, 0.003, 0.39), new THREE.Vector3(0.035, 0.013, -0.17),
  ]);
  const creaseMaterial = new THREE.LineBasicMaterial({ color: 0x788c94, transparent: true, opacity: 0.62 });
  root.add(new THREE.LineSegments(creaseGeometry, creaseMaterial));
  return {
    root,
    dispose: () => {
      root.removeFromParent();
      geometry.dispose(); material.dispose();
      creaseGeometry.dispose(); creaseMaterial.dispose();
    },
  };
}

interface Flight {
  model: ReturnType<typeof createPaperPlaneModel>;
  phase: number;
}

interface PaperBit {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
}

interface Impact {
  root: THREE.Group;
  bits: PaperBit[];
  age: number;
  floor: FloorId;
}

/** Displays server-authoritative flights and short paper puffs on impact. */
export class PaperPlanes3D {
  private readonly flights = new Map<string, Flight>();
  private readonly impacted = new Map<string, number>();
  private readonly impacts: Impact[] = [];
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly forward = new THREE.Vector3(0, 0, 1);
  private readonly velocity = new THREE.Vector3();
  private floor: FloorId | null = null;

  constructor(private readonly parent: THREE.Object3D) {}

  update(planes: readonly PaperPlaneView[], floor: FloorId, serverNow: number, dt: number): void {
    this.floor = floor;
    const seen = new Set<string>();
    const now = performance.now();
    for (const [id, until] of this.impacted) if (now >= until) this.impacted.delete(id);
    for (const plane of planes) {
      if (plane.floor !== floor || this.impacted.has(plane.id)) continue;
      const seconds = Math.max(0, (serverNow - plane.launchedAt) / 1000);
      if (seconds > PAPER_PLANE.lifetimeMs / 1000) continue;
      seen.add(plane.id);
      let flight = this.flights.get(plane.id);
      if (!flight) {
        const phase = [...plane.id].reduce((sum, char) => sum + char.charCodeAt(0), 0);
        flight = { model: createPaperPlaneModel(), phase };
        this.flights.set(plane.id, flight);
        this.parent.add(flight.model.root);
      }
      const position = planePosition(plane, serverNow);
      const root = flight.model.root;
      root.position.set(position.x, position.y, position.z);
      this.velocity.set(
        plane.direction.x * PAPER_PLANE.speed,
        plane.direction.y * PAPER_PLANE.speed - PAPER_PLANE.gravity * seconds,
        plane.direction.z * PAPER_PLANE.speed,
      ).normalize();
      root.quaternion.setFromUnitVectors(this.forward, this.velocity);
      if (!this.reducedMotion.matches) root.rotateZ(Math.sin(seconds * 8 + flight.phase) * 0.075);
    }
    for (const [id, flight] of this.flights) {
      if (seen.has(id)) continue;
      flight.model.dispose();
      this.flights.delete(id);
    }
    for (let index = this.impacts.length - 1; index >= 0; index--) {
      const impact = this.impacts[index];
      impact.age += dt;
      if (impact.age >= 0.55 || impact.floor !== floor) {
        this.disposeImpact(impact);
        this.impacts.splice(index, 1);
        continue;
      }
      const fade = 1 - impact.age / 0.55;
      for (const bit of impact.bits) {
        bit.mesh.material.opacity = fade * 0.88;
        if (this.reducedMotion.matches) continue;
        bit.velocity.y -= dt * 1.5;
        bit.mesh.position.addScaledVector(bit.velocity, dt);
        bit.mesh.rotation.x += bit.spin.x * dt;
        bit.mesh.rotation.y += bit.spin.y * dt;
        bit.mesh.rotation.z += bit.spin.z * dt;
      }
    }
  }

  impact(event: PaperPlaneImpact): void {
    // The impact event precedes its snapshot. Keep an older snapshot from
    // recreating the plane during that gap, including while changing floors.
    if (this.impacted.has(event.id)) return;
    this.impacted.set(event.id, performance.now() + PAPER_PLANE.lifetimeMs + 1500);
    const flight = this.flights.get(event.id);
    flight?.model.dispose();
    this.flights.delete(event.id);
    if (this.floor !== null && this.floor !== event.floor) return;

    const root = new THREE.Group();
    root.position.set(event.position.x, event.position.y, event.position.z);
    this.parent.add(root);
    const bits: PaperBit[] = [];
    const count = this.reducedMotion.matches ? 3 : 7;
    for (let i = 0; i < count; i++) {
      const angle = i / count * Math.PI * 2;
      const geometry = new THREE.PlaneGeometry(0.065, 0.095);
      const material = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xe8c776 : 0xfffcf1,
        transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(Math.cos(angle) * 0.09, Math.sin(angle) * 0.09, 0);
      mesh.rotation.set(angle * 0.7, angle, angle * 0.4);
      root.add(mesh);
      bits.push({
        mesh,
        velocity: new THREE.Vector3(Math.cos(angle) * 0.65, 0.3 + Math.sin(angle) * 0.45, -event.direction.z * 0.18 + Math.cos(angle * 2) * 0.3),
        spin: new THREE.Vector3(4 + i * 0.3, 2 - i * 0.7, 3 + i * 0.4),
      });
    }
    this.impacts.push({ root, bits, age: 0, floor: event.floor });
  }

  destroy(): void {
    for (const flight of this.flights.values()) flight.model.dispose();
    this.flights.clear(); this.impacted.clear();
    for (const impact of this.impacts) this.disposeImpact(impact);
    this.impacts.length = 0;
  }

  private disposeImpact(impact: Impact): void {
    impact.root.removeFromParent();
    for (const bit of impact.bits) {
      bit.mesh.geometry.dispose();
      bit.mesh.material.dispose();
    }
  }
}
