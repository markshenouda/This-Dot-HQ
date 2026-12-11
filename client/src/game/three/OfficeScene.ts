import * as THREE from "three";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import {
  CARD_TABLE,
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
import {
  HUNT_HINT_MS, huntOrderFor, huntStageById,
  type HuntSolution, type HuntStage,
} from "@shared/scavengerHunt";
import { GOLF_ID, GROUP_GOLF_PANEL } from "@shared/deskGolf";
import { ScavengerMarker } from "./ScavengerMarker";
import { HuntPuzzle3D } from "./HuntPuzzle3D";
import { useHunt } from "../../ui/huntStore";
import { DESK_GOLF, SOLO_GAMES, isSoloGame, type StationGameId } from "@shared/soloGames";
import { isKitchenStation } from "@shared/food";
import { isMaintenanceGame, rackById } from "@shared/maintenance";
import {
  DRILL_BREAKER,
  DRILL_CONSOLE,
  DRILL_SPARES,
  serverDrillObjective,
} from "@shared/serverDrill";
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
import { useGame, type Prompt } from "../../store";
import { bus } from "../bus";
import { canAlignMonitor, CRT_WIDTH, monitorWidthInPixels } from "../computerView";
import { canAlignCopier, COPIER_SCREEN_WIDTH, copierWidthInPixels } from "../copierView";
import { inputState } from "../input";
import { net } from "../net";
import { Avatar3D } from "./Avatar3D";
import { Camel3D } from "./Camel3D";
import { Unicorn3D } from "./Unicorn3D";
import { Reindeer3D } from "./Reindeer3D";
import type { Mount3D } from "./Mount3D";
import { CREATURE_IDS, CREATURES, ridingCreature, type CreatureId, type MountKind } from "@shared/creatures";
import {
  PERSONAL_MOUNT_MOVEMENT,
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
import { buildOffice, type ComputerScreen, type CopierScreen, type OfficeBuild } from "./buildOffice";
import { drawBoardNotes, type OfficeMaterials } from "./officeAssets";
import { loadStartupAssets, STARTUP_STEPS, type StartupProgress } from "../startupAssets";

const MOUNT_MODELS = { unicorn: Unicorn3D, reindeer: Reindeer3D } satisfies Record<CreatureId, new () => Mount3D>;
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
const MAX_PIXEL_RATIO = 1.5;
const MAX_DRAWING_BUFFER_PIXELS = 2_250_000;
const MAX_CACHED_FLOORS = 2;
const HUNT_PUZZLE_ID = "hunt-puzzle";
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

const CONFERENCE_LINES = [
  "The conference room is empty. Someone definitely booked it.",
  "A meeting that could have been an email. Naturally.",
  "I think the projector is broken. Or haunted.",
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
  private elevatorCabin: ElevatorCabin | null = null;
  private signs: ReadonlyArray<THREE.Mesh | THREE.Sprite> = [];
  private readonly signWorld = new THREE.Vector3();
  private readonly signNdc = new THREE.Vector3();
  private readonly playerNdc = new THREE.Vector3();
  private local: Avatar3D | null = null;
  private readonly creatures = new Map<CreatureId, { model: Mount3D; label: CSS2DObject }>();
  private readonly personalMounts = new Map<string, { model: Mount3D; label: CSS2DObject }>();
  private localRiding: CreatureId | null = null;
  private localPersonalMount: { kind: PersonalMountKind; ownerId: string } | null = null;
  private localDancing = false;
  private predictedDanceMove: DanceMove | null = null;
  private danceDockHeight = 0;
  private paperPlanes: PaperPlanes3D | null = null;
  private readonly paperPlaneAudio = new PaperPlaneAudio();
  private readonly discoAudio = new DiscoAudio(() => {
    const self = net.latest?.players.find((player) => player.id === net.selfId);
    return {
      active: useGame.getState().screen === "game" && net.connected &&
        Boolean(self?.connected && self.floor === DISCO_FLOOR),
      serverTime: net.serverNow(),
    };
  });
  private basketball: BasketballGame | null = null;
  private cardTable: CardTable3D | null = null;
  private cardControlsSignature = "";
  private lastCardControlsAt = 0;
  private golf: GolfGame | null = null;
  private stationActivity: StationActivity | null = null;
  private rcRaceSession: string | null = null;
  private swagSprintSession: string | null = null;
  private relocationId = 0;
  private rcRaceLoad: symbol | null = null;
  private readonly requestedRcPits = new WeakSet<THREE.Group>();
  private huntMarker: ScavengerMarker | null = null;
  private huntPuzzle: HuntPuzzle3D | null = null;
  private huntStageId = "";
  private huntStageStartedAt = 0;
  private huntHintSent = false;
  private lastHuntInteractAt = 0;
  private readonly remotes = new Map<string, RemoteEntry>();
  private syncedPlayers: OfficeView | null = null;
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
  private localComputerScreen: ComputerScreen | undefined;
  private localDrinking = false;
  private localEating = false;
  private localAngle = Math.PI;
  private cameraYaw = 0;
  private cameraPitch = GAME_PITCH;
  private cameraDistance = GAME_DISTANCE;
  private fpPitch = 0;
  private fpLight: THREE.SpotLight | null = null;
  private fpLightTarget: THREE.Object3D | null = null;
  private autoDrillRunId = "";
  private holdTimer: number | undefined;
  private holdTarget: string | null = null;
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

  private dust: THREE.Points | null = null;
  private dustBase: Float32Array | null = null;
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

    this.huntPuzzle = new HuntPuzzle3D(this.scene, {
      onChips: (chips) => useHunt.getState().setChips(chips),
      onLetters: (letters) => useHunt.getState().setLetters(letters),
      onAttempt: () => useHunt.getState().fail(),
      onPending: (pending) => useHunt.getState().setPending(pending),
      onLocked: () => useGame.getState().addToast("Find both clue chips before using that panel.", "warn"),
      onSolved: (stage, solution, chips) => this.submitHuntSolution(stage, solution, chips),
    });
    this.offs.push(bus.on("hunt:result", (result) => {
      if (!result.ok) {
        this.huntPuzzle?.reject();
        useHunt.getState().setWrongUntil(result.wrongUntil);
        return;
      }
      // Keep "Checking…" until the next snapshot advances the stage; this
      // avoids a brief flicker back to the solved panel.
    }));
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  private submitHuntSolution(stage: HuntStage, solution: HuntSolution, chips: string[]): void {
    const hunt = net.latest?.hunt;
    if (!hunt) return;
    useHunt.getState().setPending(true);
    net.scavengerHunt({ action: "solve", huntId: hunt.id, stageId: stage.id, solution, chips });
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
    this.createDust();
    this.bindBus();
    this.updateBoard(net.latest?.board ?? []);
    this.bindInput();
    this.resize();

    this.cameraTarget.copy(this.cameraTargetState.target);
    this.cameraPosition.set(0.3, 10.6, 14.6);
    this.camera.position.copy(this.cameraPosition);
    this.camera.lookAt(this.cameraTarget);
    this.cameraTargetState.position.copy(this.cameraPosition);
    this.cameraTargetState.target.copy(this.cameraTarget);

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
    this.huntMarker?.dispose(); this.huntMarker = null;
    this.huntPuzzle?.dispose(); this.huntPuzzle = null;
    this.elevatorCabin?.dispose();
    this.elevatorCabin = null;
    this.paperPlanes?.destroy();
    this.paperPlanes = null;
    this.paperPlaneAudio.dispose();
    this.discoAudio.dispose();

    this.local?.destroy();
    this.local = null;
    for (const { model } of this.creatures.values()) model.destroy();
    this.creatures.clear();
    for (const { model } of this.personalMounts.values()) model.destroy();
    this.personalMounts.clear();
    for (const entry of this.remotes.values()) entry.avatar.destroy();
    this.remotes.clear();

    if (this.dust) {
      this.dust.geometry.dispose();
      const material = this.dust.material as THREE.PointsMaterial;
      material.map?.dispose();
      material.dispose();
      this.dust.removeFromParent();
    }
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
    if (!preview && net.latest?.hostedLobby) return;
    this.previewTime += dt;

    this.syncPlayers();
    if (!this.running) return;
    this.syncDiscoClocks(net.serverNow());
    this.discoAudio.update();
    const view = net.latest, state = useGame.getState();
    const drill = view?.serverDrill;
    if (drill?.phase === "active" && this.floor === BASEMENT_FLOOR && drill.runId !== this.autoDrillRunId) {
      this.autoDrillRunId = drill.runId;
      if (!state.firstPerson) useGame.setState({ firstPerson: true });
    }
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
    if (view?.maintenance) {
      this.currentOffice?.maintenance.update(view, time, state.worldPanel === "find-bug");
    }
    const drillDoor = drill ? this.currentOffice?.serverDoors.get(drill.rackId) : undefined;
    if (drillDoor) {
      const target = drill?.phase === "active" && drill.doorOpen ? -1.82 : 0;
      drillDoor.rotation.y += (target - drillDoor.rotation.y) * Math.min(1, dt * 7);
    }
    const kitchen = net.latest?.kitchen;
    if (kitchen) this.currentOffice?.kitchen?.update(kitchen, dt, time, Math.hypot(this.localX - 8.3, this.localZ + 6.8) < 5, net.serverNow());
    this.currentOffice?.disco?.update(net.serverNow());
    this.updateCreatures(dt, time);
    this.updateLocal(dt, time);
    this.updateRemotes(dt, time);
    this.updatePersonalMounts(dt, time);
    this.positionCreatures();
    this.positionPersonalMounts();
    this.updatePaperPlanes(dt, time);
    this.updateHuntMarker(time);
    this.updatePrompt(time);
    this.updateSigns(dt);
    this.updateDust(time);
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
        useGame.setState({ bootPhase: "error", gameReady: false });
        return;
      }
    }
    const seen = new Set<string>();
    const playing = new Set(view.groupGolf?.players.map((player) => player.id) ??
      view.cardEvent?.seats.map((seat) => seat.id) ?? view.swagSprint?.players.map((player) => player.id) ??
      view.shootout?.players.map((player) => player.id) ??
      view.rcRace?.racers.filter((car) => !car.retired).map((car) => car.id));

    for (const player of view.players) {
      if (player.id === selfId || player.floor !== this.floor || playing.has(player.id)) continue;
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
        entry.avatar.setSeated(seat?.angle ?? null, seat?.drop);
        entry.avatar.setPosition(player.x, player.y);
      }
      entry.avatar.setDrinking(player.drinking);
      entry.avatar.setUsingComputer(player.usingComputer);
      entry.avatar.setFood(player.food, player.eatingUntil);
      entry.avatar.setRiding(this.mountKindFor(player.id));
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
    const riding = ridingCreature(view, selfId);
    const personalMount = (view.personalMounts ?? []).find((mount) => mount.riderId === selfId);
    const mountKind: MountKind | null = riding ?? personalMount?.kind ?? null;
    const personalKey = personalMount ? personalMountKey(personalMount.kind, personalMount.ownerId) : null;
    const localPersonalKey = this.localPersonalMount
      ? personalMountKey(this.localPersonalMount.kind, this.localPersonalMount.ownerId) : null;
    const dancing = self.connected && self.floor === DISCO_FLOOR && dancers.has(selfId);
    // While a prediction is pending, keep showing it instead of the still-stale
    // authoritative seat. Once the server answers, this collapses to the real
    // value and the mismatch below reconciles the avatar.
    const effectiveSeatId = this.seatPrediction
      ? (this.seatPrediction.seated ? this.seatPrediction.id : "")
      : self.seatId;
    const poseChanged = effectiveSeatId !== this.localSeatId || self.drinking !== this.localDrinking || eating !== this.localEating ||
      mountKind !== (this.localRiding ?? this.localPersonalMount?.kind ?? null) ||
      personalKey !== localPersonalKey || dancing !== this.localDancing;
    if (fresh || floorChanged || relocated || (poseChanged && !this.seatPrediction)) {
      this.localX = this.lastSentX = self.x;
      this.localZ = this.lastSentZ = self.y;
      this.localDir = this.lastSentDir = self.dir;
      this.localMoving = this.lastSentMoving = false;
      this.localAngle = angleForDirection(self.dir);
      this.local.setTargetAngle(this.localAngle);
      const seat = seatById(effectiveSeatId, this.floor);
      this.local.setSeated(seat?.angle ?? null, seat?.drop);
      this.selectComputerScreen(seat?.computerDeskId
        ? this.currentOffice?.computerScreens.get(seat.computerDeskId) : undefined);
      this.local.setDrinking(self.drinking);
      // Do not clear movement on arrival: the server can send the floor
      // change a few frames after the elevator dialog closes, and clearing
      // here would swallow a key the player already pressed. Keys are
      // cleared when the elevator opens and while seated anyway.
      if (effectiveSeatId || self.drinking || eating || dancing !== this.localDancing) this.keys.clear();
      this.lastPromptAt = 0;
    }
    this.localSeatId = effectiveSeatId;
    this.localDrinking = self.drinking;
    this.localEating = eating;
    this.localRiding = riding;
    this.localPersonalMount = personalMount ? { kind: personalMount.kind, ownerId: personalMount.ownerId } : null;
    if (!dancing || !this.localDancing) this.predictedDanceMove = null;
    this.localDancing = dancing;
    this.local.setRiding(mountKind);
    this.local.setDiscoDance(dancing ? dance!.startsAt : null, serverTime,
      this.predictedDanceMove ?? dance?.participants.find((participant) => participant.id === selfId)?.lastMove);
    this.local.setDiscoCrown(selfId === crownId, serverTime);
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

  private mountKindFor(playerId: string): MountKind | null {
    const shared = ridingCreature(net.latest, playerId);
    if (shared) return shared;
    return net.latest?.personalMounts?.find((mount) => mount.riderId === playerId)?.kind ?? null;
  }

  private get localMountKind(): MountKind | null {
    return this.localRiding ?? this.localPersonalMount?.kind ?? null;
  }

  private localPersonalMountState(): PersonalMountState | undefined {
    if (!this.localPersonalMount) return undefined;
    const key = personalMountKey(this.localPersonalMount.kind, this.localPersonalMount.ownerId);
    return net.latest?.personalMounts?.find((mount) =>
      personalMountKey(mount.kind, mount.ownerId) === key);
  }

  private localMountName(): string {
    if (this.localRiding) return `the ${this.localRiding}`;
    const mount = this.localPersonalMountState();
    return mount ? personalMountLabel(mount.ownerName, mount.kind) : "your mount";
  }

  private mountedSpeed(): number {
    if (this.localRiding) return CREATURES[this.localRiding].speed;
    if (this.localPersonalMount) return PERSONAL_MOUNT_MOVEMENT[this.localPersonalMount.kind].speed;
    return PLAYER_SPEED;
  }

  private mountedRadius(): number {
    if (this.localRiding) return CREATURES[this.localRiding].radius;
    if (this.localPersonalMount) return PERSONAL_MOUNT_MOVEMENT[this.localPersonalMount.kind].radius;
    return PLAYER_RADIUS;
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
    this.localRiding = null;
    this.localPersonalMount = null;
    this.localDancing = false;
    this.predictedDanceMove = null;
    this.danceDockHeight = 0;
    if (useGame.getState().paperPlaneMode) useGame.getState().setPaperPlaneMode(false);
    for (const { model } of this.creatures.values()) model.root.visible = false;
    this.updateBoard([]);
    for (const entry of this.remotes.values()) entry.avatar.destroy();
    this.remotes.clear();
    useGame.getState().setPrompt(null);
  }

  private selectComputerScreen(screen: ComputerScreen | undefined): void {
    if (screen === this.localComputerScreen) return;
    if (this.localComputerScreen) this.localComputerScreen.mesh.material = this.materials.desktop;
    this.renderer.domElement.style.cursor = "";
    this.localComputerScreen = screen;
  }

  private updateCreatures(dt: number, time: number): void {
    for (const id of CREATURE_IDS) {
      const creature = net.latest?.[id];
      let entry = this.creatures.get(id);
      if (!creature || useGame.getState().screen !== "game" || creature.floor !== this.floor) {
        if (entry) entry.model.root.visible = false;
        continue;
      }
      if (!entry) {
        const model = new MOUNT_MODELS[id]();
        const element = document.createElement("div");
        element.className = "scene-name";
        element.textContent = CREATURES[id].label;
        const label = new CSS2DObject(element);
        label.position.set(0, model.labelHeight, 0);
        model.root.add(label);
        this.scene.add(model.root);
        entry = { model, label };
        this.creatures.set(id, entry);
      }
      entry.model.root.visible = true;
      entry.label.visible = !creature.riderId;
      const moving = creature.riderId === net.selfId ? this.localMoving :
        Boolean(this.remotes.get(creature.riderId)?.moving);
      entry.model.tick(dt, time, moving);
      this.avatarForSession(creature.riderId)?.setRideMotion(entry.model.riderBob, entry.model.riderRoll);
    }
  }

  private positionCreatures(): void {
    for (const [id, { model }] of this.creatures) {
      const creature = net.latest?.[id];
      if (!model.root.visible || !creature) continue;
      const rider = this.avatarForSession(creature.riderId);
      model.setPosition(rider?.x ?? creature.x, rider?.z ?? creature.y);
      model.setAngle(rider?.facingAngle ?? angleForDirection(creature.dir));
      // Activity cameras hide passing coworkers in their play area. Keep the
      // mount and rider together instead of showing a mysteriously empty saddle.
      if (rider) model.root.visible = rider.root.visible;
    }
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
          // Personal mounts can be numerous. Keep their silhouettes but leave
          // the shadow map to the shared mounts and the rider's own mount.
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
    if (state.paperPlaneMode && (!net.connected || !self?.connected || this.localSeatId || this.localMountKind || this.localDancing ||
      this.localDrinking || this.localEating || self.food || state.worldPanel || state.elevatorOpen || state.emoteWheel || state.rosterOpen)) {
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
    if (state.screen !== "game" || !this.local || !net.connected || this.activeHunt() || this.localDancing || state.worldPanel ||
      state.elevatorOpen || state.emoteWheel || state.rosterOpen) return;
    const self = net.latest?.players.find((player) => player.id === net.selfId);
    if (!self?.connected || this.localSeatId || this.localMountKind || this.localDrinking || this.localEating || self.food) {
      state.addToast("Stand up with empty hands to fold a paper airplane.");
      return;
    }
    state.setPaperPlaneMode(true);
  }

  private throwPaperPlaneAt(targetId: string): void {
    const state = useGame.getState();
    if (!state.paperPlaneMode || !net.connected || this.localDancing || performance.now() < state.paperPlaneReadyAt ||
      state.worldPanel || state.elevatorOpen || state.emoteWheel || state.rosterOpen) return;
    const view = net.latest;
    const self = view?.players.find((player) => player.id === net.selfId);
    const target = view?.players.find((player) => player.id === targetId);
    if (!self?.connected || !target?.connected || targetId === net.selfId || target.floor !== this.floor) return;
    if (this.localSeatId || this.localMountKind || this.localDrinking || this.localEating || self.food) return;
    const dx = target.x - self.x;
    const dz = target.y - self.y;
    const range = Math.hypot(dx, dz);
    if (range < 0.35) {
      useGame.setState({ paperPlaneNotice: "Take a step back to throw." });
      return;
    }
    const seat = seatById(target.seatId, target.floor);
    const targetHeight = 1.3 - (seat ? seat.drop ?? 0.26 : 0) + (ridingCreature(view, targetId) ? 0.70 : 0);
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

    const hunt = this.activeHunt();
    const blocked =
      this.localSeatId !== "" || this.localDrinking || this.localEating || this.localDancing ||
      Boolean(hunt && net.serverNow() < hunt.startsAt) ||
      Boolean(state.emoteWheel || state.rosterOpen || state.elevatorOpen || state.worldPanel || state.scoreboard);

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
        const speed = this.mountedSpeed();
        const next = slideMove(
          this.localX,
          this.localZ,
          this.localX + nx * speed * dt,
          this.localZ + nz * speed * dt,
          this.mountedRadius(),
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
      avatar.setDirection(entry.dancing ? "down" : entry.dir);
      // People walking through the shooting lane cannot cover another player's hoop.
      const onCourt = this.basketball && avatar.x >= BASKETBALL.x - 0.3 && Math.abs(avatar.z - BASKETBALL.z) <= 2;
      const onGreen = this.golf && Math.abs(avatar.x - DESK_GOLF.x) < 1.25 &&
        avatar.z >= DESK_GOLF.farZ - 0.5 && avatar.z <= DESK_GOLF.entranceZ + 0.5;
      avatar.root.visible = !onCourt && !onGreen && !this.nearActivity(avatar);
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
      state.rosterOpen ||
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

  private activeHunt() {
    const hunt = net.latest?.hunt;
    const hunter = hunt?.players.find((player) => player.id === net.selfId);
    if (!hunt || !hunter) return null;
    const order = huntOrderFor(hunt.id, hunter.id);
    const stage = huntStageById(order[hunter.solved] ?? "");
    return stage ? {
      id: hunt.id, startsAt: hunt.startsAt, endsAt: hunt.endsAt, scored: hunt.scored,
      stage, solved: hunter.solved, order,
    } : null;
  }

  private updateHuntMarker(time: number): void {
    const hunt = this.activeHunt();
    const state = useGame.getState();
    if (!hunt) {
      this.huntMarker?.hide();
      this.huntPuzzle?.hide();
      if (this.huntStageId) {
        this.huntStageId = "";
        useHunt.getState().reset();
      }
      return;
    }
    const stage = hunt.stage;
    const stageKey = `${hunt.id}:${stage.id}`;
    if (this.huntStageId !== stageKey) {
      this.huntStageId = stageKey;
      this.huntStageStartedAt = time;
      this.huntHintSent = false;
      useHunt.getState().reset();
      useHunt.getState().setStage(stage.id);
      this.huntPuzzle?.show(stage);
    }
    const blocked = state.screen !== "game" || state.elevatorOpen || state.worldPanel ||
      state.emoteWheel || state.rosterOpen || state.paperPlaneMode ||
      net.serverNow() < hunt.startsAt || net.serverNow() >= hunt.endsAt ||
      stage.floor !== this.floor;
    if (blocked) {
      this.huntMarker?.hide();
      this.huntPuzzle?.hide();
      return;
    }
    if (distance(this.localX, this.localZ, stage.x, stage.z) > 4.75) this.huntMarker?.hide();
    else {
      this.huntMarker ??= new ScavengerMarker(this.scene);
      this.huntMarker.show(stage.x, stage.z, time);
    }
    this.huntPuzzle?.update(time, this.localX, this.localZ, this.floor);
    if (!this.huntHintSent && time - this.huntStageStartedAt >= HUNT_HINT_MS) {
      this.huntHintSent = true;
      useHunt.getState().showHint();
    }
  }

  private loadNearbyRcPit(): void {
    const mount = this.currentOffice?.rcPitMount;
    const station = SOLO_GAMES["rc-race"];
    if (!mount || this.requestedRcPits.has(mount) ||
      distance(this.localX, this.localZ, station.x, station.z) > RC_PIT_LOAD_DISTANCE) return;
    this.requestedRcPits.add(mount);
    void loadRcCar().then(() => {
      if (this.offices.get(station.floor)?.rcPitMount === mount) this.showRcPitCar(mount);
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
      !state.worldPanel && !state.emoteWheel &&
      !state.rosterOpen && !state.elevatorOpen && Boolean(this.local);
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

  private drillInteraction(): { id: string; label: string } | null {
    const drill = net.latest?.serverDrill;
    if (!drill || drill.phase !== "active" || this.floor !== BASEMENT_FLOOR || !this.local) return null;
    const now = net.serverNow();
    const near = (point: { x: number; z: number; radius: number }) =>
      distance(this.localX, this.localZ, point.x, point.z) <= point.radius;
    const rack = rackById(drill.rackId);
    const atRack = rack && this.localZ > rack.z &&
      distance(this.localX, this.localZ, rack.x, rack.approachZ) <= 1.85;
    if (atRack) {
      if (!drill.doorOpen) return { id: "drill-open-rack", label: `Open rack ${drill.rackLabel}` };
      if (!drill.drivePulled) {
        return drill.breakerOff
          ? { id: "drill-pull-drive", label: "Pull the failed drive" }
          : { id: "drill-need-power", label: "Cut circuit 4 first" };
      }
      if (!drill.driveInserted) {
        if (!drill.spareTaken) return { id: "drill-need-spare", label: "Find the 2TB cold spare" };
        return drill.breakerOff
          ? { id: "drill-insert-drive", label: "Insert the cold spare" }
          : { id: "drill-need-power", label: "Cut circuit 4 first" };
      }
      return {
        id: now >= drill.rebuildDoneAt ? "drill-rack-ready" : "drill-rack-rebuilding",
        label: now >= drill.rebuildDoneAt ? `${drill.rackLabel} is green` : `${drill.rackLabel} rebuilding`,
      };
    }
    if (this.localZ > DRILL_BREAKER.z + 0.1 && near(DRILL_BREAKER)) {
      if (!drill.breakerOff) return { id: "drill-breaker", label: "Cut circuit 4" };
      if (drill.resetKeyAt) return { id: "drill-main", label: "Flip the main breaker" };
      return { id: "drill-breaker-isolated", label: "Circuit 4 isolated" };
    }
    if (this.localZ > DRILL_CONSOLE.z - 0.5 && near(DRILL_CONSOLE)) {
      if (drill.driveInserted && now >= drill.rebuildDoneAt && !drill.resetKeyAt) {
        return { id: "drill-reset", label: "Hold E · arm the restart" };
      }
      if (drill.resetKeyAt) return { id: "drill-reset-armed", label: "Restart armed" };
      return { id: "drill-terminal", label: "Use the on-call terminal" };
    }
    if (near(DRILL_SPARES) && drill.drivePulled && !drill.spareTaken) {
      return { id: "drill-spare", label: "Take the 2TB cold spare" };
    }
    return null;
  }

  private interactionChoice(): InteractionChoice | null {
    if (this.firstPersonActive()) {
      const drill = this.drillInteraction();
      if (drill) return { id: drill.id, kind: "station", label: drill.label, icon: "computer", network: false };
    }
    const hunt = this.activeHunt();
    if (hunt) {
      const now = net.serverNow();
      if (now < hunt.startsAt || now >= hunt.endsAt) return null;
      const puzzle = this.huntPuzzle?.nearestPrompt(this.localX, this.localZ, this.floor);
      if (puzzle) return { id: HUNT_PUZZLE_ID, kind: "station", label: puzzle.label, icon: "game", network: false };
      const elevator = nearestStation(this.localX, this.localZ, this.floor, (station) => station.id === "elevator");
      return elevator ? { id: "elevator", kind: "station", label: elevator.station.label, icon: "elevator", network: false } : null;
    }
    if (this.localMountKind) {
      const station = nearestStation(this.localX, this.localZ, this.floor);
      if (station?.station.id === "elevator") {
        return { id: "elevator", kind: "station", label: `Take the elevator with ${this.localMountName()}`, icon: "elevator", network: false };
      }
      const personal = this.localPersonalMount;
      const id = personal
        ? `mount:${personal.kind}:${personal.ownerId}:dismount`
        : `${this.localRiding}:dismount`;
      return {
        id,
        kind: "station",
        label: `Hop off ${this.localMountName()}`,
        icon: personal?.kind ?? this.localRiding!,
        network: true,
      };
    }
    if (this.localSeatId) {
      if (isCardTableSeat(this.localSeatId)) {
        return { id: "card-table", kind: "station", label: "Play cards at the table", icon: "game", network: false };
      }
      const seat = seatById(this.localSeatId, this.floor);
      if (seat?.computer) {
        return { id: "computer", kind: "station", label: "Use computer", icon: "computer", network: false };
      }
      return { id: "stand", kind: "station", label: "Stand up", icon: "chair", network: true };
    }
    const station = nearestStation(this.localX, this.localZ, this.floor);
    const seat = nearestSeat(this.localX, this.localZ, this.floor);
    const view = net.latest;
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
    let nearestCreature: { id: CreatureId; distance: number; occupied: boolean } | null = null;
    for (const id of CREATURE_IDS) {
      const creature = view?.[id];
      if (!creature || creature.floor !== this.floor) continue;
      const gap = distance(this.localX, this.localZ, creature.x, creature.y);
      const occupied = Boolean(creature.riderId);
      if (gap <= CREATURES[id].interactRadius && (!nearestCreature ||
        (nearestCreature.occupied && !occupied) ||
        (nearestCreature.occupied === occupied && gap < nearestCreature.distance))) {
        nearestCreature = { id, distance: gap, occupied };
      }
    }
    const self = view?.players.find((player) => player.id === net.selfId);
    let nearestPersonal: { kind: PersonalMountKind; ownerId: string; name: string; distance: number } | null = null;
    if (self?.profileId) {
      const now = net.serverNow();
      for (const mount of view?.personalMounts ?? []) {
        if (mount.floor !== this.floor || mount.ownerId !== self.profileId || mount.riderId ||
          !isPersonalMountVisible(mount, now)) continue;
        const pose = personalMountPose(mount, now);
        const gap = distance(this.localX, this.localZ, pose.x, pose.y);
        if (gap <= PERSONAL_MOUNT_MOVEMENT[mount.kind].interactRadius &&
          (!nearestPersonal || gap < nearestPersonal.distance)) {
          nearestPersonal = { kind: mount.kind, ownerId: mount.ownerId, name: mount.ownerName, distance: gap };
        }
      }
    }
    if (nearestPersonal && nearestPersonal.distance <= Math.min(station?.distance ?? Infinity, seat?.distance ?? Infinity) &&
      (!nearestCreature || nearestPersonal.distance <= nearestCreature.distance)) {
      return {
        id: `mount:${nearestPersonal.kind}:${nearestPersonal.ownerId}:mount`,
        kind: "station",
        label: `Hop on ${personalMountLabel(nearestPersonal.name, nearestPersonal.kind)}`,
        icon: nearestPersonal.kind,
        network: true,
      };
    }
    if (nearestCreature && nearestCreature.distance <= Math.min(station?.distance ?? Infinity, seat?.distance ?? Infinity)) {
      const id = nearestCreature.id;
      const riderId = view?.[id]?.riderId;
      const rider = view?.players.find((player) => player.id === riderId);
      return { id: `${id}:mount`, kind: "station", label: rider ? `${rider.name} is riding the ${id}` : `Hop on the office ${id}`, icon: id, network: true };
    }
    const target = stationChoice;
    const atCubicleEntrance = seat?.seat.computer && seat.distance <= 0.94 &&
      Math.abs(this.localX - seat.seat.x) <= 0.65 && this.localZ < seat.seat.z;
    if (seat && (atCubicleEntrance || !target || seat.distance < target.distance)) {
      const occupied = view?.players.some((player) => player.floor === this.floor && player.seatId === seat.seat.id);
      return {
        id: seat.seat.id,
        kind: "station",
        label: occupied ? (seat.seat.kind === "couch" ? "Couch seat occupied" : "Chair occupied")
          : isCardTableSeat(seat.seat.id) ? "Sit at the card table" : seat.seat.computer ? "Sit at cubicle" : `Sit on ${seat.seat.kind}`,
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
    this.local.setSeated(seat.angle, seat.drop);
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
      state.screen !== "game" || net.latest?.hostedLobby ||
      !this.local ||

      state.emoteWheel ||
      state.rosterOpen ||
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
    if (choice.id === HUNT_PUZZLE_ID) {
      if (now - this.lastHuntInteractAt < 120) return;
      this.lastHuntInteractAt = now;
      this.huntPuzzle?.interactNearest(this.localX, this.localZ, this.floor);
      return;
    }
    const seat = choice.network ? seatById(choice.id, this.floor) : null;
    // Seat presses are predicted and validated by the server, so a rejected
    // attempt must be retryable immediately instead of being debounced.
    const seatAction = choice.id === "stand" || Boolean(seat && this.canPredictSit(seat));
    if (choice.network && !seatAction && now - this.lastInteractAt < 450 &&
      this.lastInteraction?.id === choice.id && this.lastInteraction.label === choice.label) return;
    this.lastInteractAt = now;
    this.lastInteraction = choice;
    if (!choice.network) this.localInteraction(choice.id);
    else if (choice.id === "stand") this.tryStand();
    else {
      if (seat) this.predictSit(seat);
      net.interact(choice.id);
    }
  };

  private localInteraction(stationId: string): void {
    if (!this.local) return;
    if (stationId.startsWith("drill-")) {
      this.drillInteractionAction(stationId);
      return;
    }
    if (stationId === "card-table") {
      this.keys.clear();
      this.dragging = false;
      if (isCardTableSeat(this.localSeatId)) useGame.getState().setWorldPanel("card-table");
      else net.interact("card-table");
      return;
    }
    if (stationId === "server-console") {
      this.keys.clear(); useGame.getState().setWorldPanel("server-console"); return;
    }
    if (isMaintenanceGame(stationId)) {
      const ownerId = stationId === "find-bug" ? net.latest?.maintenance.qa.ownerId : net.latest?.maintenance.patch.ownerId;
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
    if (stationId === "whiteboard" || stationId === "dots" || stationId === "computer") {
      useGame.getState().setWorldPanel(stationId);
      return;
    }
    if (stationId === "copier") {
      this.keys.clear();
      this.dragging = false;
      useGame.getState().setWorldPanel("copier");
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
      this.local.showBubble("Welcome! Find your coworkers in People, or explore the office for walk-up activities.", 6200);
      return;
    }
    if (stationId === "michael-office") {
      this.local.showBubble("The demo room is ready for your team.", 5200);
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
  }

  private drillInteractionAction(id: string): void {
    const state = useGame.getState();
    switch (id) {
      case "drill-open-rack": net.serverDrill({ action: "open-rack" }); return;
      case "drill-pull-drive": net.serverDrill({ action: "pull-drive" }); return;
      case "drill-spare": net.serverDrill({ action: "take-spare" }); return;
      case "drill-insert-drive": net.serverDrill({ action: "insert-drive" }); return;
      case "drill-breaker": net.serverDrill({ action: "breaker" }); return;
      case "drill-main": net.serverDrill({ action: "main-breaker" }); return;
      case "drill-reset":
        if (state.touchMode) net.serverDrill({ action: "reset-arm" });
        else this.startHold("drill-reset");
        return;
      case "drill-terminal":
        this.keys.clear();
        this.dragging = false;
        state.setWorldPanel("server-console");
        return;
      case "drill-need-power":
        state.addToast("Cut circuit 4 at the power panel first.", "warn");
        return;
      case "drill-need-spare":
        state.addToast("The cold spares are on the west shelf.", "warn");
        return;
      case "drill-reset-armed":
        state.addToast("Restart armed. Flip the main breaker within five seconds.", "warn");
        return;
      case "drill-rack-rebuilding":
        state.addToast("The array is rebuilding. Watch the amber light.", "info");
        return;
      case "drill-rack-ready":
        state.addToast("The rack is green. Arm the restart at the console.", "success");
        return;
      case "drill-breaker-isolated":
        state.addToast("Circuit 4 is isolated. Pull the failed drive.", "info");
        return;
    }
  }

  private startHold(id: string): void {
    this.cancelHold();
    this.holdTarget = id;
    this.holdTimer = window.setTimeout(() => {
      if (this.holdTarget !== id) return;
      this.holdTarget = null;
      this.holdTimer = undefined;
      net.serverDrill({ action: "reset-arm" });
    }, 1_050);
  }

  private cancelHold(): void {
    if (this.holdTimer !== undefined) window.clearTimeout(this.holdTimer);
    this.holdTimer = undefined;
    this.holdTarget = null;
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
      const mount = this.currentOffice?.rcPitMount;
      if (mount) {
        if (raceId) {
          mount.visible = false;
          this.renderer.shadowMap.needsUpdate = true;
        } else {
          this.showRcPitCar(mount);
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
    const mount = this.currentOffice?.rcPitMount;
    if (this.rcRaceSession && mount) {
      mount.visible = true;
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
    if (this.currentOffice?.cardTableDisplay) this.currentOffice.cardTableDisplay.visible = true;
    this.renderer.domElement.style.cursor = "";
    this.labelRenderer.domElement.style.visibility = "";
    useGame.setState({ cardTableControls: [], cardTableStatus: "Choose a game on the table." });
  }

  private firstPersonActive(): boolean {
    const state = useGame.getState();
    if (!state.firstPerson || this.floor !== BASEMENT_FLOOR || !this.local) return false;
    if (state.elevatorOpen || state.worldPanel || state.scoreboard || state.emoteWheel || state.rosterOpen || state.paperPlaneMode) return false;
    if (this.localSeatId || this.localDrinking || this.localEating || this.localDancing) return false;
    if (this.localMountKind) return false;
    if (this.basketball || this.golf || this.stationActivity || this.cardTable) return false;
    return true;
  }

  private updateCamera(dt: number): void {
    const state = useGame.getState();
    const fpActive = this.firstPersonActive();
    if (!fpActive) this.disableFpLight();
    const danceStage = this.localDancing && this.danceDockHeight > 0 &&
      !state.worldPanel && !state.elevatorOpen && !state.emoteWheel && !state.rosterOpen;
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
    const fov = fpActive ? 68 : isKitchenStation(state.worldPanel) && this.container.clientHeight > this.container.clientWidth ? 65 : 42;
    const atCardEvent = state.worldPanel === CARD_EVENT_PANEL;
    const atCardTable = state.worldPanel === "card-table";
    if (!atCardTable && !atCardEvent && this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    const inGame = state.screen === "game" && Boolean(this.local);
    const copierScreenRef = this.currentOffice?.copierScreen;
    const shuffleboardSign = this.currentOffice?.shuffleboardSign;
    if (shuffleboardSign) shuffleboardSign.visible = !(inGame && state.worldPanel === "fridge");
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
    const cardSeatId = eventSeat ? CARD_TABLE.seatIds[eventSeat.index] : this.localSeatId;
    if (inGame && this.currentOffice && this.floor === CARD_TABLE.floor &&
      (eventSeat || (atCardTable && isCardTableSeat(cardSeatId)))) {
      if (!this.cardTable) {
        this.keys.clear();
        this.dragging = false;
        this.cardTable = new CardTable3D(this.currentOffice.group, {
          send: (action) => net.cards(action),
          exit: () => useGame.getState().setWorldPanel(null),
          report: (status) => {
            if (useGame.getState().cardTableStatus !== status) useGame.setState({ cardTableStatus: status });
          },
        });
      }
      if (this.currentOffice.cardTableDisplay) this.currentOffice.cardTableDisplay.visible = false;
      if (this.local) this.local.root.visible = false;
      this.labelRenderer.domElement.style.visibility = "hidden";
      const cards = (state.cards?.mode === "event") === atCardEvent ? state.cards : null;
      this.cardTable.update(cards, state.selfId ?? net.selfId, net.serverNow(), dt);
      const seat = seatById(cardSeatId, this.floor);
      if (seat) this.cardTable.setSeat({ x: seat.x, z: seat.z, angle: seat.angle });
      this.cardTable.frameCamera(this.camera, this.container.clientWidth, this.container.clientHeight, seat?.angle);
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
    if (inGame && this.localComputerScreen) {
      const focusScreen = state.worldPanel === "computer";
      this.localComputerScreen.mesh.material = state.prompt?.id === "computer"
        ? this.materials.desktopPrompt : this.materials.desktop;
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
      target.set(this.localX, this.localMountKind ? 1.85 : this.localSeatId ? 1.03 : 1.22, this.localZ);
    } else {
      const t = this.previewTime;
      target.set(0.25, 1.18, 2.35 + Math.sin(t * 0.07) * 0.25);
    }

    let yaw = this.cameraYaw;
    let pitch = this.cameraPitch;
    let distance = this.cameraDistance;
    if (danceStage) {
      yaw = 0;
      pitch = 0.32;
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

  private updateCopierCamera(screen: CopierScreen, dt: number): void {
    const target = screen.center.clone();
    const width = Math.max(1, copierWidthInPixels(this.container.clientWidth));
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov * 0.5);
    // Match the copier display to the HTML surface that overlays it.
    const cameraDistance = COPIER_SCREEN_WIDTH * this.container.clientHeight / (2 * Math.tan(halfFov) * width);
    const position = screen.center.clone().addScaledVector(screen.normal, cameraDistance);

    this.easeCamera(target, position, dt, 13);
    const ready = this.camera.position.distanceToSquared(position) < 0.000025 &&
      this.cameraTargetState.target.distanceToSquared(target) < 0.000025;
    if (ready) {
      this.cameraTargetState.position.copy(position);
      this.cameraTargetState.target.copy(target);
      this.camera.position.copy(position);
      this.camera.lookAt(target);
    }
    if (useGame.getState().copierViewReady !== ready) useGame.setState({ copierViewReady: ready });
  }

  private updateComputerCamera(screen: ComputerScreen, focusScreen: boolean, dt: number): void {
    const target = screen.center.clone();
    const position = screen.center.clone();
    if (focusScreen) {
      const height = this.container.clientHeight;
      const width = monitorWidthInPixels(this.container.clientWidth, height);
      const halfFov = THREE.MathUtils.degToRad(this.camera.fov * 0.5);
      // Project the monitor at the desktop's size on wide screens. Portrait screens use a larger HTML surface.
      const cameraDistance = canAlignMonitor() ? CRT_WIDTH * height / (2 * Math.tan(halfFov) * width) : 0.51;
      position.addScaledVector(screen.normal, cameraDistance);
    } else {
      target.addScaledVector(screen.normal, 0.33);
      target.y += 0.06;
      position.addScaledVector(screen.normal, 1.51).addScaledVector(screen.right, 0.67);
      position.y += 0.84;
    }

    this.easeCamera(target, position, dt, 13);
    const ready = focusScreen && this.camera.position.distanceToSquared(position) < 0.000025 &&
      this.cameraTargetState.target.distanceToSquared(target) < 0.000025;
    if (ready) {
      this.cameraTargetState.position.copy(position);
      this.cameraTargetState.target.copy(target);
      this.camera.position.copy(position);
      this.camera.lookAt(target);
    }
    if (this.local) {
      const nearAvatar = this.camera.position.y < 1.52 &&
        distance(this.camera.position.x, this.camera.position.z, this.localX, this.localZ) < 0.65;
      this.local.root.visible = !nearAvatar;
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

  private updateBoard(notes: BoardNote[]): void {
    const signature = notes.map((note) => note.id).join(",");
    if (signature === this.boardSignature) return;
    this.boardSignature = signature;
    const texture = this.materials.whiteboard.map;
    if (texture) drawBoardNotes(texture, notes);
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
    this.offs.push(bus.on("golf", (event) => {
      if (event.action === "putt") this.golf?.putt();
      else if (event.action === "advance") this.golf?.advance();
      else if (event.action === "power") this.golf?.power(event.value);
    }));
    this.offs.push(bus.on("activity", (event) => {
      if (event.action === "primary") this.stationActivity?.primary(this.camera);
      else if (event.action === "power") this.stationActivity?.power(event.value);
      else if (event.action === "joystick") this.stationActivity?.joystick(event.x, event.y, event.active);
      else if (this.stationActivity && this.stationActivity.key(event.key, event.down)) {
        if (event.down) this.keys.add(event.key);
        else this.keys.delete(event.key);
      }
    }));
    this.offs.push(useGame.subscribe((state, previous) => {
      if (state.screen !== previous.screen) this.discoAudio.update();
      if (state.scoreboard && !previous.scoreboard) this.onBlur();
      if (state.view?.hostedLobby && !previous.view?.hostedLobby) {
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
        this.avatarForSession(payload.id)?.showEmote(payload.emote);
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
        if (distance(this.localX, this.localZ, payload.x, payload.y) > (this.localMountKind ? 0.025 : 0.7)) {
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
    if (!this.cardTable || net.latest?.hostedLobby || useGame.getState().scoreboard) return;
    const target = event.target as HTMLElement | null;
    if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
    if (!["Escape", "ArrowLeft", "ArrowRight"].includes(event.key) && target instanceof HTMLButtonElement) return;
    if (this.cardTable.key(event.key)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };

  private onKeyDown = (event: KeyboardEvent): void => {
    if (net.latest?.hostedLobby || useGame.getState().scoreboard) return;
    const key = event.key.toLowerCase();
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
        !state.emoteWheel && !state.rosterOpen && !state.scoreboard &&
        !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement);
      if (this.floor === BASEMENT_FLOOR && canUseView) {
        event.preventDefault();
        state.setFirstPerson(!state.firstPerson);
        return;
      }
    }
    if (key === "f" && !event.repeat) {
      const state = useGame.getState();
      if (state.screen === "game" && !state.worldPanel && !state.elevatorOpen && !state.emoteWheel && !state.rosterOpen &&
        !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement)) {
        net.food({ action: "eat" });
      }
    }
    if (useGame.getState().elevatorOpen) return;
    if (this.cardTable) return;
    if (this.basketball) {
      const yaw = key === "arrowright" ? 1 : key === "arrowleft" ? -1 : 0;
      const pitch = key === "arrowup" ? 1 : key === "arrowdown" ? -1 : 0;
      if (yaw || pitch) {
        event.preventDefault();
        this.basketball.aim(yaw * 0.024, pitch * 0.024);
      } else if (event.code === "Space" && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        if (!event.repeat) this.basketball.shoot();
      }
      return;
    }
    if (this.golf) {
      if (event.target instanceof HTMLInputElement) return;
      const yaw = key === "arrowright" ? 1 : key === "arrowleft" ? -1 : 0;
      const power = key === "arrowup" ? 1 : key === "arrowdown" ? -1 : 0;
      if (yaw || power) {
        event.preventDefault();
        this.golf.aim(yaw * 0.027);
        if (power) this.golf.nudgePower(power * 3);
      } else if (event.code === "Space" && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        if (!event.repeat) this.golf.putt();
      }
      return;
    }
    if (this.stationActivity) {
      if (event.target instanceof HTMLInputElement) return;
      if (event.code === "Space" && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        if (!event.repeat) this.stationActivity.primary(this.camera);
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
    const key = event.key.toLowerCase();
    if (key === "e") this.cancelHold();
    this.keys.delete(key);
    this.stationActivity?.key(key, false);
  };

  private onBlur = (): void => {
    this.cancelHold();
    for (const key of this.keys) this.stationActivity?.key(key, false);
    if (this.dragging) this.stationActivity?.pointer("cancel", this.camera, 0, 0);
    this.keys.clear();
    this.dragging = false;
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (useGame.getState().screen !== "game" || this.localComputerScreen) return;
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

  private hitsPhotoBooth(event: MouseEvent): boolean {
    const booth = this.currentOffice?.photoBooth;
    if (!booth || this.interactionChoice()?.id !== PHOTO_BOOTH.id) return false;
    this.raycaster.setFromCamera(this.pointerNdc(event), this.camera);
    this.raycaster.far = Infinity;
    return this.raycaster.intersectObject(booth, true).length > 0;
  }

  private onCanvasClick = (event: MouseEvent): void => {
    if (net.latest?.hostedLobby || event.button !== 0 || this.dragTravel > 5) return;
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
    const hunt = this.activeHunt();
    if (hunt && net.serverNow() < hunt.startsAt) return;
    if (hunt && this.huntPuzzle?.root.visible) {
      this.raycaster.setFromCamera(this.pointerNdc(event), this.camera);
      this.raycaster.far = Infinity;
      const hit = this.raycaster.intersectObjects(this.huntPuzzle.roots, true)[0];
      if (hit && this.huntPuzzle.canInteract(hit.object, this.localX, this.localZ, this.floor)) {
        this.huntPuzzle.interactObject(hit.object);
        return;
      }
    }
    if (this.hitsComputerScreen(event) || this.hitsPhotoBooth(event)) {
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
