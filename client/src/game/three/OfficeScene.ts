import * as THREE from "three";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import {
  OFFICE_LEVELS,
  distance,
  nearestNpc,
  nearestStation,
  slideMove,
  stationById,
  type NpcDef,
  type StationDef,
} from "@shared/world";
import {
  GROUND_FLOOR,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  TASK_REWARD,
  type Direction,
  type FloorId,
} from "@shared/constants";
import type {
  ChatMessage,
  CorrectionPayload,
  EmoteEventPayload,
  FxPayload,
  TaskStartedPayload,
} from "@shared/protocol";
import { useGame } from "../../store";
import { bus } from "../bus";
import { inputState } from "../input";
import { net } from "../net";
import { Avatar3D } from "./Avatar3D";
import { AVATAR_LOOKS, lookForPreset } from "./avatarConfigs";
import { buildOffice, type OfficeBuild } from "./buildOffice";
import { loadOfficeMaterials, type OfficeMaterials } from "./officeAssets";

const CAMERA = {
  minPitch: 0.46,
  maxPitch: 1.02,
  minDistance: 6.2,
  maxDistance: 12.6,
  maxYaw: 0.82,
};
const GAME_DISTANCE = 9.6;
const GAME_PITCH = 0.6;
const COPIER = stationById("copier")!;

const WATER_GOSSIP = [
  "Did you hear the branch might merge with Stamford?",
  "I heard someone put a stapler in Jell-O. Again.",
  "The microwave has a sign now. A strongly worded one.",
  "There's a birthday cake in the break room. Nobody knows whose.",
  "Dwight measured the parking spaces. With a tape measure.",
  "The thermostat is set to seventy-two. That's a war crime.",
];

const CONFERENCE_LINES = [
  "The conference room is empty. Someone definitely booked it.",
  "A meeting that could have been an email. Naturally.",
  "I think the projector is broken. Or haunted.",
];

const BREAK_LINES = [
  "Someone took the last of the coffee. Again.",
  "The fridge has reached a point of no return.",
  "I'm not saying it was Kevin. I'm just saying.",
];

interface RemoteEntry {
  avatar: Avatar3D;
  targetX: number;
  targetZ: number;
  dir: Direction;
  moving: boolean;
  connected: boolean;
}

interface CameraState {
  target: THREE.Vector3;
  position: THREE.Vector3;
}

interface Confetti {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface Steam {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface FloatLabel {
  object: CSS2DObject;
  element: HTMLDivElement;
  life: number;
}

function angleForDirection(direction: Direction): number {
  if (direction === "up") return Math.PI;
  if (direction === "left") return -Math.PI / 2;
  if (direction === "right") return Math.PI / 2;
  return 0;
}

function directionForAngle(angle: number): Direction {
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  if (Math.abs(s) > Math.abs(c)) return s > 0 ? "right" : "left";
  return c > 0 ? "down" : "up";
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * The live 3D office. One scene persists across the lobby and the game:
 * cinematic preview before joining, third-person follow afterwards.
 */
export class OfficeScene {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labelRenderer: CSS2DRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly clock = new THREE.Clock();
  private readonly raycaster = new THREE.Raycaster();
  private readonly cameraTargetState: CameraState = {
    target: new THREE.Vector3(0.4, 1.2, 2.4),
    position: new THREE.Vector3(0, 8, 14),
  };
  private readonly cameraTarget = new THREE.Vector3(0.4, 1.2, 2.4);
  private readonly cameraPosition = new THREE.Vector3(0, 8, 14);

  private materials!: OfficeMaterials;
  private floor: FloorId = GROUND_FLOOR;
  private readonly offices = new Map<FloorId, OfficeBuild>();
  private occluders: THREE.Mesh[] = [];
  private local: Avatar3D | null = null;
  private readonly remotes = new Map<string, RemoteEntry>();
  private readonly npcs = new Map<string, Avatar3D>();
  private readonly npcDefs = new Map<string, NpcDef>();
  private readonly offs: Array<() => void> = [];

  private localX = 0;
  private localZ = 0;
  private localDir: Direction = "up";
  private localMoving = false;
  private localAngle = Math.PI;
  private cameraYaw = 0;
  private cameraPitch = GAME_PITCH;
  private cameraDistance = GAME_DISTANCE;
  private previewTime = 0;
  private dragging = false;
  private dragPointerId = -1;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private keys = new Set<string>();

  private lastSendAt = 0;
  private lastSentX = 0;
  private lastSentZ = 0;
  private lastSentDir: Direction = "up";
  private lastSentMoving = false;
  private lastPromptAt = 0;
  private lastInteractAt = 0;
  private lastFootstepAt = 0;

  private taskMarker: THREE.Group | null = null;
  private taskRing: THREE.Mesh | null = null;
  private taskBadge: CSS2DObject | null = null;
  private taskBadgeEl: HTMLDivElement | null = null;
  private taskBadgeIcon: HTMLSpanElement | null = null;
  private taskBadgeOwner: HTMLSpanElement | null = null;

  private dust: THREE.Points | null = null;
  private dustBase: Float32Array | null = null;
  private readonly confetti: Confetti[] = [];
  private readonly steam: Steam[] = [];
  private readonly floatLabels: FloatLabel[] = [];

  private running = false;
  private disposed = false;
  private frame = 0;
  private ready = false;
  private resizeObserver: ResizeObserver | null = null;
  private ambientTimer = 0;

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene.background = new THREE.Color(0x141c1d);
    this.scene.fog = new THREE.FogExp2(0x141c1d, 0.006);

    this.camera = new THREE.PerspectiveCamera(
      42,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      90,
    );
    this.camera.position.copy(this.cameraPosition);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.16;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.touchAction = "none";
    this.container.appendChild(this.renderer.domElement);

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.domElement.style.position = "absolute";
    this.labelRenderer.domElement.style.inset = "0";
    this.labelRenderer.domElement.style.pointerEvents = "none";
    this.labelRenderer.domElement.style.overflow = "hidden";
    this.labelRenderer.domElement.className = "scene-label-layer";
    this.container.appendChild(this.labelRenderer.domElement);
  }

  async start(): Promise<void> {
    try {
      this.materials = await loadOfficeMaterials();
      if (this.disposed) return;
      this.showFloor(GROUND_FLOOR);
      this.createTaskMarker();
      this.createDust();
      this.bindBus();
      this.bindInput();
      this.resize();

      this.cameraTarget.copy(this.cameraTargetState.target);
      this.cameraPosition.set(0.3, 10.6, 14.6);
      this.camera.position.copy(this.cameraPosition);
      this.camera.lookAt(this.cameraTarget);
      this.cameraTargetState.position.copy(this.cameraPosition);
      this.cameraTargetState.target.copy(this.cameraTarget);

      this.running = true;
      this.clock.start();
      this.emitReady();
      this.animate();

      this.ambientTimer = window.setInterval(() => this.ambientBark(), 26_000);
    } catch (error) {
      console.error("[office3d] failed to start", error);
      bus.emit("toast", {
        text: "The 3D office failed to load. Check the console and refresh.",
        tone: "warn",
      });
      this.emitReady();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    cancelAnimationFrame(this.frame);
    window.clearInterval(this.ambientTimer);
    this.resizeObserver?.disconnect();
    this.unbindInput();

    for (const off of this.offs) off();
    this.offs.length = 0;

    this.local?.destroy();
    this.local = null;
    for (const entry of this.remotes.values()) entry.avatar.destroy();
    this.remotes.clear();
    for (const npc of this.npcs.values()) npc.destroy();
    this.npcs.clear();

    if (this.taskMarker) {
      this.taskMarker.removeFromParent();
      this.taskBadgeEl?.remove();
      this.taskMarker = null;
    }
    if (this.dust) {
      this.dust.geometry.dispose();
      (this.dust.material as THREE.PointsMaterial).dispose();
      this.dust.removeFromParent();
    }
    this.clearFloorEffects();

    const materials = new Set(this.materials?.allMaterials);
    const textures = new Set(this.materials?.allTextures);
    for (const office of this.offices.values()) {
      office.group.removeFromParent();
      office.group.traverse((child) => {
        if (child instanceof THREE.DirectionalLight || child instanceof THREE.PointLight) child.dispose();
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          const meshMaterials = Array.isArray(child.material) ? child.material : [child.material];
          for (const material of meshMaterials) materials.add(material);
        } else if (child instanceof THREE.Sprite) {
          materials.add(child.material);
        }
      });
    }
    this.offices.clear();
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
      material.dispose();
    }
    for (const texture of textures) texture.dispose();

    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labelRenderer.domElement.remove();
  }

  // -----------------------------------------------------------------------
  private animate = (): void => {
    if (!this.running) return;
    this.frame = requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, this.clock.getDelta());
    const time = performance.now();
    this.previewTime += dt;

    this.syncPlayers();
    this.updateLocal(dt, time);
    this.updateRemotes(dt, time);
    this.updateNpcs(dt);
    this.updatePrompt(time);
    this.updateTaskMarker();
    this.updateDust(time);
    this.updateEffects(dt);
    this.updateCamera(dt);

    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  };

  private emitReady(): void {
    if (this.ready) return;
    this.ready = true;
    requestAnimationFrame(() => bus.emit("ready", undefined));
  }

  private showFloor(floor: FloorId): void {
    const current = this.offices.get(this.floor);
    if (current && this.floor === floor) return;
    let office = this.offices.get(floor);
    if (!office) {
      office = buildOffice(this.materials, floor);
      this.offices.set(floor, office);
    }
    current?.group.removeFromParent();
    this.clearFloorEffects();
    for (const npc of this.npcs.values()) npc.destroy();
    this.npcs.clear();
    this.npcDefs.clear();

    this.floor = floor;
    this.occluders = office.occluders;
    this.scene.add(office.group);
    office.group.updateMatrixWorld(true);
    this.lastPromptAt = 0;
    this.lastInteractAt = 0;
    useGame.getState().setPrompt(null);

    for (const npc of OFFICE_LEVELS[floor].npcs) {
      const avatar = new Avatar3D({
        look: AVATAR_LOOKS[npc.variant] ?? AVATAR_LOOKS.manager,
        name: npc.name,
        isNpc: true,
      });
      avatar.setPosition(npc.x, npc.z);
      avatar.setDirection(npc.dir);
      this.scene.add(avatar.root);
      this.npcs.set(npc.id, avatar);
      this.npcDefs.set(npc.id, npc);
    }
  }

  private syncPlayers(): void {
    const state = useGame.getState();
    const view = net.latest;
    const inGame = state.screen === "game";

    if (!inGame || !view) {
      if (this.local || this.remotes.size > 0) this.clearPlayers();
      if (this.floor !== GROUND_FLOOR) this.showFloor(GROUND_FLOOR);
      return;
    }

    const selfId = state.selfId ?? net.selfId;
    const self = view.players.find((player) => player.id === selfId);
    if (self && self.floor !== this.floor) {
      this.showFloor(self.floor);
      this.localX = this.lastSentX = self.x;
      this.localZ = this.lastSentZ = self.y;
      this.localDir = this.lastSentDir = self.dir;
      this.localMoving = this.lastSentMoving = false;
      this.localAngle = angleForDirection(self.dir);
      this.local?.setTargetAngle(this.localAngle);
      this.keys.clear();
    }
    const seen = new Set<string>();

    for (const player of view.players) {
      if (player.id === selfId || player.floor !== this.floor) continue;
      seen.add(player.id);
      let entry = this.remotes.get(player.id);
      if (!entry) {
        const avatar = new Avatar3D({
          look: lookForPreset(player.preset),
          name: player.name,
        });
        avatar.setPosition(player.x, player.y);
        avatar.setDirection(player.dir);
        avatar.setAway(!player.connected);
        this.scene.add(avatar.root);
        entry = {
          avatar,
          targetX: player.x,
          targetZ: player.y,
          dir: player.dir,
          moving: player.moving,
          connected: player.connected,
        };
        this.remotes.set(player.id, entry);
      } else {
        entry.targetX = player.x;
        entry.targetZ = player.y;
        entry.dir = player.dir;
        entry.moving = player.moving;
        if (entry.connected !== player.connected) {
          entry.connected = player.connected;
          entry.avatar.setAway(!player.connected);
        }
      }
    }

    for (const [id, entry] of this.remotes) {
      if (seen.has(id)) continue;
      entry.avatar.destroy();
      this.remotes.delete(id);
    }

    if (!self) {
      if (this.local) {
        this.local.destroy();
        this.local = null;
      }
      return;
    }

    if (!this.local) {
      this.local = new Avatar3D({
        look: lookForPreset(self.preset),
        name: self.name,
        isLocal: true,
      });
      this.local.setPosition(self.x, self.y);
      this.local.setDirection(self.dir);
      this.scene.add(this.local.root);
      this.localX = self.x;
      this.localZ = self.y;
      this.localDir = self.dir;
      this.localAngle = angleForDirection(self.dir);
      this.local.setTargetAngle(this.localAngle);
      this.lastSentX = self.x;
      this.lastSentZ = self.y;
      this.lastSentDir = self.dir;
      this.lastSentMoving = false;
      this.cameraYaw = 0;
      this.cameraPitch = GAME_PITCH;
      this.cameraDistance = GAME_DISTANCE;
    }
  }

  private clearPlayers(): void {
    this.local?.destroy();
    this.local = null;
    for (const entry of this.remotes.values()) entry.avatar.destroy();
    this.remotes.clear();
    useGame.getState().setPrompt(null);
    if (this.taskMarker) this.taskMarker.visible = false;
  }

  private updateLocal(dt: number, time: number): void {
    if (!this.local) return;
    const state = useGame.getState();
    if (state.screen !== "game") return;

    const blocked =
      inputState.typing ||
      Boolean(state.payday || state.inviteOpen || state.emoteWheel || state.rosterOpen || state.elevatorOpen || state.working);

    let forwardInput = 0;
    let rightInput = 0;
    if (!blocked) {
      if (this.keys.has("w") || this.keys.has("arrowup")) forwardInput += 1;
      if (this.keys.has("s") || this.keys.has("arrowdown")) forwardInput -= 1;
      if (this.keys.has("d") || this.keys.has("arrowright")) rightInput += 1;
      if (this.keys.has("a") || this.keys.has("arrowleft")) rightInput -= 1;
      forwardInput += -inputState.joyY;
      rightInput += inputState.joyX;
    }

    const inputLength = Math.hypot(forwardInput, rightInput);
    const moving = inputLength > 0.18;
    if (moving) {
      const forward = new THREE.Vector2(
        -Math.sin(this.cameraYaw),
        -Math.cos(this.cameraYaw),
      );
      const right = new THREE.Vector2(
        Math.cos(this.cameraYaw),
        -Math.sin(this.cameraYaw),
      );
      const moveX = forward.x * forwardInput + right.x * rightInput;
      const moveZ = forward.y * forwardInput + right.y * rightInput;
      const len = Math.hypot(moveX, moveZ);
      if (len > 0.001) {
        const nx = moveX / len;
        const nz = moveZ / len;
        const next = slideMove(
          this.localX,
          this.localZ,
          this.localX + nx * PLAYER_SPEED * dt,
          this.localZ + nz * PLAYER_SPEED * dt,
          PLAYER_RADIUS,
          this.floor,
        );
        this.localX = next.x;
        this.localZ = next.z;
        this.localAngle = Math.atan2(nx, nz);
        this.local.setTargetAngle(this.localAngle);
        this.localDir = directionForAngle(this.localAngle);
        if (time - this.lastFootstepAt > 280) {
          this.lastFootstepAt = time;
          this.spawnFootstepDust(this.localX, this.localZ);
        }
      }
    }
    this.localMoving = moving;
    this.local.setPosition(this.localX, this.localZ);
    this.local.setMoving(moving);
    this.local.tick(dt, time);

    this.sendMove(time);
  }

  private sendMove(time: number): void {
    if (!this.local) return;
    const moved = Math.hypot(this.localX - this.lastSentX, this.localZ - this.lastSentZ);
    const changed =
      moved > 0.025 ||
      this.localDir !== this.lastSentDir ||
      this.localMoving !== this.lastSentMoving;
    if (!changed || time - this.lastSendAt < 50) return;

    net.sendMove({
      floor: this.floor,
      x: round(this.localX),
      y: round(this.localZ),
      dir: this.localDir,
      moving: this.localMoving,
    });
    this.lastSendAt = time;
    this.lastSentX = this.localX;
    this.lastSentZ = this.localZ;
    this.lastSentDir = this.localDir;
    this.lastSentMoving = this.localMoving;
  }

  private updateRemotes(dt: number, time: number): void {
    for (const entry of this.remotes.values()) {
      const avatar = entry.avatar;
      const dx = entry.targetX - avatar.x;
      const dz = entry.targetZ - avatar.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 2.5) {
        avatar.setPosition(entry.targetX, entry.targetZ);
      } else {
        const ease = 1 - Math.exp(-dt * 11);
        avatar.setPosition(avatar.x + dx * ease, avatar.z + dz * ease);
      }
      avatar.setDirection(entry.dir);
      avatar.setMoving(entry.moving || dist > 0.04);
      avatar.tick(dt, time);
    }
  }

  private updateNpcs(dt: number): void {
    const inGame = useGame.getState().screen === "game";
    for (const [id, avatar] of this.npcs) {
      const def = this.npcDefs.get(id);
      if (!def) continue;
      if (
        def.id !== "pam" &&
        inGame &&
        this.local &&
        distance(this.localX, this.localZ, def.x, def.z) < 3.0
      ) {
        avatar.faceToward(this.localX, this.localZ);
      } else {
        avatar.setDirection(def.dir);
      }
      avatar.setMoving(false);
      avatar.tick(dt, performance.now());
    }
  }

  private updatePrompt(time: number): void {
    if (time - this.lastPromptAt < 140) return;
    this.lastPromptAt = time;
    const state = useGame.getState();
    if (
      state.screen !== "game" ||
      !this.local ||
      state.payday ||
      state.inviteOpen ||
      state.emoteWheel ||
      state.rosterOpen ||
      state.elevatorOpen ||
      state.working
    ) {
      state.setPrompt(null);
      return;
    }

    const station = nearestStation(this.localX, this.localZ, this.floor);
    const npc = nearestNpc(this.localX, this.localZ, this.floor);
    const stationChoice = station
      ? {
          id: station.station.id,
          kind: "station" as const,
          label: this.stationLabel(station.station),
          icon: station.station.icon,
          distance: station.distance,
        }
      : null;
    const npcChoice = npc
      ? {
          id: npc.npc.id,
          kind: "npc" as const,
          label: `Talk to ${npc.npc.name}`,
          icon: "talk",
          distance: npc.distance,
        }
      : null;

    const target =
      !stationChoice
        ? npcChoice
        : !npcChoice
          ? stationChoice
          : stationChoice.distance <= npcChoice.distance
            ? stationChoice
            : npcChoice;
    if (!target) {
      state.setPrompt(null);
      return;
    }
    state.setPrompt({
      id: target.id,
      kind: target.kind,
      label: target.label,
      icon: target.icon,
    });
  }

  private stationLabel(station: StationDef): string {
    if (station.id !== "copier") return station.label;
    const task = net.latest?.task;
    if (!task) return station.label;
    if (task.status === "active") {
      return task.claimedBy === net.selfId
        ? "Back to the copier"
        : `${task.claimedByName || "Someone"} is on it`;
    }
    if (task.status === "done") return "Copier is fixed";
    return station.label;
  }

  private tryInteract = (): void => {
    if (inputState.typing) return;
    const state = useGame.getState();
    if (
      state.screen !== "game" ||
      !this.local ||
      state.payday ||
      state.inviteOpen ||
      state.emoteWheel ||
      state.rosterOpen ||
      state.elevatorOpen ||
      state.working
    ) {
      return;
    }
    const now = performance.now();
    if (now - this.lastInteractAt < 450) return;
    this.lastInteractAt = now;

    const station = nearestStation(this.localX, this.localZ, this.floor);
    const npc = nearestNpc(this.localX, this.localZ, this.floor);
    if (npc && (!station || npc.distance < station.distance)) {
      this.talkToNpc(npc.npc.id);
      return;
    }
    if (!station) return;
    if (station.station.network) {
      net.interact(station.station.id);
      return;
    }
    this.localInteraction(station.station.id);
  };

  private talkToNpc(id: string): void {
    const avatar = this.npcs.get(id);
    const def = this.npcDefs.get(id);
    if (!avatar || !def) return;
    avatar.faceToward(this.localX, this.localZ);
    avatar.showBubble(def.barks[Math.floor(Math.random() * def.barks.length)], 6200);
  }

  private localInteraction(stationId: string): void {
    if (!this.local) return;
    if (stationId === "elevator") {
      useGame.getState().setElevatorOpen(true);
      return;
    }
    if (stationId === "water" || stationId === "lounge") {
      this.local.showBubble(
        WATER_GOSSIP[Math.floor(Math.random() * WATER_GOSSIP.length)],
        6000,
      );
      return;
    }
    if (stationId === "reception") {
      this.talkToNpc("pam");
      return;
    }
    if (stationId === "michael-office") {
      this.talkToNpc("michael");
      return;
    }
    if (stationId === "conference") {
      this.local.showBubble(
        CONFERENCE_LINES[Math.floor(Math.random() * CONFERENCE_LINES.length)],
        5200,
      );
      return;
    }
    if (stationId === "breakroom") {
      this.local.showBubble(
        BREAK_LINES[Math.floor(Math.random() * BREAK_LINES.length)],
        5200,
      );
    }
    if (stationId === "dundies") {
      this.local.showBubble("Most of these trophies say ‘World’s Best Boss.’", 5200);
    }
  }

  private updateCamera(dt: number): void {
    const state = useGame.getState();
    const inGame = state.screen === "game" && Boolean(this.local);
    const target = new THREE.Vector3();

    if (inGame) {
      target.set(this.localX, 1.22, this.localZ);
    } else {
      const t = this.previewTime;
      target.set(0.25, 1.18, 2.35 + Math.sin(t * 0.07) * 0.25);
    }

    let yaw = this.cameraYaw;
    let pitch = this.cameraPitch;
    let distance = this.cameraDistance;
    if (!inGame) {
      yaw = 0.05 + Math.sin(this.previewTime * 0.055) * 0.07;
      pitch = 0.66;
      distance = 15.8 + Math.sin(this.previewTime * 0.04) * 0.3;
    }

    const desiredTarget = target.clone().add(new THREE.Vector3(0, 0.1, 0));
    if (inGame) {
      // Bias the framing toward the middle of the office. Near the east or west
      // wall the raw follow cam puts half the frame on the cutaway edge.
      const edgeX = THREE.MathUtils.clamp(this.localX / 9.5, -1, 1);
      const edgeZ = THREE.MathUtils.clamp(this.localZ / 7, -1, 1);
      desiredTarget.x -= edgeX * 1.35;
      desiredTarget.z -= edgeZ * (edgeZ > 0 ? 0.95 : 0.45);
      distance *= 1 - Math.min(0.16, Math.abs(edgeX) * 0.11);
    }
    const offset = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(pitch) * distance,
      Math.sin(pitch) * distance,
      Math.cos(yaw) * Math.cos(pitch) * distance,
    );
    const desiredPosition = desiredTarget.clone().add(offset);

    if (inGame) {
      const dir = desiredPosition.clone().sub(desiredTarget).normalize();
      this.raycaster.set(desiredTarget, dir);
      this.raycaster.far = distance;
      const hits = this.raycaster.intersectObjects(this.occluders, false);
      if (hits.length > 0) {
        const safe = Math.max(3.2, hits[0].distance - 0.3);
        if (safe < distance) {
          distance = safe;
          offset.set(
            Math.sin(yaw) * Math.cos(pitch) * distance,
            Math.sin(pitch) * distance,
            Math.cos(yaw) * Math.cos(pitch) * distance,
          );
          desiredPosition.copy(desiredTarget).add(offset);
        }
      }
    }

    const targetEase = 1 - Math.exp(-dt * 6.5);
    const positionEase = 1 - Math.exp(-dt * 5.2);
    this.cameraTargetState.target.lerp(desiredTarget, targetEase);
    this.cameraTargetState.position.lerp(desiredPosition, positionEase);
    this.camera.position.lerp(
      this.cameraTargetState.position,
      1 - Math.exp(-dt * 12),
    );
    this.camera.lookAt(this.cameraTargetState.target);
  }

  private updateTaskMarker(): void {
    if (!this.taskMarker) return;
    const state = useGame.getState();
    const view = net.latest;
    const task = view?.task;
    const visible = Boolean(
      this.floor === GROUND_FLOOR && state.screen === "game" && view?.phase === "work" && task && task.status !== "done",
    );
    this.taskMarker.visible = visible;
    if (this.taskBadge) this.taskBadge.visible = visible;
    if (!visible || !task) return;

    this.taskMarker.position.set(task.x, 0, task.y);
    if (this.taskRing) {
      const scale = 1 + Math.sin(performance.now() * 0.003) * 0.06;
      this.taskRing.scale.set(scale, scale, 1);
    }
    if (this.taskBadgeIcon && this.taskBadgeOwner) {
      const active = task.status === "active";
      this.taskBadgeIcon.textContent = active ? "…" : "!";
      this.taskBadgeOwner.textContent = active ? task.claimedByName.toUpperCase() : "";
      this.taskBadgeEl?.classList.toggle("is-active", active);
    }
  }

  private createTaskMarker(): void {
    const group = new THREE.Group();
    group.position.set(COPIER.x, 0, COPIER.z);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.58, 0.032, 8, 48),
      new THREE.MeshStandardMaterial({
        color: 0xe4c078,
        emissive: 0xa9782d,
        emissiveIntensity: 1.1,
        roughness: 0.3,
        metalness: 0.55,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.035;
    group.add(ring);

    const badgeEl = document.createElement("div");
    badgeEl.className = "scene-task-badge";
    const icon = document.createElement("span");
    icon.className = "scene-task-icon";
    icon.textContent = "!";
    const owner = document.createElement("span");
    owner.className = "scene-task-owner";
    owner.textContent = "";
    badgeEl.append(icon, owner);
    const badge = new CSS2DObject(badgeEl);
    badge.position.set(0, 1.82, 0);
    group.add(badge);

    this.scene.add(group);
    group.visible = false;
    this.taskMarker = group;
    this.taskRing = ring;
    this.taskBadge = badge;
    this.taskBadgeEl = badgeEl;
    this.taskBadgeIcon = icon;
    this.taskBadgeOwner = owner;
  }

  private createDust(): void {
    const count = 180;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = -9 + Math.random() * 18;
      positions[i * 3 + 1] = 0.4 + Math.random() * 2.5;
      positions[i * 3 + 2] = -8 + Math.random() * 15;
    }
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const gradient = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
      gradient.addColorStop(0, "rgba(255,241,209,0.85)");
      gradient.addColorStop(1, "rgba(255,241,209,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 32, 32);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      map: texture,
      size: 0.055,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.dust = new THREE.Points(geometry, material);
    this.dustBase = positions.slice();
    this.scene.add(this.dust);
  }

  private updateDust(time: number): void {
    if (!this.dust || !this.dustBase) return;
    const positions = this.dust.geometry.getAttribute("position") as THREE.BufferAttribute;
    const t = time * 0.00012;
    for (let i = 0; i < positions.count; i += 1) {
      positions.setY(
        i,
        this.dustBase[i * 3 + 1] + Math.sin(t * 2 + i) * 0.06,
      );
      positions.setX(
        i,
        this.dustBase[i * 3] + Math.cos(t + i * 0.6) * 0.05,
      );
    }
    positions.needsUpdate = true;
  }

  private bindBus(): void {
    this.offs.push(bus.on("interact", () => this.tryInteract()));
    this.offs.push(
      bus.on("chat", (message: ChatMessage) => {
        if (message.system) return;
        const avatar = this.avatarForSession(message.sessionId);
        avatar?.showBubble(message.text);
      }),
    );
    this.offs.push(
      bus.on("emote", (payload: EmoteEventPayload) => {
        this.avatarForSession(payload.id)?.showEmote(payload.emote);
      }),
    );
    this.offs.push(
      bus.on("fx", (payload: FxPayload) => {
        this.playFx(payload);
      }),
    );
    this.offs.push(
      bus.on("correction", (payload: CorrectionPayload) => {
        if (!this.local || this.floor !== payload.floor) return;
        if (distance(this.localX, this.localZ, payload.x, payload.y) > 0.7) {
          this.localX = payload.x;
          this.localZ = payload.y;
          this.local.setPosition(payload.x, payload.y);
        }
      }),
    );
    this.offs.push(
      bus.on("taskStarted", (payload: TaskStartedPayload) => {
        if (payload.byId === net.selfId && this.local) {
          this.local.showBubble("On it. Mostly.", 4500);
        }
        this.updateTaskMarker();
      }),
    );
    this.offs.push(
      bus.on("taskDone", () => {
        this.updateTaskMarker();
        if (this.floor === GROUND_FLOOR) {
          this.spawnFloatLabel(COPIER.x, 2.35, COPIER.z, `+$${TASK_REWARD}`);
        }
      }),
    );
    this.offs.push(bus.on("taskCancelled", () => this.updateTaskMarker()));
    this.offs.push(
      bus.on("dayStart", () => {
        this.updateTaskMarker();
      }),
    );
  }

  private bindInput(): void {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    window.addEventListener("resize", this.resize);
  }

  private unbindInput(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    canvas.removeEventListener("pointercancel", this.onPointerUp);
    canvas.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("resize", this.resize);
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    const key = event.key.toLowerCase();
    if (key === "e" && !inputState.typing) {
      this.tryInteract();
      return;
    }
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
      this.keys.add(key);
    }
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.key.toLowerCase());
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.dragging = false;
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (useGame.getState().screen !== "game") return;
    this.dragging = true;
    this.dragPointerId = event.pointerId;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.renderer.domElement.setPointerCapture(event.pointerId);
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (!this.dragging || event.pointerId !== this.dragPointerId) return;
    const dx = event.clientX - this.lastPointerX;
    const dy = event.clientY - this.lastPointerY;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.cameraYaw = THREE.MathUtils.clamp(
      this.cameraYaw - dx * 0.0045,
      -CAMERA.maxYaw,
      CAMERA.maxYaw,
    );
    this.cameraPitch = THREE.MathUtils.clamp(
      this.cameraPitch + dy * 0.0028,
      CAMERA.minPitch,
      CAMERA.maxPitch,
    );
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.dragPointerId) return;
    this.dragging = false;
    this.dragPointerId = -1;
  };

  private onWheel = (event: WheelEvent): void => {
    if (useGame.getState().screen !== "game") return;
    event.preventDefault();
    this.cameraDistance = THREE.MathUtils.clamp(
      this.cameraDistance + event.deltaY * 0.0025,
      CAMERA.minDistance,
      CAMERA.maxDistance,
    );
  };

  private resize = (): void => {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height);
    this.labelRenderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  private avatarForSession(sessionId: string): Avatar3D | null {
    if (sessionId === net.selfId) return this.local;
    return this.remotes.get(sessionId)?.avatar ?? null;
  }

  private ambientBark(): void {
    if (!this.running) return;
    const state = useGame.getState();
    if (state.payday || state.inviteOpen || state.emoteWheel) return;
    const nearby = [...this.npcs.keys()].filter((id) => {
      const def = this.npcDefs.get(id);
      if (!def) return false;
      if (state.screen !== "game" || !this.local) return true;
      return distance(this.localX, this.localZ, def.x, def.z) < 4.2;
    });
    if (nearby.length === 0) return;
    const id = nearby[Math.floor(Math.random() * nearby.length)];
    const avatar = this.npcs.get(id);
    const def = this.npcDefs.get(id);
    if (!avatar || !def) return;
    avatar.showBubble(def.barks[Math.floor(Math.random() * def.barks.length)], 5200);
  }

  private playFx(payload: FxPayload): void {
    if (payload.floor !== this.floor) return;
    if (payload.kind === "confetti") {
      this.spawnConfetti(payload.x, payload.y);
      return;
    }
    if (payload.kind === "coffee") {
      this.spawnSteam(payload.x, payload.y, 6);
      return;
    }
    if (payload.kind === "fix") {
      this.spawnSparks(payload.x, payload.y);
      return;
    }
    if (payload.kind === "coin") {
      this.spawnFloatLabel(payload.x, 2.1, payload.y, "+$");
    }
  }

  private spawnConfetti(x: number, z: number): void {
    const colors = [
      0xe5c274, 0x8fb9b2, 0xf1e7d2, 0xb35d4d, 0x6f93b3, 0xc99b3f,
    ];
    for (let i = 0; i < 26; i += 1) {
      const geom = new THREE.BoxGeometry(
        0.035 + Math.random() * 0.03,
        0.008,
        0.06 + Math.random() * 0.04,
      );
      const material = new THREE.MeshStandardMaterial({
        color: colors[i % colors.length],
        roughness: 0.7,
      });
      const mesh = new THREE.Mesh(geom, material);
      mesh.position.set(x + (Math.random() - 0.5) * 0.9, 1.1 + Math.random() * 0.8, z + (Math.random() - 0.5) * 0.9);
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.confetti.push({
        mesh,
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * 2.2,
          1.4 + Math.random() * 2.2,
          (Math.random() - 0.5) * 2.2,
        ),
        spin: new THREE.Vector3(
          Math.random() * 8,
          Math.random() * 8,
          Math.random() * 8,
        ),
        life: 0,
        maxLife: 1.6 + Math.random() * 0.8,
      });
    }
  }

  private spawnSteam(x: number, z: number, count: number): void {
    for (let i = 0; i < count; i += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xfff3dd,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.05 + Math.random() * 0.06, 8, 6), material);
      mesh.position.set(
        x + (Math.random() - 0.5) * 0.18,
        1.2 + Math.random() * 0.25,
        z + (Math.random() - 0.5) * 0.18,
      );
      this.scene.add(mesh);
      this.steam.push({
        mesh,
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * 0.12,
          0.32 + Math.random() * 0.25,
          (Math.random() - 0.5) * 0.12,
        ),
        life: 0,
        maxLife: 1.5 + Math.random() * 0.7,
      });
    }
  }

  private spawnSparks(x: number, z: number): void {
    for (let i = 0; i < 10; i += 1) {
      const material = new THREE.MeshBasicMaterial({ color: 0xf1d18a });
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.015, 6, 4), material);
      mesh.position.set(x + (Math.random() - 0.5) * 0.5, 0.9 + Math.random() * 0.3, z + (Math.random() - 0.5) * 0.5);
      this.scene.add(mesh);
      this.confetti.push({
        mesh,
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * 1.6,
          0.8 + Math.random() * 1.2,
          (Math.random() - 0.5) * 1.6,
        ),
        spin: new THREE.Vector3(0, 0, 0),
        life: 0,
        maxLife: 0.55,
      });
    }
  }

  private spawnFootstepDust(x: number, z: number): void {
    const material = new THREE.MeshBasicMaterial({
      color: 0xd7cdb9,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 4), material);
    mesh.position.set(x + (Math.random() - 0.5) * 0.16, 0.03, z + (Math.random() - 0.5) * 0.16);
    this.scene.add(mesh);
    this.steam.push({
      mesh,
      velocity: new THREE.Vector3(
        (Math.random() - 0.5) * 0.12,
        0.1,
        (Math.random() - 0.5) * 0.12,
      ),
      life: 0,
      maxLife: 0.55,
    });
  }

  private spawnFloatLabel(x: number, y: number, z: number, text: string): void {
    const element = document.createElement("div");
    element.className = "scene-float";
    element.textContent = text;
    const object = new CSS2DObject(element);
    object.position.set(x, y, z);
    this.scene.add(object);
    this.floatLabels.push({ object, element, life: 0 });
    window.setTimeout(() => {
      object.removeFromParent();
      element.remove();
      const index = this.floatLabels.findIndex((item) => item.object === object);
      if (index >= 0) this.floatLabels.splice(index, 1);
    }, 1350);
  }

  private updateEffects(dt: number): void {
    for (let i = this.confetti.length - 1; i >= 0; i -= 1) {
      const item = this.confetti[i];
      item.life += dt;
      item.velocity.y -= 4.2 * dt;
      item.mesh.position.addScaledVector(item.velocity, dt);
      item.mesh.rotation.x += item.spin.x * dt;
      item.mesh.rotation.y += item.spin.y * dt;
      item.mesh.rotation.z += item.spin.z * dt;
      const material = item.mesh.material as THREE.MeshStandardMaterial;
      material.transparent = true;
      material.opacity = Math.max(0, 1 - item.life / item.maxLife);
      if (item.life >= item.maxLife) {
        item.mesh.geometry.dispose();
        material.dispose();
        item.mesh.removeFromParent();
        this.confetti.splice(i, 1);
      }
    }
    for (let i = this.steam.length - 1; i >= 0; i -= 1) {
      const item = this.steam[i];
      item.life += dt;
      item.mesh.position.addScaledVector(item.velocity, dt);
      const material = item.mesh.material as THREE.MeshBasicMaterial;
      material.opacity = Math.max(0, 0.16 * (1 - item.life / item.maxLife));
      item.mesh.scale.multiplyScalar(1 + dt * 0.55);
      if (item.life >= item.maxLife) {
        item.mesh.geometry.dispose();
        material.dispose();
        item.mesh.removeFromParent();
        this.steam.splice(i, 1);
      }
    }
  }

  private clearFloorEffects(): void {
    for (const { mesh } of [...this.confetti, ...this.steam]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.confetti.length = 0;
    this.steam.length = 0;
    for (const label of this.floatLabels) {
      label.object.removeFromParent();
      label.element.remove();
    }
    this.floatLabels.length = 0;
  }
}
