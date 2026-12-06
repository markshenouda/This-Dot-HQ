import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";

interface MountLeg {
  hip: THREE.Group;
  knee: THREE.Group;
  side: number;
  front: boolean;
}

export abstract class Mount3D {
  readonly labelHeight: number = 2.65;
  readonly root = new THREE.Group();
  private readonly heading = new THREE.Group();
  protected readonly body = new THREE.Group();
  protected readonly neck = new THREE.Group();
  protected readonly head = new THREE.Group();
  protected readonly tail = new THREE.Group();
  protected readonly ears: THREE.Group[] = [];
  protected readonly eyes: THREE.Mesh[] = [];
  protected readonly legs: MountLeg[] = [];
  protected readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly materials = new Set<THREE.Material>();
  protected stride = 0;
  protected pace = 0;

  protected constructor(name: string, private readonly roughness = 0.82) {
    this.root.name = name;
    this.root.add(this.heading);
    this.heading.add(this.body);
  }

  get riderBob(): number { return this.body.position.y; }
  get riderRoll(): number { return this.body.rotation.z; }
  setPosition(x: number, z: number): void { this.root.position.set(x, 0, z); }
  setAngle(angle: number): void { this.heading.rotation.y = angle; }
  abstract tick(dt: number, time: number, moving: boolean): void;

  protected addShadow(radius: number, length: number, color: number, opacity: number): void {
    const shadow = this.mesh(this.root, new THREE.CircleGeometry(radius, 24), new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false,
    }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.017;
    shadow.scale.y = length;
    shadow.castShadow = shadow.receiveShadow = false;
  }

  destroy(): void {
    this.root.traverse((child) => {
      if (child instanceof CSS2DObject) child.element.remove();
    });
    this.root.removeFromParent();
    this.geometries.forEach((geometry) => geometry.dispose());
    this.materials.forEach((material) => material.dispose());
  }

  protected material(color: number, options: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ color, roughness: this.roughness, flatShading: true, ...options });
    this.materials.add(material);
    return material;
  }

  protected mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
    this.geometries.add(geometry);
    this.materials.add(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  protected ellipsoid(parent: THREE.Object3D, material: THREE.Material, position: [number, number, number], size: [number, number, number]): THREE.Mesh {
    const geometry = new THREE.SphereGeometry(1, 10, 7);
    geometry.scale(...size);
    const mesh = this.mesh(parent, geometry, material);
    mesh.position.set(...position);
    return mesh;
  }

  protected box(parent: THREE.Object3D, material: THREE.Material, position: [number, number, number], size: [number, number, number]): THREE.Mesh {
    const mesh = this.mesh(parent, new THREE.BoxGeometry(...size), material);
    mesh.position.set(...position);
    return mesh;
  }

  protected segment(parent: THREE.Object3D, material: THREE.Material, from: [number, number, number], to: [number, number, number], radius: number, endRadius = radius): void {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const delta = b.clone().sub(a);
    const mesh = this.mesh(parent, new THREE.CylinderGeometry(endRadius, radius, delta.length(), 7), material);
    mesh.position.copy(a.add(b).multiplyScalar(0.5));
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  }
}
