import * as THREE from "three";
import { shuffle, type BuildActivity } from "./StationActivity";

const WIRES = ["#e69964", "#87d6ae", "#94bbfb", "#dc8fc8"];
const LETTERS = ["A", "B", "C", "D"];

export const patchPanel: BuildActivity = (station) => {
  const casing = station.color("#253033", { metalness: 0.32 });
  const face = station.color("#526261", { metalness: 0.35 });
  const hollow = station.color("#141719");
  const wire = WIRES.map((color) => station.color(color, { emissive: color, emissiveIntensity: 0.16 }));
  station.box(1.22, 0.48, 0.163, casing, 0, 0.273, -0.116);
  station.box(1.17, 0.425, 0.021, face, 0, 0.27, -0.025);
  station.box(0.08, 0.44, 0.044, hollow, 0, 0.27, -0.004);
  station.label(["SOURCES"], 0.36, 0.057, -0.33, 0.466, -0.008);
  station.label(["DESTINATIONS"], 0.38, 0.057, 0.34, 0.466, -0.008);
  const cableBay = new THREE.Group();
  station.group.add(cableBay);
  const cableParts: THREE.Mesh[] = [];
  const ports = Array.from({ length: 2 }, (_, side) => LETTERS.map((letter, i) => {
    const port = new THREE.Group();
    port.position.set(side === 0 ? -0.373 : 0.373, 0.379 - i * 0.092, -0.003);
    station.group.add(port);
    station.box(0.128, 0.081, 0.034, casing, 0, 0, 0.007, port);
    station.box(0.050, 0.042, 0.011, hollow, 0, 0, 0.027, port);
    station.box(0.013, 0.032, 0.003, wire[i], side === 0 ? -0.057 : 0.057, 0, 0.027, port);
    station.label([letter], 0.055, 0.057, side === 0 ? -0.107 : 0.107, 0, 0.022, { parent: port });
    const plug = station.box(0.043, 0.038, 0.057, wire[i], 0, 0, 0.047, port);
    plug.visible = false;
    return { port, plug };
  }));
  const permutations = [[2, 0, 3, 1], [3, 1, 0, 2], [1, 3, 2, 0]];
  let stage = 0, source = -1, count = 0, mistakes = 0, transition = 0;
  let feedback = "", finished = false;
  const connected = new Set<number>();

  function readout() {
    station.publish({ progress: `Panel ${Math.min(stage + 1, 3)} / 3`, score: `${count} wired`, feedback,
      hint: source === -1 ? "Tap a source port, then its matching destination." : `Find destination ${LETTERS[source]}.`,
      action: "Connect" });
  }

  function plugIn(side: number, index: number) {
    if (finished || transition > 0 || connected.has(index)) return;
    if (side === 0) {
      if (source >= 0) ports[0][source].plug.visible = false;
      source = index;
      ports[0][source].plug.visible = true;
      feedback = "";
    } else if (source === index) {
      const a = ports[0][index].port.position;
      const b = ports[1][index].port.position;
      const sag = 0.084 + index * 0.027;
      const curve = new THREE.CubicBezierCurve3(
        new THREE.Vector3(a.x, a.y, a.z + 0.073),
        new THREE.Vector3(a.x * 0.6, Math.max(0.053, a.y - sag), 0.21 + index * 0.035),
        new THREE.Vector3(b.x * 0.6, Math.max(0.053, b.y - sag), 0.21 + index * 0.035),
        new THREE.Vector3(b.x, b.y, b.z + 0.073),
      );
      cableParts.push(station.mesh(new THREE.TubeGeometry(curve, 26, 0.009, 7, false),
        wire[index], 0, 0, 0, cableBay));
      ports[1][index].plug.visible = true;
      connected.add(index);
      source = -1;
      count++;
      feedback = "Link up";
      if (connected.size === LETTERS.length) transition = 1.0;
    } else if (source >= 0) {
      mistakes++;
      feedback = "Wrong socket";
    }
    readout();
  }

  ports.forEach((side, i) => side.forEach(({ port }, index) => station.choose(port, () => plugIn(i, index))));
  function setStage() {
    ports[1].forEach(({ port }, index) => { port.position.y = 0.379 - permutations[stage][index] * 0.092; });
  }
  setStage();
  readout();
  return {
    update(dt) {
      if (transition === 0 || finished) return;
      transition = Math.max(0, transition - dt);
      if (transition > 0) return;
      stage++;
      if (stage === permutations.length) {
        finished = true;
        station.finish(`${count} / 12`, `${mistakes} wrong connections`);
        return;
      }
      for (const part of cableParts) { part.removeFromParent(); part.geometry.dispose(); }
      cableParts.length = 0;
      connected.clear();
      ports.flat().forEach(({ plug }) => { plug.visible = false; });
      setStage();
      readout();
    },
  };
};

const DEFECTS = ["Status light", "USB module", "Antenna", "Battery clip", "Status light"];
export const findBug: BuildActivity = (station) => {
  const bench = station.color("#2c4246");
  const shell = station.color("#53626b", { metalness: 0.43 });
  const top = station.color("#a5ada6", { metalness: 0.34 });
  const plastic = station.color("#211f28");
  const green = station.color("#a0e09e", { emissive: "#4bba74", emissiveIntensity: 1.05 });
  const red = station.color("#fc8278", { emissive: "#cb4b3d", emissiveIntensity: 1.15 });
  const clear = station.color("#d8ba83");
  station.box(1.27, 0.023, 0.55, bench, 0, 0.012, 0);
  station.box(0.31, 0.051, 0.32, top, -0.43, 0.047, 0);
  station.label(["REFERENCE"], 0.24, 0.056, -0.43, 0.072, 0.177);
  station.label(["UNITS UNDER TEST"], 0.74, 0.06, 0.18, 0.297, -0.242);
  const lamps: THREE.Mesh[] = [];
  const sockets: THREE.Mesh[] = [];
  const antennae: THREE.Group[] = [];
  const clips: THREE.Mesh[] = [];
  const probes = [-0.43, -0.10, 0.19, 0.48].map((x, i) => {
    const base = new THREE.Group();
    base.position.set(x, i === 0 ? 0.066 : 0.026, -0.018);
    station.group.add(base);
    station.box(0.231, 0.144, 0.217, shell, 0, 0.075, 0, base);
    station.box(0.215, 0.015, 0.200, top, 0, 0.149, 0, base);
    station.box(0.202, 0.104, 0.017, plastic, 0, 0.087, 0.107, base);
    lamps.push(station.mesh(new THREE.SphereGeometry(0.019, 14, 8), green, -0.065, 0.103, 0.119, base));
    sockets.push(station.box(0.072, 0.029, 0.012, clear, 0.018, 0.073, 0.121, base));
    clips.push(station.box(0.052, 0.019, 0.109, clear, 0.069, 0.167, 0.023, base));
    const stem = new THREE.Group();
    stem.position.set(-0.07, 0.158, -0.067);
    base.add(stem);
    station.cylinder(0.012, 0.018, 0.049, plastic, 0, 0.025, 0, stem, 12);
    station.cylinder(0.006, 0.008, 0.124, plastic, 0, 0.098, 0, stem, 12);
    station.mesh(new THREE.SphereGeometry(0.008, 10, 7), green, 0, 0.16, 0, stem);
    antennae.push(stem);
    const index = i === 0 ? "REF" : String(i);
    station.label([index], 0.060, 0.047, 0.064, 0.117, 0.121, { parent: base });
    return base;
  });

  const faults = [...shuffle([1, 2, 3]), 1 + Math.floor(Math.random() * 3), 1 + Math.floor(Math.random() * 3)];
  let batch = 0, points = 0, settled = 0, seconds = 0;
  let finished = false, message = "";
  function readout() {
    station.publish({ progress: `Batch ${Math.min(batch + 1, 5)} / 5`, score: String(points), feedback: message,
      hint: "Compare the physical units with the reference. Tap the faulty unit.", action: "Flag unit" });
  }
  function setBatch() {
    for (let index = 0; index < probes.length; index++) {
      const fault = faults[batch] === index;
      lamps[index].material = fault && (batch === 0 || batch === 4) ? red : green;
      sockets[index].rotation.z = fault && batch === 1 ? Math.PI / 2 : 0;
      antennae[index].rotation.z = fault && batch === 2 ? -0.93 : 0;
      clips[index].visible = !(fault && batch === 3);
    }
  }
  function mark(index: number) {
    if (finished || settled > 0 || index === 0) return;
    const correct = index === faults[batch];
    if (correct) points++;
    message = correct ? "Fault isolated" : `Missed · ${DEFECTS[batch]}`;
    settled = 0.92;
    readout();
  }
  probes.forEach((probe, index) => station.choose(probe, () => mark(index)));
  setBatch();
  readout();
  return {
    update(dt) {
      if (finished) return;
      seconds += dt;
      if (seconds > 50) {
        finished = true;
        station.finish(`${points} / 5`, "Time up");
      } else if (settled > 0) {
        settled = Math.max(0, settled - dt);
        if (settled > 0) return;
        batch++;
        if (batch === faults.length) {
          finished = true;
          station.finish(`${points} / 5`, "Inspection complete");
        } else {
          setBatch();
          readout();
        }
      }
    },
  };
};
