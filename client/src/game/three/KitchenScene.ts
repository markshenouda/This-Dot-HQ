import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { FOOD, LUNCHES, SNACKS, VEND_MS, type KitchenState, type KitchenStation } from "@shared/food";
import type { PropDef } from "@shared/world";
import type { OfficeMaterials } from "./officeAssets";
import { FoodProp } from "./foodProps";
import { kitchenSound } from "../kitchenAudio";

export class KitchenScene {
  readonly group = new THREE.Group();
  private fridgeDoor = new THREE.Group();
  private microwaveDoor = new THREE.Group();
  private vendingFlap!: THREE.Mesh;
  private plate = new THREE.Group();
  private microwaveLight = new THREE.PointLight("#ffc46c", 0, 0.9);
  private packet: FoodProp | null = null;
  private meal: FoodProp | null = null;
  private stock: FoodProp[] = [];
  private display = document.createElement("canvas");
  private displayTexture: THREE.CanvasTexture;
  private displayText = "";
  private vending = new THREE.Group();
  private fridge = new THREE.Group();
  private microwave = new THREE.Group();
  private lastVend = 0;
  private lastHeating = false;
  private initialized = false;
  constructor(props: readonly PropDef[], mats: OfficeMaterials) {
    this.group.name = "office-kitchen";
    const box = (parent: THREE.Object3D, w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.12), material);
      mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
    };
    const fridgeProp = props.find((prop) => prop.id === "break-fridge")!;
    this.fridge.position.set(fridgeProp.x, 0, fridgeProp.z);
    this.fridge.rotation.y = -Math.PI / 2;
    this.group.add(this.fridge);
    box(this.fridge, 0.82, 1.85, 0.08, mats.white, 0, 0.95, -0.31);
    for (const side of [-1, 1]) box(this.fridge, 0.055, 1.85, 0.65, mats.white, side * 0.383, 0.95, 0);
    box(this.fridge, 0.82, 0.065, 0.7, mats.white, 0, 1.845, 0);
    box(this.fridge, 0.82, 0.09, 0.7, mats.white, 0, 0.07, 0);
    for (const [index, id] of LUNCHES.entries()) {
      box(this.fridge, 0.72, 0.025, 0.55, mats.paper, 0, 0.36 + index * 0.43, 0.025);
      const meal = new FoodProp({ id, heated: false }); meal.root.position.set(0, 0.42 + index * 0.43, 0.025);
      this.fridge.add(meal.root); this.stock.push(meal);
    }
    this.fridgeDoor.name = "fridge-door"; this.fridgeDoor.position.set(-0.41, 0, 0.35); this.fridge.add(this.fridgeDoor);
    box(this.fridgeDoor, 0.82, 1.8, 0.065, mats.white, 0.41, 0.95, 0);
    box(this.fridgeDoor, 0.026, 0.5, 0.04, mats.darkMetal, 0.71, 1.12, 0.055);
    for (let i = 0; i < 5; i++) box(this.fridgeDoor, 0.055, 0.055, 0.015, [mats.red, mats.gold, mats.blue][i % 3], 0.17 + i * 0.08, 1.48 + i % 2 * 0.07, 0.04);

    const vendProp = props.find((prop) => prop.id === "break-vending")!;
    this.vending.position.set(vendProp.x, 0, vendProp.z); this.vending.rotation.y = vendProp.rotation ?? 0; this.group.add(this.vending);
    box(this.vending, 0.82, 1.9, 0.08, mats.darkMetal, 0, 0.95, -0.31);
    for (const side of [-1, 1]) box(this.vending, 0.075, 1.9, 0.7, mats.darkMetal, side * 0.38, 0.95, 0);
    box(this.vending, 0.82, 0.08, 0.7, mats.darkMetal, 0, 1.86, 0);
    box(this.vending, 0.82, 0.19, 0.7, mats.darkMetal, 0, 0.095, 0);
    for (let row = 0; row < 3; row++) {
      box(this.vending, 0.65, 0.025, 0.40, mats.metal, 0, 0.65 + row * 0.37, -0.04);
      for (const [index, id] of SNACKS.entries()) {
        const packet = new FoodProp({ id, heated: false }); packet.root.scale.setScalar(0.8);
        packet.root.position.set((index - 1) * 0.21, 0.70 + row * 0.37, -0.06); this.vending.add(packet.root); this.stock.push(packet);
      }
    }
    const glass = new THREE.MeshStandardMaterial({ color: "#b0dfd6", transparent: true, opacity: 0.12, roughness: 0.1, depthWrite: false });
    box(this.vending, 0.65, 1.29, 0.012, glass, 0, 1.13, 0.35);
    box(this.vending, 0.65, 0.025, 0.55, mats.metal, 0, 0.30, 0.03);
    this.vendingFlap = box(this.vending, 0.64, 0.18, 0.025, mats.black, 0, 0.39, 0.36);
    box(this.vending, 0.065, 0.20, 0.025, mats.gold, 0.37, 0.89, 0.38);

    const counter = props.find((prop) => prop.id === "break-counter")!;
    this.microwave.position.set(counter.x - 0.93, 0.93, counter.z - 0.054); this.group.add(this.microwave);
    box(this.microwave, 0.77, 0.035, 0.46, mats.darkMetal, 0, 0.02, 0);
    box(this.microwave, 0.77, 0.04, 0.46, mats.darkMetal, 0, 0.43, 0);
    box(this.microwave, 0.77, 0.41, 0.035, mats.metal, 0, 0.22, -0.22);
    box(this.microwave, 0.04, 0.41, 0.46, mats.darkMetal, -0.365, 0.22, 0);
    box(this.microwave, 0.14, 0.41, 0.46, mats.darkMetal, 0.315, 0.22, 0);
    this.plate.position.set(-0.045, 0.065, 0); this.microwave.add(this.plate);
    const turntable = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.015, 24), mats.paper); this.plate.add(turntable);
    this.microwaveDoor.name = "microwave-door"; this.microwaveDoor.position.set(-0.385, 0, 0.24); this.microwave.add(this.microwaveDoor);
    box(this.microwaveDoor, 0.62, 0.40, 0.025, glass, 0.31, 0.22, 0);
    for (const y of [0.025, 0.415]) box(this.microwaveDoor, 0.62, 0.025, 0.035, mats.darkMetal, 0.31, y, 0);
    for (const x of [0.015, 0.605]) box(this.microwaveDoor, 0.025, 0.39, 0.035, mats.darkMetal, x, 0.22, 0);
    box(this.microwaveDoor, 0.025, 0.23, 0.045, mats.metal, 0.56, 0.22, 0.04);
    this.microwaveLight.position.set(0, 0.3, 0.1); this.microwave.add(this.microwaveLight);
    this.display.width = 192; this.display.height = 96;
    this.displayTexture = new THREE.CanvasTexture(this.display); this.displayTexture.colorSpace = THREE.SRGBColorSpace;
    const readout = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.06), new THREE.MeshBasicMaterial({ map: this.displayTexture }));
    readout.position.set(0.31, 0.32, 0.239); this.microwave.add(readout);
    for (let i = 0; i < 6; i++) box(this.microwave, 0.026, 0.027, 0.012, i === 4 ? mats.gold : mats.paper, 0.285 + i % 2 * 0.048, 0.23 - Math.floor(i / 2) * 0.055, 0.24);
  }

  update(state: KitchenState, dt: number, time: number, audible: boolean, now: number) {
    const { vending, fridge, microwave } = state;
    this.fridgeDoor.rotation.y = THREE.MathUtils.damp(this.fridgeDoor.rotation.y, fridge.openUntil > now ? -1.35 : 0, 7, dt);
    const doorOpen = microwave.food && !microwave.startedAt || microwave.doorUntil > now;
    this.microwaveDoor.rotation.y = THREE.MathUtils.damp(this.microwaveDoor.rotation.y, doorOpen ? -1.3 : 0, 10, dt);
    this.vendingFlap.rotation.x = THREE.MathUtils.damp(this.vendingFlap.rotation.x, vending.doorUntil > now ? -0.75 : 0, 12, dt);
    if (vending.food?.id !== this.packet?.food.id) {
      this.packet?.dispose(); this.packet = vending.food ? new FoodProp(vending.food) : null;
      if (this.packet) this.vending.add(this.packet.root);
    }
    if (this.packet) {
      const progress = THREE.MathUtils.clamp((now - vending.startedAt) / VEND_MS, 0, 1);
      this.packet.root.position.set(0.06, 1.57 - Math.min(1, progress * progress * 1.6) * 1.18, 0.16);
      this.packet.root.rotation.z = progress < 0.8 ? Math.sin(progress * 9) * 0.3 : 0.08;
    }
    if (microwave.food?.id !== this.meal?.food.id || microwave.food?.heated !== this.meal?.food.heated) {
      this.meal?.dispose(); this.meal = microwave.food ? new FoodProp({ ...microwave.food }) : null;
      if (this.meal) { this.meal.root.position.y = 0.05; this.plate.add(this.meal.root); }
    }
    const heating = Boolean(microwave.food && microwave.startedAt && now < microwave.readyAt);
    if (heating) this.plate.rotation.y += dt * 0.9;
    this.microwaveLight.intensity = heating ? 0.75 : 0;
    this.meal?.tick(time);
    const text = heating ? `0:${String(Math.ceil((microwave.readyAt - now) / 1000)).padStart(2, "0")}` : microwave.food ? microwave.startedAt ? "DONE" : "START" : "0:00";
    if (text !== this.displayText) {
      this.displayText = text;
      const ctx = this.display.getContext("2d")!; ctx.fillStyle = "#14271e"; ctx.fillRect(0, 0, 192, 96);
      ctx.fillStyle = "#b8eaa4"; ctx.font = "bold 57px monospace"; ctx.textAlign = "center"; ctx.fillText(text, 96, 69); this.displayTexture.needsUpdate = true;
    }
    if (this.initialized && audible) {
      if (vending.startedAt && this.lastVend !== vending.startedAt) kitchenSound("vend");
      if (this.lastHeating && !heating && microwave.food?.heated) kitchenSound("ding");
    }
    this.lastVend = vending.startedAt; this.lastHeating = heating; this.initialized = true;
  }

  frameCamera(camera: THREE.PerspectiveCamera, station: KitchenStation, width: number, height: number) {
    const model = station === "vending" ? this.vending : station === "fridge" ? this.fridge : this.microwave;
    const focus = model.position.clone().add(new THREE.Vector3(0, station === "microwave" ? 0.21 : 0.95, 0));
    const offset = station === "microwave" ? new THREE.Vector3(-0.28, 0.45, 1.55)
      : station === "fridge" ? new THREE.Vector3(-3.0, 0.85, -0.55) : new THREE.Vector3(-3.2, 1.0, 0.8);
    const portrait = height > width;
    if (portrait) offset.multiplyScalar(station === "microwave" ? 1.35 : 1.12);
    camera.position.copy(focus).add(offset);
    if (portrait) focus.y -= station === "microwave" ? 0.32 : 0.55;
    else focus.addScaledVector(new THREE.Vector3(offset.z, 0, -offset.x).normalize(), station === "microwave" ? 0.22 : 0.55);
    camera.lookAt(focus);
  }
  dispose() {
    this.packet?.dispose(); this.meal?.dispose(); for (const food of this.stock) food.dispose(); this.stock = [];
  }
}
