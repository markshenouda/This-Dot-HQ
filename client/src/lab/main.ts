import * as THREE from "three";
import { ACTIVITY_MOUNTS, SOLO_GAMES } from "@shared/soloGames";
import { STATION_ACTIVITIES } from "../game/three/activities";
import { StationActivity, type StationRound } from "../game/three/activities/StationActivity";
import "./lab.css";

type LabGameId = keyof typeof STATION_ACTIVITIES | "rc-race";
type Gesture = "down" | "move" | "up" | "cancel";

interface LabApi {
  game: LabGameId;
  state: () => StationRound;
  pause: () => void;
  resume: () => void;
  tick: (ms: number) => void;
  run: (seconds: number) => void;
  key: (key: string, down: boolean) => boolean;
  press: (key: string) => boolean;
  primary: () => void;
  pointer: (phase: Gesture, x: number, y: number) => void;
  render: () => void;
  camera: THREE.PerspectiveCamera;
  activity: StationActivity;
}

declare global {
  interface Window {
    __lab?: LabApi;
  }
}

const params = new URLSearchParams(location.search);
const requested = params.get("game") ?? "cup-catch";
if (requested !== "rc-race" && !Object.hasOwn(STATION_ACTIVITIES, requested)) {
  const main = document.createElement("main");
  main.className = "lab-error";
  main.textContent = `Unknown lab game: ${requested}. Try ?game=cup-catch.`;
  document.body.replaceChildren(main);
  throw new Error(`Unknown lab game: ${requested}`);
}
const game = requested as LabGameId;
const mount = ACTIVITY_MOUNTS[game];
const serverGames = new Set<LabGameId>(["swag-sprint"]);

// The lab is deterministic: seed the games' shuffle/route picks once.
function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seed = Number.parseInt(params.get("seed") ?? "1", 10);
Object.defineProperty(Math, "random", {
  configurable: true,
  value: mulberry32(Number.isFinite(seed) ? seed : 1),
});

const host = document.getElementById("lab");
if (!host) throw new Error("Missing #lab host");
const hud = document.getElementById("hud");
if (!hud) throw new Error("Missing #hud");

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1415);

const camera = new THREE.PerspectiveCamera(
  42,
  Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
  0.05,
  80,
);

scene.add(new THREE.HemisphereLight(0xdff1ec, 0x0a1213, 1.5));
const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.3);
keyLight.position.set(4, 7, 5);
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0x9fd8ff, 0.85);
fillLight.position.set(-5, 3, -4);
scene.add(fillLight);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(24, 24),
  new THREE.MeshStandardMaterial({ color: 0x111c1d, roughness: 1 }),
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const pedestalHeight = Math.max(0.02, (mount.height ?? 0) - 0.02);
const pedestal = new THREE.Mesh(
  new THREE.CylinderGeometry(
    Math.max(0.7, Math.max(mount.width, mount.depth) * 0.9),
    Math.max(0.75, Math.max(mount.width, mount.depth) * 1.02),
    pedestalHeight,
    36,
  ),
  new THREE.MeshStandardMaterial({ color: 0x1a2729, roughness: 0.9, metalness: 0.05 }),
);
pedestal.position.set(mount.x, pedestalHeight / 2, mount.z);
scene.add(pedestal);

const grid = new THREE.GridHelper(24, 24, 0x2a4446, 0x1d3032);
grid.position.y = 0.01;
scene.add(grid);

let round: StationRound = { score: "", progress: "", hint: "" };

const titleEl = document.createElement("strong");
const stateEl = document.createElement("span");
stateEl.className = "lab-state";
const progressEl = document.createElement("span");
progressEl.className = "lab-progress";
const feedbackEl = document.createElement("span");
feedbackEl.className = "lab-feedback";
const hintEl = document.createElement("span");
hintEl.className = "lab-hint";
const noteEl = document.createElement("span");
noteEl.className = "lab-note";
const kicker = document.createElement("span");
kicker.className = "lab-kicker";
kicker.textContent = "GAME LAB · DEV ONLY";
hud.append(kicker, titleEl, stateEl, progressEl, feedbackEl, hintEl, noteEl);

function updateHud(): void {
  titleEl.textContent = SOLO_GAMES[game].title;
  stateEl.textContent = [
    round.score ? `${round.score} pts` : "",
    round.lives !== undefined ? `${round.lives} ${round.lives === 1 ? "life" : "lives"}` : "",
    round.raceTimeLeft !== undefined ? `${round.raceTimeLeft}s` : "",
  ].filter(Boolean).join(" · ");
  progressEl.textContent = round.progress ?? "";
  feedbackEl.textContent = round.feedback ?? "";
  hintEl.textContent = round.hint ?? "";
  noteEl.textContent = serverGames.has(game) ? "Needs a live server; state may be limited." : "";
}

async function loadRace() {
  const [{ rcRace }, { loadRcCar }] = await Promise.all([
    import("../game/three/activities/RcRace"), import("../game/three/rcCar"),
  ]);
  await loadRcCar();
  pedestal.visible = false;
  return rcRace;
}

const build = game === "rc-race" ? await loadRace() : STATION_ACTIVITIES[game];
const activity = new StationActivity(scene, game, build, (next) => {
  round = next;
  updateHud();
});

activity.frameCamera(camera);

function render(): void {
  renderer.render(scene, camera);
}

function step(dt: number): void {
  activity.update(dt);
  if (game === "rc-race") activity.frameCamera(camera);
}

let running = !params.has("paused");
let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (running) {
    step(dt);
    render();
  }
  requestAnimationFrame(frame);
}

function pause(): void {
  running = false;
}

function resume(): void {
  running = true;
  last = performance.now();
}

function tick(ms: number): void {
  step(Math.max(0, ms) / 1000);
  render();
}

function run(seconds: number): void {
  running = false;
  const steps = Math.max(1, Math.round(Math.max(0, seconds) * 60));
  for (let i = 0; i < steps; i++) step(1 / 60);
  render();
}

function press(key: string): boolean {
  const handled = activity.key(key, true);
  activity.key(key, false);
  return handled;
}

function pointer(phase: Gesture, x: number, y: number): void {
  activity.pointer(phase, camera, x, y);
}

window.addEventListener("resize", () => {
  camera.aspect = Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight);
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  activity.frameCamera(camera);
  render();
});

updateHud();
render();
requestAnimationFrame(frame);

window.__lab = {
  game,
  state: () => ({ ...round }),
  pause,
  resume,
  tick,
  run,
  key: (key, down) => activity.key(key, down),
  press,
  primary: () => activity.primary(camera),
  pointer,
  render,
  camera,
  activity,
};
