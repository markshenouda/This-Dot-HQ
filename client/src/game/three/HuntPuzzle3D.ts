import * as THREE from "three";
import {
  HUNT_INTERACT_RADIUS,
  type HuntSolution,
  type HuntStage,
} from "@shared/scavengerHunt";

type HuntAction = "lever" | "dial" | "button" | "light" | "letter" | "chip";

export interface HuntPuzzleHooks {
  onChips: (chips: string[]) => void;
  onLetters: (letters: string[]) => void;
  onAttempt: () => void;
  onPending: (pending: boolean) => void;
  onSolved: (stage: HuntStage, solution: HuntSolution, chips: string[]) => void;
  onLocked: () => void;
}

interface Interactable {
  object: THREE.Object3D;
  label: string;
  radius: number;
}

interface ChipsSocket {
  material: THREE.MeshStandardMaterial;
}

const PANEL_Y = 1.12;
const FRONT_Z = 0.08;
const DIM = 0.18;
const BRIGHT = 1.4;

function standard(color: string, emissive = "#000000", emissiveIntensity = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity,
    roughness: 0.48,
    metalness: 0.18,
  });
}

function actionOf(object: THREE.Object3D): { action: HuntAction; index?: number; chipId?: string; letter?: string } | null {
  let current: THREE.Object3D | null = object;
  while (current) {
    const data = current.userData as { huntAction?: HuntAction; huntIndex?: number; chipId?: string; letter?: string };
    if (data.huntAction) return {
      action: data.huntAction, index: data.huntIndex, chipId: data.chipId, letter: data.letter,
    };
    current = current.parent;
  }
  return null;
}

/**
 * Personal 3D control panels for the hunt. Only the local player mounts these,
 * so lever/dial state never needs to be synchronised with the other 19 clients.
 * The server receives one compact solution when a panel is solved.
 */
export class HuntPuzzle3D {
  readonly root = new THREE.Group();
  private readonly chipsRoot = new THREE.Group();
  private stage: HuntStage | null = null;
  private chips = new Set<string>();
  private levers: number[] = [];
  private dials: number[] = [];
  private sequence: number[] = [];
  private lights: boolean[] = [];
  private letters: string[] = [];
  private pending = false;
  private solved = false;
  private locked = false;
  private interactables: Interactable[] = [];
  private leverHandles: THREE.Object3D[] = [];
  private leverTargets: Array<{ up: THREE.MeshStandardMaterial; down: THREE.MeshStandardMaterial }> = [];
  private dialDiscs: THREE.MeshStandardMaterial[] = [];
  private dialTargets: THREE.MeshStandardMaterial[] = [];
  private sequenceTargets: THREE.MeshStandardMaterial[] = [];
  private lightCells: THREE.MeshStandardMaterial[] = [];
  private chipSockets: ChipsSocket[] = [];
  private chipMeshes = new Map<string, THREE.Object3D>();
  private trim: THREE.MeshStandardMaterial | null = null;
  private labelColor = "#d8e7cf";
  private hintColor = "#9fc4a5";
  private titleColor = "#ffe2a2";
  private sequenceDisplayIndex = 0;
  private sequenceDisplayAt = 0;
  private disposed = false;

  constructor(private readonly scene: THREE.Scene, private readonly hooks: HuntPuzzleHooks) {
    this.root.visible = false;
    this.chipsRoot.visible = false;
    scene.add(this.root, this.chipsRoot);
  }

  get roots(): THREE.Object3D[] {
    return [this.root, this.chipsRoot];
  }

  get currentStageId(): string {
    return this.stage?.id ?? "";
  }

  get isPending(): boolean {
    return this.pending || this.solved;
  }

  show(stage: HuntStage): void {
    this.clearStage();
    this.stage = stage;
    this.chips = new Set();
    this.pending = false;
    this.solved = false;
    this.locked = Boolean(stage.chips?.length);
    this.sequence = [];
    this.letters = [];
    this.sequenceDisplayIndex = -1;
    this.sequenceDisplayAt = 0;
    this.levers = [];
    this.dials = [];
    this.lights = [];
    const baseY = stage.puzzle.kind === "lights"
      ? (stage.mount.layout === "flat" ? 1.02 : PANEL_Y)
      : stage.puzzle.kind === "letters" ? 1.2 : PANEL_Y;
    this.root.position.set(stage.mount.x, stage.mount.y - baseY * stage.mount.scale, stage.mount.z);
    this.root.rotation.y = stage.mount.yaw;
    this.root.scale.setScalar(stage.mount.scale);
    const whiteboard = stage.mount.theme === "whiteboard";
    this.labelColor = whiteboard ? "#2c3a2f" : "#d8e7cf";
    this.hintColor = whiteboard ? "#4b5c4c" : "#9fc4a5";
    this.titleColor = whiteboard ? "#2c3a2f" : "#ffe2a2";
    this.chipsRoot.position.set(0, 0, 0);
    this.buildStage(stage);
    this.root.visible = true;
    this.chipsRoot.visible = true;
    this.hooks.onChips([]);
    this.hooks.onLetters([]);
    this.hooks.onPending(false);
    this.refresh();
  }

  hide(): void {
    this.root.visible = false;
    this.chipsRoot.visible = false;
  }

  update(time: number, playerX: number, playerZ: number, floor: number): void {
    if (!this.stage || this.stage.floor !== floor) {
      this.root.visible = false;
      this.chipsRoot.visible = false;
      return;
    }
    const inRange = Math.hypot(playerX - this.stage.x, playerZ - this.stage.z) <= 8.5;
    this.root.visible = inRange;
    this.chipsRoot.visible = inRange;
    if (!inRange) return;

    const seconds = time / 1000;
    this.leverHandles.forEach((handle, index) => {
      const target = this.levers[index] ? -0.62 : 0.62;
      handle.rotation.x += (target - handle.rotation.x) * 0.18;
    });
    this.dialDiscs.forEach((material, index) => {
      const colors = this.stage?.puzzle.colors ?? [];
      const color = colors[this.dials[index] ?? 0] ?? "#ffffff";
      material.color.set(color);
      material.emissive.set(color);
      material.emissiveIntensity = 0.35 + Math.sin(seconds * 3 + index) * 0.08;
    });
    if (this.stage?.puzzle.kind === "sequence") {
      const target = this.stage.puzzle.target as readonly number[] | undefined;
      if (target && !this.locked && !this.pending && !this.solved) {
        if (time >= this.sequenceDisplayAt) {
          this.sequenceDisplayIndex = (this.sequenceDisplayIndex + 1) % (target.length + 1);
          this.sequenceDisplayAt = time + (this.sequenceDisplayIndex === target.length ? 1_100 : 650);
        }
      }
      this.sequenceTargets.forEach((material, index) => {
        const active = !this.locked && (this.pending || this.solved ||
          target?.[this.sequenceDisplayIndex] === index);
        material.emissiveIntensity = active ? 1.8 : DIM;
      });
    }
    this.chipMeshes.forEach((chip, id) => {
      chip.visible = !this.chips.has(id);
      chip.position.y = 0.92 + Math.sin(seconds * 2.6 + id.length) * 0.08;
      chip.rotation.y = seconds * 1.4;
    });
    this.trim?.color.set(this.pending ? "#ffd27a" : this.solved ? "#a7f3d0" : "#cfab62");
    if (this.trim) this.trim.emissiveIntensity = this.pending ? 0.9 : 0.35;
  }

  nearestPrompt(playerX: number, playerZ: number, floor: number): { label: string; object: THREE.Object3D } | null {
    if (!this.stage || this.stage.floor !== floor || this.pending || this.solved) return null;
    let best: Interactable | null = null;
    let bestDistance = Infinity;
    const position = new THREE.Vector3();
    for (const entry of this.interactables) {
      const data = actionOf(entry.object);
      if (data?.action === "chip" && data.chipId && this.chips.has(data.chipId)) continue;
      entry.object.getWorldPosition(position);
      const distance = Math.hypot(playerX - position.x, playerZ - position.z);
      if (distance <= entry.radius && distance < bestDistance) {
        best = entry;
        bestDistance = distance;
      }
    }
    if (!best) return null;
    const data = actionOf(best.object);
    if (this.locked && data?.action !== "chip")
      return { label: "Find both clue chips first", object: best.object };
    return { label: best.label, object: best.object };
  }

  interactNearest(playerX: number, playerZ: number, floor: number): void {
    const prompt = this.nearestPrompt(playerX, playerZ, floor);
    if (prompt) this.interactObject(prompt.object);
  }

  /** A pointer click must be close to the control it actually hit. */
  canInteract(object: THREE.Object3D, playerX: number, playerZ: number, floor: number): boolean {
    if (!this.stage || this.stage.floor !== floor || this.pending || this.solved) return false;
    const data = actionOf(object);
    if (!data) return false;
    const position = new THREE.Vector3();
    object.getWorldPosition(position);
    const radius = data.action === "chip" ? 0.75 : 2.4;
    return Math.hypot(playerX - position.x, playerZ - position.z) <= radius;
  }

  interactObject(object: THREE.Object3D): void {
    if (!this.stage || this.pending || this.solved) return;
    const data = actionOf(object);
    if (!data) return;
    if (this.locked && data.action !== "chip") {
      this.hooks.onLocked();
      return;
    }
    switch (data.action) {
      case "chip": {
        if (!data.chipId || this.chips.has(data.chipId)) return;
        this.chips.add(data.chipId);
        const chip = this.chipMeshes.get(data.chipId);
        if (chip) {
          this.disposeObject(chip);
          chip.removeFromParent();
          this.chipMeshes.delete(data.chipId);
        }
        this.hooks.onChips([...this.chips]);
        if (this.stage.chips && this.chips.size >= this.stage.chips.length) {
          this.locked = false;
          this.refresh();
        }
        return;
      }
      case "lever": {
        const index = data.index ?? 0;
        this.levers[index] = this.levers[index] ? 0 : 1;
        this.refresh();
        this.checkSolved();
        return;
      }
      case "dial": {
        const index = data.index ?? 0;
        const size = this.stage.puzzle.colors?.length ?? 1;
        this.dials[index] = ((this.dials[index] ?? 0) + 1) % size;
        this.refresh();
        this.checkSolved();
        return;
      }
      case "button": {
        const index = data.index ?? 0;
        const target = this.stage.puzzle.target as readonly number[] | undefined;
        if (!target) return;
        if (target[this.sequence.length] !== index) {
          this.sequence = [];
          this.hooks.onAttempt();
          this.refresh();
          return;
        }
        this.sequence.push(index);
        this.refresh();
        if (this.sequence.length === target.length) this.checkSolved();
        return;
      }
      case "light": {
        const index = data.index ?? 0;
        this.toggleLight(index);
        this.refresh();
        this.checkSolved();
        return;
      }
      case "letter": {
        if (!data.letter) return;
        this.letters.push(data.letter);
        this.hooks.onLetters([...this.letters]);
        if (this.stage.puzzle.tiles && this.letters.length >= this.stage.puzzle.tiles.length) {
          this.pending = true;
          this.hooks.onPending(true);
          this.hooks.onSolved(this.stage, this.solution(), [...this.chips]);
        }
        return;
      }
    }
  }

  reject(): void {
    if (!this.stage) return;
    this.pending = false;
    this.solved = false;
    this.hooks.onPending(false);
    this.hooks.onAttempt();
    this.letters = [];
    this.sequence = [];
    this.dials = this.dials.map(() => 0);
    this.levers = this.levers.map(() => 0);
    this.lights = [...(this.stage.puzzle.start ?? this.lights)];
    this.hooks.onLetters([]);
    this.refresh();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearStage();
    this.scene.remove(this.root, this.chipsRoot);
  }

  private clearStage(): void {
    for (const child of [...this.root.children]) {
      this.disposeObject(child);
      this.root.remove(child);
    }
    for (const child of [...this.chipsRoot.children]) {
      this.disposeObject(child);
      this.chipsRoot.remove(child);
    }
    this.interactables = [];
    this.leverHandles = [];
    this.leverTargets = [];
    this.dialDiscs = [];
    this.dialTargets = [];
    this.sequenceTargets = [];
    this.lightCells = [];
    this.chipSockets = [];
    this.chipMeshes.clear();
    this.trim = null;
    this.stage = null;
  }

  private buildStage(stage: HuntStage): void {
    switch (stage.puzzle.kind) {
      case "levers": this.buildLevers(stage); break;
      case "dial": this.buildDials(stage); break;
      case "sequence": this.buildSequence(stage); break;
      case "lights": this.buildLights(stage); break;
      case "letters": this.buildLetters(stage); break;
    }
    this.buildChips(stage);
  }

  private panel(requestedWidth: number, requestedHeight: number, y = PANEL_Y): THREE.MeshStandardMaterial {
    const whiteboard = this.stage?.mount.theme === "whiteboard";
    const width = whiteboard ? 1.9 : requestedWidth;
    const height = whiteboard ? 0.95 : requestedHeight;
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.1, height + 0.1, 0.06),
      whiteboard ? standard("#d9d3c3") : standard("#2c4a3e", "#14251f", 0.12),
    );
    frame.position.set(0, y, 0);
    this.root.add(frame);
    const face = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, 0.04),
      whiteboard ? standard("#f2efe4") : standard("#10201a", "#07110d", 0.08),
    );
    face.position.set(0, y, 0.04);
    this.root.add(face);
    const trimMaterial = standard("#cfab62", "#cfab62", 0.35);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(width + 0.16, 0.035, 0.05), trimMaterial);
    trim.position.set(0, y + height / 2 + 0.06, 0.05);
    this.root.add(trim);
    this.trim = trimMaterial;
    if (this.stage?.mount.stand) {
      const stand = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, y - height / 2, 0.12),
        standard("#273d33", "#0e1a15", 0.05),
      );
      stand.position.set(0, (y - height / 2) / 2, 0);
      this.root.add(stand);
    } else {
      const bracket = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.08, 0.08),
        standard("#273d33", "#0e1a15", 0.05),
      );
      bracket.position.set(0, y - height / 2 - 0.02, -0.01);
      this.root.add(bracket);
    }
    const label = this.makeLabel(stageName(this.stage), 1.05, 0.18, this.titleColor);
    label.position.set(0, y + height / 2 + 0.2, 0.07);
    this.root.add(label);
    return trimMaterial;
  }

  private buildLevers(stage: HuntStage): void {
    this.panel(1.4, 0.84);
    this.levers = (stage.puzzle.labels ?? ["A", "B", "C"]).map(() => 0);
    const xs = [-0.42, 0, 0.42];
    const labels = stage.puzzle.labels ?? ["A", "B", "C"];
    const target = stage.puzzle.target as readonly number[] | undefined;
    for (let index = 0; index < xs.length; index += 1) {
      const x = xs[index];
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.09, 0.08, 18),
        standard("#44584d", "#0b1510", 0.1),
      );
      base.rotation.x = Math.PI / 2;
      base.position.set(x, 0.98, FRONT_Z);
      base.userData.huntAction = "lever";
      base.userData.huntIndex = index;
      this.root.add(base);
      this.addInteractable(base, `Flip ${labels[index]}`, 2.0);

      const handle = new THREE.Group();
      handle.position.set(x, 0.98, FRONT_Z + 0.04);
      const stick = new THREE.Mesh(
        new THREE.BoxGeometry(0.065, 0.33, 0.065),
        standard("#e6dcc2", "#8a6c32", 0.15),
      );
      stick.position.y = 0.16;
      stick.userData.huntAction = "lever";
      stick.userData.huntIndex = index;
      handle.add(stick);
      const knob = new THREE.Mesh(
        new THREE.SphereGeometry(0.085, 16, 12),
        standard("#f6c96b", "#f6c96b", 0.5),
      );
      knob.position.y = 0.34;
      knob.userData.huntAction = "lever";
      knob.userData.huntIndex = index;
      handle.add(knob);
      this.root.add(handle);
      this.leverHandles.push(handle);
      this.addInteractable(stick, `Flip ${labels[index]}`, 2.0);
      this.addInteractable(knob, `Flip ${labels[index]}`, 2.0);

      const up = this.lamp(x, 1.38, "#8ff0b4").material as THREE.MeshStandardMaterial;
      const down = this.lamp(x, 1.28, "#ffcf7a").material as THREE.MeshStandardMaterial;
      up.emissiveIntensity = DIM;
      down.emissiveIntensity = DIM;
      this.leverTargets.push({ up, down });
      const label = this.makeLabel(labels[index], 0.38, 0.1, this.labelColor);
      label.position.set(x, 0.76, FRONT_Z + 0.03);
      this.root.add(label);
      if (target) {
        up.emissiveIntensity = target[index] ? BRIGHT : DIM;
        down.emissiveIntensity = target[index] ? DIM : BRIGHT;
      }
    }
    const hint = this.makeLabel("MATCH THE GREEN / AMBER LAMPS", 0.9, 0.12, this.hintColor);
    hint.position.set(0, 1.5, FRONT_Z + 0.04);
    this.root.add(hint);
  }

  private buildDials(stage: HuntStage): void {
    this.panel(1.4, 0.84);
    const labels = stage.puzzle.labels ?? ["A", "B", "C"];
    const colors = stage.puzzle.colors ?? ["#f97316", "#38bdf8", "#a3e635", "#f472b6"];
    const target = stage.puzzle.target as readonly number[] | undefined;
    const xs = [-0.42, 0, 0.42];
    this.dials = xs.map(() => 0);
    for (let index = 0; index < xs.length; index += 1) {
      const x = xs[index];
      const ring = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 0.1, 24),
        standard("#415248", "#0b1510", 0.08),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, 1.08, FRONT_Z);
      ring.userData.huntAction = "dial";
      ring.userData.huntIndex = index;
      this.root.add(ring);
      this.addInteractable(ring, `Turn ${labels[index]}`, 2.0);

      const discMaterial = standard(colors[0], colors[0], 0.35);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.11, 20), discMaterial);
      disc.rotation.x = Math.PI / 2;
      disc.position.set(x, 1.08, FRONT_Z + 0.02);
      disc.userData.huntAction = "dial";
      disc.userData.huntIndex = index;
      this.root.add(disc);
      this.addInteractable(disc, `Turn ${labels[index]}`, 2.0);
      this.dialDiscs.push(discMaterial);

      const targetMaterial = standard("#263a31", "#000000", DIM);
      const targetMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.045), targetMaterial);
      targetMesh.position.set(x, 1.4, FRONT_Z);
      targetMesh.material = targetMaterial;
      this.root.add(targetMesh);
      this.dialTargets.push(targetMaterial);
      if (target) {
        targetMaterial.color.set(colors[target[index]] ?? "#ffffff");
        targetMaterial.emissive.set(colors[target[index]] ?? "#ffffff");
        targetMaterial.emissiveIntensity = BRIGHT;
      }

      const label = this.makeLabel(labels[index], 0.4, 0.1, this.labelColor);
      label.position.set(x, 0.8, FRONT_Z + 0.03);
      this.root.add(label);
    }
    const hint = this.makeLabel("MATCH THE THREE COLOURS", 0.9, 0.12, this.hintColor);
    hint.position.set(0, 1.55, FRONT_Z + 0.04);
    this.root.add(hint);
  }

  private buildSequence(stage: HuntStage): void {
    this.panel(1.4, 0.84);
    const labels = stage.puzzle.labels ?? ["A", "B", "C", "D"];
    const colors = stage.puzzle.colors ?? ["#f97316", "#38bdf8", "#a3e635", "#f472b6"];
    const target = stage.puzzle.target as readonly number[] | undefined;
    const xs = [-0.48, -0.16, 0.16, 0.48];
    for (let index = 0; index < xs.length; index += 1) {
      const x = xs[index];
      const material = standard(colors[index % colors.length], colors[index % colors.length], 0.25);
      const button = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.08), material);
      button.position.set(x, 0.98, FRONT_Z);
      button.userData.huntAction = "button";
      button.userData.huntIndex = index;
      this.root.add(button);
      this.addInteractable(button, `Press ${labels[index]}`, 2.0);
      const label = this.makeLabel(labels[index], 0.36, 0.1, this.labelColor);
      label.position.set(x, 0.78, FRONT_Z + 0.03);
      this.root.add(label);

      const lampMaterial = standard(colors[index % colors.length], colors[index % colors.length], DIM);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.045), lampMaterial);
      lamp.position.set(x, 1.38, FRONT_Z);
      this.root.add(lamp);
      this.sequenceTargets.push(lampMaterial);
    }
    const hint = this.makeLabel("WATCH THE LAMPS, THEN REPEAT", 0.95, 0.12, this.hintColor);
    hint.position.set(0, 1.55, FRONT_Z + 0.04);
    this.root.add(hint);
    if (target) this.sequenceDisplayIndex = -1;
  }

  private buildLights(stage: HuntStage): void {
    this.lights = [...(stage.puzzle.start ?? Array(9).fill(false))];
    if (stage.mount.layout !== "flat") {
      // A wall-mounted breaker/sensor panel, used on the copier front.
      this.panel(1.4, 0.84);
      const xs = [-0.28, 0, 0.28];
      const ys = [1.28, 1.12, 0.96];
      for (let row = 0; row < 3; row += 1) {
        for (let column = 0; column < 3; column += 1) {
          const index = row * 3 + column;
          const material = standard("#a33b32", "#a33b32", 0.3);
          const cell = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.075), material);
          cell.position.set(xs[column], ys[row], FRONT_Z);
          cell.userData.huntAction = "light";
          cell.userData.huntIndex = index;
          this.root.add(cell);
          this.addInteractable(cell, "Toggle sensor", 1.8);
          this.lightCells.push(material);
        }
      }
      const hint = this.makeLabel("MAKE EVERY LIGHT GREEN", 0.9, 0.12, this.hintColor);
      hint.position.set(0, 1.5, FRONT_Z + 0.04);
      this.root.add(hint);
      return;
    }
    // A flat console on the server desk: each row sits at a different depth so
    // the nearest-control prompt and a short walk can target every cell.
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(1.24, 0.1, 1.04),
      standard("#203a30", "#0b1712", 0.12),
    );
    base.position.set(0, 1.02, 0);
    this.root.add(base);
    const trimMaterial = standard("#cfab62", "#cfab62", 0.35);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.035, 1.12), trimMaterial);
    trim.position.set(0, 1.08, 0);
    this.root.add(trim);
    this.trim = trimMaterial;
    if (stage.mount.stand) {
      const stand = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.96, 0.12),
        standard("#273d33", "#0e1a15", 0.05),
      );
      stand.position.set(0, 0.5, 0);
      this.root.add(stand);
    }
    const title = this.makeLabel(stageName(stage), 1.05, 0.18, this.titleColor);
    title.position.set(0, 1.5, 0.02);
    this.root.add(title);
    const hint = this.makeLabel("MAKE EVERY LIGHT GREEN", 0.9, 0.12, this.hintColor);
    hint.position.set(0, 1.38, 0.02);
    this.root.add(hint);

    const xs = [-0.3, 0, 0.3];
    const zs = [-0.28, 0, 0.28];
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 3; column += 1) {
        const index = row * 3 + column;
        const material = standard("#a33b32", "#a33b32", 0.3);
        const cell = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.055, 0.24), material);
        cell.position.set(xs[column], 1.11, zs[row]);
        cell.userData.huntAction = "light";
        cell.userData.huntIndex = index;
        this.root.add(cell);
        this.addInteractable(cell, "Toggle sensor", 1.8);
        this.lightCells.push(material);
      }
    }
  }

  private buildLetters(stage: HuntStage): void {
    this.panel(1.65, 1.22, 1.2);
    const tiles = stage.puzzle.tiles ?? [];
    const xs = [-0.57, -0.19, 0.19, 0.57];
    const ys = [1.48, 1.18, 0.88];
    tiles.forEach((letter, index) => {
      const x = xs[index % 4];
      const y = ys[Math.floor(index / 4)];
      const tile = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.24, 0.07),
        standard("#233c31", "#0a1711", 0.1),
      );
      tile.position.set(x, y, FRONT_Z);
      tile.userData.huntAction = "letter";
      tile.userData.letter = letter;
      this.root.add(tile);
      this.addInteractable(tile, `Press ${letter}`, 2.0);
      const label = this.makeLetter(letter);
      label.position.set(x, y, FRONT_Z + 0.04);
      this.root.add(label);
    });
    const hint = this.makeLabel("SPELL THE MASTER PHRASE", 1.0, 0.13, this.hintColor);
    hint.position.set(0, 1.68, FRONT_Z + 0.04);
    this.root.add(hint);
  }

  private buildChips(stage: HuntStage): void {
    for (const chip of stage.chips ?? []) {
      const group = new THREE.Group();
      group.position.set(chip.x, 0.92, chip.z);
      group.userData.huntAction = "chip";
      group.userData.chipId = chip.id;
      const gem = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.15),
        standard("#ffe2a2", "#e58c29", 0.8),
      );
      gem.userData.huntAction = "chip";
      gem.userData.chipId = chip.id;
      group.add(gem);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.2, 0.26, 24),
        new THREE.MeshBasicMaterial({ color: "#f4bd70", transparent: true, opacity: 0.75, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.04;
      ring.userData.huntAction = "chip";
      ring.userData.chipId = chip.id;
      group.add(ring);
      this.chipsRoot.add(group);
      this.chipMeshes.set(chip.id, group);
      this.addInteractable(group, "Collect clue chip", 0.55);
    }
    if (stage.chips?.length) {
      for (let index = 0; index < stage.chips.length; index += 1) {
        const socket = new THREE.Mesh(
          new THREE.RingGeometry(0.055, 0.075, 18),
          standard("#33473b", "#000000", DIM),
        );
        socket.position.set(-0.08 + index * 0.16, 0.7, FRONT_Z + 0.04);
        this.root.add(socket);
        this.chipSockets.push({ material: socket.material as THREE.MeshStandardMaterial });
      }
    }
  }

  private addInteractable(object: THREE.Object3D, label: string, radius = HUNT_INTERACT_RADIUS): void {
    this.interactables.push({ object, label, radius });
  }

  private lamp(x: number, y: number, color: string): THREE.Mesh {
    const material = standard(color, color, BRIGHT);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.075, 0.04), material);
    lamp.position.set(x, y, FRONT_Z);
    this.root.add(lamp);
    return lamp;
  }

  private toggleLight(index: number): void {
    const row = Math.floor(index / 3);
    const column = index % 3;
    for (const [dr, dc] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const r = row + dr;
      const c = column + dc;
      if (r < 0 || r > 2 || c < 0 || c > 2) continue;
      const cell = r * 3 + c;
      this.lights[cell] = !this.lights[cell];
    }
  }

  private checkSolved(): void {
    if (!this.stage || this.pending || this.solved) return;
    const { kind, target } = this.stage.puzzle;
    let solved = false;
    if (kind === "levers" || kind === "dial" || kind === "sequence") {
      const values = kind === "sequence" ? this.sequence : kind === "levers" ? this.levers : this.dials;
      solved = Boolean(target) && values.length === target!.length &&
        values.every((value, index) => value === target![index]);
    } else if (kind === "lights") {
      solved = Boolean(target) && this.lights.length === target!.length &&
        this.lights.every((value, index) => value === target![index]);
    }
    if (!solved) return;
    this.solved = true;
    this.pending = true;
    this.hooks.onPending(true);
    this.hooks.onSolved(this.stage, this.solution(), [...this.chips]);
  }

  private solution(): HuntSolution {
    if (!this.stage) return { kind: "levers", values: [] };
    const kind = this.stage.puzzle.kind;
    if (kind === "letters") return { kind, values: [...this.letters] };
    if (kind === "lights") return { kind, values: [...this.lights] };
    if (kind === "levers") return { kind, values: [...this.levers] };
    if (kind === "dial") return { kind, values: [...this.dials] };
    return { kind, values: [...this.sequence] };
  }

  private refresh(): void {
    if (!this.stage) return;
    const { kind } = this.stage.puzzle;
    if (kind === "levers") {
      const required = this.stage.puzzle.target as readonly number[] | undefined;
      this.leverTargets.forEach((target, index) => {
        target.up.emissiveIntensity = !this.locked && required?.[index] === 1 ? BRIGHT : DIM;
        target.down.emissiveIntensity = !this.locked && required?.[index] === 0 ? BRIGHT : DIM;
      });
    }
    if (kind === "dial") {
      this.dialTargets.forEach((material) => {
        material.emissiveIntensity = this.locked ? DIM : 0.9;
      });
    }
    if (kind === "lights") {
      this.lightCells.forEach((material, index) => {
        const on = this.lights[index];
        material.color.set(on ? "#8ff0b4" : "#a33b32");
        material.emissive.set(on ? "#4ade80" : "#7f1d1d");
        material.emissiveIntensity = on ? 0.7 : 0.25;
      });
    }
    this.chipSockets.forEach((socket, index) => {
      const filled = [...this.chips].length > index;
      socket.material.color.set(filled ? "#ffe2a2" : "#33473b");
      socket.material.emissive.set(filled ? "#e58c29" : "#000000");
      socket.material.emissiveIntensity = filled ? 0.9 : DIM;
    });
  }

  private makeLabel(text: string, width: number, height: number, color: string): THREE.Mesh {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 128;
    const context = canvas.getContext("2d")!;
    context.clearRect(0, 0, 512, 128);
    context.fillStyle = color;
    context.font = "bold 52px Inter, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(text.toUpperCase(), 256, 68, 480);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    // Labels sit in front of their controls; never let them swallow a click.
    mesh.raycast = () => {};
    return mesh;
  }

  private disposeObject(root: THREE.Object3D): void {
    root.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry.dispose();
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) {
        const map = (material as THREE.MeshBasicMaterial).map;
        map?.dispose();
        material.dispose();
      }
    });
  }

  private makeLetter(letter: string): THREE.Mesh {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#ffe2a2";
    context.font = "bold 96px Inter, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(letter, 64, 72);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.25), material);
    mesh.raycast = () => {};
    return mesh;
  }
}

function stageName(stage: HuntStage | null): string {
  return stage?.name ?? "Clue";
}
