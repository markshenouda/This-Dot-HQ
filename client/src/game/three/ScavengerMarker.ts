import * as THREE from "three";

/** One reusable token for the local player's current clue. */
export class ScavengerMarker {
  readonly root = new THREE.Group();
  private readonly gem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.23),
    new THREE.MeshStandardMaterial({ color: "#ffe2a2", emissive: "#e58c29", emissiveIntensity: 0.85, roughness: 0.35 }),
  );
  private readonly ring = new THREE.Mesh(
    new THREE.RingGeometry(0.29, 0.36, 32),
    new THREE.MeshBasicMaterial({ color: "#f4bd70", transparent: true, opacity: 0.75, depthWrite: false }),
  );

  constructor(scene: THREE.Scene) {
    this.root.visible = false;
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.045;
    this.root.add(this.ring, this.gem);
    scene.add(this.root);
  }

  show(x: number, z: number, time: number): void {
    this.root.visible = true;
    this.root.position.set(x, 0, z);
    this.gem.position.y = 0.91 + Math.sin(time / 320) * 0.1;
    this.gem.rotation.y = time / 650;
    this.gem.rotation.z = Math.PI / 6;
  }

  hide(): void { this.root.visible = false; }

  dispose(): void {
    this.root.removeFromParent();
    this.gem.geometry.dispose();
    this.gem.material.dispose();
    this.ring.geometry.dispose();
    this.ring.material.dispose();
  }
}
