import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { FOOD, type FoodItem } from "@shared/food";

/** The same packet/container is used in the appliance and in a coworker's hand. */
export class FoodProp {
  readonly root = new THREE.Group();
  private steam: THREE.Mesh[] = [];
  constructor(readonly food: FoodItem) {
    const entry = FOOD[food.id];
    this.root.name = `food-${food.id}`;
    const color = new THREE.MeshStandardMaterial({ color: entry.color, roughness: 0.66 });
    const cream = new THREE.MeshStandardMaterial({ color: "#f2e6c9", roughness: 0.75 });
    const dark = new THREE.MeshStandardMaterial({ color: "#46564e", roughness: 0.6 });
    const box = (w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.18), material);
      mesh.position.set(x, y, z); mesh.castShadow = true; this.root.add(mesh); return mesh;
    };
    if (entry.kind === "snack") {
      box(0.17, 0.24, 0.075, color, 0, 0.065, 0);
      box(0.18, 0.014, 0.075, cream, 0, 0.18, 0);
      box(0.18, 0.014, 0.075, cream, 0, -0.05, 0);
      const label = document.createElement("canvas"); label.width = 192; label.height = 192;
      const ctx = label.getContext("2d")!;
      ctx.fillStyle = "#f7efd9"; ctx.beginPath(); ctx.ellipse(96, 96, 91, 76, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#35443b"; ctx.textAlign = "center"; ctx.font = "bold 27px sans-serif"; ctx.fillText(entry.short, 96, 91);
      ctx.font = "17px sans-serif"; ctx.fillText("OFFICE BITES", 96, 123);
      const texture = new THREE.CanvasTexture(label); texture.colorSpace = THREE.SRGBColorSpace;
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.145, 0.145), new THREE.MeshBasicMaterial({ map: texture, transparent: true }));
      face.position.set(0, 0.06, 0.039); this.root.add(face);
    } else {
      box(0.32, 0.075, 0.235, dark, 0, 0, 0);
      box(0.30, 0.015, 0.215, cream, 0, 0.041, 0);
      for (let i = 0; i < 12; i++) {
        const piece = new THREE.Mesh(new THREE.SphereGeometry(0.023, 8, 6), i % 4 === 0 ? dark : color);
        piece.scale.set(food.id === "rice" ? 1 : 1.5, 0.5, 1);
        piece.position.set(-0.107 + i % 4 * 0.07, 0.055, -0.065 + Math.floor(i / 4) * 0.065);
        this.root.add(piece);
      }
      if (!food.heated) {
        const lid = box(0.32, 0.018, 0.235, new THREE.MeshStandardMaterial({ color: "#cfe2d7", transparent: true, opacity: 0.52, roughness: 0.25 }), 0, 0.073, 0);
        lid.name = "lunch-lid";
        box(0.11, 0.008, 0.08, color, 0, 0.087, 0);
      } else {
        for (let i = 0; i < 3; i++) {
          const puff = new THREE.Mesh(new THREE.SphereGeometry(0.018, 7, 6), new THREE.MeshBasicMaterial({ color: "#fff2d2", transparent: true, opacity: 0.35, depthWrite: false }));
          puff.scale.set(0.7, 2, 0.7); this.root.add(puff); this.steam.push(puff);
        }
      }
    }
  }
  tick(time: number) {
    this.steam.forEach((puff, index) => {
      const phase = (time * 0.0006 + index / 3) % 1;
      puff.position.set(Math.sin(phase * 4 + index) * 0.06, 0.09 + phase * 0.22, (index - 1) * 0.045);
      (puff.material as THREE.MeshBasicMaterial).opacity = Math.sin(phase * Math.PI) * 0.32;
    });
  }
  dispose() {
    this.root.removeFromParent();
    const materials = new Set<THREE.Material>();
    this.root.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      part.geometry.dispose();
      for (const material of Array.isArray(part.material) ? part.material : [part.material]) materials.add(material);
    });
    for (const material of materials) {
      const map = (material as THREE.MeshBasicMaterial).map; map?.dispose(); material.dispose();
    }
  }
}
