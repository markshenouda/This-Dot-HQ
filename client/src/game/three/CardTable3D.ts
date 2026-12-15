import * as THREE from "three";
import { loadCardArtwork } from "./cardArtwork";
import {
  CARD_BACK_URL, CARD_BY_ID, CARD_CATALOG, CARD_FAMILIES, FAMILY_LABELS, getFamilyCard,
  type CardFamily, type CardId,
} from "@shared/cardCatalog";
import {
  CARD_GAMES, CLASH_RULES, clashStats,
  type CardGameAction, type CardGameId, type CardGamesView, type CardPlayerView,
  type ClashMove, type ClashView, type BluffView,
} from "@shared/cardGames";

export interface CardTableAction { id: string; label: string; disabled?: boolean; }
interface TableOptions {
  send: (action: CardGameAction) => void;
  exit: () => void;
  report?: (status: string) => void;
}
interface Action extends CardTableAction { run: () => void; cardId?: CardId; }
interface Lift { group: THREE.Group; y: number; action: string; card: boolean; }
type Folio = { kind: "card"; cardId: CardId } | { kind: "deck" } | { kind: "rules" } | null;
type Ink = { title: string; subtitle?: string; color?: string; accent?: string; size?: number; dark?: boolean };
type ReadingSection = { heading: string; text: string };

const CENTER = new THREE.Vector3(0, 0.83, -5.6);
const C = { felt: "#173d34", deep: "#102a25", gold: "#d8b776", cream: "#f4e7c8", muted: "#afc4b5", ink: "#24372e" };
const FAMILY_COLORS: Record<CardFamily, string> = { plant: "#a6cf85", fire: "#f19a73", water: "#8acfe3", electric: "#ead277" };
const SPECIAL: Record<CardFamily, string> = { plant: "Root Renewal", fire: "Inferno Burst", water: "Tidal Guard", electric: "Static Pulse" };
const MOVES: ClashMove[] = ["attack", "guard", "charge", "special"];
const word = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const stageName = (stage: number) => stage === 0 ? "Basic" : `Stage ${stage}`;
function specialText(family: CardFamily, stage: number): string {
  const stats = clashStats(stage);
  return family === "plant" ? `Restore ${stats.specialHeal} HP to yourself.`
    : family === "fire" ? `Deal ${stats.attack + CLASH_RULES.fireBonus} damage.`
    : family === "water" ? `Deal ${stats.attack} damage and block ${CLASH_RULES.waterBlock} damage this round.`
    : `Deal ${stats.attack} damage. A hit reduces the target's damage by ${CLASH_RULES.electricWeakness} next round.`;
}
function nameOf(players: CardPlayerView[], id: string | null | undefined): string {
  return players.find((player) => player.id === id)?.name ?? "A player";
}

/** The game lives on individual physical cards and tokens in the office scene.
 * Canvas textures are only ink on those meshes; there is no HTML game overlay.
 */
export class CardTable3D {
  readonly group = new THREE.Group();
  private readonly surface = new THREE.Group();
  private readonly content = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerPosition = new THREE.Vector2();
  private readonly targets: THREE.Object3D[] = [];
  private readonly actions = new Map<string, Action>();
  private readonly lifts: Lift[] = [];
  private readonly art = new Map<string, THREE.MeshBasicMaterial>();
  private readonly artTextures = new Set<THREE.Texture>();
  private readonly pageTextures = new Set<THREE.Texture>();
  private readonly cream = new THREE.MeshStandardMaterial({ color: C.cream, roughness: 0.86 });
  private view: CardGamesView | null = null;
  private selfId = "";
  private selected: CardGameId | null = null;
  private folio: Folio = null;
  private folioPage = 0;
  private folioRig: THREE.Group | null = null;
  private readingPage = 0;
  private readingPages = 1;
  private reader = { width: 4.4, height: 2.8, font: 62, portrait: false };
  private move: ClashMove = "attack";
  private targetId = "";
  private claimId: CardId | null = null;
  private signature = "";
  private roundKey = "";
  private initialized = false;
  private disposed = false;
  private hovered = "";
  private status = "Choose a game on the table. Click a card to read its properties.";
  private reported = "";
  private timer: { context: CanvasRenderingContext2D; texture: THREE.CanvasTexture; deadline: number; label: string; second: number } | null = null;
  private seconds = 0;
  private seat = { x: 0, z: -4, angle: Math.PI };
  private yaw = 0;
  private narrow = false;

  constructor(parent: THREE.Group, private readonly options: TableOptions) {
    this.group.name = "live-3d-card-table";
    this.group.position.copy(CENTER);
    this.group.add(this.surface, this.content);
    parent.add(this.group);
    this.buildSurface();
    this.rebuild();
  }

  setSeat(seat: { x: number; z: number; angle: number }): void {
    this.seat = seat;
    const side = Math.abs(Math.sin(seat.angle)) > 0.7;
    const yaw = side ? seat.angle - Math.PI : Math.cos(seat.angle) > 0 ? Math.PI : 0;
    if (side !== this.narrow || yaw !== this.yaw) {
      this.narrow = side;
      this.yaw = yaw;
      this.content.rotation.y = yaw;
      this.content.scale.set(side ? 0.48 : 1, 1, side ? 1.25 : 1);
    }
  }

  update(view: CardGamesView | null, selfId: string, now: number, dt: number): void {
    if (this.disposed) return;
    this.seconds += dt;
    this.view = view;
    this.selfId = selfId;
    if (!this.initialized && view) {
      this.initialized = true;
      this.selected = view.mode === "event" ? "dot-bluff" : this.occupiedGame();
      if (view.mode === "event") this.folioPage = 1;
    }
    const table = this.selected && view ? this.selected === "dot-clash" ? view.clash : view.bluff : null;
    if (table && table.roundKey !== this.roundKey) {
      this.roundKey = table.roundKey;
      this.move = "attack";
      this.claimId = this.selected === "dot-bluff" ? view!.bluff.privateCardId : null;
    }
    const signature = JSON.stringify([view?.mode, view?.clash, view?.bluff, selfId]);
    if (signature !== this.signature) { this.signature = signature; this.rebuild(); }
    for (const lift of this.lifts) {
      const active = lift.action === this.hovered;
      lift.group.position.y = THREE.MathUtils.damp(lift.group.position.y, lift.y + (active ? lift.card ? 0.075 : 0.022 : 0), 13, dt);
      if (lift.card) lift.group.rotation.x = THREE.MathUtils.damp(lift.group.rotation.x, active ? 0.065 : 0, 12, dt);
    }
    if (this.timer) {
      const second = Math.max(0, Math.ceil((this.timer.deadline - now) / 1000));
      if (second !== this.timer.second) {
        this.timer.second = second;
        this.paintInk(this.timer.context, { title: `${second}s`, subtitle: this.timer.label, accent: second <= 5 ? "#f39d79" : C.gold });
        this.timer.texture.needsUpdate = true;
      }
    }
    this.report();
  }

  frameCamera(camera: THREE.PerspectiveCamera, width: number, height: number, seatAngle?: number): void {
    if (seatAngle !== undefined && seatAngle !== this.seat.angle) this.setSeat({ ...this.seat, angle: seatAngle });
    const aspect = Math.max(0.4, width / Math.max(1, height));
    const side = this.narrow;
    // Keep the eye in front of the chair back and inside the conference room.
    // Narrow windows compact the physical play pieces instead of backing the camera through a wall.
    const compact = THREE.MathUtils.clamp((aspect - 0.84) / 0.76, 0, 1);
    const compactX = THREE.MathUtils.lerp(0.6, 1, compact);
    const compactZ = THREE.MathUtils.lerp(0.65, 1, compact);
    this.content.scale.set((side ? 0.48 : 1) * compactX, 1, (side ? 1.25 : 1) * compactZ);
    const offset = new THREE.Vector3(side ? 0 : this.seat.x * 0.2, 1.35, side ? 2.35 : 1.47);
    offset.applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.yaw);
    const eye = CENTER.clone().add(offset);
    this.content.updateWorldMatrix(true, true);
    const look = CENTER.clone().add(new THREE.Vector3(0, 0.015, 0.12).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.yaw));
    camera.position.copy(eye);
    camera.lookAt(look);
    camera.updateMatrixWorld(true);
    if (this.folio) {
      this.frameReader(camera, width, height);
      return;
    }
    // Fit playable pieces; the table's wood edge may extend out of view, as at a real seat.
    let tangent = 0.45;
    const boundsZ = [-1.12, 1.16];
    for (const x of [-2.2, 2.2]) for (const z of boundsZ) {
      const p = new THREE.Vector3(x, 0.055, z)
        .applyMatrix4(this.content.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      tangent = Math.max(tangent, Math.abs(p.y / p.z), Math.abs(p.x / p.z) / aspect);
    }
    const fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(tangent * 1.06)), 42, 100);
    if (camera.fov !== fov || camera.zoom !== 1) { camera.fov = fov; camera.zoom = 1; camera.updateProjectionMatrix(); }
  }

  /** Hold the book in front of the player, independent of seat/table scaling.
   * A fixed lens and uniform scale keep every line straight and inside the HUD margins.
   */
  private frameReader(camera: THREE.PerspectiveCamera, width: number, height: number): void {
    const top = Math.min(90, height * 0.16), bottom = Math.min(76, height * 0.15);
    const availableWidth = Math.max(180, width - (width < 600 ? 28 : 64));
    const availableHeight = Math.max(180, height - top - bottom);
    const portrait = availableWidth / availableHeight < 1.28;
    const w = portrait ? 2.8 : 4.4;
    const h = portrait ? Math.round(THREE.MathUtils.clamp(w * availableHeight / availableWidth, 3.45, 5.4) * 100) / 100 : 2.8;
    const pixelsPerUnit = Math.min(availableWidth / w, availableHeight / h);
    // Keep body type at least 19 screen pixels and comfortable line lengths on large displays.
    // Pagination absorbs extra lines on small screens.
    const font = Math.max(58, Math.ceil(19 * 600 / pixelsPerUnit / 2) * 2);
    if (this.reader.portrait !== portrait || this.reader.font !== font || this.reader.height !== h) {
      this.reader = { width: w, height: h, font, portrait };
      this.rebuild();
    }
    if (camera.fov !== 42 || camera.zoom !== 1) { camera.fov = 42; camera.zoom = 1; camera.updateProjectionMatrix(); }
    if (!this.folioRig) return;
    const distance = 0.75;
    const viewHeight = 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const centerY = (bottom - top) / height * viewHeight / 2;
    const position = new THREE.Vector3(0, centerY, -distance).applyMatrix4(camera.matrixWorld);
    this.group.updateWorldMatrix(true, false);
    this.folioRig.position.copy(this.group.worldToLocal(position));
    this.folioRig.quaternion.copy(this.group.getWorldQuaternion(new THREE.Quaternion()).invert())
      .multiply(camera.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    this.folioRig.scale.setScalar(pixelsPerUnit * viewHeight / height);
    this.folioRig.updateWorldMatrix(true, true);
  }

  pointer(camera: THREE.PerspectiveCamera, ndcX: number, ndcY: number, click: boolean): boolean {
    this.group.updateWorldMatrix(true, true);
    this.raycaster.setFromCamera(this.pointerPosition.set(ndcX, ndcY), camera);
    const hit = this.raycaster.intersectObjects(this.targets, false)[0];
    this.hovered = hit ? String(hit.object.userData.cardAction ?? "") : "";
    const action = this.actions.get(this.hovered);
    if (click && action && !action.disabled) action.run();
    this.report();
    return Boolean(action && !action.disabled);
  }

  key(key: string): boolean {
    const value = key.toLowerCase();
    if (value === "escape") {
      if (!this.folio) return false;
      this.folio = null; this.rebuild(); return true;
    }
    if (value === "h") { this.folio = this.folio?.kind === "rules" ? null : { kind: "rules" }; this.readingPage = 0; this.rebuild(); return true; }
    if (this.folio && (value === "arrowleft" || value === "arrowright")) {
      this.readingPage = THREE.MathUtils.clamp(this.readingPage + (value === "arrowleft" ? -1 : 1), 0, this.readingPages - 1); this.rebuild(); return true;
    }
    if (this.folio) return false;
    if (this.selected === "dot-clash" && /^[1-4]$/.test(value)) { this.activate(`move-${MOVES[Number(value) - 1]}`); return true; }
    if (value === "enter") { this.activate("commit"); return true; }
    return false;
  }

  getActions(): CardTableAction[] { return [...this.actions.values()].map(({ id, label, disabled }) => ({ id, label, disabled })); }
  activate(id: string): void { const action = this.actions.get(id); if (action && !action.disabled) action.run(); }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearContent();
    this.surface.traverse((child) => {
      if (child instanceof THREE.Mesh) { child.geometry.dispose(); this.disposeMaterial(child.material); }
    });
    for (const material of this.art.values()) material.dispose();
    for (const texture of this.artTextures) texture.dispose();
    this.cream.dispose();
    this.group.removeFromParent();
  }

  private report(): void {
    const action = this.actions.get(this.hovered);
    const card = action?.cardId && CARD_BY_ID[action.cardId];
    const message = card ? `${card.name} · ${FAMILY_LABELS[card.family]} · ${stageName(card.stage)} · ${clashStats(card.stage).maxHp} HP · ${SPECIAL[card.family]}. Click for original card properties.`
      : action ? action.label : this.status;
    if (message !== this.reported) { this.reported = message; this.options.report?.(message); }
  }
  private occupiedGame(): CardGameId | null {
    return this.view?.clash.players.some((p) => p.id === this.selfId) ? "dot-clash"
      : this.view?.bluff.players.some((p) => p.id === this.selfId) ? "dot-bluff" : null;
  }
  private send(action: CardGameAction): void { this.options.send(action); }
  private openCard(cardId: CardId): void { this.folio = { kind: "card", cardId }; this.folioPage = 0; this.readingPage = 0; this.rebuild(); }
  private clearContent(): void {
    for (const root of [this.content, this.folioRig]) root?.traverse((child) => {
      if (child instanceof THREE.Mesh) { child.geometry.dispose(); this.disposeMaterial(child.material); }
    });
    this.folioRig?.removeFromParent();
    for (const texture of this.pageTextures) texture.dispose();
    this.pageTextures.clear(); this.content.clear(); this.targets.length = 0; this.actions.clear(); this.lifts.length = 0; this.timer = null; this.hovered = ""; this.folioRig = null;
  }
  private disposeMaterial(material: THREE.Material | THREE.Material[]): void {
    for (const item of Array.isArray(material) ? material : [material]) {
      if (item !== this.cream && ![...this.art.values()].includes(item as THREE.MeshBasicMaterial)) item.dispose();
    }
  }
  private box(parent: THREE.Object3D, w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: color === C.gold ? 0.45 : 0 }));
    mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
  }
  private buildSurface(): void {
    this.box(this.surface, 4.4, 0.014, 2.18, C.felt, 0, -0.014, 0);
    for (const side of [-1, 1]) {
      this.box(this.surface, 4.32, 0.003, 0.009, C.gold, 0, -0.004, side * 1.055);
      this.box(this.surface, 0.009, 0.003, 2.11, C.gold, side * 2.16, -0.004, 0);
    }
  }

  private canvas(w: number, d: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; texture: THREE.CanvasTexture } {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(128, Math.round(w * 600)); canvas.height = Math.max(96, Math.round(d * 600));
    const context = canvas.getContext("2d")!;
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
    this.pageTextures.add(texture);
    return { canvas, context, texture };
  }
  private paintInk(context: CanvasRenderingContext2D, ink: Ink): void {
    const { width: w, height: h } = context.canvas;
    context.clearRect(0, 0, w, h);
    context.fillStyle = ink.dark === false ? C.cream : ink.color ?? C.deep;
    context.fillRect(0, 0, w, h);
    context.strokeStyle = ink.accent ?? "#487060"; context.lineWidth = 3;
    context.strokeRect(3, 3, w - 6, h - 6);
    const color = ink.dark === false ? C.ink : C.cream;
    const maximum = ink.size ?? Math.min(h * (ink.subtitle ? 0.34 : 0.43), 56);
    let size = maximum;
    context.textAlign = "center"; context.textBaseline = "middle";
    context.font = `600 ${size}px system-ui, sans-serif`;
    while (context.measureText(ink.title).width > w - 32 && size > 12) { size -= 1; context.font = `600 ${size}px system-ui, sans-serif`; }
    context.fillStyle = color;
    context.fillText(ink.title, w / 2, h * (ink.subtitle ? 0.38 : 0.5));
    if (ink.subtitle) {
      let sub = Math.min(h * 0.21, size * 0.67, 30);
      context.font = `400 ${sub}px system-ui, sans-serif`;
      while (context.measureText(ink.subtitle).width > w - 28 && sub > 10) { sub -= 1; context.font = `400 ${sub}px system-ui, sans-serif`; }
      context.fillStyle = ink.dark === false ? "#596956" : ink.accent ?? C.muted;
      context.fillText(ink.subtitle, w / 2, h * 0.75);
    }
  }
  private inkMesh(parent: THREE.Object3D, w: number, d: number, texture: THREE.Texture, y: number): THREE.Mesh {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, side: THREE.DoubleSide }));
    face.rotation.x = -Math.PI / 2; face.position.y = y; parent.add(face); return face;
  }
  private label(ink: Ink, x: number, z: number, w: number, d: number, y = 0.024): THREE.Group {
    const group = new THREE.Group(); group.position.set(x, y, z); this.content.add(group);
    const { context, texture } = this.canvas(w, d); this.paintInk(context, ink);
    this.inkMesh(group, w, d, texture, 0.002); return group;
  }
  /** Multi-line table paper used by the Clash reveal log. */
  private paperText(text: string, x: number, z: number, w: number, d: number, size = 25, dark = false): THREE.Group {
    const group = new THREE.Group(); group.position.set(x, 0.024, z); this.content.add(group);
    const { canvas, context, texture } = this.canvas(w, d);
    const { width, height } = canvas;
    context.clearRect(0, 0, width, height);
    context.fillStyle = dark ? C.ink : C.cream;
    context.fillRect(0, 0, width, height);
    context.strokeStyle = "#487060"; context.lineWidth = 3;
    context.strokeRect(3, 3, width - 6, height - 6);
    const lines = text.split("\n");
    const lineHeight = Math.min(height / Math.max(1, lines.length + 1), size * 1.55);
    const fontSize = Math.max(10, Math.min(size, lineHeight * 0.7));
    context.font = `500 ${fontSize}px system-ui, sans-serif`;
    context.textAlign = "center"; context.textBaseline = "middle";
    context.fillStyle = dark ? C.cream : C.ink;
    lines.forEach((line, index) => {
      context.fillText(line, width / 2, height / 2 + (index - (lines.length - 1) / 2) * lineHeight, width - 24);
    });
    this.inkMesh(group, w, d, texture, 0.002); return group;
  }
  private button(id: string, ink: Ink, x: number, z: number, w: number, d: number, run: () => void, disabled = false, selected = false): THREE.Group {
    const group = new THREE.Group(); group.position.set(x, 0.025, z); this.content.add(group);
    const body = this.box(group, w, 0.032, d, selected ? C.gold : "#544c36");
    const { context, texture } = this.canvas(w - 0.012, d - 0.012);
    this.paintInk(context, { ...ink, color: disabled ? "#263b34" : selected ? "#826336" : ink.color, accent: selected ? C.gold : disabled ? "#455448" : ink.accent, dark: ink.dark });
    const face = this.inkMesh(group, w - 0.012, d - 0.012, texture, 0.018);
    if (disabled) (face.material as THREE.MeshBasicMaterial).color.set("#8c9b8e");
    for (const mesh of [body, face]) { mesh.userData.cardAction = id; this.targets.push(mesh); }
    this.actions.set(id, { id, label: [ink.title, ink.subtitle].filter(Boolean).join(" · "), disabled, run });
    this.lifts.push({ group, y: group.position.y, action: id, card: false });
    return group;
  }
  private artMaterial(cardId: CardId | "back"): THREE.MeshBasicMaterial {
    const cached = this.art.get(cardId); if (cached) return cached;
    const material = new THREE.MeshBasicMaterial({ color: C.cream, toneMapped: false, side: THREE.DoubleSide });
    this.art.set(cardId, material);
    const path = cardId === "back" ? CARD_BACK_URL : CARD_BY_ID[cardId].image;
    loadCardArtwork(path, (texture) => {
      if (this.disposed) {
        texture.dispose();
        return;
      }
      texture.anisotropy = 8;
      this.artTextures.add(texture);
      material.map = texture;
      material.color.set("#ffffff");
      material.needsUpdate = true;
    });
    return material;
  }
  private card(cardId: CardId | "back", x: number, z: number, w: number, actionId?: string, run?: () => void, angle = 0, y = 0.045): THREE.Group {
    const group = new THREE.Group(); group.position.set(x, y - 0.025, z); group.rotation.y = angle; this.content.add(group);
    const h = w * 1.5;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.012, h), this.cream); slab.castShadow = true; slab.receiveShadow = true; group.add(slab);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.artMaterial(cardId)); face.rotation.x = -Math.PI / 2; face.position.y = 0.0068; group.add(face);
    const id = actionId ?? (cardId === "back" ? "" : `inspect-${cardId}`);
    if (id) {
      const title = cardId === "back" ? "Face-down card" : `Inspect ${CARD_BY_ID[cardId].name}`;
      this.actions.set(id, { id, label: title, cardId: cardId === "back" ? undefined : cardId, run: run ?? (() => cardId !== "back" && this.openCard(cardId)) });
      for (const mesh of [face, slab]) { mesh.userData.cardAction = id; this.targets.push(mesh); }
    }
    this.lifts.push({ group, y, action: id, card: true });
    return group;
  }
  private deck(x: number, z: number, width = 0.21): void {
    for (let index = 0; index < 6; index++) this.card("back", x, z, width, undefined, undefined, (index % 2 ? 1 : -1) * 0.045, 0.018 + index * 0.012);
  }
  private scoreChips(score: number, x: number, z: number, color: string): void {
    for (let index = 0; index < Math.min(8, score); index++) {
      const chip = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.014, 24), new THREE.MeshStandardMaterial({ color, metalness: 0.35, roughness: 0.38 }));
      chip.position.set(x + (index >= 4 ? 0.105 : 0), 0.022 + index % 4 * 0.016, z); chip.castShadow = true; this.content.add(chip);
    }
  }
  private timerPlaque(deadline: number, label: string): void {
    if (!deadline) return;
    const group = new THREE.Group(); group.position.set(1.83, 0.045, -0.67); this.content.add(group);
    this.box(group, 0.48, 0.055, 0.29, "#4d553e");
    const { context, texture } = this.canvas(0.47, 0.28);
    this.paintInk(context, { title: "…", subtitle: label, accent: C.gold }); this.inkMesh(group, 0.47, 0.28, texture, 0.029);
    this.timer = { context, texture, deadline, label, second: -1 };
  }
  private robots(players: CardPlayerView[]): void {
    const bots = players.filter((player) => player.isComputer);
    bots.forEach((bot, index) => {
      const robot = new THREE.Group(); robot.position.set(bots.length === 1 ? 0 : index ? 1.45 : -1.45, -0.35, -1.6); this.content.add(robot);
      this.box(robot, 0.31, 0.38, 0.22, "#476b69", 0, 0.36, 0);
      this.box(robot, 0.34, 0.26, 0.25, "#bbcbb8", 0, 0.7, 0);
      this.box(robot, 0.27, 0.13, 0.015, "#163d35", 0, 0.72, 0.133);
      for (const side of [-1, 1]) {
        this.box(robot, 0.055, 0.028, 0.02, "#d1e6a5", side * 0.065, 0.73, 0.146);
        this.box(robot, 0.09, 0.27, 0.11, "#7d9b8a", side * 0.21, 0.34, 0.04);
      }
      this.box(robot, 0.018, 0.12, 0.018, C.gold, 0, 0.9, 0);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshStandardMaterial({ color: C.gold, emissive: C.gold, emissiveIntensity: 0.35 }));
      bulb.position.y = 0.975; robot.add(bulb);
    });
  }

  private rebuild(): void {
    if (this.disposed) return;
    this.clearContent();
    if (this.folio) { this.buildFolio(); this.report(); return; }
    this.header();
    if (!this.view) {
      this.label({ title: "Taking your seat…", subtitle: "Waiting for the office table", size: 56 }, 0, 0, 2.9, 0.65); this.status = "Connecting to the card table.";
    } else if (!this.selected) this.home();
    else if (this.selected === "dot-clash") this.clash(this.view.clash);
    else this.bluff(this.view.bluff);
    this.content.updateMatrixWorld(true);
    this.report();
  }
  private header(): void {
    if (this.view?.mode === "event") {
      this.label({ title: "THIS.CARDS · DOT BLUFF" }, -0.78, -0.98, 2.55, 0.19);
    } else if (this.view) {
      this.button("home", { title: "GAMES" }, -1.83, -0.98, 0.55, 0.19, () => { this.selected = null; this.rebuild(); });
      this.button("game-clash", { title: "DOT CLASH" }, -0.91, -0.98, 1.12, 0.19, () => { this.selected = "dot-clash"; this.rebuild(); }, false, this.selected === "dot-clash");
      this.button("game-bluff", { title: "DOT BLUFF" }, 0.3, -0.98, 1.12, 0.19, () => { this.selected = "dot-bluff"; this.rebuild(); }, false, this.selected === "dot-bluff");
    }
    this.button("deck", { title: "CARDS" }, 1.25, -0.98, 0.56, 0.19, () => { this.folio = { kind: "deck" }; this.readingPage = 0; this.rebuild(); });
    this.button("rules", { title: "RULES" }, 1.88, -0.98, 0.56, 0.19, () => { this.folio = { kind: "rules" }; this.readingPage = 0; this.rebuild(); });
  }
  private home(): void {
    this.status = "Click a game box. Play with coworkers, or choose computer opponents.";
    this.label({ title: "A seat at the table.", subtitle: "Two games. Twelve creatures. Your next move.", size: 63 }, 0, -0.62, 3.7, 0.35);
    for (const [index, game] of (["dot-clash", "dot-bluff"] as const).entries()) {
      const x = index ? 1.06 : -1.06;
      this.box(this.content, 1.86, 0.032, 1.19, index ? "#293e43" : "#3f4535", x, 0.005, 0.15);
      this.card(index ? "back" : "dotsprout", x - 0.26, 0.02, 0.31, `box-${game}`, () => { this.selected = game; this.rebuild(); }, -0.12);
      this.card(index ? "dotterault" : "dotember", x + 0.19, 0.01, 0.31, `box-top-${game}`, () => { this.selected = game; this.rebuild(); }, 0.15, 0.065);
      this.button(`choose-${game}`, { title: CARD_GAMES[game].title, subtitle: index ? "Bluff. Believe. Read the room." : "Charge. Evolve. Clash." }, x, 0.56, 1.64, 0.27, () => { this.selected = game; this.rebuild(); });
    }
    this.label({ title: "Click cards to inspect • H for rules", subtitle: "A computer game stays private; office tables are shared." }, -0.39, 0.99, 3.2, 0.16);
    this.button("stand", { title: "STAND UP" }, 1.72, 0.99, 0.78, 0.17, this.options.exit);
  }
  private lobbyFooter(game: CardGameId, table: ClashView | BluffView): void {
    if (this.view?.mode === "event") return;
    const self = table.players.find((player) => player.id === this.selfId);
    const occupied = this.occupiedGame();
    const solo = this.view?.mode === "solo";
    const active = table.phase !== "lobby" && table.phase !== "finished";
    if (!self) {
      const elsewhere = !solo && occupied && occupied !== game;
      this.button("join-office", { title: solo ? "OFFICE MODE" : "JOIN OFFICE GAME", subtitle: solo ? "Return to shared games" : `${table.players.length}/${CARD_GAMES[game].maxPlayers} seated` }, -0.98, 0.91, 1.55, 0.25,
        () => { if (solo) this.send({ game, action: "office" }); else this.send({ game, action: "join" }); }, Boolean(elsewhere || active || table.players.length >= CARD_GAMES[game].maxPlayers));
      this.button("play-solo", { title: "PLAY COMPUTER", subtitle: game === "dot-clash" ? "You + one computer" : "You + two computers" }, 0.72, 0.91, 1.55, 0.25,
        () => this.send({ game, action: "solo" }), Boolean(!solo && occupied));
      if (elsewhere) this.label({ title: "Leave your other match before joining this one." }, 0, 0.67, 3.2, 0.15);
    } else if (!active) {
      const ready = table.players.length >= CARD_GAMES[game].minPlayers && table.players.every((player) => player.connected);
      const host = table.hostId === this.selfId;
      const action = table.phase === "finished" ? "PLAY AGAIN" : solo ? "START VS COMPUTER" : "START MATCH";
      this.button("commit", { title: host ? action : "WAITING FOR HOST", subtitle: host ? ready ? "Everyone is ready" : "Waiting for more players" : `Host: ${nameOf(table.players, table.hostId)}` }, 0.1, 0.91, 2.0, 0.25,
        () => this.send({ game, action: table.phase === "finished" ? "rematch" : "start" }), !ready || !host, true);
    }
    if (self || occupied) this.button("leave-match", { title: solo ? "OFFICE MODE" : "LEAVE MATCH" }, -1.79, 1.09, 0.7, 0.15,
      () => this.send({ game: occupied ?? game, action: solo ? "office" : "leave" }));
    this.button("stand", { title: "STAND UP" }, 1.83, 1.09, 0.65, 0.15, this.options.exit);
  }
  private lobbyRoster(players: CardPlayerView[]): string {
    return players.length ? players.map((player) => `${player.name}${player.id === this.selfId ? " (you)" : ""}${!player.connected ? " · away" : ""}`).join("  /  ") : "No players yet — take the first seat.";
  }
  private clash(table: ClashView): void {
    const self = table.players.find((player) => player.id === this.selfId);
    const solo = this.view?.mode === "solo";
    if (solo) this.robots(table.players);
    if (table.phase === "lobby") {
      this.label({ title: "Choose your creature family", subtitle: solo ? "PRIVATE TABLE · COMPUTER OPPONENT" : "OFFICE TABLE · 2–4 PLAYERS" }, -0.12, -0.63, 3.7, 0.28);
      CARD_FAMILIES.forEach((family, index) => {
        const x = (index - 1.5) * 1.02;
        const owner = table.players.find((player) => player.family === family);
        const mine = owner?.id === this.selfId;
        const card = getFamilyCard(family, 0);
        this.card(card.id, x, -0.05, 0.43);
        this.label({ title: FAMILY_LABELS[family], subtitle: SPECIAL[family], accent: FAMILY_COLORS[family] }, x, -0.48, 0.92, 0.16);
        this.button(`family-${family}`, { title: mine ? "YOUR FAMILY" : owner && !owner.isComputer ? owner.name : `CHOOSE ${FAMILY_LABELS[family].toUpperCase()}` }, x, 0.39, 0.92, 0.17,
          () => this.send({ game: "dot-clash", action: "family", family }), !self || mine || Boolean(owner && !owner.isComputer), mine);
      });
      this.label({ title: this.lobbyRoster(table.players), subtitle: "Cards lift when you point at them. Click to inspect." }, 0, 0.63, 3.8, 0.18);
      this.status = self ? "Choose your family on the table, then start the match." : "Join the shared office game, or play alone against the computer.";
      this.lobbyFooter("dot-clash", table); return;
    }
    const opponents = table.players.filter((player) => player.id !== this.selfId);
    if (!opponents.some((player) => player.id === this.targetId)) this.targetId = opponents[0]?.id ?? "";
    this.label({ title: table.phase === "finished" ? this.winnerTitle(table.winners, table.players) : `DOT CLASH · ROUND ${table.round} / ${CLASH_RULES.maxRounds}`,
      subtitle: table.phase === "choosing" ? "Choose in secret. Moves resolve together." : table.phase === "reveal" ? "All moves are revealed." : "The arena settles. Ready for another match?" }, -0.3, -0.65, 3.45, 0.26);
    this.timerPlaque(table.deadline, table.phase === "choosing" ? "CHOOSE IN" : "NEXT ROUND");
    const count = table.players.length;
    table.players.forEach((player, index) => {
      const x = count === 1 ? 0 : (index - (count - 1) / 2) * Math.min(1.02, 3.4 / count);
      const card = getFamilyCard(player.family, player.stage);
      const mine = player.id === this.selfId;
      this.card(card.id, x, -0.03, 0.42, `inspect-player-${player.id}`);
      this.label({ title: `${player.name}${mine ? " · YOU" : ""}`, subtitle: `${player.score} KO${player.score === 1 ? "" : "s"}  ·  ${player.isComputer ? "COMPUTER" : player.ready ? "LOCKED IN" : !player.connected ? "RECONNECTING" : "CHOOSING"}`, accent: FAMILY_COLORS[player.family] }, x, -0.45, 0.96, 0.19);
      this.label({ title: `${player.hp}/${player.maxHp} HP   ·   ${player.energy} ENERGY`, subtitle: player.weakened ? "Weakened · next hit −2" : `${stageName(player.stage)} · ${clashStats(player.stage).attack} attack`, accent: FAMILY_COLORS[player.family] }, x, 0.36, 0.96, 0.2);
      this.scoreChips(player.score, x + 0.32, -0.2, FAMILY_COLORS[player.family]);
      if (!mine && self && table.phase === "choosing" && !table.myChoice) this.button(`target-${player.id}`, { title: this.targetId === player.id ? "TARGET SELECTED" : "TARGET" }, x, 0.53, 0.7, 0.12,
        () => { this.targetId = player.id; this.rebuild(); }, false, this.targetId === player.id);
    });
    if (table.phase === "choosing" && self && !table.myChoice) {
      MOVES.forEach((move, index) => {
        const subtitle = move === "attack" ? `${clashStats(self.stage).attack} damage` : move === "guard" ? "Block 5 damage" : move === "charge" ? self.stage < 2 ? "+1 energy · evolve at 3" : "+1 energy · maximum 3" : "Costs 2 energy";
        this.button(`move-${move}`, { title: move === "special" ? SPECIAL[self.family] : word(move), subtitle }, (index - 1.5) * 1.01, 0.77, 0.94, 0.22,
          () => { this.move = move; this.rebuild(); }, move === "special" && self.energy < 2, this.move === move);
      });
      const needsTarget = this.move === "attack" || this.move === "special" && self.family !== "plant";
      this.button("commit", { title: `LOCK IN ${this.move.toUpperCase()}` }, 0, 1.03, 1.77, 0.17,
        () => this.send({ game: "dot-clash", action: "choose", roundKey: table.roundKey, move: this.move, ...(needsTarget ? { targetId: this.targetId } : {}) }), !self.connected || this.move === "special" && self.energy < 2 || needsTarget && !this.targetId, true);
      this.status = `Choose a move and target, then lock it in. ${self.energy} energy. Keys 1–4 choose a move; Enter commits.`;
    } else if (table.phase === "choosing") {
      this.label({ title: table.myChoice ? `${word(table.myChoice.move)} locked in` : "Watching the table", subtitle: "Other moves stay secret until everyone has chosen." }, 0, 0.79, 3.7, 0.3);
      this.status = table.myChoice ? "Your move is locked in. Waiting for the other players." : "This match is underway. You can watch and join the next game.";
    } else if (table.phase === "reveal") {
      const lines = table.reveal?.events ?? [];
      this.paperText(lines.join("\n"), 0, 0.78, 3.9, 0.38, 25, false);
      this.status = lines.join(" ");
    } else this.status = this.winnerTitle(table.winners, table.players);
    this.lobbyFooter("dot-clash", table);
  }
  private bluff(table: BluffView): void {
    const self = table.players.find((player) => player.id === this.selfId);
    const solo = this.view?.mode === "solo";
    if (solo) this.robots(table.players);
    if (table.phase === "lobby") {
      this.label({ title: "A straight face. A secret card.", subtitle: solo ? "PRIVATE TABLE · TWO COMPUTER OPPONENTS" : "OFFICE TABLE · 3–8 PLAYERS" }, 0, -0.63, 3.9, 0.3);
      this.card("back", -1.36, 0.04, 0.47, undefined, undefined, -0.08);
      this.deck(-1.84, 0.25, 0.21);
      this.label({ title: '“I have Dotwrath.”', subtitle: "Maybe. Maybe not.", size: 58 }, 0.53, -0.22, 2.35, 0.43);
      this.label({ title: "BELIEVE — OR CALL BLUFF", subtitle: "+1 per correct vote · +1 per player fooled" }, 0.53, 0.21, 2.35, 0.25);
      this.label({ title: this.lobbyRoster(table.players), subtitle: "Everyone gets two turns as speaker." }, 0, 0.62, 3.8, 0.21);
      this.status = self ? "Ready when you are. Start the match to receive a private card." : "Join coworkers, or play a private game against two computers.";
      this.lobbyFooter("dot-bluff", table); return;
    }
    const speaker = table.speakerId === this.selfId;
    const actual = table.reveal?.cardId ?? table.privateCardId;
    const phase = table.phase;
    const event = this.view?.mode === "event";
    this.label({ title: phase === "finished" ? event ? "TABLE COMPLETE" : this.winnerTitle(table.winners, table.players) : `DOT BLUFF · TURN ${table.round} / ${table.totalRounds}`,
      subtitle: phase === "finished" && event ? "Waiting for the office-wide results" : `${nameOf(table.players, table.speakerId)} ${speaker ? "· YOU ARE SPEAKING" : "is speaking"}` }, -0.3, -0.65, 3.45, 0.26);
    this.timerPlaque(table.deadline, phase === "claiming" ? "CLAIM IN" : phase === "voting" ? "VOTE IN" : "NEXT TURN");
    const scoreText = table.players.map((player) => `${player.name.replace(" · Computer", " CPU")}: ${player.score}`).join("   /   ");
    this.label({ title: scoreText }, 0, -0.44, 3.95, 0.12);
    if (phase === "claiming" && speaker) {
      this.card(actual ?? "back", -1.67, 0.05, 0.44);
      this.label({ title: "YOUR PRIVATE CARD", subtitle: "Only you can see it" }, -1.62, 0.49, 0.94, 0.17);
      this.claimId ??= table.privateCardId;
      CARD_CATALOG.forEach((card, index) => {
        const col = index % 4, row = Math.floor(index / 4), x = -0.69 + col * 0.76, z = -0.18 + row * 0.32;
        this.button(`claim-${card.id}`, { title: card.name, subtitle: `${FAMILY_LABELS[card.family]} · ${stageName(card.stage)}`, accent: FAMILY_COLORS[card.family] }, x, z, 0.7, 0.26,
          () => { this.claimId = card.id; this.rebuild(); }, false, this.claimId === card.id);
      });
      this.button("commit", { title: `CLAIM “${this.claimId ? CARD_BY_ID[this.claimId].name.toUpperCase() : "…"}”`, subtitle: "Tell the truth, or choose a different creature" }, 0.47, 0.92, 2.85, 0.25,
        () => { if (this.claimId) this.send({ game: "dot-bluff", action: "claim", roundKey: table.roundKey, cardId: this.claimId }); }, !this.claimId, true);
      this.status = "Your private card is on the left. Choose the name you want to claim, then confirm. You may tell the truth or bluff.";
    } else {
      this.card(actual ?? "back", -1.53, 0.13, 0.48);
      this.label({ title: table.reveal ? "ACTUAL CARD" : actual ? "YOUR PRIVATE CARD" : "FACE DOWN", subtitle: table.reveal ? CARD_BY_ID[table.reveal.cardId].name : "Identity stays secret" }, -1.53, 0.61, 1.02, 0.18);
      if (phase === "claiming") {
        this.label({ title: `${nameOf(table.players, table.speakerId)} has a secret.`, subtitle: "Wait for the claim, then read the room." }, 0.6, 0.1, 2.65, 0.5);
        this.status = "The speaker is choosing a claim. Their card is hidden from everyone else.";
      } else {
        const claim = table.claimId && CARD_BY_ID[table.claimId];
        this.label({ title: `“I have ${claim?.name ?? "a card"}.”`, subtitle: `${nameOf(table.players, table.speakerId)} CLAIMS`, size: 55 }, 0.6, -0.07, 2.65, 0.39);
        if (claim) this.button("inspect-claim", { title: "INSPECT THE CLAIMED CREATURE" }, 0.6, 0.21, 2.15, 0.14, () => this.openCard(claim.id));
        if (phase === "voting") {
          if (self && !speaker && table.myVote === null) {
            this.button("vote-believe", { title: "BELIEVE", subtitle: "That is their real card" }, -0.12, 0.57, 1.28, 0.32, () => this.send({ game: "dot-bluff", action: "vote", roundKey: table.roundKey, believe: true }));
            this.button("vote-bluff", { title: "BLUFF", subtitle: "They are making it up" }, 1.3, 0.57, 1.28, 0.32, () => this.send({ game: "dot-bluff", action: "vote", roundKey: table.roundKey, believe: false }));
            this.status = "Believe the claim, or call the bluff. Your vote stays secret until reveal.";
          } else {
            this.label({ title: speaker ? "Keep your poker face." : table.myVote !== null ? `You voted ${table.myVote ? "BELIEVE" : "BLUFF"}.` : "Watching the votes", subtitle: "Waiting for the other players. Votes stay secret." }, 0.6, 0.53, 2.65, 0.33);
            this.status = speaker ? "The other players are voting. Their choices are secret." : "Your vote is locked in. Waiting for the reveal.";
          }
        } else if (table.reveal) {
          const reveal = table.reveal;
          const fooled = reveal.votes.filter((vote) => vote.correct === false).length;
          this.label({ title: reveal.truthful ? "THEY TOLD THE TRUTH" : "IT WAS A BLUFF!", subtitle: `${nameOf(table.players, reveal.speakerId)} earns ${fooled} for fooled votes`, accent: C.gold }, 0.6, 0.49, 2.65, 0.26);
          const votes = reveal.votes.map((vote) => `${nameOf(table.players, vote.id)}: ${vote.vote === null ? "no vote" : vote.vote ? "Believe" : "Bluff"} ${vote.correct === true ? "+1" : "+0"}`).join("  /  ");
          this.label({ title: votes }, 0.5, 0.71, 2.95, 0.13);
          this.status = `${reveal.truthful ? "Truth" : "Bluff"}. The actual card was ${CARD_BY_ID[reveal.cardId].name}. ${votes}`;
        }
      }
    }
    this.lobbyFooter("dot-bluff", table);
    if (phase === "finished") this.status = event ? "Your table is done. The results will appear when all tables finish." :
      `${this.winnerTitle(table.winners, table.players)} ${table.hostId === this.selfId ? "Choose Play Again for a rematch." : "The host can start a rematch."}`;
  }
  private winnerTitle(winners: string[], players: CardPlayerView[]): string {
    const names = winners.map((id) => nameOf(players, id));
    return names.length ? `${names.join(" & ")} ${names.length === 1 ? "wins!" : "win!"}` : "Match complete";
  }

  /** Typeset at a readable screen size; overflow becomes another page, never smaller type. */
  private readingPaper(title: string, subtitle: string, sections: ReadingSection[], x: number, z: number, w: number, d: number): void {
    const group = new THREE.Group(); group.position.set(x, 0.103, z); this.content.add(group);
    this.box(group, w, 0.016, d, C.cream);
    const { context, texture } = this.canvas(w, d);
    const width = context.canvas.width, height = context.canvas.height;
    const font = this.reader.font, padding = font * 0.6;
    const wrap = (text: string, size: number, weight = 400) => {
      context.font = `${weight} ${size}px system-ui, sans-serif`;
      const lines: string[] = [];
      for (const paragraph of text.split("\n")) {
        let line = "";
        for (const word of paragraph.split(" ")) {
          const next = line ? `${line} ${word}` : word;
          if (context.measureText(next).width > width - padding * 2 && line) { lines.push(line); line = word; }
          else line = next;
        }
        lines.push(line);
      }
      return lines;
    };
    const titleSize = font * 1.3, subtitleSize = font * 0.76;
    const titleLines = wrap(title, titleSize, 700), subtitleLines = wrap(subtitle, subtitleSize);
    const contentTop = padding + titleLines.length * titleSize * 1.15 + subtitleLines.length * subtitleSize * 1.4 + font * 0.5;
    const capacity = height - contentTop - padding;
    type Line = { text: string; heading: boolean; height: number };
    const pages: Line[][] = [[]];
    let used = 0;
    for (const section of sections) {
      const headingLines = wrap(section.heading, font * 0.78, 700).map((text) => ({ text, heading: true, height: font * 1.05 }));
      const bodyLines = wrap(section.text, font).map((text) => ({ text, heading: false, height: font * 1.32 }));
      const sectionLines = [...headingLines, ...bodyLines, { text: "", heading: false, height: font * 0.4 }];
      const total = sectionLines.reduce((sum, line) => sum + line.height, 0);
      if (used && (total <= capacity ? used + total > capacity : used + (headingLines.length + 1) * font * 1.32 > capacity)) {
        pages.push([]); used = 0;
      }
      for (const line of sectionLines) {
        if (!line.text && (!used || used + line.height > capacity)) continue;
        if (used + line.height > capacity && pages[pages.length - 1].length) { pages.push([]); used = 0; }
        pages[pages.length - 1].push(line); used += line.height;
      }
    }
    this.readingPages = pages.length;
    this.readingPage = Math.min(this.readingPage, pages.length - 1);
    context.fillStyle = "#fff8e9"; context.fillRect(0, 0, width, height);
    context.textAlign = "left"; context.textBaseline = "top";
    let cursor = padding;
    context.fillStyle = C.ink; context.font = `700 ${titleSize}px system-ui, sans-serif`;
    for (const line of titleLines) { context.fillText(line, padding, cursor); cursor += titleSize * 1.15; }
    context.fillStyle = "#566653"; context.font = `400 ${subtitleSize}px system-ui, sans-serif`;
    for (const line of subtitleLines) { context.fillText(line, padding, cursor); cursor += subtitleSize * 1.4; }
    context.fillStyle = "#d8c7a4"; context.fillRect(padding, contentTop - font * 0.24, width - padding * 2, 2);
    cursor = contentTop;
    for (const line of pages[this.readingPage]) {
      context.fillStyle = line.heading ? "#806139" : "#24372e";
      context.font = `${line.heading ? 700 : 400} ${font * (line.heading ? 0.78 : 1)}px system-ui, sans-serif`;
      context.fillText(line.text, padding, cursor); cursor += line.height;
    }
    this.inkMesh(group, w, d, texture, 0.01);
  }

  private readerButton(id: string, title: string, x: number, z: number, width: number, run: () => void, disabled = false, selected = false): void {
    this.button(id, { title, size: this.reader.font * 0.82 }, x, z, width, 0.2, run, disabled, selected);
  }
  private turnReadingPage(delta: number): void {
    this.readingPage = THREE.MathUtils.clamp(this.readingPage + delta, 0, this.readingPages - 1);
    this.rebuild();
  }
  private readerPager(z: number): void {
    const w = this.reader.width;
    this.readerButton("reader-previous", "← Previous", -w / 2 + 0.64, z, 1.02, () => this.turnReadingPage(-1), this.readingPage === 0);
    this.label({ title: `${this.readingPage + 1} / ${this.readingPages}`, size: this.reader.font * 0.8 }, 0, z, 0.65, 0.2, 0.15);
    this.readerButton("reader-next", "Next →", w / 2 - 0.64, z, 1.02, () => this.turnReadingPage(1), this.readingPage === this.readingPages - 1);
  }
  private buildFolio(): void {
    if (!this.folio) return;
    const { width: w, height: h, portrait } = this.reader;
    this.readingPages = 1;
    this.box(this.content, w, 0.045, h, "#55462f", 0, 0.06, 0);
    this.box(this.content, w - 0.07, 0.012, h - 0.07, C.gold, 0, 0.085, 0);
    const navWidth = (w - 0.32) / 3;
    const navZ = -h / 2 + 0.17;
    this.readerButton("close-folio", "Back to table", -navWidth - 0.035, navZ, navWidth, () => { this.folio = null; this.rebuild(); });
    this.readerButton("folio-deck", "All cards", 0, navZ, navWidth, () => { this.folio = { kind: "deck" }; this.readingPage = 0; this.rebuild(); }, false, this.folio.kind === "deck");
    this.readerButton("folio-rules", "Rule book", navWidth + 0.035, navZ, navWidth, () => { this.folio = { kind: "rules" }; this.readingPage = 0; this.rebuild(); }, false, this.folio.kind === "rules");
    if (this.folio.kind === "deck") {
      const columns = portrait ? 2 : 4, perPage = columns * 3;
      this.readingPages = Math.ceil(CARD_CATALOG.length / perPage);
      this.readingPage = Math.min(this.readingPage, this.readingPages - 1);
      const cellWidth = (w - 0.2) / columns, cellHeight = (h - 0.66) / 3;
      CARD_CATALOG.slice(this.readingPage * perPage, (this.readingPage + 1) * perPage).forEach((card, index) => {
        const x = (index % columns - (columns - 1) / 2) * cellWidth;
        const z = -h / 2 + 0.37 + (Math.floor(index / columns) + 0.5) * cellHeight;
        const cardWidth = Math.min(cellWidth * 0.54, (cellHeight - 0.2) / 1.5);
        this.card(card.id, x, z - 0.095, cardWidth, `deck-card-${card.id}`, undefined, 0, 0.145);
        this.readerButton(`deck-inspect-${card.id}`, card.name, x, z + cellHeight / 2 - 0.12, cellWidth - 0.08, () => this.openCard(card.id));
      });
      this.readerPager(h / 2 - 0.16);
      this.raiseFolio();
      this.status = "Twelve creatures, four families. Choose a card to read its properties."; return;
    }
    const tabZ = -h / 2 + 0.41, tabWidth = (w - 0.34) / 2;
    const pageTop = -h / 2 + 0.56, pageBottom = h / 2 - 0.54;
    const pageDepth = pageBottom - pageTop, pageZ = (pageTop + pageBottom) / 2;
    if (this.folio.kind === "rules") {
      this.readerButton("rules-clash", "Dot Clash", -tabWidth / 2 - 0.025, tabZ, tabWidth, () => { this.folioPage = 0; this.readingPage = 0; this.rebuild(); }, false, this.folioPage === 0);
      this.readerButton("rules-bluff", "Dot Bluff", tabWidth / 2 + 0.025, tabZ, tabWidth, () => { this.folioPage = 1; this.readingPage = 0; this.rebuild(); }, false, this.folioPage === 1);
      const clash = this.folioPage === 0;
      const sections: ReadingSection[] = clash ? [
        { heading: "CHOOSE A MOVE", text: "Pick a creature family. Each round, secretly choose a move and lock it in. Everyone’s moves resolve together." },
        { heading: "ATTACK / GUARD", text: "Attack deals 3 / 5 / 7 damage at Basic / Stage 1 / Stage 2. Guard blocks 5 damage." },
        { heading: "CHARGE / SPECIAL", text: "Charge gains 1 energy. At 3 energy, evolve and gain 4 HP, up to Stage 2. Specials cost 2 energy: Plant heals, Fire hits harder, Water blocks, Electric weakens." },
        { heading: "KNOCKOUTS & WINNING", text: "Each player who damages a knocked-out creature earns 1 point. That creature resets. First to 3 points wins, or the highest score after 12 rounds." },
        { heading: "AT THE TABLE", text: "Missing a move automatically guards. Press 1–4 to choose a move and Enter to lock it in. Inspect cards to read their special effects." },
      ] : [
        { heading: "1 · CLAIM", text: "The speaker draws a private card and claims a creature name. Tell the truth, or choose another creature and bluff." },
        { heading: "2 · VOTE", text: "Everyone else secretly chooses Believe or Bluff. The real card and all votes are then revealed." },
        { heading: "3 · SCORE", text: "Each correct voter earns 1 point. The speaker earns 1 point for each incorrect vote. A missed vote gives nobody points." },
        { heading: "4 · WIN", text: `Everyone speaks ${this.view?.mode === "event" ? "once" : "twice"}. The highest score wins; tied players share the victory.` },
        { heading: "AT THE TABLE", text: "If the speaker runs out of time, their real card is claimed automatically. Computers cannot see your hidden card or votes." },
      ];
      this.readingPaper(clash ? "Dot Clash" : "Dot Bluff", clash ? "2–4 players · or you + one computer" : "3–8 players · or you + two computers", sections, 0, pageZ, w - 0.26, pageDepth);
      this.readerPager(h / 2 - 0.37);
      this.label({ title: "Read at your pace · Esc returns to the table", size: this.reader.font * 0.72 }, 0, h / 2 - 0.13, w - 0.3, 0.16, 0.15);
      this.raiseFolio();
      this.status = `${clash ? "Dot Clash" : "Dot Bluff"} rules · Page ${this.readingPage + 1} of ${this.readingPages}.`; return;
    }
    const card = CARD_BY_ID[this.folio.cardId], stats = clashStats(card.stage);
    this.readerButton("folio-game-properties", "Game stats", -tabWidth / 2 - 0.025, tabZ, tabWidth, () => { this.folioPage = 0; this.readingPage = 0; this.rebuild(); }, false, this.folioPage === 0);
    this.readerButton("folio-printed-properties", "Printed card", tabWidth / 2 + 0.025, tabZ, tabWidth, () => { this.folioPage = 1; this.readingPage = 0; this.rebuild(); }, false, this.folioPage === 1);
    const printed = this.folioPage === 1;
    const sections: ReadingSection[] = printed ? [
      { heading: `ABILITY · ${card.originalAbility.name}`, text: card.originalAbility.text },
      { heading: `ATTACK · ${card.originalAttack.name}`, text: card.originalAttack.text },
      { heading: "WEAKNESS / RESISTANCE / RETREAT", text: `${card.originalWeakness.type} ×${card.originalWeakness.multiplier} weakness · ${card.originalResistance.type} −${card.originalResistance.reduction} resistance\nRetreat: ${card.originalRetreatCost} Colorless Energy` },
    ] : [
      { heading: "DOT CLASH", text: `${stats.maxHp} HP · ${stats.attack} attack damage` },
      { heading: `SPECIAL · ${SPECIAL[card.family]}`, text: `${specialText(card.family, card.stage)} Costs 2 energy.` },
      { heading: "MEET THE CREATURE", text: card.description },
      { heading: "DOT BLUFF", text: "Use this creature’s name as your claim. Its printed ability and attack are reference information." },
    ];
    const showArt = !portrait && !printed;
    if (showArt) {
      this.card(card.id, -w / 2 + 0.65, pageZ - 0.08, 0.79, "folio-art", () => {}, 0, 0.145);
      this.label({ title: FAMILY_LABELS[card.family], subtitle: stageName(card.stage), accent: FAMILY_COLORS[card.family], size: this.reader.font * 0.8 }, -w / 2 + 0.65, pageZ + 0.68, 1.05, 0.23, 0.13);
    }
    const paperWidth = w - (showArt ? 1.5 : 0.26), paperX = showArt ? 0.6 : 0;
    this.readingPaper(card.name, `${FAMILY_LABELS[card.family]} · ${stageName(card.stage)}${printed ? ` · ${card.originalHp} printed HP` : " · Game properties"}`, sections, paperX, pageZ, paperWidth, pageDepth);
    this.readerPager(h / 2 - 0.37);
    const evolutionWidth = (w - 0.34) / 3;
    CARD_CATALOG.filter((entry) => entry.family === card.family).forEach((entry, index) => {
      this.readerButton(`evolution-${entry.id}`, entry.name, (index - 1) * (evolutionWidth + 0.035), h / 2 - 0.13, evolutionWidth, () => this.openCard(entry.id), false, entry.id === card.id);
    });
    this.raiseFolio();
    this.status = `${card.name} · ${printed ? "Original printed effects · reference only" : "Game properties"} · Page ${this.readingPage + 1} of ${this.readingPages}.`;
  }

  private raiseFolio(): void {
    const rig = new THREE.Group(); rig.name = "held-card-reference";
    for (const part of [...this.content.children]) {
      const lift = this.lifts.find((entry) => entry.group === part);
      if (lift && !lift.card) { part.position.y = 0.15; lift.y = 0.15; }
      rig.add(part);
    }
    // Bypass content's nonuniform table scales, including the side-seat layout.
    this.group.add(rig);
    this.folioRig = rig;
  }
}
