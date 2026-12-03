import * as THREE from "three";
import { clamp, horizontalPoint, type BuildActivity } from "./StationActivity";

const START = new THREE.Vector2(0, 0.58);
const PLATES = [new THREE.Vector2(-0.26, -0.48), new THREE.Vector2(0, -0.64), new THREE.Vector2(0.26, -0.49)];
const RADIUS = 0.067;
const FRICTION = 1.78;
const ATTEMPTS = 5;

interface Slice {
  mesh: THREE.Group;
  position: THREE.Vector2;
  velocity: THREE.Vector2;
}

export const shuffleboard: BuildActivity = (station) => {
  const { group } = station;
  const wood = station.color("#a9653d", { roughness: 0.61 });
  const edge = station.color("#653827");
  const plate = station.color("#f0e3c4");
  const red = station.color("#bf4b38");
  const cheese = station.color("#ecb452", { roughness: 0.55 });
  const crust = station.color("#9b502d");

  station.box(0.91, 0.026, 1.69, wood, 0, 0.015, 0);
  for (const x of [-0.45, 0.45]) station.box(0.024, 0.048, 1.69, edge, x, 0.037, 0);
  for (const z of [-0.84, 0.84]) station.box(0.91, 0.048, 0.023, edge, 0, 0.037, z);
  for (const { x, y: z } of PLATES) {
    station.cylinder(0.122, 0.12, 0.012, plate, x, 0.033, z);
    station.torus(0.116, 0.008, plate, x, 0.043, z).rotation.x = -Math.PI / 2;
    station.cylinder(0.064, 0.064, 0.003, red, x, 0.041, z);
    station.label(["3"], 0.06, 0.048, x, 0.044, z, { flat: true, background: "#bf4b38" });
  }
  const guide = station.box(0.009, 0.003, 0.32, plate, 0, 0.044, 0.38);
  const direction = new THREE.Vector2(0, -1);
  let power = 62;
  let busy = false;
  let time = 0;
  let anchor: THREE.Vector2 | null = null;
  const slices: Slice[] = [];

  function makeSlice() {
    const item = new THREE.Group();
    group.add(item);
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.091);
    shape.lineTo(-0.069, -0.04);
    shape.quadraticCurveTo(0, -0.084, 0.069, -0.04);
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.017, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.003, bevelSegments: 2 });
    const base = station.mesh(geometry, cheese, 0, 0.008, 0, item);
    base.rotation.x = -Math.PI / 2;
    station.box(0.106, 0.018, 0.022, crust, 0, 0.017, 0.046, item);
    for (const [x, z] of [[-0.028, 0.024], [0.029, 0.015], [0.002, -0.026]]) {
      station.cylinder(0.013, 0.013, 0.005, red, x, 0.029, z, item, 12);
    }
    item.position.set(START.x, 0.046, START.y);
    return item;
  }

  let preview = makeSlice();

  function points() {
    return slices.reduce((score, slice) => {
      const distance = Math.min(...PLATES.map((plate) => plate.distanceTo(slice.position)));
      return score + (distance < 0.068 ? 3 : distance < 0.128 ? 1 : 0);
    }, 0);
  }

  function readout(feedback?: string) {
    station.publish({ score: String(points()), progress: `${slices.length} / ${ATTEMPTS} slices`,
      hint: "Drag the slice back, or tap the lane to aim.", action: "Slide", power, busy, feedback });
  }

  function slide() {
    if (busy || slices.length === ATTEMPTS) return;
    busy = true;
    time = 0;
    guide.visible = false;
    anchor = null;
    slices.push({ mesh: preview, position: START.clone(), velocity: direction.clone().multiplyScalar(0.28 + power * 0.03) });
    readout();
  }

  readout();
  return {
    primary: slide,
    power(value) { power = value; readout(); },
    pointer(phase, ray) {
      if (busy || slices.length >= ATTEMPTS) return;
      if (phase === "cancel") { anchor = null; return; }
      const point = horizontalPoint(ray, 0.047);
      if (!point) return;
      const pos = new THREE.Vector2(point.x, point.z);
      if (phase === "down") {
        if (pos.distanceTo(START) < 0.18) anchor = pos;
        else {
          direction.set(clamp(pos.x - START.x, -0.55, 0.55), Math.min(-0.16, pos.y - START.y)).normalize();
          readout();
        }
      } else if (anchor) {
        const pull = anchor.clone().sub(pos);
        if (pull.y < -0.025) {
          direction.set(clamp(pull.x, -0.32, 0.32), pull.y).normalize();
          power = clamp(Math.round(pull.length() * 260), 8, 100);
          readout();
          if (phase === "up") slide();
        }
        if (phase === "up") anchor = null;
      }
    },
    update(dt) {
      if (!busy) {
        guide.position.set(START.x + direction.x * 0.18, 0.044, START.y + direction.y * 0.18);
        guide.rotation.y = Math.atan2(direction.x, direction.y);
        return;
      }
      time += dt;
      const steps = Math.ceil(dt * 160);
      for (let step = 0; step < steps; step++) {
        const interval = dt / steps;
        const damp = Math.exp(-FRICTION * interval);
        for (const slice of slices) {
          slice.position.addScaledVector(slice.velocity, (1 - damp) / FRICTION);
          if (Math.abs(slice.position.x) > 0.44 - RADIUS) {
            slice.position.x = clamp(slice.position.x, -0.44 + RADIUS, 0.44 - RADIUS);
            slice.velocity.x *= -0.66;
          }
          if (Math.abs(slice.position.y) > 0.83 - RADIUS) {
            slice.position.y = clamp(slice.position.y, -0.83 + RADIUS, 0.83 - RADIUS);
            slice.velocity.y *= -0.66;
          }
          slice.velocity.multiplyScalar(damp);
        }
        for (let i = 0; i < slices.length; i++) for (let j = i + 1; j < slices.length; j++) {
          const a = slices[i], b = slices[j];
          const normal = b.position.clone().sub(a.position);
          const distance = normal.length();
          if (distance <= 0 || distance > RADIUS * 2) continue;
          normal.divideScalar(distance);
          const offset = (RADIUS * 2 - distance) / 2;
          a.position.addScaledVector(normal, -offset);
          b.position.addScaledVector(normal, offset);
          const speed = a.velocity.dot(normal) - b.velocity.dot(normal);
          if (speed > 0) {
            a.velocity.addScaledVector(normal, -speed * 0.90);
            b.velocity.addScaledVector(normal, speed * 0.90);
          }
        }
      }
      for (const slice of slices) {
        slice.mesh.position.set(slice.position.x, 0.046, slice.position.y);
        slice.mesh.rotation.y += dt * slice.velocity.length() * 2;
      }
      if (time < 3 && slices.some(({ velocity }) => velocity.lengthSq() > 0.0025)) return;
      busy = false;
      for (const slice of slices) slice.velocity.set(0, 0);
      if (slices.length === ATTEMPTS) {
        station.finish(`${points()} / 15`, "Five slices served");
        return;
      }
      preview = makeSlice();
      guide.visible = true;
      readout();
    },
  };
};
