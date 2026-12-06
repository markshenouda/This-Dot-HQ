import * as THREE from "three";
import { ACTIVITY_MOUNTS, SOLO_GAMES } from "@shared/soloGames";
import { isWalkable, slideMove } from "@shared/world";
import { buildRcCar, RC_PLAYER_PAINT, type RcCar } from "../rcCar";
import { clamp, type BuildActivity } from "./StationActivity";

const FLOOR = SOLO_GAMES["rc-race"].floor;
const LAPS = 3;
const PIT = ACTIVITY_MOUNTS["rc-race"];
const GRID = { x: PIT.x, z: PIT.z };
const TOP_SPEED = 3.6;
const ACCEL = 4.8;
const BRAKE = 9;
const REVERSE_SPEED = 1.25;
const COAST = 2.9;
const LOW_SPEED_CURVATURE = 2.6;
const HIGH_SPEED_CURVATURE = 0.85;
const STICK_DEAD_ZONE = 0.12;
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
const CHASE_DISTANCE = 2.15;
const CAMERA_CLEARANCE = 0.11;

interface GateDef {
  label: string;
  x: number;
  z: number;
  /** The side the next car comes from, so the number board faces it. */
  yaw: number;
}

const FINISH: GateDef = { label: "Start / finish", x: GRID.x - 0.7, z: GRID.z, yaw: Math.PI / 2 };

const TRACK_POINTS: ReadonlyArray<readonly [x: number, z: number, checkpoint?: string]> = [
  [FINISH.x, FINISH.z],
  [-4.8, -2.32, "North aisle"],
  [-8.55, -2.32],
  [-9.22, -1.8],
  [-9.46, 0.7, "West wall"],
  [-9.46, 3.65],
  [-9.02, 4.35],
  [-7.9, 4.52, "Southwest turn"],
  [-3.4, 4.47, "Reception straight"],
  [1, 4.35],
  [3.65, 4.34],
  [4.43, 4.75],
  [4.92, 5.75, "Reception bend"],
  [5.6, 6.35],
  [6.55, 6.6, "South straight"],
  [7.85, 6.44],
  [8.65, 5.81],
  [8.9, 4.63, "Coffee corner"],
  [8.61, 3.51],
  [7.99, 2.77],
  [6.92, 2.19],
  [6.04, 1.45, "East aisle"],
  [5.61, 0.58],
  [5.67, -1.73],
  [5.62, -2.83],
  [5.02, -3.52, "Final corner"],
  [3.68, -3.3],
  [3.14, -2.96],
  [2.79, -2.46],
  [2.38, GRID.z],
  [GRID.x, GRID.z],
];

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

function formatTime(seconds: number): string {
  const value = Math.max(0, seconds);
  const minutes = Math.floor(value / 60);
  return `${minutes}:${(value - minutes * 60).toFixed(1).padStart(4, "0")}`;
}

function ordinal(place: number): string {
  return place === 1 ? "1st" : place === 2 ? "2nd" : "3rd";
}

function driveAxis(value: number): number {
  const magnitude = Math.max(0, Math.abs(value) - STICK_DEAD_ZONE);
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
  const heldKeys = new Set<string>();
  let stickThrottle = 0;
  let stickSteer = 0;
  let steering = 0;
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
      ? "W / ↑ accelerate · A / D steer · S / ↓ brake or reverse"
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
    const forward = heldKeys.has("w") || heldKeys.has("arrowup");
    const back = heldKeys.has("s") || heldKeys.has("arrowdown");
    const left = heldKeys.has("a") || heldKeys.has("arrowleft");
    const right = heldKeys.has("d") || heldKeys.has("arrowright");
    const throttle = forward || back ? Number(forward) - Number(back) : stickThrottle;
    const steer = left || right ? Number(left) - Number(right) : stickSteer;
    steering = THREE.MathUtils.damp(steering, steer, steer === 0 ? 28 : 19, dt);

    const braking = speed * throttle < 0;
    const speedLimit = throttle < 0 ? REVERSE_SPEED : TOP_SPEED * (1 - Math.abs(steering) * 0.18);
    const targetSpeed = braking ? 0 : throttle * speedLimit;
    const rate = braking ? BRAKE : Math.abs(targetSpeed) < Math.abs(speed) ? COAST : ACCEL;
    speed += clamp(targetSpeed - speed, -rate * dt, rate * dt);

    const speedRatio = Math.abs(speed) / TOP_SPEED;
    const curvature = THREE.MathUtils.lerp(LOW_SPEED_CURVATURE, HIGH_SPEED_CURVATURE, speedRatio);
    const turn = steering * speed * curvature * dt;
    const travelHeading = heading + turn / 2;
    heading += turn;

    const stepX = -Math.sin(travelHeading) * speed * dt;
    const stepZ = -Math.cos(travelHeading) * speed * dt;
    const next = slideMove(worldX, worldZ, worldX + stepX, worldZ + stepZ, RADIUS, FLOOR);
    const moved = Math.hypot(next.x - worldX, next.z - worldZ);
    const intended = Math.abs(speed) * dt;
    const wheelTravel = moved * Math.sign(speed);
    if (intended > 0.001 && moved < intended * 0.25) {
      if (Math.abs(speed) > 0.5 && bumpCooldown <= 0) {
        bumps += 1;
        feedback = "Bump";
        bumpCooldown = 0.65;
      }
      speed = 0;
    } else if (intended > 0.001 && moved < intended * 0.82) {
      speed *= Math.exp(-7 * dt);
    }
    bumpCooldown = Math.max(0, bumpCooldown - dt);
    worldX = next.x;
    worldZ = next.z;

    player.root.position.set(worldX - mount.x, 0.012, worldZ - mount.z);
    player.root.rotation.y = heading;
    player.body.rotation.z = THREE.MathUtils.damp(player.body.rotation.z, -steering * 0.085 * speedRatio, 10, dt);
    for (const wheel of player.wheels) wheel.rotateX(-wheelTravel / player.wheelRadius);
    for (const pivot of player.front) pivot.rotation.y = steering * 0.38;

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
    joystick(x, y) {
      stickSteer = driveAxis(-x);
      stickThrottle = driveAxis(-y);
    },
    key(key, down) {
      if (!["w", "a", "s", "d", "arrowup", "arrowleft", "arrowdown", "arrowright"].includes(key)) return false;
      if (down) heldKeys.add(key);
      else heldKeys.delete(key);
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
      const headingDelta = heading - cameraHeading;
      const shortestTurn = Math.atan2(Math.sin(headingDelta), Math.cos(headingDelta));
      cameraHeading += shortestTurn * (1 - Math.exp(-18 * lastDt));
      const sin = Math.sin(cameraHeading);
      const cos = Math.cos(cameraHeading);
      // Sweep back from the car so furniture can't sit between it and the camera.
      let clearDistance = 0;
      const steps = 22;
      for (let step = 1; step <= steps; step++) {
        const distance = CHASE_DISTANCE * step / steps;
        if (!isWalkable(carX + sin * distance, carZ + cos * distance, CAMERA_CLEARANCE, FLOOR)) break;
        clearDistance = distance;
      }
      cameraDistance = Math.min(clearDistance, THREE.MathUtils.damp(cameraDistance, clearDistance, 10, lastDt));
      const lookAhead = 0.06 + 0.69 * cameraDistance / CHASE_DISTANCE;
      desiredPosition.set(carX + sin * cameraDistance, 1.55, carZ + cos * cameraDistance);
      desiredLook.set(carX - sin * lookAhead, 0.14, carZ - cos * lookAhead);

      if (phase === "countdown") {
        const raw = clamp(1 - countdown / COUNTDOWN, 0, 1);
        const ease = raw * raw * (3 - 2 * raw);
        const intro = new THREE.Vector3(carX + 1.9, 2.55, carZ - 1.7);
        const introLook = new THREE.Vector3(carX, 0.15, carZ);
        desiredPosition.lerpVectors(intro, desiredPosition, ease);
        desiredLook.lerpVectors(introLook, desiredLook, ease);
      }

      camera.position.copy(desiredPosition);
      camera.lookAt(desiredLook);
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
