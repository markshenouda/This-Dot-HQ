import * as THREE from "three";
import { ELEVATOR_PANEL, elevatorViewLayout } from "../elevatorView";
import type { OfficeMaterials } from "./officeAssets";

/** A private first-person cabin; the player's shared office position stays on the landing. */
export class ElevatorCabin {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly eye = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();

  constructor(scene: THREE.Scene, office: OfficeMaterials) {
    this.group.name = "elevator-cabin";
    this.group.position.z = 36;
    this.group.visible = false;
    scene.add(this.group);

    const metal = this.material(0x9da6a0, 0.65, 0.35);
    const trim = this.material(0xbda66d, 0.65, 0.29);
    const dark = this.material(0x263a32, 0.2, 0.6);
    const wall = this.material(0x6c796c, 0.15, 0.8);
    const seam = this.material(0x17241f, 0.25, 0.7);

    // Front wall, two closed doors, and a recessed brass control panel.
    this.box(4.1, 3.2, 0.18, wall, 0, 1.6, -0.15);
    this.box(2.18, 2.69, 0.17, dark, -0.48, 1.345, -0.01);
    for (const side of [-1, 1]) {
      this.box(1.025, 2.51, 0.075, metal, -0.48 + side * 0.52, 1.305, 0.09);
      this.box(0.018, 2.51, 0.013, trim, -0.48 + side * 1.02, 1.305, 0.135);
      for (let i = 0; i < 4; i++) {
        this.box(0.006, 2.46, 0.004, metal, -0.48 + side * (0.12 + i * 0.22), 1.305, 0.13);
      }
    }
    this.box(0.018, 2.52, 0.014, seam, -0.48, 1.31, 0.134);
    this.box(2.2, 0.045, 0.25, trim, -0.48, 0.035, 0.12);
    this.box(2.13, 0.065, 0.05, trim, -0.48, 2.65, 0.105);
    this.box(ELEVATOR_PANEL.width + 0.06, ELEVATOR_PANEL.height + 0.06, 0.08,
      trim, ELEVATOR_PANEL.x, ELEVATOR_PANEL.y, ELEVATOR_PANEL.z - 0.045);

    // Wood side walls, handrails, a tiled floor, and a warm overhead light.
    for (const side of [-1, 1]) {
      this.box(0.14, 3.2, 3.6, office.wood, side * 2.03, 1.6, 1.6);
      this.box(0.08, 0.075, 3.3, trim, side * 1.91, 0.95, 1.65);
      this.box(0.12, 0.15, 3.5, dark, side * 1.93, 0.12, 1.65);
    }
    this.box(4.1, 0.1, 3.8, dark, 0, -0.05, 1.7);
    for (let x = -1.8; x < 2; x += 0.6) {
      for (let z = 0.3; z < 3.6; z += 0.6) {
        this.box(0.586, 0.014, 0.586, wall, x, 0.008, z);
      }
    }
    this.box(4.1, 0.12, 3.8, wall, 0, 3.15, 1.7);
    const glow = new THREE.MeshBasicMaterial({ color: 0xffedc8 });
    this.materials.push(glow);
    this.box(2.7, 0.025, 0.48, glow, 0, 3.075, 1.2);
    this.group.add(new THREE.HemisphereLight(0xfff1d4, 0x45534a, 2.6));
    const light = new THREE.PointLight(0xffe6b7, 20, 7, 2);
    light.position.set(0, 2.9, 2);
    this.group.add(light);
  }

  frameCamera(camera: THREE.PerspectiveCamera, width: number, height: number): void {
    const layout = elevatorViewLayout(width, height);
    this.eye.set(layout.cameraX, ELEVATOR_PANEL.y, layout.cameraZ);
    this.focus.set(layout.cameraX, ELEVATOR_PANEL.y, 0);
    camera.position.copy(this.group.localToWorld(this.eye));
    camera.lookAt(this.group.localToWorld(this.focus));
    camera.updateMatrixWorld();
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((child) => {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
      if (child instanceof THREE.PointLight) child.dispose();
    });
    for (const material of this.materials) material.dispose();
  }

  private material(color: number, metalness: number, roughness: number) {
    const material = new THREE.MeshStandardMaterial({ color, metalness, roughness });
    this.materials.push(material);
    return material;
  }

  private box(w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    this.group.add(mesh);
  }
}
