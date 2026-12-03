import * as THREE from "three";
import { clamp, horizontalPoint, type BuildActivity } from "./StationActivity";

type Curve = THREE.Vector2[];
const curve = (count: number, point: (n: number) => readonly [number, number]): Curve =>
  Array.from({ length: count }, (_, index) => new THREE.Vector2(...point(index / (count - 1))));
const LATTE_ART = [
  { name: "Heart", curves: [curve(79, (u) => {
    const t = u * Math.PI * 2;
    return [0.0074 * 16 * Math.sin(t) ** 3, -0.0074 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))];
  })] },
  { name: "Leaf", curves: [
    curve(65, (u) => {
      const t = u * 2 * Math.PI;
      const x = 0.127 * Math.cos(t);
      const z = 0.065 * Math.sin(t) * (0.6 + 0.4 * Math.sin(t) ** 2);
      return [(x + z) * 0.71, (z - x) * 0.71];
    }),
    curve(22, (u) => [-0.092 + u * 0.184, 0.092 - u * 0.184]),
  ] },
  { name: "This Dot", curves: [
    curve(32, (u) => [0.115 * Math.cos(-1 + u * 2), 0.115 * Math.sin(-1 + u * 2)]),
    curve(32, (u) => [0.115 * Math.cos(Math.PI - 1 + u * 2), 0.115 * Math.sin(Math.PI - 1 + u * 2)]),
    curve(38, (u) => [0.044 * Math.cos(u * 2 * Math.PI), 0.044 * Math.sin(u * 2 * Math.PI)]),
  ] },
];
const HEIGHT = 0.124;
const CENTER_Z = 0.065;

export const coffeePour: BuildActivity = (station) => {
  const ceramic = station.color("#f0d9ae");
  const espresso = station.color("#a95d39", { roughness: 0.59 });
  const milk = station.color("#fff0cb", { emissive: "#57472a" });
  const marker = station.color("#f2b774", { emissive: "#4d3324" });
  const metal = station.color("#a1a7a0", { metalness: 0.63, roughness: 0.36 });
  station.cylinder(0.235, 0.236, 0.023, ceramic, 0, 0.018, CENTER_Z);
  station.mesh(new THREE.CylinderGeometry(0.181, 0.139, 0.107, 36, 1, true),
    ceramic, 0, 0.080, CENTER_Z).material.side = THREE.DoubleSide;
  station.torus(0.178, 0.009, ceramic, 0, 0.135, CENTER_Z).rotation.x = Math.PI / 2;
  station.torus(0.055, 0.012, ceramic, 0.193, 0.083, CENTER_Z).rotation.x = Math.PI / 2;
  station.cylinder(0.174, 0.166, 0.008, espresso, 0, HEIGHT - 0.005, CENTER_Z);
  const pitcher = new THREE.Group();
  station.group.add(pitcher);
  station.cylinder(0.062, 0.044, 0.116, metal, 0, 0.068, 0, pitcher);
  station.torus(0.061, 0.004, ceramic, 0, 0.128, 0, pitcher).rotation.x = Math.PI / 2;
  station.torus(0.042, 0.008, metal, 0.062, 0.071, 0, pitcher);
  const spout = station.mesh(new THREE.ConeGeometry(0.021, 0.065, 12), metal, -0.072, 0.109, 0, pitcher);
  spout.rotation.z = Math.PI / 2;
  pitcher.position.set(0.35, 0, -0.025);
  const stream = station.cylinder(0.008, 0.004, 1, milk, 0, 0, 0, undefined, 10);
  stream.visible = false;

  const guide = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0055, 8, 6), marker, 130);
  const drawing = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0085, 8, 6), milk, 350);
  guide.frustumCulled = false;
  drawing.frustumCulled = false;
  station.group.add(guide, drawing);
  drawing.count = 0;
  const transform = new THREE.Matrix4();
  let stage = 0, points = 0, used = 0, misses = 0;
  let active = false;
  let last: THREE.Vector2 | null = null;
  let dots = LATTE_ART[0].curves.flat();
  const matched = new Set<number>();

  function drawGuide() {
    dots = LATTE_ART[stage].curves.flat();
    guide.count = dots.length;
    dots.forEach((point, index) => guide.setMatrixAt(index, transform.makeTranslation(point.x, HEIGHT + 0.004, point.y + CENTER_Z)));
    guide.instanceMatrix.needsUpdate = true;
  }
  function accuracy() { return clamp(Math.round(matched.size / dots.length * 100 - misses * 0.19), 0, 100); }
  function readout() {
    station.publish({ progress: `${LATTE_ART[stage].name} · ${stage + 1} / ${LATTE_ART.length}`, score: `${accuracy()}%`,
      hint: "Hold and trace the dots to pour milk into the cup.", action: "Serve latte", busy: used === 0 });
  }
  function sample(point: THREE.Vector2) {
    if (used >= 330) return;
    used++;
    if (point.length() < 0.169) {
      drawing.setMatrixAt(drawing.count++, transform.makeTranslation(point.x, HEIGHT + 0.007, point.y + CENTER_Z));
      drawing.instanceMatrix.needsUpdate = true;
    }
    let correct = false;
    dots.forEach((dot, i) => {
      if (dot.distanceToSquared(point) < 0.018 ** 2) { matched.add(i); correct = true; }
    });
    if (!correct) misses++;
  }
  drawGuide();
  readout();
  return {
    primary() {
      if (!used) return;
      points += accuracy();
      stage++;
      active = false;
      last = null;
      stream.visible = false;
      if (stage === LATTE_ART.length) { station.finish(`${points} / 300`, "Three lattes served"); return; }
      used = 0;
      misses = 0;
      drawing.count = 0;
      matched.clear();
      drawGuide();
      readout();
    },
    pointer(phase, ray) {
      if (phase === "up" || phase === "cancel") {
        active = false;
        last = null;
        stream.visible = false;
        return;
      }
      if (phase === "down") active = true;
      if (!active || used >= 330) return;
      const hit = horizontalPoint(ray, HEIGHT);
      if (!hit) return;
      const point = new THREE.Vector2(clamp(hit.x, -0.27, 0.27), clamp(hit.z - CENTER_Z, -0.24, 0.20));
      pitcher.position.set(point.x + 0.081, 0.24, point.y + CENTER_Z);
      pitcher.rotation.z = 0.35;
      stream.position.set(point.x, 0.221, point.y + CENTER_Z);
      stream.scale.y = 0.189;
      stream.visible = true;
      if (!last) sample(point);
      else {
        const distance = last.distanceTo(point);
        if (distance < 0.005) return;
        const steps = Math.ceil(distance / 0.011);
        for (let i = 1; i <= steps; i++) sample(last.clone().lerp(point, i / steps));
      }
      last = point;
      readout();
    },
  };
};
