import * as THREE from "three";
import { ACTIVITY_MOUNTS, SOLO_GAMES } from "@shared/soloGames";
import { isWalkable, slideMove } from "@shared/world";
import { buildRcCar, RC_PLAYER_PAINT, type RcCar } from "../rcCar";
import { clamp, type BuildActivity } from "./StationActivity";

const FLOOR = SOLO_GAMES["rc-race"].floor;
const LAPS = 3;
const GRID = { x: 2.1, z: -2.32 };
const TOP_SPEED = 3.6;
const ACCEL = 4.8;
const BRAKE = 8;
const REVERSE = 1.15;
const DRAG = 2.3;
const TURN = 2.6;
const RADIUS = 0.15;
const GATE_REACH = 0.72;
const FINISH_REACH = 0.5;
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

interface GateDef {
  label: string;
  x: number;
  z: number;
  /** The side the next car comes from, so the number board faces it. */
  yaw: number;
}

const GATES: readonly GateDef[] = [
  { label: "North aisle", x: -4.8, z: -2.32, yaw: Math.PI / 2 },
  { label: "West wall", x: -9.3, z: 0.7, yaw: Math.PI },
  { label: "Southwest turn", x: -9.0, z: 4.35, yaw: Math.PI },
  { label: "Reception straight", x: -3.4, z: 4.4, yaw: -Math.PI / 2 },
  { label: "Coffee corner", x: 4.2, z: 4.35, yaw: -Math.PI / 2 },
  { label: "East aisle", x: 5.5, z: 1.7, yaw: -2.75 },
  { label: "Final corner", x: 5.5, z: -3.05, yaw: 0 },
];

const FINISH: GateDef = { label: "Start / finish", x: 1.4, z: -2.32, yaw: Math.PI / 2 };

const TRACK_POINTS: ReadonlyArray<readonly [number, number]> = [
  [2.1, -2.32],
  [-8.55, -2.32],
  [-9.05, -1.9],
  [-9.1, 4.05],
  [-8.7, 4.4],
  [-4.5, 4.35],
  [0.5, 4.35],
  [4.1, 4.4],
  [4.4, 4.05],
  [4.4, 2.95],
  [5.3, 1.6],
  [5.5, 0.9],
  [5.5, -2.8],
  [5.2, -3.2],
  [3.4, -3.2],
  [3.15, -2.9],
  [3.1, -2.4],
];

const track = new THREE.CatmullRomCurve3(
  TRACK_POINTS.map(([x, z]) => new THREE.Vector3(x, 0, z)),
  true,
  "centripetal",
);
track.arcLengthDivisions = 400;
const TRACK_LENGTH = track.getLength();
const SPEED_SAMPLES = 240;
const CORNER_SPEED = new Float32Array(SPEED_SAMPLES);
for (let index = 0; index < SPEED_SAMPLES; index++) {
  const t = index / SPEED_SAMPLES;
  const before = track.getTangentAt((t - 0.006 + 1) % 1);
  const after = track.getTangentAt((t + 0.006) % 1);
  const bend = Math.acos(clamp(before.dot(after), -1, 1));
  CORNER_SPEED[index] = clamp(1 - bend * 3.2, 0.55, 1);
}

function gateT(gate: GateDef): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let index = 0; index < 900; index++) {
    const t = index / 900;
    const point = track.getPointAt(t);
    const distance = (point.x - gate.x) ** 2 + (point.z - gate.z) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = t;
    }
  }
  return best;
}

const GATE_TS = GATES.map(gateT);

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
  const pit = ACTIVITY_MOUNTS["rc-race"];
  for (let start = 0; start < TRACK_LENGTH; start += period) {
    track.getPointAt(((start + GUIDE_DASH / 2) / TRACK_LENGTH) % 1, point);
    if (Math.abs(point.x - pit.x) < pit.width / 2 && Math.abs(point.z - pit.z) < pit.depth / 2) continue;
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

function formatTime(seconds: number): string {
  const value = Math.max(0, seconds);
  const minutes = Math.floor(value / 60);
  return `${minutes}:${(value - minutes * 60).toFixed(1).padStart(4, "0")}`;
}

function ordinal(place: number): string {
  return place === 1 ? "1st" : place === 2 ? "2nd" : "3rd";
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

export const rcRace: BuildActivity = (station) => {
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

  const player = buildCar(RC_PLAYER_PAINT, 1);

  // A Crazy Taxi-style guide arrow floats over the player car and aims along the
  // racing line rather than straight at the next gate, because two legs of the
  // course bend around furniture that a straight line cuts through. It is
  // parented to the car but counter-rotates, so it reads in world space while
  // still bobbing along with the car.
  const pointer = new THREE.Group();
  pointer.position.y = ARROW_HEIGHT;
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

  const aiCars: AiCar[] = [
    { ...buildCar("#d8844c", 2), t: 0.985, lap: -1, speed: 0, base: 2.42, offset: -0.085, finished: false },
    { ...buildCar("#b8574e", 3), t: 0.963, lap: -1, speed: 0, base: 2.56, offset: 0.085, finished: false },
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

  let phase: "countdown" | "racing" | "done" = "countdown";
  let countdown = COUNTDOWN;
  let countdownText: string | undefined = String(COUNTDOWN);
  let goTimer = 0;
  let raceTime = 0;
  let lap = 0;
  let gateCursor = 0;
  let lapStart = 0;
  let bestLap = Infinity;
  let bumps = 0;
  let bumpCooldown = 0;
  let feedback = "3 laps · 2 rivals";
  let finished = false;
  let forward = false;
  let back = false;
  let left = false;
  let right = false;
  let speed = 0;
  let heading = Math.PI / 2;
  let worldX = GRID.x;
  let worldZ = GRID.z;
  let lastDt = 1 / 60;
  player.root.position.set(GRID.x - mount.x, 0.012, GRID.z - mount.z);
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
  let cameraReady = false;
  let finishCameraSet = false;

  const playerFraction = (): number => {
    const previousT = gateCursor === 0 ? 0 : GATE_TS[gateCursor - 1];
    const nextT = gateCursor < GATES.length ? GATE_TS[gateCursor] : 1;
    const previous = gateCursor === 0 ? FINISH : GATES[gateCursor - 1];
    const next = gateCursor < GATES.length ? GATES[gateCursor] : FINISH;
    const span = Math.hypot(next.x - previous.x, next.z - previous.z) || 1;
    const close = clamp(1 - Math.hypot(worldX - next.x, worldZ - next.z) / span, 0, 1);
    return previousT + (nextT - previousT) * close;
  };

  const playerProgress = (): number => lap + playerFraction();

  const place = (): number => {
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
    pointer.scale.setScalar(1 + Math.sin(pointerTime * 5 + 0.7) * 0.03);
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
      ? "Hold W or ↑ to launch at GO."
      : phase === "racing"
        ? `Next: ${target.label} · ${Math.ceil(Math.hypot(worldX - target.x, worldZ - target.z))}m`
        : "";
    station.publish({
      progress: `Lap ${currentLap} / ${LAPS} · ${ordinal(currentPlace)}`,
      score: formatTime(raceTime),
      hint,
      driving: phase !== "done",
      feedback,
      countdown: countdownText,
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
      placeAi(car);
      const spin = car.speed * dt / car.wheelRadius;
      for (const wheel of car.wheels) wheel.rotateX(-spin);
    }
  };

  const updatePlayer = (dt: number): void => {
    const throttle = (forward ? 1 : 0) - (back ? 1 : 0);
    const steer = (left ? 1 : 0) - (right ? 1 : 0);
    if (throttle > 0) speed += ACCEL * dt;
    else if (throttle < 0) speed += (speed > 0.2 ? -BRAKE : -ACCEL * 0.55) * dt;
    else speed -= Math.sign(speed) * Math.min(Math.abs(speed), DRAG * dt);
    speed = clamp(speed, -REVERSE, TOP_SPEED);

    const steerScale = clamp(Math.abs(speed) / 1.1, 0, 1) * (speed < 0 ? -1 : 1);
    heading += steer * TURN * dt * steerScale;

    const stepX = -Math.sin(heading) * speed * dt;
    const stepZ = -Math.cos(heading) * speed * dt;
    const next = slideMove(worldX, worldZ, worldX + stepX, worldZ + stepZ, RADIUS, FLOOR);
    const moved = Math.hypot(next.x - worldX, next.z - worldZ);
    const intended = Math.abs(speed) * dt;
    if (intended > 0.001 && moved < intended * 0.25) {
      if (Math.abs(speed) > 0.5 && bumpCooldown <= 0) {
        bumps += 1;
        feedback = "Bump";
        bumpCooldown = 0.65;
      }
      speed *= -0.12;
    } else if (intended > 0.001 && moved < intended * 0.82) {
      speed *= 0.94;
    }
    bumpCooldown = Math.max(0, bumpCooldown - dt);
    worldX = next.x;
    worldZ = next.z;

    player.root.position.set(worldX - mount.x, 0.012, worldZ - mount.z);
    player.root.rotation.y = heading;
    const lean = -steer * 0.085 * clamp(Math.abs(speed) / TOP_SPEED, 0, 1);
    player.body.rotation.z += (lean - player.body.rotation.z) * (1 - Math.exp(-10 * dt));
    for (const wheel of player.wheels) wheel.rotateX(-speed * dt / player.wheelRadius);
    for (const pivot of player.front) pivot.rotation.y = steer * 0.38 * steerScale;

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

  refreshGates();
  readout();

  return {
    key(key, down) {
      if (key === "w" || key === "arrowup") forward = down;
      else if (key === "s" || key === "arrowdown") back = down;
      else if (key === "a" || key === "arrowleft") left = down;
      else if (key === "d" || key === "arrowright") right = down;
      else return false;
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
        camera.updateMatrixWorld();
        const finishZoom = camera.aspect < 1 ? 0.78 : 0.9;
        if (camera.zoom !== finishZoom) {
          camera.zoom = finishZoom;
          camera.updateProjectionMatrix();
        }
        return;
      }
      const chaseDistance = 1.75;
      let distance = chaseDistance;
      while (distance > 0.7 && !isWalkable(
        carX + Math.sin(heading) * distance,
        carZ + Math.cos(heading) * distance,
        0.11,
        FLOOR,
      )) distance -= 0.1;
      const chaseHeight = 1.08;
      desiredPosition.set(
        carX + Math.sin(heading) * distance,
        chaseHeight,
        carZ + Math.cos(heading) * distance,
      );
      desiredLook.set(carX - Math.sin(heading) * 0.95, 0.18, carZ - Math.cos(heading) * 0.95);

      if (phase === "countdown") {
        const raw = clamp(1 - countdown / COUNTDOWN, 0, 1);
        const ease = raw * raw * (3 - 2 * raw);
        const intro = new THREE.Vector3(carX + 1.9, 2.55, carZ - 1.7);
        const introLook = new THREE.Vector3(carX, 0.15, carZ);
        desiredPosition.lerpVectors(intro, desiredPosition, ease);
        desiredLook.lerpVectors(introLook, desiredLook, ease);
        cameraPosition.copy(desiredPosition);
        cameraLook.copy(desiredLook);
        cameraReady = true;
      } else if (!cameraReady) {
        cameraPosition.copy(desiredPosition);
        cameraLook.copy(desiredLook);
        cameraReady = true;
      } else {
        cameraPosition.lerp(desiredPosition, 1 - Math.exp(-7 * lastDt));
        cameraLook.lerp(desiredLook, 1 - Math.exp(-11 * lastDt));
      }

      camera.position.copy(cameraPosition);
      camera.lookAt(cameraLook);
      camera.updateMatrixWorld();
      const zoom = camera.aspect < 1 ? 0.78 : 0.9;
      if (camera.zoom !== zoom) {
        camera.zoom = zoom;
        camera.updateProjectionMatrix();
      }
    },
    update(dt) {
      if (finished) return;
      lastDt = dt;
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
};
