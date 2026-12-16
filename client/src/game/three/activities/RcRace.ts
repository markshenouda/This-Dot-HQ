import * as THREE from "three";
import { isWalkable } from "@shared/world";
import {
  RC_FLOOR as FLOOR, RC_LAPS as LAPS, RC_GRID as PIT, RC_FINISH as FINISH,
  RC_TRACK_POINTS as TRACK_POINTS, RC_GATE_REACH as GATE_REACH, RC_FINISH_REACH as FINISH_REACH,
  RC_COUNTDOWN_MS, RC_ROUND_MS, driveRcCar, formatRcTime as formatTime, rcPlace as ordinal,
  RC_TOP_SPEED, shouldSendRcInput,
  type RcCarMotion,
} from "@shared/rcRace";
import { net } from "../../net";
import { buildRcCar, RC_PLAYER_PAINT, type RcCar } from "../rcCar";
import { RcDrivePrediction } from "./RcDrivePrediction";
import { RcRivalMotion } from "./RcRivalMotion";
import { buildRcTires } from "./RcTires";
import { clamp, type ActivityControls, type BuildActivity, type StationActivity } from "./StationActivity";

const GRID = { x: PIT.x, z: PIT.z };
const STICK_DEAD_ZONE = 0.12;
const COUNTDOWN = 3;
const GO_TIME = 0.9;
const ARROW_HEIGHT = 0.24;
const POINTER_REACH = 2.2;
const POINTER_BEND = 0.1;
const GUIDE_WIDTH = 0.14;
const GUIDE_HEIGHT = 0.019;
const GUIDE_DASH = 0.3;
const GUIDE_GAP = 0.2;
const GUIDE_COLOR = "#6b7d77";
const CHASE_DISTANCE = 2.15;
const CAMERA_CLEARANCE = 0.11;

function chaseClearance(x: number, z: number, yaw: number): number {
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const step = CHASE_DISTANCE / 22;
  for (let i = 1; i <= 22; i++) {
    if (!isWalkable(x + dx * i * step, z + dz * i * step, CAMERA_CLEARANCE, FLOOR)) return (i - 1) * step;
  }
  return CHASE_DISTANCE;
}

interface GateDef {
  label: string;
  x: number;
  z: number;
  /** The side the next car comes from, so the number board faces it. */
  yaw: number;
}

const track = new THREE.CatmullRomCurve3(
  TRACK_POINTS.map(([x, z]) => new THREE.Vector3(x, 0, z)),
  true,
  "centripetal",
);
const SAMPLES_PER_POINT = 20;
track.arcLengthDivisions = TRACK_POINTS.length * SAMPLES_PER_POINT;
const arcLengths = track.getLengths();
const TRACK_LENGTH = track.getLength();
const GATES = TRACK_POINTS.flatMap(([x, z, label], index) => {
  if (!label) return [];
  const tangent = track.getTangent(index / TRACK_POINTS.length);
  return [{
    x, z, label,
    yaw: Math.atan2(-tangent.x, -tangent.z),
    t: arcLengths[index * SAMPLES_PER_POINT] / TRACK_LENGTH,
  }];
});
const SPEED_SAMPLES = 240;
const CORNER_SPEED = new Float32Array(SPEED_SAMPLES);
for (let index = 0; index < SPEED_SAMPLES; index++) {
  const t = index / SPEED_SAMPLES;
  const before = track.getTangentAt((t - 0.006 + 1) % 1);
  const after = track.getTangentAt((t + 0.006) % 1);
  const bend = Math.acos(clamp(before.dot(after), -1, 1));
  CORNER_SPEED[index] = clamp(1 - bend * 3.2, 0.55, 1);
}

const LINE_SAMPLES = 480;
const RACING_LINE = track.getSpacedPoints(LINE_SAMPLES);

/** The car's place on the racing line: how far around it is, and how far off it. */
function locate(x: number, z: number): { t: number; distance: number } {
  let best = 0;
  let bestDistance = Infinity;
  for (let index = 0; index < LINE_SAMPLES; index++) {
    const point = RACING_LINE[index];
    const distance = (point.x - x) ** 2 + (point.z - z) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  // Refine by projecting onto the two segments that meet at the nearest sample.
  let offset = 0;
  for (const direction of [-1, 1]) {
    const from = RACING_LINE[best];
    const to = RACING_LINE[(best + direction + LINE_SAMPLES) % LINE_SAMPLES];
    const length = from.distanceToSquared(to) || 1;
    const along = clamp(((x - from.x) * (to.x - from.x) + (z - from.z) * (to.z - from.z)) / length, 0, 1);
    const dx = from.x + (to.x - from.x) * along - x;
    const dz = from.z + (to.z - from.z) * along - z;
    if (dx * dx + dz * dz < bestDistance) {
      bestDistance = dx * dx + dz * dz;
      offset = direction * along;
    }
  }
  return { t: (((best + offset) / LINE_SAMPLES) % 1 + 1) % 1, distance: Math.sqrt(bestDistance) };
}

/** Dashes painted on the carpet along the same line the rivals drive. */
function buildGuide(): THREE.BufferGeometry {
  const positions: number[] = [];
  const point = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const edge = (at: number, side: number): void => {
    track.getPointAt(at % 1, point);
    track.getTangentAt(at % 1, tangent);
    positions.push(
      point.x - tangent.z * side * GUIDE_WIDTH / 2, GUIDE_HEIGHT, point.z + tangent.x * side * GUIDE_WIDTH / 2,
    );
  };
  const period = GUIDE_DASH + GUIDE_GAP;
  // The pit mat already has its own markings; the line starts at its edges.
  for (let start = 0; start < TRACK_LENGTH; start += period) {
    track.getPointAt(((start + GUIDE_DASH / 2) / TRACK_LENGTH) % 1, point);
    if (Math.abs(point.x - PIT.x) < PIT.width / 2 && Math.abs(point.z - PIT.z) < PIT.depth / 2) continue;
    for (let step = 0; step < 4; step++) {
      const from = (start + (GUIDE_DASH * step) / 4) / TRACK_LENGTH;
      const to = (start + (GUIDE_DASH * (step + 1)) / 4) / TRACK_LENGTH;
      edge(from, 1);
      edge(to, -1);
      edge(from, -1);
      edge(from, 1);
      edge(to, 1);
      edge(to, -1);
    }
  }
  const normals: number[] = [];
  for (let index = 0; index < positions.length; index += 3) normals.push(0, 1, 0);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

function driveAxis(value: number): number {
  const magnitude = clamp(Math.abs(value), STICK_DEAD_ZONE, 1) - STICK_DEAD_ZONE;
  return Math.sign(value) * magnitude / (1 - STICK_DEAD_ZONE);
}

interface GateView {
  stripe: THREE.MeshStandardMaterial;
  beam: THREE.Mesh;
  tag?: THREE.Mesh;
}

interface AiCar extends RcCar {
  t: number;
  lap: number;
  speed: number;
  base: number;
  offset: number;
  finished: boolean;
}

const RACE_PAINTS = [RC_PLAYER_PAINT, "#d8844c", "#6a9ee0", "#cc6e87", "#c9b04d", "#a08bce"];

export const rcRace: BuildActivity = (station) => buildRace(station);
export const groupRcRace = (id: string): BuildActivity => (station) => buildRace(station, id);

function buildRace(station: StationActivity, raceId?: string): ActivityControls {
  const group = Boolean(raceId);
  const session = net.latest?.rcRace;
  const self = group ? session?.racers.find((car) => car.id === net.selfId) : undefined;
  let prediction = new RcDrivePrediction();
  let sessionVersion = net.sessionVersion;
  const rivals = new Map<string, { model: RcCar; motion: RcRivalMotion }>();
  const paint = (number: number) => RACE_PAINTS[(number - 1) % RACE_PAINTS.length];
  const mount = station.mount;
  const dark = station.color("#1c2324");
  const cream = station.color("#f1e8d6");
  const beamAmber = "#f4bf65";

  const buildCar = (paint: string, number: number): RcCar => {
    const car = buildRcCar(paint);
    station.group.add(car.root);
    for (const material of car.materials) station.own(material);
    station.label([String(number)], 0.072, 0.048, car.roof.x, car.roof.y, car.roof.z, {
      flat: true, parent: car.body, background: "#1b2523", color: "#fff2d0",
    });
    return car;
  };

  const buildGate = (gate: GateDef, index: number): GateView => {
    const group = new THREE.Group();
    group.position.set(gate.x - mount.x, 0, gate.z - mount.z);
    group.rotation.y = gate.yaw;
    station.group.add(group);
    const stripe = station.color("#425450", { emissive: "#24322f", emissiveIntensity: 0.2 });
    station.box(0.92, 0.012, 0.09, stripe, 0, 0.026, 0, group);
    const post = station.color("#e7d9b7");
    const flag = station.color("#cf7d48", { emissive: "#6b3618", emissiveIntensity: 0.35 });
    for (const side of [-1, 1]) {
      station.cylinder(0.018, 0.024, 0.36, post, side * 0.44, 0.19, 0, group, 8);
      station.box(0.135, 0.07, 0.008, flag, side * 0.385, 0.335, 0.022, group);
    }
    station.box(0.88, 0.018, 0.018, post, 0, 0.375, 0, group);
    const beam = station.color(beamAmber, {
      emissive: beamAmber, emissiveIntensity: 1.5, transparent: true, opacity: 0.15, depthWrite: false,
    });
    const shaft = station.cylinder(0.045, 0.07, 1.12, beam, 0, 0.57, 0, group, 10);
    shaft.visible = false;
    shaft.castShadow = false;
    const tag = station.label([String(index + 1)], 0.26, 0.14, 0, 0.455, 0.012, {
      parent: group, background: "#17201f", color: "#fff2d0",
    });
    return { stripe, beam: shaft, tag };
  };

  const finishGroup = new THREE.Group();
  finishGroup.position.set(FINISH.x - mount.x, 0, FINISH.z - mount.z);
  finishGroup.rotation.y = FINISH.yaw;
  station.group.add(finishGroup);
  const finishStripe = station.color("#425450", { emissive: "#24322f", emissiveIntensity: 0.2 });
  station.box(1.18, 0.012, 0.09, finishStripe, 0, 0.027, 0, finishGroup);
  const finishPost = station.color("#f1e8d6");
  for (const side of [-1, 1]) {
    station.cylinder(0.024, 0.03, 0.62, finishPost, side * 0.58, 0.31, 0, finishGroup, 8);
    station.box(0.13, 0.09, 0.012, dark, side * 0.505, 0.51, 0.025, finishGroup);
    station.box(0.06, 0.04, 0.014, cream, side * 0.48, 0.525, 0.028, finishGroup);
    station.box(0.06, 0.04, 0.014, cream, side * 0.545, 0.475, 0.028, finishGroup);
  }
  station.box(1.24, 0.30, 0.04, dark, 0, 0.62, 0, finishGroup);
  const banner = station.texture(512, 128, (context) => {
    context.fillStyle = "#141d1b";
    context.fillRect(0, 0, 512, 128);
    const size = 16;
    for (let row = 0; row < 2; row++) {
      for (let column = 0; column < 32; column++) {
        context.fillStyle = (row + column) % 2 ? "#f1e8d6" : "#141d1b";
        context.fillRect(column * size, row === 0 ? 0 : 128 - size, size, size);
      }
    }
    context.fillStyle = "#fff2d0";
    context.font = "750 47px Inter, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("START / FINISH", 256, 66, 470);
  });
  const bannerFace = station.mesh(new THREE.PlaneGeometry(1.18, 0.27), station.color(0xffffff, {
    map: banner, emissive: "#2a2723", emissiveIntensity: 0.4,
  }), 0, 0.62, 0.022, finishGroup);
  bannerFace.castShadow = false;
  const finishBeamMat = station.color(beamAmber, {
    emissive: beamAmber, emissiveIntensity: 1.6, transparent: true, opacity: 0.15, depthWrite: false,
  });
  const finishBeam = station.cylinder(0.07, 0.10, 1.16, finishBeamMat, 0, 0.6, 0, finishGroup, 10);
  finishBeam.visible = false;
  finishBeam.castShadow = false;
  const finishView: GateView = { stripe: finishStripe, beam: finishBeam };

  // Floor dashes trace the racing line, so the route and its bends read from
  // the low chase camera even when the next gate is far away.
  const guide = station.mesh(buildGuide(), station.color(GUIDE_COLOR, {
    emissive: "#24322f", emissiveIntensity: 0.2, roughness: 0.9,
  }), -mount.x, 0, -mount.z);
  guide.castShadow = false;

  const gateViews = GATES.map(buildGate);

  const player = buildCar(paint(self?.number ?? 1), self?.number ?? 1);
  const tires = buildRcTires(station);

  // A Crazy Taxi-style guide arrow floats over the player car and aims along the
  // racing line rather than straight at the next gate, because two legs of the
  // course bend around furniture that a straight line cuts through. It is
  // parented to the car but counter-rotates, so it reads in world space while
  // still bobbing along with the car.
  const pointer = new THREE.Group();
  pointer.position.set(0, ARROW_HEIGHT, -0.18);
  player.root.add(pointer);
  const arrowShape = (scale: number): THREE.Shape => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.17 * scale);
    shape.lineTo(0.12 * scale, 0);
    shape.lineTo(0.052 * scale, 0);
    shape.lineTo(0.052 * scale, -0.11 * scale);
    shape.lineTo(-0.052 * scale, -0.11 * scale);
    shape.lineTo(-0.052 * scale, 0);
    shape.lineTo(-0.12 * scale, 0);
    shape.closePath();
    return shape;
  };
  const arrowEdge = new THREE.Mesh(
    new THREE.ExtrudeGeometry(arrowShape(1.22), { depth: 0.014, bevelEnabled: false }),
    station.color("#1c2324", { roughness: 0.7 }),
  );
  arrowEdge.rotation.x = -Math.PI / 2;
  arrowEdge.castShadow = false;
  arrowEdge.receiveShadow = false;
  pointer.add(arrowEdge);
  const arrowFace = new THREE.Mesh(
    new THREE.ExtrudeGeometry(arrowShape(1), { depth: 0.02, bevelEnabled: false }),
    station.color("#ffc24a", {
      emissive: "#ff9f1c", emissiveIntensity: 0.9, roughness: 0.36, metalness: 0.08,
    }),
  );
  arrowFace.rotation.x = -Math.PI / 2;
  arrowFace.position.y = 0.004;
  arrowFace.castShadow = false;
  arrowFace.receiveShadow = false;
  pointer.add(arrowFace);

  const aiCars: AiCar[] = group ? [] : [
    { ...buildCar("#d8844c", 2), t: 1 - 1.25 / TRACK_LENGTH, lap: -1, speed: 0, base: 2.42, offset: -0.12, finished: false },
    { ...buildCar("#b8574e", 3), t: 1 - 1.95 / TRACK_LENGTH, lap: -1, speed: 0, base: 2.56, offset: 0.12, finished: false },
  ];

  const placeAi = (car: AiCar): void => {
    const point = track.getPointAt(car.t);
    const tangent = track.getTangentAt(car.t);
    car.root.position.set(
      point.x - tangent.z * car.offset - mount.x,
      0.012,
      point.z + tangent.x * car.offset - mount.z,
    );
    car.root.rotation.y = Math.atan2(-tangent.x, -tangent.z);
  };
  aiCars.forEach(placeAi);

  let phase: "prepared" | "countdown" | "racing" | "done" = group ? "prepared" : "countdown";
  const countdownDuration = group ? RC_COUNTDOWN_MS / 1000 : COUNTDOWN;
  let countdown = countdownDuration;
  let countdownText: string | undefined = group ? undefined : String(countdownDuration);
  let goTimer = 0;
  let raceTime = 0;
  let lap = 0;
  let gateCursor = 0;
  let lapStart = 0;
  let bestLap = Infinity;
  let bumps = 0;
  let bumpCooldown = 0;
  let feedback = group ? "Get ready" : "3 laps · 2 rivals";
  let finished = false;
  const heldKeys = new Set<string>();
  let stickThrottle = 0;
  let stickSteer = 0;
  let steering = 0;
  let speed = 0;
  let slip = self?.slip ?? 0;
  let heading = self?.heading ?? Math.PI / 2;
  let worldX = self?.x ?? GRID.x;
  let worldZ = self?.z ?? GRID.z;
  let lastInputAt = -Infinity;
  let lastInput = { throttle: 0, steer: 0 };
  let groupPlace = 1;
  let gridSize = 0;
  let raceTimeLeft = RC_ROUND_MS / 1000;
  let lastDt = 1 / 60;
  player.root.position.set(worldX - mount.x, 0.012, worldZ - mount.z);
  player.root.rotation.y = heading;

  // The arrow looks POINTER_REACH ahead on straights. Through a bend it pulls in
  // until the straight line to its target hugs the racing line, so it never
  // points across the inside of a corner.
  const aimPoint = new THREE.Vector3();
  const chordStart = new THREE.Vector3();
  const chordMid = new THREE.Vector3();
  const chordEnd = new THREE.Vector3();
  const pointerTarget = (): THREE.Vector3 => {
    const here = locate(worldX, worldZ);
    let ahead = POINTER_REACH;
    while (ahead > 0.4) {
      track.getPointAt(here.t, chordStart);
      track.getPointAt((here.t + (ahead * 0.5) / TRACK_LENGTH) % 1, chordMid);
      track.getPointAt((here.t + ahead / TRACK_LENGTH) % 1, chordEnd);
      const dx = chordEnd.x - chordStart.x;
      const dz = chordEnd.z - chordStart.z;
      const span = dx * dx + dz * dz || 1;
      const along = clamp(((chordMid.x - chordStart.x) * dx + (chordMid.z - chordStart.z) * dz) / span, 0, 1);
      const bend = Math.hypot(chordMid.x - chordStart.x - dx * along, chordMid.z - chordStart.z - dz * along);
      if (bend < POINTER_BEND) break;
      ahead -= 0.2;
    }
    return track.getPointAt((here.t + ahead / TRACK_LENGTH) % 1, aimPoint);
  };
  let pointerYaw = Math.atan2(-(pointerTarget().x - worldX), -(pointerTarget().z - worldZ)) - heading;
  let pointerTime = 0;

  const cameraPosition = new THREE.Vector3();
  const cameraLook = new THREE.Vector3(GRID.x, 0.14, GRID.z);
  const desiredPosition = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();
  let cameraHeading = heading;
  let cameraDistance = CHASE_DISTANCE;
  let finishCameraSet = false;

  const playerFraction = (): number => {
    const previousT = GATES[gateCursor - 1]?.t ?? 0;
    const nextT = GATES[gateCursor]?.t ?? 1;
    const previous = gateCursor === 0 ? FINISH : GATES[gateCursor - 1];
    const next = gateCursor < GATES.length ? GATES[gateCursor] : FINISH;
    const span = Math.hypot(next.x - previous.x, next.z - previous.z) || 1;
    const close = clamp(1 - Math.hypot(worldX - next.x, worldZ - next.z) / span, 0, 1);
    return previousT + (nextT - previousT) * close;
  };

  const playerProgress = (): number => lap + playerFraction();

  const place = (): number => {
    if (group) return groupPlace;
    const progress = playerProgress();
    return 1 + aiCars.filter((car) => car.finished || car.lap + car.t > progress + 0.002).length;
  };

  const nextGate = (): GateDef => gateCursor < GATES.length ? GATES[gateCursor] : FINISH;

  const updatePointer = (dt: number): void => {
    const target = pointerTarget();
    const desiredYaw = Math.atan2(-(target.x - worldX), -(target.z - worldZ)) - heading;
    const swing = Math.atan2(Math.sin(desiredYaw - pointerYaw), Math.cos(desiredYaw - pointerYaw));
    pointerYaw += swing * (1 - Math.exp(-12 * dt));
    pointer.rotation.y = pointerYaw;
    pointerTime += dt;
    pointer.position.y = ARROW_HEIGHT + Math.sin(pointerTime * 5) * 0.01;
    pointer.scale.setScalar(0.77 + Math.sin(pointerTime * 5 + 0.7) * 0.022);
  };

  const refreshGates = (): void => {
    gateViews.forEach((view, index) => {
      const active = index === gateCursor;
      view.stripe.color.set(active ? beamAmber : "#425450");
      view.stripe.emissive.set(active ? beamAmber : "#24322f");
      view.stripe.emissiveIntensity = active ? 1.15 : 0.2;
      view.beam.visible = active;
      view.tag?.scale.setScalar(active ? 1.08 : 0.9);
    });
    const finishActive = gateCursor === GATES.length;
    finishView.stripe.color.set(finishActive ? beamAmber : "#425450");
    finishView.stripe.emissive.set(finishActive ? beamAmber : "#24322f");
    finishView.stripe.emissiveIntensity = finishActive ? 1.15 : 0.2;
    finishView.beam.visible = finishActive;
  };

  const readout = (): void => {
    const currentPlace = place();
    const currentLap = Math.min(lap + 1, LAPS);
    const target = nextGate();
    const hint = phase === "countdown"
      ? "W / ↑ accelerate · A / D steer · S / ↓ brake or reverse"
      : phase === "racing"
        ? `Next: ${target.label} · ${Math.ceil(Math.hypot(worldX - target.x, worldZ - target.z))}m`
        : "";
    station.publish({
      progress: `Lap ${currentLap} / ${LAPS} · ${ordinal(currentPlace)}${group ? ` of ${gridSize}` : ""}`,
      score: formatTime(raceTime),
      hint,
      driving: phase !== "done" && phase !== "prepared",
      feedback,
      countdown: countdownText,
      ...(group && { raceTimeLeft, bumps }),
    });
  };

  const finishRace = (): void => {
    finished = true;
    phase = "done";
    countdownText = undefined;
    pointer.visible = false;
    const currentPlace = place();
    station.publish({ progress: `${ordinal(currentPlace)} · ${LAPS} laps`, countdown: undefined });
    station.finish(
      formatTime(raceTime),
      `${ordinal(currentPlace)}${Number.isFinite(bestLap) ? ` · Best ${formatTime(bestLap)}` : ""}${bumps ? ` · ${bumps} bumps` : ""}`,
    );
  };

  const updateAi = (dt: number): void => {
    for (const car of aiCars) {
      if (car.finished) continue;
      let target = car.base * CORNER_SPEED[Math.floor(car.t * SPEED_SAMPLES) % SPEED_SAMPLES];
      if (car.lap < 0) target = car.base;
      car.speed += clamp(target - car.speed, -9 * dt, 5.5 * dt);
      car.t += car.speed * dt / TRACK_LENGTH;
      if (car.t >= 1) {
        car.t -= 1;
        car.lap += 1;
        if (car.lap >= LAPS) {
          car.lap = LAPS;
          car.t = 0;
          car.speed = 0;
          car.finished = true;
          const bay = aiCars.indexOf(car);
          car.root.position.set((bay ? 4.2 : 3.5) - mount.x, 0.012, -1.55 - mount.z);
          car.root.rotation.y = Math.PI / 2;
          continue;
        }
      }
      const previousHeading = car.root.rotation.y;
      placeAi(car);
      const turn = car.root.rotation.y - previousHeading;
      const bend = Math.atan2(Math.sin(turn), Math.cos(turn)) / Math.max(dt, 0.001);
      tires.trace(car, car.speed, bend * 0.07, dt, false);
      const spin = car.speed * dt / car.wheelRadius;
      for (const wheel of car.wheels) wheel.rotateX(-spin);
    }
  };

  const readInput = () => {
    const forward = heldKeys.has("w") || heldKeys.has("arrowup");
    const back = heldKeys.has("s") || heldKeys.has("arrowdown");
    const left = heldKeys.has("a") || heldKeys.has("arrowleft");
    const right = heldKeys.has("d") || heldKeys.has("arrowright");
    const throttle = forward || back ? Number(forward) - Number(back) : stickThrottle;
    const steer = left || right ? Number(left) - Number(right) : stickSteer;
    return { throttle, steer };
  };

  const animateRacer = (model: RcCar, car: RcCarMotion, wheelTravel: number, dt: number) => {
    const lean = -car.steering * Math.min(1, Math.abs(car.speed) / RC_TOP_SPEED) * 0.085;
    model.body.rotation.z = THREE.MathUtils.damp(model.body.rotation.z, lean, 10, dt);
    for (const wheel of model.wheels) wheel.rotateX(-wheelTravel / model.wheelRadius);
    for (const pivot of model.front) pivot.rotation.y = car.steering * 0.38;
    if (model === player || Math.hypot(car.x - worldX, car.z - worldZ) < 4) {
      tires.trace(model, car.speed, car.slip, dt, model === player);
    }
  };

  const updatePlayer = (dt: number): void => {
    const motion = { x: worldX, z: worldZ, speed, heading, steering, slip };
    const { wheelTravel, bumped } = driveRcCar(motion, readInput(), dt);
    ({ x: worldX, z: worldZ, speed, heading, steering, slip } = motion);
    if (bumped && bumpCooldown <= 0) {
      bumps += 1;
      feedback = "Bump";
      bumpCooldown = 0.65;
    }
    bumpCooldown = Math.max(0, bumpCooldown - dt);

    player.root.position.set(worldX - mount.x, 0.012, worldZ - mount.z);
    player.root.rotation.y = heading;
    animateRacer(player, motion, wheelTravel, dt);

    if (gateCursor < GATES.length) {
      const gate = GATES[gateCursor];
      if (Math.hypot(worldX - gate.x, worldZ - gate.z) < GATE_REACH) {
        gateCursor += 1;
        feedback = gateCursor === GATES.length ? "Last gate — start / finish" : `Gate ${gateCursor} / ${GATES.length}`;
        refreshGates();
      }
    } else if (Math.hypot(worldX - FINISH.x, worldZ - FINISH.z) < FINISH_REACH) {
      const lapTime = raceTime - lapStart;
      bestLap = Math.min(bestLap, lapTime);
      lap += 1;
      lapStart = raceTime;
      gateCursor = 0;
      if (lap >= LAPS) {
        finishRace();
        return;
      }
      feedback = `Lap ${lap} — ${formatTime(lapTime)}`;
      refreshGates();
    }
  };

  const updateGroup = (dt: number) => {
    const view = net.latest;
    const race = view?.rcRace;
    if (!view || !race || race.id !== raceId) return;
    const index = race.racers.findIndex((car) => car.id === net.selfId && !car.retired);
    if (index < 0) return;
    const car = race.racers[index];
    groupPlace = index + 1;
    gridSize = race.racers.length;
    const reconnected = sessionVersion !== net.sessionVersion;
    if (reconnected) {
      // A new socket has a new baseline, even if rendering paused through the disconnect.
      sessionVersion = net.sessionVersion;
      prediction = new RcDrivePrediction();
      lastInputAt = -Infinity;
    }
    const now = net.serverNow();
    const visible = new Set<string>();
    for (const opponent of race.racers) {
      if (opponent.id === car.id || opponent.retired) continue;
      let rival = rivals.get(opponent.id);
      const fresh = !rival?.model.root.visible || reconnected;
      if (!rival) {
        rival = {
          model: buildCar(paint(opponent.number), opponent.number),
          motion: new RcRivalMotion(opponent, view.serverTime),
        };
        rivals.set(opponent.id, rival);
      } else if (fresh) {
        rival.motion = new RcRivalMotion(opponent, view.serverTime);
      }
      visible.add(opponent.id);
      const { model } = rival;
      const pose = rival.motion.update(opponent, view.serverTime, now, dt);
      const x = pose.x - mount.x, z = pose.z - mount.z;
      const travel = fresh ? 0 : Math.hypot(x - model.root.position.x, z - model.root.position.z);
      model.root.position.set(x, 0.012, z);
      model.root.rotation.y = pose.heading;
      model.root.visible = true;
      animateRacer(model, pose, travel * Math.sign(pose.speed), dt);
    }
    for (const [id, { model }] of rivals) if (!visible.has(id)) model.root.visible = false;
    // Hold the opening grid camera without ticking or accepting drive input.
    const prepared = race.phase === "prepared";
    const elapsed = prepared ? 0 : now - race.startsAt;
    countdown = prepared ? countdownDuration : Math.max(0, -elapsed / 1000);
    raceTimeLeft = prepared ? RC_ROUND_MS / 1000 : Math.max(0, Math.ceil((race.endsAt - Math.max(race.startsAt, now)) / 1000));
    raceTime = Math.max(0, (car.finishedAt || Math.min(now, race.endsAt)) - race.startsAt) / 1000;
    bumps = car.bumps;
    finished = Boolean(car.finishedAt || raceTimeLeft === 0);
    phase = prepared ? "prepared" : finished ? "done" : countdown > 0 ? "countdown" : "racing";
    countdownText = phase === "countdown" ? String(Math.ceil(countdown)) :
      phase === "racing" && elapsed < GO_TIME * 1000 ? "GO!" : undefined;
    pointer.visible = !finished;
    if (gateCursor !== car.gate || lap !== car.lap) {
      gateCursor = car.gate;
      lap = car.lap;
      refreshGates();
    }
    const driving = phase === "racing";
    const at = performance.now();
    const input = readInput();
    if (driving && net.connected) {
      // Re-anchor prediction if we reconnect while coasting with the keys up.
      const coasting = lastInputAt === -Infinity && car.speed !== 0;
      if ((coasting || shouldSendRcInput(input, lastInput, at - lastInputAt)) &&
          net.rcRace({ action: "drive", raceId: race.id, ...input, inputAt: performance.timeOrigin + at })) {
        lastInputAt = at;
        lastInput = input;
      }
    }
    const motion = prediction.update(car, input, dt, at, driving);
    const wheelTravel = Math.hypot(motion.x - worldX, motion.z - worldZ) * Math.sign(motion.speed);
    ({ x: worldX, z: worldZ, heading, slip, speed } = motion);
    player.root.position.set(worldX - mount.x, 0.012, worldZ - mount.z);
    player.root.rotation.y = heading;
    animateRacer(player, motion, wheelTravel, dt);
    feedback = phase === "countdown" ? "Get ready" : countdownText === "GO!" ? "Go!" : "";
    if (finished) {
      station.publish({ score: formatTime(raceTime), progress: "", hint: "", countdown: undefined,
        driving: false, finished: true, raceTimeLeft, bumps,
        feedback: car.finishedAt ? `${ordinal(groupPlace)} · Waiting for final standings` : "Time is up" });
    } else {
      updatePointer(dt);
      readout();
    }
  };

  refreshGates();
  readout();

  return {
    dispose: tires.dispose,
    joystick(x, y, active) {
      if (active && !stickSteer && !stickThrottle) tires.unlock();
      // Map the circular pad to independent axes. A full diagonal gives
      // the same powered corner as holding forward and a steering key.
      const radius = active ? Math.min(1, Math.hypot(x, y)) : 0;
      const scale = radius / (Math.max(Math.abs(x), Math.abs(y)) || 1);
      stickSteer = driveAxis(-x * scale);
      stickThrottle = driveAxis(-y * scale);
    },
    key(key, down) {
      if (!["w", "a", "s", "d", "arrowup", "arrowleft", "arrowdown", "arrowright"].includes(key)) return false;
      if (down) {
        if (!heldKeys.has(key)) tires.unlock();
        heldKeys.add(key);
      } else heldKeys.delete(key);
      return true;
    },
    frameCamera(camera) {
      lastDt = clamp(lastDt, 1 / 120, 0.05);
      const carX = worldX;
      const carZ = worldZ;
      if (finished) {
        desiredPosition.set(carX + 1.75, 2.35, carZ - 1.5);
        desiredLook.set(carX, 0.12, carZ);
        if (!finishCameraSet) {
          cameraPosition.copy(desiredPosition);
          cameraLook.copy(desiredLook);
          finishCameraSet = true;
        } else {
          cameraPosition.lerp(desiredPosition, 1 - Math.exp(-5 * lastDt));
          cameraLook.lerp(desiredLook, 1 - Math.exp(-8 * lastDt));
        }
        camera.position.copy(cameraPosition);
        camera.lookAt(cameraLook);
        tires.render(camera, lastDt);
        camera.updateMatrixWorld();
        const finishZoom = camera.aspect < 1 ? 0.78 : 0.9;
        if (camera.zoom !== finishZoom) {
          camera.zoom = finishZoom;
          camera.updateProjectionMatrix();
        }
        return;
      }
      // Follow the path through a slide, letting the nose turn ahead of the camera.
      const headingDelta = heading - slip * 0.55 - cameraHeading;
      const shortestTurn = Math.atan2(Math.sin(headingDelta), Math.cos(headingDelta));
      const swing = shortestTurn * (1 - Math.exp(-10 * lastDt));
      cameraHeading += swing;
      const sin = Math.sin(cameraHeading);
      const cos = Math.cos(cameraHeading);
      const travelX = Math.sin(heading - slip), travelZ = Math.cos(heading - slip);
      const clearDistance = chaseClearance(carX, carZ, cameraHeading);
      // Anticipate desk corners along the camera's swing before the current
      // sight line is blocked. Keep the actual clearance as a hard limit.
      let targetDistance = clearDistance;
      if (Math.abs(speed) > 0.1) {
        for (const ahead of [0.05, 0.1, 0.15]) {
          const clearance = chaseClearance(carX - travelX * speed * ahead, carZ - travelZ * speed * ahead,
            cameraHeading + swing * ahead / lastDt);
          targetDistance = Math.min(targetDistance, clearance + ahead * 2.4);
        }
      }
      // When furniture cuts the chase arm short, rise to retain the framing
      // and ease back out instead of zooming in and out on each desk edge.
      cameraDistance = Math.min(clearDistance, THREE.MathUtils.damp(cameraDistance, targetDistance,
        targetDistance < cameraDistance ? 18 : 5, lastDt));
      const height = Math.sqrt(1.55 ** 2 + 0.85 * (CHASE_DISTANCE ** 2 - cameraDistance ** 2));
      const lookAhead = 0.42 + 0.36 * cameraDistance / CHASE_DISTANCE;
      desiredPosition.set(carX + sin * cameraDistance, height, carZ + cos * cameraDistance);
      desiredLook.set(carX - travelX * lookAhead, 0.14, carZ - travelZ * lookAhead);

      if (phase === "prepared" || phase === "countdown") {
        const raw = clamp(1 - countdown / countdownDuration, 0, 1);
        const ease = raw * raw * (3 - 2 * raw);
        const intro = new THREE.Vector3(carX + 1.9, 2.55, carZ - 1.7);
        const introLook = new THREE.Vector3(carX, 0.15, carZ);
        desiredPosition.lerpVectors(intro, desiredPosition, ease);
        desiredLook.lerpVectors(introLook, desiredLook, ease);
      }

      camera.position.copy(desiredPosition);
      camera.lookAt(desiredLook);
      tires.render(camera, lastDt);
      camera.updateMatrixWorld();
      const zoom = camera.aspect < 1 ? 0.78 : 0.9;
      if (camera.zoom !== zoom) {
        camera.zoom = zoom;
        camera.updateProjectionMatrix();
      }
    },
    update(dt) {
      lastDt = dt;
      if (group) {
        updateGroup(dt);
        return;
      }
      if (finished) return;
      if (phase === "countdown") {
        countdown -= dt;
        if (countdown <= 0) {
          countdown = 0;
          phase = "racing";
          countdownText = "GO!";
          goTimer = GO_TIME;
          feedback = "Go!";
        } else {
          countdownText = String(Math.ceil(countdown));
        }
      } else {
        raceTime += dt;
        if (goTimer > 0) {
          goTimer -= dt;
          if (goTimer <= 0) countdownText = undefined;
        }
        updatePlayer(dt);
        if (finished) return;
        updateAi(dt);
      }

      updatePointer(dt);
      const active = gateViews[gateCursor];
      if (active?.tag) {
        const pulse = 1.08 + Math.sin(performance.now() * 0.006) * 0.06;
        active.tag.scale.setScalar(pulse);
      }
      readout();
    },
  };
}
