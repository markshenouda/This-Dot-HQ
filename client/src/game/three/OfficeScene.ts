import * as THREE from "three";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import {
  BLUFF_TABLE,
  CARD_FLOOR,
  cardTableForSeat,
  ELEVATOR,
  OFFICE_LEVELS,
  seatById,
  distance,
  nearestSeat,
  nearestStation,
  slideMove,
  isCardTableSeat,
  type SeatDef,
} from "@shared/world";
import { CARD_EVENT_PANEL } from "@shared/cardGames";
import { BASKETBALL, SHOOTOUT_ID } from "@shared/basketball";
import { PHOTO_BOOTH } from "@shared/photoBooth";
import { GROUP_RC_PANEL, RC_FLOOR } from "@shared/rcRace";
import { GROUP_SWAG_PANEL } from "@shared/swagSprint";
import { GOLF_ID, GROUP_GOLF_PANEL } from "@shared/deskGolf";
import { DESK_GOLF, SOLO_GAMES, isGameStation, isSoloGame, type StationGameId } from "@shared/soloGames";
import { isKitchenStation } from "@shared/food";
import { FRONT, MIDDLE, OPERATIONS, REAR } from "@shared/serverLayout";
import { isMaintenanceGame } from "@shared/maintenance";
import { unlockKitchenAudio } from "../kitchenAudio";
import { PaperPlaneAudio } from "../paperPlaneAudio";
import { DiscoAudio } from "../discoAudio";
import type { DanceMove } from "@shared/danceOff";
import {
  BASEMENT_FLOOR,
  DISCO_FLOOR,
  GROUND_FLOOR,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  moveSendIntervalMs,
  type Direction,
  type FloorId,
} from "@shared/constants";
import type {
  BoardNote,
  CorrectionPayload,
  EmoteEventPayload,
  FxPayload,
  OfficeView,
  PlayerView,
} from "@shared/protocol";
import { selectSelf, useGame, waitingForHost, type Prompt } from "../../store";
import { bus, type HoldPhase } from "../bus";
import { canAlignMonitor, COMPACT_DOT9, DOT9_CRT, OFFICE_CRT, rackView, type MonitorFrame } from "../computerView";
import { canAlignCopier, COPIER_SCREEN_WIDTH, copierWidthInPixels } from "../copierView";
import { whiteboardView } from "../whiteboardView";
import { inputState } from "../input";
import { net } from "../net";
import { SecurityRoom } from "./SecurityRoom";
import { SecurityEscort } from "./SecurityEscort";
import { Avatar3D } from "./Avatar3D";
import { Camel3D } from "./Camel3D";
import { Unicorn3D } from "./Unicorn3D";
import { Reindeer3D } from "./Reindeer3D";
import type { Mount3D } from "./Mount3D";
import {
  PERSONAL_MOUNT,
  mountForRider,
  isPersonalMountVisible,
  personalMountKey,
  personalMountLabel,
  personalMountPose,
  type PersonalMountKind,
  type PersonalMountState,
} from "@shared/personalMounts";
import { PAPER_PLANE } from "@shared/paperPlanes";
import { PaperPlanes3D } from "./PaperPlanes3D";
import { BasketballGame } from "./BasketballGame";
import { CardTable3D } from "./CardTable3D";
import { GolfGame } from "./GolfGame";
import { ElevatorCabin } from "./ElevatorCabin";
import { STATION_ACTIVITIES } from "./activities";
import { StationActivity, type BuildActivity } from "./activities/StationActivity";
import { groupSwagSprint } from "./activities/SwagSprint";
import { buildRcCar, loadRcCar, RC_PLAYER_PAINT } from "./rcCar";
import { lookForPlayer } from "./avatarConfigs";
import { buildOffice, type ScreenFrame, type OfficeBuild, type Whiteboard } from "./buildOffice";
import type { OfficeMaterials } from "./officeAssets";
import { paintWhiteboard } from "./whiteboard";
import { loadStartupAssets, STARTUP_STEPS, type StartupProgress } from "../startupAssets";

/** Keep a busy floor affordable by rendering the nearest personal mounts, owner first. */
const MAX_PERSONAL_MOUNTS_PER_FLOOR = 10;

function personalMountModel(kind: PersonalMountKind, saddle: number): Mount3D {
  if (kind === "unicorn") return new Unicorn3D(saddle);
  if (kind === "reindeer") return new Reindeer3D(saddle);
  return new Camel3D(saddle);
}

const CAMERA = {
  minPitch: 0.46,
  maxPitch: 1.02,
  minDistance: 6.2,
  maxDistance: 12.6,
  maxYaw: 0.82,
};
const GAME_DISTANCE = 9.6;
const GAME_PITCH = 0.6;
const RECEPTION_WALL = OFFICE_LEVELS[GROUND_FLOOR].walls.find(wall => wall.id === "reception-back");
const MAX_PIXEL_RATIO = 1.5;
const MAX_DRAWING_BUFFER_PIXELS = 2_250_000;
const MAX_CACHED_FLOORS = 2;
const SHADOW_MAP_SIZE = 1024;
const SHADOW_UPDATE_INTERVAL = 1000 / 20;
const PREVIEW_FRAME_INTERVAL = 1000 / 15;
const RC_PIT_LOAD_DISTANCE = 4;

const WATER_GOSSIP = [
  "The Pizza Friday topping vote is open.",
  "Someone brought a new batch of This Dot stickers.",
  "The microwave has a sign now. A strongly worded one.",
  "There's a birthday cake in the break room. Nobody knows whose.",
  "Someone finally found the squeaky chair.",
  "The thermostat debate resumes after coffee.",
];

const BREAK_LINES = [
  "Someone took the last of the coffee. Again.",
  "The fridge has reached a point of no return.",
  "Someone put a pizza box in the fridge with one slice left.",
];

interface RemoteEntry {
  avatar: Avatar3D;
  appearanceSignature: string;
  targetX: number;
  targetZ: number;
  dir: Direction;
  moving: boolean;
  connected: boolean;
  seatId: string;
  dancing: boolean;
}

interface InteractionChoice extends Prompt {
  network: boolean;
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
  private readonly mousePosition = new THREE.Vector2();
  private readonly cameraTargetState: CameraState = {
    target: new THREE.Vector3(0.4, 1.2, 2.4),
    position: new THREE.Vector3(0, 8, 14),
  };
  private readonly cameraTarget = new THREE.Vector3(0.4, 1.2, 2.4);
  private readonly cameraPosition = new THREE.Vector3(0, 8, 14);

  private materials!: OfficeMaterials;
  private floor: FloorId = GROUND_FLOOR;
  private readonly offices = new Map<FloorId, OfficeBuild>();
  private currentOffice: OfficeBuild | undefined;
  private occluders: THREE.Mesh[] = [];
  private elevatorDoor: THREE.Mesh | null = null;
  private securityRoom: SecurityRoom | null = null;
  private escorts = new Map<string, SecurityEscort>();
  private elevatorCabin: ElevatorCabin | null = null;
  private signs: ReadonlyArray<THREE.Mesh | THREE.Sprite> = [];
  private readonly signWorld = new THREE.Vector3();
  private readonly signNdc = new THREE.Vector3();
  private readonly playerNdc = new THREE.Vector3();
  private local: Avatar3D | null = null;
  private readonly personalMounts = new Map<string, { model: Mount3D; label: CSS2DObject }>();
  private localMount?: PersonalMountState;
  private localDancing = false;
  private predictedDanceMove: DanceMove | null = null;
  private danceDockHeight = 0;
  private paperPlanes: PaperPlanes3D | null = null;
  private readonly paperPlaneAudio = new PaperPlaneAudio();
  private readonly discoAudio = new DiscoAudio(() => {
    const self = net.latest?.players.find((player) => player.id === net.selfId);
    return {
      active: useGame.getState().screen === "game" && net.connected &&
        Boolean(self?.connected && !self.security && self.floor === DISCO_FLOOR && net.latest?.building.mode !== "blackout"),
      serverTime: net.serverNow(),
    };
  });
  private basketball: BasketballGame | null = null;
  private cardTable: CardTable3D | null = null;
  private cardControlsSignature = "";
  private lastCardControlsAt = 0;
  private golf: GolfGame | null = null;
  private holdSource: "keyboard" | "pointer" | null = null;
  private stationActivity: StationActivity | null = null;
  private rcRaceSession: string | null = null;
  private swagSprintSession: string | null = null;
  private relocationId = 0;
  private rcRaceLoad: symbol | null = null;
  private readonly requestedRcPits = new WeakSet<THREE.Group>();
  private readonly remotes = new Map<string, RemoteEntry>();
  private syncedPlayers: OfficeView | null = null;
  private sessionVersion = 0;
  private readonly offs: Array<() => void> = [];

  private localX = 0;
  private localZ = 0;
  private localDir: Direction = "up";
  private localMoving = false;
  private localSeatId = "";
  /** A locally predicted sit/stand that has not been confirmed by the server. */
  private seatPrediction: {
    id: string;
    seated: boolean;
    until: number;
  } | null = null;
  /** Where the server put us before sitting, reused for a predicted stand. */
  private seatApproach: { id: string; x: number; z: number } | null = null;
  private localComputerScreen: ScreenFrame | undefined;
  private localDrinking = false;
  private localEating = false;
  private localAngle = Math.PI;
  private cameraYaw = 0;
  private cameraPitch = GAME_PITCH;
  private cameraDistance = GAME_DISTANCE;
  private fpPitch = 0;
  private fpLight: THREE.SpotLight | null = null;
  private fpLightTarget: THREE.Object3D | null = null;
  private dim = 0;
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private emergency = new THREE.PointLight(0xff6034, 0, 13, 1.6);
  private previewTime = 0;
  private dragging = false;
  private dragTravel = 0;
  private dragPointerId = -1;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private keys = new Set<string>();

  private lastSendAt = 0;
  private moveSendEveryMs = moveSendIntervalMs(1);
  private lastSentX = 0;
  private lastSentZ = 0;
  private lastSentDir: Direction = "up";
  private lastSentMoving = false;
  private boardSignature = "";
  private lastPromptAt = 0;
  private lastInteractAt = 0;
  private lastInteraction: { id: string; label: string } | null = null;
  private lastFootstepAt = 0;

  private readonly confetti: Confetti[] = [];
  private readonly steam: Steam[] = [];

  private running = false;
  private disposed = false;
  private frame = 0;
  private ready = false;
  private lastFrameAt = -Infinity;
  private lastShadowUpdateAt = -Infinity;
  private resizeObserver: ResizeObserver | null = null;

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
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.domElement.style.touchAction = "none";
    this.container.appendChild(this.renderer.domElement);

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.domElement.style.position = "absolute";
    this.labelRenderer.domElement.style.inset = "0";
    this.labelRenderer.domElement.style.pointerEvents = "none";
    this.labelRenderer.domElement.style.overflow = "hidden";
    this.labelRenderer.domElement.className = "scene-label-layer";
    this.container.appendChild(this.labelRenderer.domElement);

    document.addEventListener("visibilitychange", this.onVisibility);
  }

  async start(onProgress: (progress: StartupProgress) => void): Promise<void> {
    let completed = 0;
    const complete = (label: string) => {
      if (!this.disposed) onProgress({ completed: ++completed, total: STARTUP_STEPS, label });
    };
    onProgress({ completed, total: STARTUP_STEPS, label: "Loading office files…" });
    this.materials = await loadStartupAssets(complete);
    if (this.disposed) {
      for (const texture of this.materials.allTextures) texture.dispose();
      for (const material of this.materials.allMaterials) material.dispose();
      return;
    }
    const state = useGame.getState();
    const self = state.screen === "game" ? net.latest?.players.find((player) => player.id === net.selfId) : undefined;
    this.showFloor(self?.floor ?? GROUND_FLOOR);
    complete("Preparing your office floor…");
    this.bindBus();
    this.updateBoard(net.latest?.board ?? []);
    this.bindInput();
    this.resize();

    this.cameraPosition.set(0.3, 10.6, 14.6);
    this.snapCamera(this.cameraTarget, this.cameraPosition);

    await this.renderer.compileAsync(this.scene, this.camera);
    if (this.disposed) return;
    this.running = true;
    this.clock.start();
    this.animate();
    complete("Your workstation is ready.");
    this.emitReady();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    document.removeEventListener("visibilitychange", this.onVisibility);
    cancelAnimationFrame(this.frame);
    this.resizeObserver?.disconnect();
    this.unbindInput();

    for (const off of this.offs) off();
    this.offs.length = 0;
    this.closeFirstPersonGame();
    this.closeCardTable();
    this.clearSecurityRoom();
    for (const escort of this.escorts.values()) escort.dispose();
    this.escorts.clear();
    this.elevatorCabin?.dispose();
    this.elevatorCabin = null;
    this.paperPlanes?.destroy();
    this.paperPlanes = null;
    this.paperPlaneAudio.dispose();
    this.discoAudio.dispose();

    this.local?.destroy();
    this.local = null;
    for (const { model } of this.personalMounts.values()) model.destroy();
    this.personalMounts.clear();
    for (const entry of this.remotes.values()) entry.avatar.destroy();
    this.remotes.clear();

    this.clearFloorEffects();

    for (const office of this.offices.values()) office.dispose();
    this.offices.clear();
    this.currentOffice = undefined;
    for (const material of this.materials?.allMaterials ?? []) material.dispose();
    for (const texture of this.materials?.allTextures ?? []) texture.dispose();

    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.labelRenderer.domElement.remove();
  }

  // -----------------------------------------------------------------------
  private onVisibility = (): void => {
    if (document.visibilityState === "hidden") {
      this.onBlur();
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      return;
    }
    if (!this.running || this.frame) return;
    this.clock.getDelta();
    this.animate();
  };

  private animate = (): void => {
    if (!this.running) return;
    if (document.hidden) {
      this.frame = 0;
      return;
    }
    this.frame = requestAnimationFrame(this.animate);
    const time = performance.now();
    const preview = useGame.getState().screen === "lobby";
    if (preview && time - this.lastFrameAt < PREVIEW_FRAME_INTERVAL) return;
    this.lastFrameAt = time;
    const dt = Math.min(preview ? 0.1 : 0.05, this.clock.getDelta());
    const security = !preview && net.latest?.players.find(p => p.id === net.selfId)?.security;
    if (this.securityRoom && (!security || security.escort)) this.clearSecurityRoom();
    this.previewTime += dt;

    this.syncPlayers();
    if (!this.running) return;
    const synced = useGame.getState();
    // The cabin covers both the server round trip and preparation of the destination scene.
    if (synced.elevatorTrip?.to === this.floor && selectSelf(synced)?.floor === this.floor)
      useGame.setState({ elevatorOpen: false, elevatorTrip: null });
    if (security && !security.escort && this.local) {
      this.drawSecurityRoom(dt, time);
      return;
    }
    this.syncDiscoClocks(net.serverNow());
    this.discoAudio.update();
    const view = net.latest, state = useGame.getState();
    const emergency = !security && view?.building.mode === "blackout";
    this.dim = THREE.MathUtils.damp(this.dim, emergency ? 1 : 0, emergency ? 9 : 2.6, dt);
    // Only the cabin has independent power. Keep the outage fade running during the trip.
    const fade = state.elevatorOpen ? 0 : this.dim;
    const hall = this.currentOffice?.serverRoom;
    this.renderer.toneMappingExposure = 1.16 - fade * (hall ? 0.82 : 0.89);
    if (!this.emergency.parent) this.scene.add(this.emergency);
    this.emergency.position.set(this.localX + 1.4, 2.2, this.localZ - 1.1);
    this.emergency.intensity = fade * (13 + 1.2 * Math.sin(time * 0.002));
    this.emergency.visible = !hall && fade > 0.002;
    const race = view?.rcRace;
    if (state.worldPanel === GROUP_RC_PANEL && this.floor === RC_FLOOR && race &&
      this.rcRaceSession !== race.id && race.racers.some((car) => car.id === net.selfId && !car.retired)) {
      this.closeFirstPersonGame();
      void this.openRcRace(race.id);
    }
    const shootout = view?.shootout;
    if (state.worldPanel === SHOOTOUT_ID && this.floor === BASKETBALL.floor && shootout &&
      this.basketball?.shootoutId !== shootout.id && shootout.players.some((player) => player.id === net.selfId)) {
      this.closeFirstPersonGame();
      this.basketball = new BasketballGame(this.scene, (basketballRound) => useGame.setState({ basketballRound }), shootout.id);
      this.labelRenderer.domElement.style.visibility = "hidden";
      this.renderer.domElement.style.cursor = "default";
    }
    const sprint = view?.swagSprint;
    if (state.worldPanel === GROUP_SWAG_PANEL && this.floor === SOLO_GAMES["swag-sprint"].floor && sprint &&
      this.swagSprintSession !== sprint.id && sprint.players.some((player) => player.id === net.selfId)) {
      this.closeFirstPersonGame();
      this.swagSprintSession = sprint.id;
      this.beginStationActivity("swag-sprint", groupSwagSprint(sprint));
      this.labelRenderer.domElement.style.visibility = "hidden";
      this.renderer.domElement.style.cursor = "default";
    }
    const golf = view?.groupGolf;
    if (state.worldPanel === GROUP_GOLF_PANEL && this.floor === SOLO_GAMES[GOLF_ID].floor && golf &&
      this.golf?.tournamentId !== golf.id && golf.players.some((player) => player.id === net.selfId)) {
      this.closeFirstPersonGame();
      this.openGolf(golf.id);
    }
    const outageMs = view?.building.cachedAt == null ? 0 : Math.max(0, net.serverNow() - view.building.cachedAt);
    const motion = !this.reducedMotion.matches;
    if (view) hall?.update(view, dt, fade, emergency && motion ? outageMs : null);
    if (this.currentOffice && !hall) {
      // Stagger signal loss by desk. B1 and the player's UI never use this material.
      const monitors = this.currentOffice.officeMonitors;
      const { desktop, desktopFaults } = this.materials;
      for (let i = 0; i < monitors.length; i++) {
        const monitor = monitors[i];
        const phase = ((motion ? outageMs : 0) + i * 1171) % 5400;
        const fault = emergency && (phase < 1350 || (phase > 2950 && phase < 3480));
        const prompt = monitor === this.localComputerScreen?.mesh && state.prompt?.id === "computer";
        monitor.material = fault ? desktopFaults[Math.floor(phase / 145) % desktopFaults.length]
          : prompt ? this.materials.desktopPrompt : desktop;
      }
    }
    const kitchen = net.latest?.kitchen;
    if (kitchen) this.currentOffice?.kitchen?.update(kitchen, dt, time, Math.hypot(this.localX - 8.3, this.localZ + 6.8) < 5, net.serverNow());
    this.currentOffice?.disco?.update(net.serverNow());
    this.currentOffice?.capsules.forEach((update, id) => {
      update(this.localSeatId === id || !!view?.players.some(p => p.id !== net.selfId && p.seatId === id), dt);
    });
    if (!security) this.updateLocal(dt, time);
    this.updateRemotes(dt, time);
    this.updateEscorts(dt, time);
    if (this.local) this.currentOffice?.receptionist?.update(dt, time,
      this.localX, this.localZ, state.worldPanel === "reception", emergency ? outageMs : null);
    this.updatePersonalMounts(dt, time);
    this.positionPersonalMounts();
    this.updatePaperPlanes(dt, time);
    if (!security) this.updatePrompt(time);
    this.updateSigns(dt);
    this.updateEffects(dt);
    this.updateCamera(dt);

    if (!preview && time - this.lastShadowUpdateAt >= SHADOW_UPDATE_INTERVAL) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (this.renderer.shadowMap.needsUpdate) this.lastShadowUpdateAt = time;
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  };

  private emitReady(): void {
    if (this.ready) return;
    this.ready = true;
    requestAnimationFrame(() => {
      if (!this.disposed) bus.emit("ready", undefined);
    });
  }

  private showFloor(floor: FloorId): void {
    const cached = this.offices.get(floor);
    if (cached && cached === this.currentOffice) return;
    const office = cached ?? buildOffice(this.materials, floor);
    const shadow = office.shadowLight.shadow;
    if (this.currentOffice) {
      if (this.cardTable) this.closeCardTable();
      this.closeFirstPersonGame();
      const previousShadow = this.currentOffice.shadowLight.shadow;
      // All floors use the same target size. Redraw it before lighting the new floor.
      shadow.map = previousShadow.map;
      previousShadow.map = null;
      this.currentOffice.group.removeFromParent();
    }
    shadow.mapSize.setScalar(SHADOW_MAP_SIZE);
    shadow.camera.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;
    this.currentOffice = office;
    this.clearFloorEffects();

    this.floor = floor;
    this.occluders = office.occluders;
    this.elevatorDoor = office.elevatorDoor;
    this.signs = office.placards;
    this.scene.add(office.group);
    office.group.updateMatrixWorld(true);
    // Map insertion order keeps the active floor and the last floor we used.
    this.offices.delete(floor);
    this.offices.set(floor, office);
    if (this.offices.size > MAX_CACHED_FLOORS) {
      const oldest = this.offices.entries().next().value;
      if (oldest) {
        const [oldFloor, evicted] = oldest;
        this.offices.delete(oldFloor);
        evicted.dispose();
      }
    }
    this.lastPromptAt = 0;
    this.lastInteractAt = 0;
    useGame.getState().setPrompt(null);
  }

  private syncPlayers(): void {
    const state = useGame.getState();
    const view = net.latest;
    const inGame = state.screen === "game";

    if (!inGame || !view) {
      this.syncedPlayers = null;
      if (this.local || this.remotes.size > 0) this.clearPlayers();
      this.showFloor(GROUND_FLOOR);
      return;
    }
    if (this.syncedPlayers === view && !this.seatPrediction) return;
    this.syncedPlayers = view;

    let online = 0;
    for (const player of view.players) if (player.connected) online++;
    // One Durable Object handles every walk packet; ease off as the office fills.
    this.moveSendEveryMs = moveSendIntervalMs(online);

    const selfId = state.selfId ?? net.selfId;
    const self = view.players.find((player) => player.id === selfId);
    const reconnected = this.sessionVersion !== net.sessionVersion;
    if (reconnected) {
      this.sessionVersion = net.sessionVersion;
      this.seatPrediction = null;
      this.seatApproach = null;
    }
    this.reconcileSeatPrediction(self);
    const serverTime = net.serverNow();
    const dance = view.danceOff;
    const isDancing = dance?.phase === "dancing" && serverTime < dance.endsAt;
    const dancers = new Set(isDancing
      ? dance.participants.filter((participant) => !participant.forfeited).map((participant) => participant.id)
      : []);
    const crownId = dance?.crown && dance.crown.expiresAt > serverTime ? dance.crown.playerId : null;
    const floorChanged = self && self.floor !== this.floor;
    if (floorChanged) {
      this.seatPrediction = null;
      this.seatApproach = null;
      try {
        this.showFloor(self.floor);
      } catch (error) {
        console.error("[office3d] failed to load floor", self.floor, error);
        this.running = false;
        useGame.setState({ bootPhase: "error", gameReady: false, elevatorOpen: false, elevatorTrip: null });
        return;
      }
    }
    const seen = new Set<string>();
    const playing = new Set(view.groupGolf?.players.map((player) => player.id) ??
      view.cardEvent?.seats.map((seat) => seat.id) ?? view.swagSprint?.players.map((player) => player.id) ??
      view.shootout?.players.map((player) => player.id) ??
      view.rcRace?.racers.filter((car) => !car.retired).map((car) => car.id));

    for (const player of view.players) {
      if (player.id === selfId || player.floor !== this.floor ||
          (player.security ? !player.security.escort : playing.has(player.id))) continue;
      seen.add(player.id);
      let entry = this.remotes.get(player.id);
      const appearanceSignature = JSON.stringify([player.name, player.preset, player.appearance]);
      if (!entry || entry.appearanceSignature !== appearanceSignature) {
        const avatar = new Avatar3D({
          look: lookForPlayer(player.preset, player.appearance),
          name: player.name,
        });
        // Rejoining employees keep their ID. Replace a changed look or label
        // at the current interpolated position, then continue toward the snapshot.
        avatar.setPosition(entry?.avatar.x ?? player.x, entry?.avatar.z ?? player.y);
        avatar.setDirection(player.dir);
        avatar.setAway(!player.connected);
        entry?.avatar.destroy();
        this.scene.add(avatar.root);
        entry = {
          avatar,
          appearanceSignature,
          targetX: player.x,
          targetZ: player.y,
          dir: player.dir,
          moving: player.moving,
          connected: player.connected,
          seatId: "",
          dancing: false,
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
      if (entry.seatId !== player.seatId) {
        entry.seatId = player.seatId;
        const seat = seatById(player.seatId, this.floor);
        entry.avatar.setSeated(seat?.angle ?? null, seat?.drop, seat?.kind === "capsule");
        entry.avatar.setPosition(player.x, player.y);
      }
      entry.avatar.setDotPin(player.dotPin);
      entry.avatar.setDrinking(player.drinking);
      entry.avatar.setUsingComputer(player.usingComputer);
      entry.avatar.setFood(player.food, player.eatingUntil);
      entry.avatar.setRiding(mountForRider(view, player.id)?.kind ?? null);
      entry.dancing = player.connected && player.floor === DISCO_FLOOR && dancers.has(player.id);
      const danceMove = dance?.participants.find((participant) => participant.id === player.id)?.lastMove;
      entry.avatar.setDiscoDance(entry.dancing ? dance!.startsAt : null, serverTime, danceMove);
      entry.avatar.setDiscoCrown(player.id === crownId, serverTime);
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
        this.selectComputerScreen(undefined);
      }
      this.seatPrediction = null;
      this.seatApproach = null;
      return;
    }

    const fresh = !this.local;
    const relocated = this.relocationId !== (self.relocationId ?? 0);
    this.relocationId = self.relocationId ?? 0;
    if (relocated) {
      this.keys.clear();
      this.dragging = false;
      this.seatPrediction = null;
      this.seatApproach = null;
    }
    if (floorChanged && state.paperPlaneMode) state.setPaperPlaneMode(false);
    if (!this.local) {
      this.local = new Avatar3D({
        look: lookForPlayer(self.preset, self.appearance),
        name: self.name,
        isLocal: true,
      });
      this.scene.add(this.local.root);
      this.cameraYaw = 0;
      this.cameraPitch = GAME_PITCH;
      this.cameraDistance = GAME_DISTANCE;
    }
    const eating = Boolean(self.eatingUntil);
    const mount = mountForRider(view, selfId);
    const dancing = self.connected && self.floor === DISCO_FLOOR && dancers.has(selfId);
    // While a prediction is pending, keep showing it instead of the still-stale
    // authoritative seat. Once the server answers, this collapses to the real
    // value and the mismatch below reconciles the avatar.
    const effectiveSeatId = this.seatPrediction
      ? (this.seatPrediction.seated ? this.seatPrediction.id : "")
      : self.seatId;
    const poseChanged = effectiveSeatId !== this.localSeatId || self.drinking !== this.localDrinking || eating !== this.localEating ||
      mount?.kind !== this.localMount?.kind || mount?.ownerId !== this.localMount?.ownerId || dancing !== this.localDancing;
    if (fresh || reconnected || floorChanged || relocated || (poseChanged && !this.seatPrediction)) {
      this.localX = this.lastSentX = self.x;
      this.localZ = this.lastSentZ = self.y;
      this.localDir = this.lastSentDir = self.dir;
      this.localMoving = this.lastSentMoving = false;
      this.localAngle = angleForDirection(self.dir);
      this.local.setTargetAngle(this.localAngle);
      const seat = seatById(effectiveSeatId, this.floor);
      this.local.setSeated(seat?.angle ?? null, seat?.drop, seat?.kind === "capsule");
      this.selectComputerScreen(seat?.computerDeskId
        ? this.currentOffice?.computerScreens.get(seat.computerDeskId) : undefined);
      this.local.setDrinking(self.drinking);
      if (effectiveSeatId || self.drinking || eating || dancing !== this.localDancing) this.keys.clear();
      this.lastPromptAt = 0;
    }
    this.localSeatId = effectiveSeatId;
    this.localDrinking = self.drinking;
    this.localEating = eating;
    this.localMount = mount;
    if (!dancing || !this.localDancing) this.predictedDanceMove = null;
    this.localDancing = dancing;
    this.local.setRiding(mount?.kind ?? null);
    this.local.setDiscoDance(dancing ? dance!.startsAt : null, serverTime,
      this.predictedDanceMove ?? dance?.participants.find((participant) => participant.id === selfId)?.lastMove);
    this.local.setDiscoCrown(selfId === crownId, serverTime);
    this.local.setDotPin(self.dotPin);
    this.local.setUsingComputer(self.usingComputer);
    this.local.setFood(self.food, self.eatingUntil);
    if (isCardTableSeat(self.seatId) && (fresh || floorChanged || poseChanged)) {
      this.keys.clear();
      this.dragging = false;
      useGame.getState().setWorldPanel("card-table");
    } else if (!isCardTableSeat(self.seatId) && state.worldPanel === "card-table") {
      useGame.getState().setWorldPanel(null);
    }
  }

  /** Keep dance/crown animation time fresh between state broadcasts. */
  private syncDiscoClocks(serverTime: number): void {
    this.local?.setDiscoClock(serverTime);
    for (const entry of this.remotes.values()) entry.avatar.setDiscoClock(serverTime);
  }

  private clearPlayers(): void {
    this.local?.destroy();
    this.local = null;
    this.localSeatId = "";
    this.seatPrediction = null;
    this.seatApproach = null;
    this.selectComputerScreen(undefined);
    this.localDrinking = false;
    this.localEating = false;
    this.localMount = undefined;
    this.localDancing = false;
    this.predictedDanceMove = null;
    this.danceDockHeight = 0;
    if (useGame.getState().paperPlaneMode) useGame.getState().setPaperPlaneMode(false);
    this.updateBoard([]);
    for (const entry of this.remotes.values()) entry.avatar.destroy();
    this.remotes.clear();
    useGame.getState().setPrompt(null);
  }

  private selectComputerScreen(screen: ScreenFrame | undefined): void {
    if (screen === this.localComputerScreen) return;
    if (this.localComputerScreen) this.localComputerScreen.mesh.material = this.materials.desktop;
    this.renderer.domElement.style.cursor = "";
    this.localComputerScreen = screen;
  }

  private updatePersonalMounts(dt: number, time: number): void {
    const view = net.latest;
    const visible = new Set<string>();
    if (view && useGame.getState().screen === "game") {
      const myProfileId = view.players.find((player) => player.id === net.selfId)?.profileId;
      const now = net.serverNow();
      const onFloor = (view.personalMounts ?? [])
        .filter((mount) => mount.floor === this.floor && isPersonalMountVisible(mount, now));
      const mountPosition = (mount: (typeof onFloor)[number]) => {
        const rider = mount.riderId ? this.avatarForSession(mount.riderId) : null;
        if (rider) return { x: rider.x, y: rider.z };
        const pose = personalMountPose(mount, now);
        return { x: pose.x, y: pose.y };
      };
      onFloor.sort((a, b) => {
        const own = Number(b.ownerId === myProfileId) - Number(a.ownerId === myProfileId);
        if (own) return own;
        const aPose = mountPosition(a);
        const bPose = mountPosition(b);
        return distance(this.localX, this.localZ, aPose.x, aPose.y) -
          distance(this.localX, this.localZ, bPose.x, bPose.y);
      });
      for (const mount of onFloor.slice(0, MAX_PERSONAL_MOUNTS_PER_FLOOR)) {
        const key = personalMountKey(mount.kind, mount.ownerId);
        visible.add(key);
        let entry = this.personalMounts.get(key);
        if (!entry) {
          const model = personalMountModel(mount.kind, mount.saddle);
          const element = document.createElement("div");
          element.className = "scene-name";
          const label = new CSS2DObject(element);
          label.position.set(0, model.labelHeight, 0);
          model.root.add(label);
          // Keep the shadow map affordable on crowded floors.
          model.root.traverse((child) => {
            if (child instanceof THREE.Mesh) child.castShadow = false;
          });
          this.scene.add(model.root);
          entry = { model, label };
          this.personalMounts.set(key, entry);
        }
        const labelText = personalMountLabel(mount.ownerName, mount.kind);
        if (entry.label.element.textContent !== labelText) entry.label.element.textContent = labelText;
        entry.model.root.visible = true;
        const rider = mount.riderId ? this.avatarForSession(mount.riderId) : null;
        const pose = personalMountPose(mount, now);
        const labelDistance = distance(this.localX, this.localZ,
          rider?.x ?? pose.x, rider?.z ?? pose.y);
        entry.label.visible = !mount.riderId && (mount.ownerId === myProfileId || labelDistance < 7);
        const moving = mount.riderId === net.selfId ? this.localMoving :
          mount.riderId ? Boolean(this.remotes.get(mount.riderId)?.moving) : pose.moving;
        entry.model.tick(dt, time, moving);
        if (mount.riderId) this.avatarForSession(mount.riderId)?.setRideMotion(entry.model.riderBob, entry.model.riderRoll);
      }
    }
    for (const [key, entry] of this.personalMounts) {
      if (!visible.has(key)) entry.model.root.visible = false;
    }
  }

  private positionPersonalMounts(): void {
    const now = net.serverNow();
    for (const [key, { model }] of this.personalMounts) {
      if (!model.root.visible) continue;
      const mount = net.latest?.personalMounts?.find((entry) =>
        personalMountKey(entry.kind, entry.ownerId) === key);
      if (!mount || mount.floor !== this.floor) continue;
      const rider = mount.riderId ? this.avatarForSession(mount.riderId) : null;
      if (rider) {
        model.setPosition(rider.x, rider.z);
        model.setAngle(rider.facingAngle);
        model.root.visible = rider.root.visible;
      } else {
        const pose = personalMountPose(mount, now);
        model.setPosition(pose.x, pose.y);
        model.setAngle(pose.angle);
      }
    }
  }

  private updatePaperPlanes(dt: number, time: number): void {
    const state = useGame.getState();
    const self = net.latest?.players.find((player) => player.id === net.selfId);
    if (state.paperPlaneMode && (!net.connected || !self?.connected || this.localSeatId || this.localMount || this.localDancing ||
      this.localDrinking || this.localEating || self.food || state.worldPanel || state.elevatorOpen || state.emoteWheel)) {
      state.setPaperPlaneMode(false);
    }
    const armed = useGame.getState().paperPlaneMode;
    this.local?.setPaperPlaneReady(armed && time >= state.paperPlaneReadyAt);
    const planes = state.screen === "game" ? net.latest?.paperPlanes ?? [] : [];
    if (planes.length && !this.paperPlanes) this.paperPlanes = new PaperPlanes3D(this.scene);
    this.paperPlanes?.update(planes, this.floor, net.serverNow(), dt);
  }

  private togglePaperPlanes(): void {
    const state = useGame.getState();
    if (state.paperPlaneMode) { state.setPaperPlaneMode(false); return; }
    if (net.latest?.building.mode === "blackout") return;
    if (state.screen !== "game" || !this.local || !net.connected || this.localDancing || state.worldPanel ||
      state.elevatorOpen || state.emoteWheel) return;
    const self = net.latest?.players.find((player) => player.id === net.selfId);
    if (!self?.connected || this.localSeatId || this.localMount || this.localDrinking || this.localEating || self.food) {
      state.addToast("Stand up with empty hands to fold a paper airplane.");
      return;
    }
    state.setPaperPlaneMode(true);
  }

  private throwPaperPlaneAt(targetId: string): void {
    const state = useGame.getState();
    if (!state.paperPlaneMode || !net.connected || this.localDancing || performance.now() < state.paperPlaneReadyAt ||
      state.worldPanel || state.elevatorOpen || state.emoteWheel) return;
    const view = net.latest;
    const self = view?.players.find((player) => player.id === net.selfId);
    const target = view?.players.find((player) => player.id === targetId);
    if (!self?.connected || !target?.connected || target.security || targetId === net.selfId || target.floor !== this.floor) return;
    if (this.localSeatId || this.localMount || this.localDrinking || this.localEating || self.food) return;
    const dx = target.x - self.x;
    const dz = target.y - self.y;
    const range = Math.hypot(dx, dz);
    if (range < 0.35) {
      useGame.setState({ paperPlaneNotice: "Take a step back to throw." });
      return;
    }
    const seat = seatById(target.seatId, target.floor);
    const targetHeight = 1.3 - (seat ? seat.drop ?? 0.26 : 0) + (mountForRider(view, targetId) ? 0.70 : 0);
    const height = targetHeight - PAPER_PLANE.eyeHeight;
    const speedSquared = PAPER_PLANE.speed ** 2;
    const discriminant = speedSquared ** 2 - PAPER_PLANE.gravity * (PAPER_PLANE.gravity * range ** 2 + 2 * height * speedSquared);
    if (discriminant < 0 || range > PAPER_PLANE.speed * PAPER_PLANE.lifetimeMs / 1000 * 0.94) {
      useGame.setState({ paperPlaneNotice: "Move a little closer to your coworker." });
      return;
    }
    // The low ballistic arc meets the clicked coworker's chest; walls and
    // moving coworkers still take part in the server's actual flight collision.
    const slope = (speedSquared - Math.sqrt(discriminant)) / (PAPER_PLANE.gravity * range);
    const horizontal = 1 / Math.sqrt(1 + slope * slope);
    this.localAngle = Math.atan2(dx, dz);
    this.localDir = directionForAngle(this.localAngle);
    this.local?.setTargetAngle(this.localAngle);
    this.sendMove(performance.now());
    net.throwPlane({ direction: { x: dx / range * horizontal, y: slope * horizontal, z: dz / range * horizontal } });
    useGame.setState({ paperPlaneReadyAt: performance.now() + PAPER_PLANE.cooldownMs, paperPlaneNotice: `Sent toward ${target.name}!` });
  }

  private paperPlaneTarget(event: MouseEvent): string | null {
    this.raycaster.setFromCamera(this.pointerNdc(event), this.camera);
    this.raycaster.far = Infinity;
    let nearest: { id: string; distance: number } | null = null;
    for (const [id, entry] of this.remotes) {
      if (!entry.connected || !entry.avatar.root.visible) continue;
      const hit = this.raycaster.intersectObject(entry.avatar.body, true)[0];
      if (hit && (!nearest || hit.distance < nearest.distance)) nearest = { id, distance: hit.distance };
    }
    return nearest?.id ?? null;
  }

  private updateLocal(dt: number, time: number): void {
    if (!this.local) return;
    const state = useGame.getState();
    if (state.screen !== "game") return;

    const blocked =
      !net.connected || this.localSeatId !== "" || this.localDrinking || this.localEating || this.localDancing ||
      Boolean(state.emoteWheel || state.elevatorOpen || state.worldPanel || state.scoreboard);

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
        const speed = this.localMount ? PERSONAL_MOUNT.speed : PLAYER_SPEED;
        const next = slideMove(
          this.localX,
          this.localZ,
          this.localX + nx * speed * dt,
          this.localZ + nz * speed * dt,
          this.localMount ? PERSONAL_MOUNT.radius : PLAYER_RADIUS,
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
    this.local.setTargetAngle(this.localDancing ? 0 : this.localAngle);
    this.local.tick(dt, time);

    this.sendMove(time);
  }

  private sendMove(time: number, immediately = false): void {
    if (!this.local || this.localSeatId || this.localDrinking || this.localEating || this.localDancing) return;
    const moved = Math.hypot(this.localX - this.lastSentX, this.localZ - this.lastSentZ);
    const changed =
      moved > 0.025 ||
      this.localDir !== this.lastSentDir ||
      this.localMoving !== this.lastSentMoving;
    if (!changed || (!immediately && time - this.lastSendAt < this.moveSendEveryMs)) return;

    if (!net.sendMove({
      floor: this.floor,
      x: round(this.localX),
      y: round(this.localZ),
      dir: this.localDir,
      moving: this.localMoving,
    })) return;
    this.lastSendAt = time;
    this.lastSentX = this.localX;
    this.lastSentZ = this.localZ;
    this.lastSentDir = this.localDir;
    this.lastSentMoving = this.localMoving;
  }

  private clearSecurityRoom() {
    if (!this.securityRoom) return;
    if (this.local) {
      this.local.setSeated(null);
      this.local.root.visible = true;
      this.scene.add(this.local.root);
    }
    this.snapCamera(this.cameraTarget, this.cameraPosition);
    this.securityRoom.dispose();
    this.securityRoom = null;
    this.labelRenderer.domElement.style.visibility = "";
    this.renderer.shadowMap.needsUpdate = true;
  }

  private drawSecurityRoom(dt: number, time: number) {
    if (!this.securityRoom) {
      for (const escort of this.escorts.values()) escort.dispose();
      this.escorts.clear();
      this.securityRoom = new SecurityRoom(this.materials);
      // Leave the office view at the elevator while the room borrows the camera.
      this.cameraTarget.copy(this.cameraTargetState.target);
      this.cameraPosition.copy(this.camera.position);
      this.camera.fov = 31;
      this.camera.updateProjectionMatrix();
      this.snapCamera(this.securityRoom.overview, this.securityRoom.overviewPosition(this.camera));
      this.labelRenderer.domElement.style.visibility = "hidden";
      this.renderer.toneMappingExposure = 1.12;
      this.keys.clear();
    }
    const panel = useGame.getState().worldPanel;
    const room = this.securityRoom;
    const key = (letter: string, arrow: string) => Number(this.keys.has(letter) || this.keys.has(arrow));
    room.update(this.local!,
      panel ? 0 : key("d", "arrowright") - key("a", "arrowleft") + inputState.joyX,
      panel ? 0 : key("s", "arrowdown") - key("w", "arrowup") + inputState.joyY,
      panel === "conduct", dt, time, net.serverNow());
    if (panel === "conduct") {
      this.updateComputerCamera(room.screen, true, dt, canAlignMonitor() ? DOT9_CRT : COMPACT_DOT9);
    } else {
      const position = room.overviewPosition(this.camera);
      if (this.reducedMotion.matches) this.snapCamera(room.overview, position);
      else this.easeCamera(room.overview, position, dt, 13);
    }
    // Keep the seated player visible until the camera passes above their head.
    this.local!.root.visible = this.camera.position.y > 2;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.render(room.scene, this.camera);
  }

  private updateEscorts(dt: number, time: number) {
    const now = net.serverNow();
    let open = 0;
    const players = net.latest?.players ?? [];
    for (const [id, escort] of this.escorts) {
      const p = players.find(player => player.id === id);
      if (!p?.security?.escort || p.floor !== this.floor || p.security.startedAt !== escort.startedAt || !this.avatarForSession(id)) {
        escort.dispose();
        this.escorts.delete(id);
      }
    }
    for (const p of players) {
      if (p.floor !== this.floor || (!p.security?.escort && !p.releasedAt)) continue;
      const avatar = this.avatarForSession(p.id);
      if (!avatar) continue;
      if (p.security?.escort) {
        let escort = this.escorts.get(p.id);
        if (!escort) {
          escort = new SecurityEscort(this.scene, p.security.startedAt);
          this.escorts.set(p.id, escort);
        }
        avatar.root.visible = true;
        open = Math.max(open, escort.update(avatar, p.security, p.floor, now, dt, time));
        if (avatar === this.local) {
          this.localX = escort.focus.x;
          this.localZ = escort.focus.z;
        }
      } else if (p.releasedAt && this.floor === GROUND_FLOOR && now < p.releasedAt + 1800) {
        const elapsed = now - p.releasedAt;
        open = Math.max(open, THREE.MathUtils.smoothstep(elapsed, 0, 400) * (1 - THREE.MathUtils.smoothstep(elapsed, 1100, 1800)));
        if (!p.moving && p.x === ELEVATOR.landingX && p.y === ELEVATOR.z && elapsed < 1050) {
          avatar.setPosition(THREE.MathUtils.lerp(11.15, p.x, THREE.MathUtils.smoothstep(elapsed, 180, 1050)), p.y);
          avatar.setMoving(true);
        }
      }
    }
    this.currentOffice?.openElevator(open);
  }

  private updateRemotes(dt: number, time: number): void {
    // Computer opponents use the same chairs as coworkers, but only in the local solo view.
    const { worldPanel, cards } = useGame.getState();
    const soloTable = worldPanel === "card-table" && cards?.mode === "solo"
      ? cardTableForSeat(this.localSeatId) : undefined;
    for (const [id, entry] of this.remotes) {
      if (this.escorts.has(id)) continue;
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
      avatar.setDirection(entry.dancing ? "down" : entry.dir);
      // People walking through the shooting lane cannot cover another player's hoop.
      const onCourt = this.basketball && avatar.x >= BASKETBALL.x - 0.3 && Math.abs(avatar.z - BASKETBALL.z) <= 2;
      const onGreen = this.golf && Math.abs(avatar.x - DESK_GOLF.x) < 1.25 &&
        avatar.z >= DESK_GOLF.farZ - 0.5 && avatar.z <= DESK_GOLF.entranceZ + 0.5;
      avatar.root.visible = !onCourt && !onGreen && !this.nearActivity(avatar) && !soloTable?.seatIds.includes(entry.seatId);
      avatar.setMoving(entry.moving || dist > 0.04);
      avatar.tick(dt, time);
    }
  }

  private nearActivity(avatar: Avatar3D): boolean {
    const mount = this.stationActivity?.mount;
    return Boolean(mount && Math.hypot(avatar.x - mount.x, avatar.z - mount.z) < 1.7);
  }

  private updatePrompt(time: number): void {
    if (time - this.lastPromptAt < 140) return;
    this.lastPromptAt = time;
    const state = useGame.getState();
    if (
      state.screen !== "game" ||
      !this.local ||

      state.emoteWheel ||
      state.elevatorOpen ||
      state.worldPanel ||
      state.paperPlaneMode ||
      this.localDancing ||
      this.localDrinking || this.localEating
    ) {
      state.setPrompt(null);
      return;
    }

    this.loadNearbyRcPit();
    state.setPrompt(this.interactionChoice());
  }

  private loadNearbyRcPit(): void {
    const mount = this.currentOffice?.rcPit?.carMount;
    const station = SOLO_GAMES["rc-race"];
    if (!mount || this.requestedRcPits.has(mount) ||
      distance(this.localX, this.localZ, station.x, station.z) > RC_PIT_LOAD_DISTANCE) return;
    this.requestedRcPits.add(mount);
    void loadRcCar().then(() => {
      if (this.offices.get(station.floor)?.rcPit?.carMount === mount) this.showRcPitCar(mount);
    }).catch((error: unknown) => console.warn("[office3d] RC pit model unavailable", error));
  }

  private showRcPitCar(mount: THREE.Group): void {
    if (mount.children.length) return;
    mount.add(buildRcCar(RC_PLAYER_PAINT).root);
    this.renderer.shadowMap.needsUpdate = true;
  }

  /**
   * Fade placard labels that the chase camera lines up over the local player.
   * The frames are thin enough to leave alone; the label plane is the part
   * that hides a coworker (or the player) behind a floating sign.
   */
  private updateSigns(dt: number): void {
    const state = useGame.getState();
    const interactive = state.screen === "game" &&
      !state.worldPanel && !state.emoteWheel && !state.elevatorOpen && Boolean(this.local);
    const player = interactive && this.local
      ? this.playerNdc.set(this.localX, 1.05, this.localZ).project(this.camera)
      : null;
    const aspect = this.container.clientWidth / Math.max(1, this.container.clientHeight);
    for (const sign of this.signs) {
      let target = 1;
      if (player && player.z > -1 && player.z < 1) {
        sign.getWorldPosition(this.signWorld);
        this.signNdc.copy(this.signWorld).project(this.camera);
        if (this.signNdc.z > -1 && this.signNdc.z < 1 && this.signNdc.z < player.z) {
          const dx = (this.signNdc.x - player.x) * aspect;
          const dy = this.signNdc.y - player.y;
          if (Math.hypot(dx, dy) < 0.1) target = 0.14;
        }
      }
      const material = sign.material as THREE.Material & { opacity: number };
      material.opacity += (target - material.opacity) * Math.min(1, dt * 14);
    }
  }

  private interactionChoice(): InteractionChoice | null {
    const view = net.latest;
    const outage = view?.building.mode === "blackout";
    if (this.localMount) {
      const { kind, ownerId, ownerName } = this.localMount;
      const name = personalMountLabel(ownerName, kind);
      const station = nearestStation(this.localX, this.localZ, this.floor);
      if (station?.station.id === "elevator") {
        return { id: "elevator", kind: "station", label: `Take the elevator with ${name}`, icon: "elevator", network: false };
      }
      return {
        id: `mount:${kind}:${ownerId}:dismount`,
        kind: "station",
        label: `Hop off ${name}`,
        icon: kind,
        network: true,
      };
    }
    if (this.localSeatId) {
      const table = cardTableForSeat(this.localSeatId);
      if (!outage && table) {
        return { id: "card-table", kind: "station", label: `Play ${table.title}`, icon: "game", network: false };
      }
      const seat = seatById(this.localSeatId, this.floor);
      if (seat?.computer) {
        return { id: "computer", kind: "station", label: "Use computer", icon: "computer", network: false };
      }
      return { id: "stand", kind: "station", label: seat?.kind === "capsule" ? "Wake up" : "Stand up", icon: "chair", network: true };
    }
    const station = nearestStation(this.localX, this.localZ, this.floor,
      outage ? station => !isGameStation(station.id) : undefined);
    const seat = nearestSeat(this.localX, this.localZ, this.floor);
    const stationChoice = station
      ? {
          id: station.station.id,
          kind: "station" as const,
          label: station.station.label,
          icon: station.station.icon,
          network: station.station.network,
          distance: station.distance,
        }
      : null;
    if (stationChoice?.id === "elevator") return stationChoice;
    const self = view?.players.find((player) => player.id === net.selfId);
    let nearestPersonal: { kind: PersonalMountKind; ownerId: string; name: string; distance: number } | null = null;
    if (self?.profileId) {
      const now = net.serverNow();
      for (const mount of view?.personalMounts ?? []) {
        if (mount.floor !== this.floor || mount.ownerId !== self.profileId || mount.riderId ||
          !isPersonalMountVisible(mount, now)) continue;
        const pose = personalMountPose(mount, now);
        const gap = distance(this.localX, this.localZ, pose.x, pose.y);
        if (gap <= PERSONAL_MOUNT.interactRadius &&
          (!nearestPersonal || gap < nearestPersonal.distance)) {
          nearestPersonal = { kind: mount.kind, ownerId: mount.ownerId, name: mount.ownerName, distance: gap };
        }
      }
    }
    if (nearestPersonal && nearestPersonal.distance <= Math.min(station?.distance ?? Infinity, seat?.distance ?? Infinity)) {
      return {
        id: `mount:${nearestPersonal.kind}:${nearestPersonal.ownerId}:mount`,
        kind: "station",
        label: `Hop on ${personalMountLabel(nearestPersonal.name, nearestPersonal.kind)}`,
        icon: nearestPersonal.kind,
        network: true,
      };
    }
    const target = stationChoice;
    const atCubicleEntrance = seat?.seat.computer && seat.distance <= 0.94 &&
      Math.abs(this.localX - seat.seat.x) <= 0.65 && this.localZ < seat.seat.z;
    const seatTable = seat && cardTableForSeat(seat.seat.id);
    if (seat && !(outage && seatTable) && (atCubicleEntrance || !target || seat.distance < target.distance)) {
      const occupied = view?.players.some((player) => player.floor === this.floor && player.seatId === seat.seat.id);
      return {
        id: occupied && seat.seat.kind === "capsule" ? "tap:" + seat.seat.id : seat.seat.id,
        kind: "station",
        label: seat.seat.kind === "capsule" ? (occupied ? "Tap on the glass" : "Take a nap")
          : occupied ? (seat.seat.kind === "couch" ? "Couch seat occupied" : "Chair occupied")
          : seatTable ? seatTable.prompt : seat.seat.computer ? "Sit at cubicle" : `Sit on ${seat.seat.kind}`,
        icon: "chair",
        network: true,
      };
    }
    return target;
  }

  private tryStand = (): void => {
    const state = useGame.getState();
    if (state.screen !== "game" || !this.local || !this.localSeatId || this.seatPrediction) return;
    this.predictStand();
    net.interact("stand");
  };

  /** Predict a sit locally so the chair responds this frame, not after an RTT. */
  private canPredictSit(seat: SeatDef): boolean {
    if (!net.connected || !this.local || this.localSeatId || this.seatPrediction || isCardTableSeat(seat.id)) return false;
    return !net.latest?.players.some((player) =>
      player.id !== net.selfId && player.floor === this.floor && player.seatId === seat.id);
  }

  private predictSit(seat: SeatDef): boolean {
    if (!this.canPredictSit(seat)) return false;
    this.seatPrediction = {
      id: seat.id,
      seated: true,
      until: performance.now() + 2_000,
    };
    this.seatApproach = { id: seat.id, x: this.localX, z: this.localZ };
    this.applySeatPose(seat);
    return true;
  }

  private predictStand(): boolean {
    if (!net.connected || !this.local || this.seatPrediction || !this.localSeatId) return false;
    const approach = this.seatApproach;
    if (!approach || approach.id !== this.localSeatId || isCardTableSeat(this.localSeatId)) return false;
    this.seatPrediction = {
      id: this.localSeatId,
      seated: false,
      until: performance.now() + 2_000,
    };
    this.applyStandPose(approach.x, approach.z);
    return true;
  }

  private applySeatPose(seat: SeatDef): void {
    if (!this.local) return;
    this.localSeatId = seat.id;
    this.localX = seat.x;
    this.localZ = seat.z;
    this.localMoving = false;
    this.localAngle = seat.angle;
    this.local.setPosition(seat.x, seat.z);
    this.local.setTargetAngle(seat.angle);
    this.local.setSeated(seat.angle, seat.drop, seat.kind === "capsule");
    this.selectComputerScreen(seat.computerDeskId
      ? this.currentOffice?.computerScreens.get(seat.computerDeskId) : undefined);
    this.keys.clear();
    this.dragging = false;
    this.lastSentX = seat.x;
    this.lastSentZ = seat.z;
    this.lastSentMoving = false;
    this.lastSentDir = this.localDir;
    this.lastPromptAt = 0;
  }

  private applyStandPose(x: number, z: number): void {
    if (!this.local) return;
    this.localSeatId = "";
    this.localX = x;
    this.localZ = z;
    this.localMoving = false;
    this.local.setSeated(null);
    this.local.setPosition(x, z);
    this.local.setTargetAngle(this.localAngle);
    this.selectComputerScreen(undefined);
    this.keys.clear();
    this.lastSentX = x;
    this.lastSentZ = z;
    this.lastSentMoving = false;
    this.lastPromptAt = 0;
  }

  private restoreSeatPose(seatId: string): void {
    this.seatPrediction = null;
    const seat = seatById(seatId, this.floor);
    if (seat) this.applySeatPose(seat);
    else this.localSeatId = seatId;
  }

  private reconcileSeatPrediction(self: PlayerView | undefined): void {
    const prediction = this.seatPrediction;
    if (!prediction) return;
    if (!self) {
      this.seatPrediction = null;
      this.seatApproach = null;
      return;
    }
    const expired = performance.now() > prediction.until;
    if (prediction.seated) {
      const confirmed = self.seatId === prediction.id;
      const rejected = self.seatId !== "" && self.seatId !== prediction.id;
      if (confirmed || rejected || expired) {
        this.seatPrediction = null;
        if (!confirmed) this.seatApproach = null;
      }
      return;
    }
    // A predicted stand is confirmed as soon as the server clears the seat.
    if (self.seatId === "") {
      this.seatPrediction = null;
      this.seatApproach = null;
      return;
    }
    if (expired) this.restoreSeatPose(prediction.id);
  }

  private tryInteract = (): void => {
    const state = useGame.getState();
    if (
      state.screen !== "game" || selectSelf(state)?.security || waitingForHost(net.latest) ||
      !this.local ||

      state.emoteWheel ||
      state.elevatorOpen ||
      state.worldPanel || state.scoreboard ||
      state.paperPlaneMode ||
      this.localDancing ||
      this.localDrinking || this.localEating
    ) {
      return;
    }
    const choice = this.interactionChoice();
    if (!choice) return;
    const now = performance.now();
    const seat = choice.network ? seatById(choice.id, this.floor) : null;
    // Seat presses are predicted and validated by the server, so a rejected
    // attempt must be retryable immediately instead of being debounced.
    const seatAction = choice.id === "stand" || Boolean(seat && this.canPredictSit(seat));
    if (choice.network && !seatAction && now - this.lastInteractAt < 450 &&
      this.lastInteraction?.id === choice.id && this.lastInteraction.label === choice.label) return;
    this.lastInteractAt = now;
    this.lastInteraction = choice;
    // A prompt can appear between walk packets. Put the approach position on
    // the same ordered socket before the server checks reach, even at 10 Hz.
    this.sendMove(now, true);
    if (!choice.network) this.localInteraction(choice.id);
    else if (choice.id === "stand") this.tryStand();
    else {
      if (seat) this.predictSit(seat);
      net.interact(choice.id);
    }
  };

  private localInteraction(stationId: string): void {
    if (!this.local) return;
    if (stationId === "card-table") {
      this.keys.clear();
      this.dragging = false;
      if (isCardTableSeat(this.localSeatId)) useGame.getState().setWorldPanel("card-table");
      return;
    }
    if (stationId.startsWith("inspect:")) {
      this.keys.clear();
      this.dragging = false;
      useGame.setState({ inspectedRackId: stationId.slice("inspect:".length) });
      useGame.getState().setWorldPanel("rack-inspection");
      return;
    }
    const desk = OPERATIONS.find(d => d.id === stationId);
    if (desk) {
      useGame.setState({ operatorDesk: desk });
      this.keys.clear(); useGame.getState().setWorldPanel("server-console"); return;
    }
    if (isMaintenanceGame(stationId)) {
      const ownerId = net.latest?.maintenance.patch.ownerId;
      if (ownerId && ownerId !== net.selfId) { useGame.getState().addToast("A coworker is using this bench. Give them a moment."); return; }
    }
    if (isKitchenStation(stationId)) {
      unlockKitchenAudio();
      this.keys.clear();
      this.dragging = false;
      useGame.getState().setWorldPanel(stationId);
      return;
    }
    if (stationId === BASKETBALL.id || isSoloGame(stationId)) {
      this.keys.clear();
      this.dragging = false;
      if (stationId === "rc-race") {
        void this.openRcRace();
        return;
      } else if (stationId === BASKETBALL.id) {
        this.basketball = new BasketballGame(this.scene, (basketballRound) => useGame.setState({ basketballRound }));
      } else if (stationId === GOLF_ID) {
        this.openGolf();
      } else {
        this.beginStationActivity(stationId, STATION_ACTIVITIES[stationId]);
      }
      this.labelRenderer.domElement.style.visibility = "hidden";
      this.renderer.domElement.style.cursor = this.stationActivity?.capturesPointer ? "crosshair" : "default";
      useGame.getState().setWorldPanel(stationId);
      return;
    }
    if (stationId === "dots" || stationId === "computer") {
      useGame.getState().setWorldPanel(stationId);
      return;
    }
    if (stationId === "copier" || stationId === "whiteboard") {
      this.keys.clear();
      this.dragging = false;
      useGame.getState().setWorldPanel(stationId);
      return;
    }
    if (stationId === PHOTO_BOOTH.id) {
      this.keys.clear();
      this.dragging = false;
      useGame.getState().setWorldPanel(PHOTO_BOOTH.id);
      return;
    }
    if (stationId === "elevator") {
      this.keys.clear();
      useGame.getState().setElevatorOpen(true);
      return;
    }
    if (stationId === "lounge") {
      this.local.showBubble(
        WATER_GOSSIP[Math.floor(Math.random() * WATER_GOSSIP.length)],
        6000,
      );
      return;
    }
    if (stationId === "reception") {
      this.keys.clear();
      this.dragging = false;
      this.currentOffice?.receptionist?.greet();
      useGame.getState().setWorldPanel("reception");
      return;
    }
    if (stationId === "breakroom") {
      this.local.showBubble(
        BREAK_LINES[Math.floor(Math.random() * BREAK_LINES.length)],
        5200,
      );
    }
  }

  private beginStationActivity(stationId: StationGameId, build: BuildActivity): void {
    this.stationActivity = new StationActivity(this.scene, stationId, build,
      (stationRound) => useGame.setState({ stationRound }));
  }

  private async openRcRace(raceId?: string): Promise<void> {
    const request = Symbol();
    this.rcRaceLoad = request;
    this.rcRaceSession = raceId ?? null;
    useGame.setState({ stationRound: { progress: "", score: "", hint: "", feedback: "Loading RC race…", busy: true } });
    if (!raceId) useGame.getState().setWorldPanel("rc-race");

    try {
      const [{ rcRace, groupRcRace }] = await Promise.all([import("./activities/RcRace"), loadRcCar()]);
      if (this.rcRaceLoad !== request) return;
      const pit = this.currentOffice?.rcPit;
      if (pit) {
        if (raceId) {
          pit.display.visible = false;
          this.renderer.shadowMap.needsUpdate = true;
        } else {
          this.showRcPitCar(pit.carMount);
        }
      }
      this.beginStationActivity("rc-race", raceId ? groupRcRace(raceId) : rcRace);
      this.labelRenderer.domElement.style.visibility = "hidden";
      this.renderer.domElement.style.cursor = "default";
    } catch (error) {
      if (this.rcRaceLoad !== request) return;
      console.warn("[office3d] RC race unavailable", error);
      const state = useGame.getState();
      state.setWorldPanel(null);
      state.addToast(raceId ? "The group RC race couldn’t load." : "The RC race couldn’t load. Try the pit again.", "warn");
    } finally {
      if (this.rcRaceLoad === request) this.rcRaceLoad = null;
    }
  }

  private openGolf(tournamentId?: string): void {
    this.keys.clear();
    this.dragging = false;
    this.golf = new GolfGame(this.scene, (golfRound) => useGame.setState({ golfRound }), tournamentId);
    this.labelRenderer.domElement.style.visibility = "hidden";
    this.renderer.domElement.style.cursor = "default";
  }

  private closeFirstPersonGame(): void {
    this.holdSource = null;
    const pit = this.currentOffice?.rcPit;
    if (this.rcRaceSession && pit) {
      pit.display.visible = true;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.rcRaceSession = null;
    this.swagSprintSession = null;
    if (!this.basketball && !this.golf && !this.stationActivity && !this.rcRaceLoad) return;
    this.rcRaceLoad = null;
    this.basketball?.dispose();
    this.golf?.dispose();
    this.stationActivity?.dispose();
    this.basketball = null;
    this.golf = null;
    this.stationActivity = null;
    this.keys.clear();
    this.dragging = false;
    this.labelRenderer.domElement.style.visibility = "";
    this.renderer.domElement.style.cursor = "";
    this.camera.position.copy(this.cameraTargetState.position);
    this.camera.lookAt(this.cameraTargetState.target);
    if (this.camera.zoom !== 1) {
      this.camera.zoom = 1;
      this.camera.updateProjectionMatrix();
    }
    useGame.setState({ basketballRound: null, golfRound: null, stationRound: null });
  }

  private closeCardTable(): void {
    this.cardTable?.dispose();
    this.cardTable = null;
    this.cardControlsSignature = "";
    this.currentOffice?.cardTableDisplays.forEach(display => { display.visible = true; });
    this.renderer.domElement.style.cursor = "";
    this.labelRenderer.domElement.style.visibility = "";
    useGame.setState({ cardTableControls: [], cardTableStatus: "Taking your seat…" });
  }

  private firstPersonActive(): boolean {
    const state = useGame.getState();
    if (!state.firstPerson || this.floor !== BASEMENT_FLOOR || !this.local) return false;
    if (state.elevatorOpen || state.worldPanel || state.scoreboard || state.emoteWheel || state.paperPlaneMode) return false;
    if (this.localSeatId || this.localDrinking || this.localEating || this.localDancing) return false;
    if (this.localMount) return false;
    if (this.basketball || this.golf || this.stationActivity || this.cardTable) return false;
    return true;
  }

  private updateCamera(dt: number): void {
    const state = useGame.getState();
    const fpActive = this.firstPersonActive();
    if (!fpActive) this.disableFpLight();
    const danceStage = this.localDancing && this.danceDockHeight > 0 &&
      (!state.worldPanel || state.worldPanel === "dance-off") && !state.elevatorOpen && !state.emoteWheel;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const dockHeight = danceStage ? Math.min(this.danceDockHeight, Math.max(0, height - 150)) : 0;
    // Shift the scene's visual center into the free space above the measured
    // controls. Labels use this same projection, so they stay on the dancer.
    if (dockHeight > 0) {
      const view = this.camera.view;
      if (!view?.enabled || view.offsetY !== dockHeight / 2 || view.fullWidth !== width || view.fullHeight !== height)
        this.camera.setViewOffset(width, height, 0, dockHeight / 2, width, height);
    } else if (this.camera.view?.enabled) this.camera.clearViewOffset();
    // A longer lens keeps the three B1 rows at a similar scale.
    const hall = state.screen === "game" && this.floor === BASEMENT_FLOOR && !state.elevatorOpen;
    const fov = fpActive ? 68 : hall ? 31 : isKitchenStation(state.worldPanel) && this.container.clientHeight > this.container.clientWidth ? 65 : 42;
    const atCardEvent = state.worldPanel === CARD_EVENT_PANEL;
    const atCardTable = state.worldPanel === "card-table";
    if (!atCardTable && !atCardEvent && this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    const inGame = state.screen === "game" && Boolean(this.local);
    const copierScreenRef = this.currentOffice?.copierScreen;
    const golfSign = this.currentOffice?.golfSign;
    if (golfSign) golfSign.visible = !(inGame && this.golf);
    if (inGame && state.elevatorOpen) {
      if (!this.elevatorCabin) this.elevatorCabin = new ElevatorCabin(this.scene, this.materials);
      this.elevatorCabin.group.visible = true;
      if (this.local) this.local.root.visible = false;
      this.labelRenderer.domElement.style.visibility = "hidden";
      this.elevatorCabin.frameCamera(this.camera, this.container.clientWidth, this.container.clientHeight);
      return;
    }
    if (this.elevatorCabin?.group.visible) {
      this.elevatorCabin.group.visible = false;
      this.labelRenderer.domElement.style.visibility = "";
      this.camera.position.copy(this.cameraTargetState.position);
      this.camera.lookAt(this.cameraTargetState.target);
    }
    const eventSeat = atCardEvent ? state.view?.cardEvent?.seats.find(({ id }) => id === state.selfId) : undefined;
    const table = eventSeat ? BLUFF_TABLE : atCardTable && cardTableForSeat(this.localSeatId);
    if (inGame && this.currentOffice && this.floor === CARD_FLOOR && table) {
      const cardSeatId = eventSeat ? table.seatIds[eventSeat.index] : this.localSeatId;
      if (!this.cardTable) {
        this.keys.clear();
        this.dragging = false;
        this.cardTable = new CardTable3D(this.currentOffice.group, table, {
          send: (action) => net.cards(action),
          exit: () => useGame.getState().setWorldPanel(null),
          report: (status) => {
            if (useGame.getState().cardTableStatus !== status) useGame.setState({ cardTableStatus: status });
          },
        });
        const display = this.currentOffice.cardTableDisplays.get(table);
        if (display) display.visible = false;
      }
      if (this.local) this.local.root.visible = false;
      this.labelRenderer.domElement.style.visibility = "hidden";
      const cards = (state.cards?.mode === "event") === atCardEvent ? state.cards : null;
      this.cardTable.update(cards, state.selfId ?? net.selfId, net.serverNow(), dt);
      const seat = seatById(cardSeatId, this.floor);
      if (seat) this.cardTable.setSeat(seat);
      this.cardTable.frameCamera(this.camera, this.container.clientWidth, this.container.clientHeight);
      if (performance.now() - this.lastCardControlsAt > 150) {
        this.lastCardControlsAt = performance.now();
        const controls = this.cardTable.getActions();
        const signature = JSON.stringify(controls);
        if (signature !== this.cardControlsSignature) {
          this.cardControlsSignature = signature;
          useGame.setState({ cardTableControls: controls });
        }
      }
      return;
    }
    const firstPerson = this.basketball ?? this.golf ?? this.stationActivity;
    if (firstPerson) {
      if (this.local) this.local.root.visible = false;
      firstPerson.update(dt);
      firstPerson.frameCamera(this.camera);
      return;
    }
    const board = state.worldPanel === "whiteboard" ? this.nearestWhiteboard() : null;
    const receptionist = state.worldPanel === "reception" ? this.currentOffice?.receptionist : null;
    if (inGame && (board || receptionist)) {
      // Coworkers and mounts can stand between the camera and the interaction.
      if (this.local) this.local.root.visible = false;
      for (const { avatar } of this.remotes.values()) avatar.root.visible = false;
      for (const { model } of this.personalMounts.values()) model.root.visible = false;
      this.labelRenderer.domElement.style.visibility = "hidden";
      if (board) this.updateWhiteboardCamera(board, width, height, dt);
      else receptionist?.frameCamera(this.camera);
      return;
    }
    if (inGame && isKitchenStation(state.worldPanel) && this.currentOffice?.kitchen) {
      if (this.local) this.local.root.visible = false;
      this.labelRenderer.domElement.style.visibility = "hidden";
      this.currentOffice.kitchen.frameCamera(this.camera, state.worldPanel, this.container.clientWidth, this.container.clientHeight);
      return;
    }
    if (inGame && state.worldPanel === "copier" && this.floor === GROUND_FLOOR) {
      // Paper Jam plays on the copier's own display: line the camera up with
      // the control-panel screen so the HTML game docks over it exactly.
      if (this.local) this.local.root.visible = false;
      this.labelRenderer.domElement.style.visibility = "hidden";
      if (copierScreenRef && canAlignCopier()) {
        this.updateCopierCamera(copierScreenRef, dt);
      } else {
        if (state.copierViewReady) useGame.setState({ copierViewReady: false });
        const portrait = this.container.clientHeight > this.container.clientWidth;
        const focus = new THREE.Vector3(9.82, 0.72, 0.06);
        focus.addScaledVector(new THREE.Vector3(0.5, 0, 0.86).normalize(), portrait ? 0 : 0.9);
        const offset = new THREE.Vector3(-1.8, 1.15, 1.1);
        if (portrait) offset.multiplyScalar(1.28);
        this.easeCamera(focus, focus.clone().add(offset), dt, 7.5);
      }
      return;
    }
    if (!firstPerson && !state.elevatorOpen) this.labelRenderer.domElement.style.visibility = "";
    // B1 uses a standing console. Leave its live display material intact when we pull back.
    const cabinet = state.worldPanel === "rack-inspection" ? state.inspectedRackId : null;
    const displayId = cabinet ?? (state.worldPanel === "server-console" ? state.operatorDesk?.id : null);
    if (hall && displayId) {
      const screen = this.currentOffice?.computerScreens.get(displayId);
      if (screen) {
        this.labelRenderer.domElement.style.visibility = "hidden";
        this.updateComputerCamera(screen, true, dt, cabinet ? rackView(cabinet) : canAlignMonitor() ? DOT9_CRT : COMPACT_DOT9);
        return;
      }
    }
    if (inGame && this.localComputerScreen) {
      const focusScreen = state.worldPanel === "computer";
      if (focusScreen) this.renderer.domElement.style.cursor = "";
      this.updateComputerCamera(this.localComputerScreen, focusScreen, dt);
      return;
    }
    if (fpActive && this.local) {
      this.local.root.visible = false;
      this.labelRenderer.domElement.style.visibility = "hidden";
      this.frameFirstPerson(dt);
      return;
    }
    if (this.local) this.local.root.visible = true;
    const target = new THREE.Vector3();

    if (inGame) {
      target.set(this.localX, this.localMount ? 1.85 : this.localSeatId ? 1.03 : 1.22, this.localZ);
    } else {
      const t = this.previewTime;
      target.set(0.25, 1.18, 2.35 + Math.sin(t * 0.07) * 0.25);
    }

    let yaw = this.cameraYaw;
    let pitch = this.cameraPitch;
    let distance = this.cameraDistance;
    if (inGame && this.floor === BASEMENT_FLOOR) {
      // Keep the center aisle in view from the lift. Look over a row when
      // passing behind it, then ease back down for close-up inspections.
      const behind = (row: { z: number; depth: number }, gap: number) => {
        const dz = row.z - this.localZ;
        return THREE.MathUtils.smoothstep(dz, 0, row.depth / 2 + 0.35)
          * (1 - THREE.MathUtils.smoothstep(dz, row.depth / 2 + 0.55, row.depth / 2 + 2.5))
          * THREE.MathUtils.smoothstep(Math.abs(this.localX), gap / 2 - 0.7, gap / 2 + 0.25);
      };
      const lift = Math.max(behind(REAR, 0), behind(MIDDLE, MIDDLE.aisle), behind(FRONT, FRONT.aisle) * 0.62);
      const entry = THREE.MathUtils.smoothstep(this.localZ, 0.7, 5.7);
      pitch = THREE.MathUtils.lerp(pitch + entry * 0.1, 1.13, lift);
      const wide = THREE.MathUtils.smoothstep(width / height, 0.86, 1.91);
      distance += (1.25 + entry * 6.65) * Math.min(1, distance / GAME_DISTANCE);
      const overview = THREE.MathUtils.smoothstep(distance, 9, 16);
      target.x -= this.localX * entry * wide * overview * 0.65;
      target.z -= entry * 4.88 * overview;
      distance *= Math.tan(THREE.MathUtils.degToRad(21)) / Math.tan(THREE.MathUtils.degToRad(fov / 2));
    }
    const escort = selectSelf(state)?.security?.escort;
    let wallView = 0;
    if (escort) {
      // Keep the elevator and both flanking guards in shot, including on phones.
      const { pickupAt } = escort;
      yaw = THREE.MathUtils.lerp(-0.94, -0.42, THREE.MathUtils.smoothstep(net.serverNow(), pickupAt - 700, pickupAt + 600));
      pitch = 0.53;
      distance = Math.max(7.3, 4.4 / this.camera.aspect);
      target.set(this.localX, 1.05, this.localZ);
      // Look along the partition during pickups behind reception. The normal
      // chase angle would put the wall between the camera and the guards.
      if (this.floor === GROUND_FLOOR && RECEPTION_WALL) {
        const { from, to, at } = RECEPTION_WALL;
        const side = target.x - THREE.MathUtils.clamp(target.x, from, to);
        wallView = (1 - THREE.MathUtils.smoothstep(Math.abs(side), 0.55, 4.3)) *
          (1 - THREE.MathUtils.smoothstep(target.z - at, 0, 1.55)) *
          (1 - THREE.MathUtils.smoothstep(at - target.z, 1.6, 4.6));
        yaw = THREE.MathUtils.lerp(yaw, Math.PI * 0.54, wallView);
        pitch += 0.25 * wallView;
      }
    }
    if (danceStage) {
      yaw = 0;
      pitch = state.worldPanel === "dance-off" ? 0.58 : 0.32;
      distance = Math.max(6.8, 4.8 * height / Math.max(150, height - dockHeight));
      target.set(this.localX, 1.05, this.localZ);
    }
    if (!inGame) {
      yaw = 0.05 + Math.sin(this.previewTime * 0.055) * 0.07;
      pitch = 0.66;
      distance = 15.8 + Math.sin(this.previewTime * 0.04) * 0.3;
    }

    const desiredTarget = target.clone().add(new THREE.Vector3(0, 0.1, 0));
    if (inGame && !danceStage) {
      // Bias the framing toward the middle of the office. Near the east or west
      // wall the raw follow cam puts half the frame on the cutaway edge.
      const edgeX = THREE.MathUtils.clamp(this.localX / 9.5, -1, 1);
      const edgeZ = THREE.MathUtils.clamp(this.localZ / 7, -1, 1);
      desiredTarget.x -= edgeX * 1.35 * (1 - wallView);
      desiredTarget.z -= edgeZ * (edgeZ > 0 ? 0.95 : 0.45) * (1 - wallView);
      if (this.floor !== BASEMENT_FLOOR) distance *= 1 - Math.min(0.16, Math.abs(edgeX) * 0.11);
    }
    const offset = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(pitch) * distance,
      Math.sin(pitch) * distance,
      Math.cos(yaw) * Math.cos(pitch) * distance,
    );
    const desiredPosition = desiredTarget.clone().add(offset);

    if (inGame && !danceStage) {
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

    this.easeCamera(desiredTarget, desiredPosition, dt);
  }

  private frameFirstPerson(dt: number): void {
    const time = performance.now();
    const bob = this.localMoving ? Math.sin(time * 0.011) * 0.018 : 0;
    const eye = new THREE.Vector3(this.localX, 1.58 + bob, this.localZ);
    const dir = new THREE.Vector3(
      -Math.sin(this.cameraYaw) * Math.cos(this.fpPitch),
      Math.sin(this.fpPitch),
      -Math.cos(this.cameraYaw) * Math.cos(this.fpPitch),
    );
    this.camera.position.lerp(eye, 1 - Math.exp(-dt * 14));
    this.camera.lookAt(this.camera.position.clone().add(dir));
    this.ensureFpLight();
    if (this.fpLight && this.fpLightTarget) {
      this.fpLight.position.copy(this.camera.position);
      this.fpLightTarget.position.copy(this.camera.position).add(dir.clone().multiplyScalar(4));
      this.fpLightTarget.updateMatrixWorld();
    }
  }

  private ensureFpLight(): void {
    if (this.fpLight) {
      this.fpLight.visible = true;
      return;
    }
    const light = new THREE.SpotLight(0xcfeaff, 5, 9, Math.PI / 8, 0.8, 1.1);
    light.castShadow = false;
    this.fpLightTarget = new THREE.Object3D();
    this.scene.add(light, this.fpLightTarget);
    light.target = this.fpLightTarget;
    this.fpLight = light;
  }

  private disableFpLight(): void {
    if (this.fpLight) this.fpLight.visible = false;
  }

  private nearestWhiteboard(): Whiteboard | undefined {
    let nearest: Whiteboard | undefined;
    let best = Infinity;
    for (const board of this.currentOffice?.whiteboards ?? []) {
      const d = distance(this.localX, this.localZ, board.center.x, board.center.z);
      if (d < best) { best = d; nearest = board; }
    }
    return nearest;
  }

  private updateWhiteboardCamera(board: Whiteboard, width: number, height: number, dt: number): void {
    const current = useGame.getState().whiteboardView;
    const view = whiteboardView(width, height, board.width / board.height);
    view.ready = this.alignSurface(board, board.width, view.fullWidth, dt, current?.ready || this.reducedMotion.matches);
    // Lay out the notes before the camera arrives, then enable the writing controls.
    if (current?.width !== view.width || current.height !== view.height || current.ready !== view.ready) {
      useGame.setState({ whiteboardView: view });
    }
  }

  private updateCopierCamera(screen: ScreenFrame, dt: number): void {
    const width = Math.max(1, copierWidthInPixels(this.container.clientWidth));
    const ready = this.alignSurface(screen, COPIER_SCREEN_WIDTH, width, dt);
    if (useGame.getState().copierViewReady !== ready) useGame.setState({ copierViewReady: ready });
  }

  private snapCamera(target: THREE.Vector3, position: THREE.Vector3): void {
    this.cameraTargetState.position.copy(position);
    this.cameraTargetState.target.copy(target);
    this.camera.position.copy(position);
    this.camera.lookAt(target);
  }

  /** Frame a real surface head-on, then lock the projection to its controls. */
  private alignSurface(screen: ScreenFrame, physicalWidth: number, pixels: number, dt: number, lock = false): boolean {
    const target = screen.center;
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov * 0.5);
    const cameraDistance = physicalWidth * this.container.clientHeight / (2 * Math.tan(halfFov) * pixels);
    const position = screen.center.clone().addScaledVector(screen.normal, cameraDistance);

    if (!lock) this.easeCamera(target, position, dt, 13);
    const ready = lock || (this.camera.position.distanceToSquared(position) < 0.000025 &&
      this.cameraTargetState.target.distanceToSquared(target) < 0.000025);
    if (ready) this.snapCamera(target, position);
    return ready;
  }

  private updateComputerCamera(screen: ScreenFrame, focusScreen: boolean, dt: number, crt: MonitorFrame = OFFICE_CRT): void {
    const target = screen.center.clone();
    const position = screen.center.clone();
    if (focusScreen) {
      const height = this.container.clientHeight;
      const width = crt.widthInPixels(this.container.clientWidth, height);
      const halfFov = THREE.MathUtils.degToRad(this.camera.fov * 0.5);
      const cameraDistance = crt === OFFICE_CRT && !canAlignMonitor()
        ? 0.51
        : crt.width * height / (2 * Math.tan(halfFov) * width);
      if ("offset" in crt) {
        // Keep the physical controls and the working drive bays in view below the display.
        target.y -= crt.offset * height * crt.width / width;
        position.y = target.y;
      }
      position.addScaledVector(screen.normal, cameraDistance);
    } else {
      target.addScaledVector(screen.normal, 0.33);
      target.y += 0.06;
      position.addScaledVector(screen.normal, 1.51).addScaledVector(screen.right, 0.67);
      position.y += 0.84;
    }

    // After zooming in, keep the glass and the console together through phone
    // rotation and keyboard resizes. Opening another panel resets readiness.
    const locked = crt !== OFFICE_CRT && (useGame.getState().computerViewReady || this.reducedMotion.matches);
    if (!locked) this.easeCamera(target, position, dt, 13);
    const ready = focusScreen && (locked || (
      this.camera.position.distanceToSquared(position) < 0.000025 &&
      this.cameraTargetState.target.distanceToSquared(target) < 0.000025
    ));
    if (ready) this.snapCamera(target, position);
    if (this.local) {
      const nearAvatar = this.camera.position.y < 1.52 &&
        distance(this.camera.position.x, this.camera.position.z, this.localX, this.localZ) < 0.65;
      this.local.root.visible = crt === OFFICE_CRT && !nearAvatar;
    }
    if (useGame.getState().computerViewReady !== ready) useGame.setState({ computerViewReady: ready });
  }

  private easeCamera(desiredTarget: THREE.Vector3, desiredPosition: THREE.Vector3, dt: number, speed = 6.5): void {
    const targetEase = 1 - Math.exp(-dt * speed);
    const positionEase = 1 - Math.exp(-dt * speed * 0.8);
    this.cameraTargetState.target.lerp(desiredTarget, targetEase);
    this.cameraTargetState.position.lerp(desiredPosition, positionEase);
    this.camera.position.lerp(
      this.cameraTargetState.position,
      1 - Math.exp(-dt * 12),
    );
    this.camera.lookAt(this.cameraTargetState.target);
  }

  private updateBoard(notes: BoardNote[]): void {
    const view = useGame.getState().whiteboardView;
    const signature = notes.map((note) => note.id).join(",") + (view ? `:${view.width}:${view.height}:${view.page}` : "");
    if (signature === this.boardSignature) return;
    this.boardSignature = signature;
    const texture = this.materials.whiteboard.map;
    const ctx = (texture?.image as HTMLCanvasElement | undefined)?.getContext("2d");
    if (!ctx || !texture) return;
    paintWhiteboard(ctx, notes, view);
    // Keep fine strokes sharp head-on and filter the lettering at office distances.
    texture.minFilter = view ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
    texture.needsUpdate = true;
  }

  private bindBus(): void {
    this.offs.push(bus.on("dance:layout", ({ height }) => { this.danceDockHeight = height; }));
    this.offs.push(bus.on("dance:step", (move) => {
      if (!this.localDancing || !this.local) return;
      this.predictedDanceMove = move;
      const dance = net.latest?.danceOff;
      this.local.setDiscoDance(dance?.startsAt ?? null, net.serverNow(), move);
    }));
    this.offs.push(bus.on("snapshot", () => this.discoAudio.update()));
    this.offs.push(bus.on("plane:control", (event) => {
      if (event.action === "exit") useGame.getState().setPaperPlaneMode(false);
      else this.throwPaperPlaneAt(event.targetId);
    }));
    this.offs.push(bus.on("plane:launched", (plane) => {
      if (plane.floor === this.floor) this.avatarForSession(plane.ownerId)?.showPlaneThrow();
    }));
    this.offs.push(bus.on("plane:impact", (impact) => {
      if (impact.floor !== this.floor || useGame.getState().screen !== "game") return;
      this.paperPlanes ??= new PaperPlanes3D(this.scene);
      this.paperPlanes.impact(impact);
      if (impact.targetId) {
        const avatar = this.avatarForSession(impact.targetId);
        avatar?.showPlaneHit(impact.direction.x, impact.direction.z);
        avatar?.showBubble("Ouch!", 1100);
        if (impact.targetId === net.selfId) {
          this.paperPlaneAudio.hit(0.85);
          useGame.setState({ paperPlaneHitAt: performance.now() });
        }
        if (impact.ownerId === net.selfId) {
          const name = net.latest?.players.find((player) => player.id === impact.targetId)?.name ?? "your coworker";
          useGame.setState({ paperPlaneNotice: `Paper plane hit ${name}!` });
        }
      }
    }));
    this.offs.push(bus.on("cards:control", (id) => this.cardTable?.activate(id)));
    this.offs.push(bus.on("snapshot", (view) => this.updateBoard(view.board)));
    this.offs.push(bus.on("interact", () => this.tryInteract()));
    this.offs.push(bus.on("stand", () => this.tryStand()));
    this.offs.push(bus.on("basketball", (action) => {
      if (action === "shoot") this.basketball?.shoot();
      else this.basketball?.replay();
    }));
    this.offs.push(bus.on("golf", () => this.golf?.advance()));
    this.offs.push(bus.on("hold", (phase) => this.handleHold("pointer", phase)));
    this.offs.push(bus.on("activity", (event) => {
      if (event.action === "primary") this.stationActivity?.primary(this.camera);
      else this.stationActivity?.joystick(event.x, event.y, event.active);
    }));
    this.offs.push(useGame.subscribe((state, previous) => {
      if (state.screen !== previous.screen) this.discoAudio.update();
      if (state.whiteboardView !== previous.whiteboardView) this.updateBoard(net.latest?.board ?? []);
      if (state.scoreboard && !previous.scoreboard) this.onBlur();
      if (waitingForHost(state.view) && !waitingForHost(previous.view)) {
        this.onBlur();
        this.stationActivity?.joystick(0, 0, false);
        inputState.joyX = inputState.joyY = 0;
      }
      if (previous.paperPlaneMode && !state.paperPlaneMode) {
        this.local?.setPaperPlaneReady(false);
        this.renderer.domElement.style.cursor = "";
        this.lastPromptAt = 0;
      }
      if (previous.worldPanel === "card-table" && state.worldPanel !== "card-table") {
        this.closeCardTable();
        if (state.screen === "game" && isCardTableSeat(this.localSeatId)) net.interact("stand");
      }
      if (previous.worldPanel === CARD_EVENT_PANEL && state.worldPanel !== CARD_EVENT_PANEL) this.closeCardTable();
      if (isMaintenanceGame(previous.worldPanel) && state.worldPanel !== previous.worldPanel) net.maintenance({ action: "cancel", game: previous.worldPanel });
      if (state.elevatorOpen && !previous.elevatorOpen) {
        this.keys.clear();
        this.dragging = false;
      }
      if ((previous.worldPanel === "basketball" || previous.worldPanel === SHOOTOUT_ID ||
        previous.worldPanel === GROUP_RC_PANEL || previous.worldPanel === GROUP_SWAG_PANEL || previous.worldPanel === GROUP_GOLF_PANEL || isSoloGame(previous.worldPanel)) &&
        state.worldPanel !== previous.worldPanel) this.closeFirstPersonGame();
    }));
    this.offs.push(
      bus.on("emote", (payload: EmoteEventPayload) => {
        const avatar = this.avatarForSession(payload.id);
        avatar?.showEmote(payload.emote);
        if (avatar) this.currentOffice?.receptionist?.react(payload.emote, avatar.x, avatar.z, performance.now());
      }),
    );
    this.offs.push(
      bus.on("fx", (payload: FxPayload) => {
        this.playFx(payload);
      }),
    );
    this.offs.push(
      bus.on("interact:rejected", (payload) => {
        const prediction = this.seatPrediction;
        if (!prediction || payload.floor !== this.floor) return;
        if (prediction.seated && payload.stationId === prediction.id) {
          this.seatPrediction = null;
          this.seatApproach = null;
          // Trust the server's position rather than the predicted approach:
          // the sit may have been rejected from a slightly older move.
          this.applyStandPose(payload.x, payload.y);
        } else if (!prediction.seated && payload.stationId === "stand") {
          this.restoreSeatPose(prediction.id);
        }
      }),
    );
    this.offs.push(
      bus.on("correction", (payload: CorrectionPayload) => {
        if (!this.local || this.localSeatId || this.localDrinking || this.floor !== payload.floor) return;
        if (distance(this.localX, this.localZ, payload.x, payload.y) > (this.localMount ? 0.025 : 0.7)) {
          this.localX = payload.x;
          this.localZ = payload.y;
          this.local.setPosition(payload.x, payload.y);
        }
      }),
    );
  }

  private bindInput(): void {
    window.addEventListener("pointerdown", this.discoAudio.unlock, true);
    window.addEventListener("keydown", this.discoAudio.unlock, true);
    window.addEventListener("pointerdown", this.paperPlaneAudio.unlock, true);
    window.addEventListener("keydown", this.paperPlaneAudio.unlock, true);
    window.addEventListener("keydown", this.onCardKeyDown, true);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    canvas.addEventListener("click", this.onCanvasClick);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("webglcontextrestored", this.refreshShadows);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    window.addEventListener("resize", this.resize);
  }

  private unbindInput(): void {
    window.removeEventListener("pointerdown", this.discoAudio.unlock, true);
    window.removeEventListener("keydown", this.discoAudio.unlock, true);
    window.removeEventListener("pointerdown", this.paperPlaneAudio.unlock, true);
    window.removeEventListener("keydown", this.paperPlaneAudio.unlock, true);
    window.removeEventListener("keydown", this.onCardKeyDown, true);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    canvas.removeEventListener("pointercancel", this.onPointerUp);
    canvas.removeEventListener("click", this.onCanvasClick);
    canvas.removeEventListener("wheel", this.onWheel);
    canvas.removeEventListener("webglcontextrestored", this.refreshShadows);
    window.removeEventListener("resize", this.resize);
  }

  // Card reference pages get Escape before the general HUD's stand-up shortcut,
  // including after hot reload or reconnect changes listener registration order.
  private onCardKeyDown = (event: KeyboardEvent): void => {
    if (!this.cardTable || waitingForHost(net.latest) || useGame.getState().scoreboard) return;
    const target = event.target as HTMLElement | null;
    if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
    if (!["Escape", "ArrowLeft", "ArrowRight"].includes(event.key) && target instanceof HTMLButtonElement) return;
    if (this.cardTable.key(event.key)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };

  private handleHold(source: "keyboard" | "pointer", phase: HoldPhase): void {
    if (phase === "start") {
      if (this.holdSource || waitingForHost(net.latest) || useGame.getState().scoreboard) return;
      this.holdSource = source;
    } else {
      if (this.holdSource !== source) return;
      this.holdSource = null;
    }
    this.golf?.hold(phase);
    this.stationActivity?.hold(phase);
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (waitingForHost(net.latest) || useGame.getState().scoreboard) return;
    const key = event.key.toLowerCase();
    const security = selectSelf(useGame.getState())?.security;
    if (security) {
      if (!security.escort && !useGame.getState().worldPanel &&
        ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) this.keys.add(key);
      return;
    }
    if (key === "escape" && useGame.getState().paperPlaneMode) {
      event.preventDefault();
      useGame.getState().setPaperPlaneMode(false);
      return;
    }
    if (key === "escape" && this.firstPersonActive()) {
      event.preventDefault();
      useGame.getState().setFirstPerson(false);
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (this.localDancing) return;
    if (key === "p" && !event.repeat) {
      event.preventDefault();
      this.togglePaperPlanes();
      return;
    }
    if (key === "v" && !event.repeat) {
      const state = useGame.getState();
      const canUseView = state.screen === "game" && !state.worldPanel && !state.elevatorOpen &&
        !state.emoteWheel && !state.scoreboard &&
        !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement);
      if (this.floor === BASEMENT_FLOOR && canUseView) {
        event.preventDefault();
        state.setFirstPerson(!state.firstPerson);
        return;
      }
    }
    if (key === "f" && !event.repeat) {
      const state = useGame.getState();
      if (state.screen === "game" && !state.worldPanel && !state.elevatorOpen && !state.emoteWheel &&
        !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement)) {
        net.food({ action: "eat" });
      }
    }
    if (useGame.getState().elevatorOpen) return;
    if (this.cardTable) return;
    const space = event.code === "Space" && (!(target instanceof HTMLButtonElement) || target.classList.contains("game-hold"));
    if (this.basketball) {
      const yaw = key === "arrowright" ? 1 : key === "arrowleft" ? -1 : 0;
      const pitch = key === "arrowup" ? 1 : key === "arrowdown" ? -1 : 0;
      if (yaw || pitch) {
        event.preventDefault();
        this.basketball.aim(yaw * 0.024, pitch * 0.024);
      } else if (space) {
        event.preventDefault();
        if (!event.repeat) {
          if (useGame.getState().basketballRound?.results.length === BASKETBALL.shots.length) this.basketball.replay();
          else this.basketball.shoot();
        }
      }
      return;
    }
    if (this.golf) {
      const yaw = key === "arrowright" ? 1 : key === "arrowleft" ? -1 : 0;
      if (yaw) {
        event.preventDefault();
        this.golf.aim(yaw * 0.027);
      } else if (space) {
        event.preventDefault();
        if (!event.repeat) {
          if (useGame.getState().golfRound?.outcome) this.golf.advance();
          else this.handleHold("keyboard", "start");
        }
      }
      return;
    }
    if (this.stationActivity) {
      if (space) {
        event.preventDefault();
        if (!event.repeat) {
          if (this.stationActivity.canHold) this.handleHold("keyboard", "start");
          else this.stationActivity.primary(this.camera);
        }
      } else if (this.stationActivity.key(key, true)) {
        event.preventDefault();
        this.keys.add(key);
      }
      return;
    }
    if (key === "e") {
      if (!event.repeat) this.tryInteract();
      return;
    }
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
      this.keys.add(key);
    }
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === "Space") this.handleHold("keyboard", "release");
    const key = event.key.toLowerCase();
    this.keys.delete(key);
    this.stationActivity?.key(key, false);
  };

  private onBlur = (): void => {
    if (this.holdSource) this.handleHold(this.holdSource, "cancel");
    for (const key of this.keys) this.stationActivity?.key(key, false);
    if (this.dragging) this.stationActivity?.pointer("cancel", this.camera, 0, 0);
    this.keys.clear();
    this.dragging = false;
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (useGame.getState().screen !== "game" || this.localComputerScreen || this.securityRoom) return;
    if (!event.isPrimary || event.button !== 0) return;
    if (this.cardTable) { this.dragTravel = 0; return; }
    this.dragging = true;
    this.dragTravel = 0;
    this.dragPointerId = event.pointerId;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.renderer.domElement.setPointerCapture(event.pointerId);
    if (this.stationActivity) {
      const point = this.pointerNdc(event);
      this.stationActivity.pointer("down", this.camera, point.x, point.y);
    }
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (useGame.getState().paperPlaneMode && !this.dragging) {
      this.renderer.domElement.style.cursor = this.paperPlaneTarget(event) ? "crosshair" : "";
    }
    if (this.cardTable) {
      const point = this.pointerNdc(event);
      this.renderer.domElement.style.cursor = this.cardTable.pointer(this.camera, point.x, point.y, false) ? "pointer" : "";
      return;
    }
    if (this.localComputerScreen) {
      this.renderer.domElement.style.cursor = this.hitsComputerScreen(event) ? "pointer" : "";
      return;
    }
    if (!this.dragging || event.pointerId !== this.dragPointerId) return;
    const dx = event.clientX - this.lastPointerX;
    const dy = event.clientY - this.lastPointerY;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.dragTravel += Math.hypot(dx, dy);
    if (this.basketball) {
      this.basketball.aim(dx * 0.0025, -dy * 0.0025);
      return;
    }
    if (this.golf) {
      this.golf.aim(dx * 0.0034);
      return;
    }
    if (this.stationActivity) {
      if (this.stationActivity.capturesPointer) {
        const point = this.pointerNdc(event);
        this.stationActivity.pointer("move", this.camera, point.x, point.y);
      } else if (this.dragTravel > 5) this.stationActivity.aim(-dx * 0.004, -dy * 0.004);
      return;
    }
    if (this.firstPersonActive()) {
      this.cameraYaw -= dx * 0.0045;
      if (this.cameraYaw > Math.PI) this.cameraYaw -= Math.PI * 2;
      if (this.cameraYaw < -Math.PI) this.cameraYaw += Math.PI * 2;
      this.fpPitch = THREE.MathUtils.clamp(this.fpPitch - dy * 0.0035, -1.15, 1.15);
      return;
    }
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
    if (this.dragging && this.stationActivity) {
      const point = this.pointerNdc(event);
      if (this.stationActivity.capturesPointer) {
        this.stationActivity.pointer(event.type === "pointercancel" ? "cancel" : "up", this.camera, point.x, point.y);
      } else if (event.type === "pointerup" && this.dragTravel <= 5) {
        this.stationActivity.tap(this.camera, point.x, point.y);
      }
    }
    this.dragging = false;
    this.dragPointerId = -1;
  };

  private pointerNdc(event: MouseEvent): THREE.Vector2 {
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect();
    return this.mousePosition.set(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2);
  }

  private hitsComputerScreen(event: MouseEvent): boolean {
    const screen = this.localComputerScreen;
    if (!screen || useGame.getState().prompt?.id !== "computer") return false;
    this.raycaster.setFromCamera(this.pointerNdc(event), this.camera);
    this.raycaster.far = Infinity;
    return this.raycaster.intersectObject(screen.mesh, false).length > 0;
  }

  private hitsElevator(event: MouseEvent): boolean {
    if (!this.elevatorDoor) return false;
    if (distance(this.localX, this.localZ, ELEVATOR.landingX, ELEVATOR.z) > 2.4) return false;
    this.raycaster.setFromCamera(this.pointerNdc(event), this.camera);
    this.raycaster.far = Infinity;
    return this.raycaster.intersectObject(this.elevatorDoor, false).length > 0;
  }

  private hitsStation(event: MouseEvent): boolean {
    const id = this.interactionChoice()?.id;
    const target = id === PHOTO_BOOTH.id ? this.currentOffice?.photoBooth
      : id === "whiteboard" ? this.nearestWhiteboard()?.mesh
      : id === "reception" ? this.currentOffice?.receptionist?.root : null;
    if (!target) return false;
    this.raycaster.setFromCamera(this.pointerNdc(event), this.camera);
    this.raycaster.far = Infinity;
    return this.raycaster.intersectObject(target, true).length > 0;
  }

  private onCanvasClick = (event: MouseEvent): void => {
    if (waitingForHost(net.latest) || event.button !== 0) return;
    if (selectSelf(useGame.getState())?.security) {
      if (!useGame.getState().worldPanel && this.securityRoom?.hitsTerminal(this.pointerNdc(event), this.camera))
        useGame.getState().setWorldPanel("conduct");
      return;
    }
    if (this.dragTravel > 5) return;
    if (this.firstPersonActive()) {
      this.tryInteract();
      return;
    }
    if (useGame.getState().paperPlaneMode) {
      const targetId = this.paperPlaneTarget(event);
      if (targetId) this.throwPaperPlaneAt(targetId);
      return;
    }
    if (this.cardTable) {
      const point = this.pointerNdc(event);
      this.cardTable.pointer(this.camera, point.x, point.y, true);
      return;
    }
    if (this.hitsComputerScreen(event) || this.hitsStation(event)) {
      this.tryInteract();
      return;
    }
    if (useGame.getState().screen === "game" && this.hitsElevator(event)) {
      this.keys.clear();
      useGame.getState().setElevatorOpen(true);
    }
  };

  private onWheel = (event: WheelEvent): void => {
    if (useGame.getState().screen !== "game" || this.localComputerScreen || this.firstPersonActive()) return;
    event.preventDefault();
    if (this.cardTable || this.basketball || this.golf || this.stationActivity) return;
    this.cameraDistance = THREE.MathUtils.clamp(
      this.cameraDistance + event.deltaY * 0.0025,
      CAMERA.minDistance,
      CAMERA.maxDistance,
    );
  };

  private refreshShadows = (): void => {
    this.renderer.shadowMap.needsUpdate = true;
  };

  private resize = (): void => {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      MAX_PIXEL_RATIO,
      Math.sqrt(MAX_DRAWING_BUFFER_PIXELS / (width * height)),
    );
    this.renderer.setDrawingBufferSize(width, height, pixelRatio);
    this.lastFrameAt = -Infinity;
    this.labelRenderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  private avatarForSession(sessionId: string): Avatar3D | null {
    if (sessionId === net.selfId) return this.local;
    return this.remotes.get(sessionId)?.avatar ?? null;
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
  }
}
