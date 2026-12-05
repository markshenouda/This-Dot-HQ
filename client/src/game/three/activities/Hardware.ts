import * as THREE from "three";
import { type BuildActivity } from "./StationActivity";
import { PATCH_ORDERS, QA_DEFECTS, rackById } from "@shared/maintenance";
import { net } from "../../net";
import { useGame } from "../../../store";
import { buildQaDevices } from "./qaDevices";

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
  let source = -1, signature = "", runId = "", previousStage = -1;
  let completed = false;
  const held = new Set<string>();
  net.maintenance({ action: "start-repair" });
  function plugIn(side: number, index: number) {
    const patch = net.latest?.maintenance.patch;
    if (!patch || patch.ownerId !== net.selfId || patch.nextAt || patch.connected.includes(index) || completed) return;
    if (side === 0) { source = index; signature = ""; }
    else if (source >= 0) net.maintenance({ action: "connect-port", runId: patch.runId, stage: patch.stage, source, destination: index });
  }
  ports.forEach((side, i) => side.forEach(({ port }, index) => station.choose(port, () => plugIn(i, index))));
  function sync() {
    if (completed) return;
    const view = net.latest, patch = view?.maintenance.patch;
    const self = view?.players.find((player) => player.id === net.selfId);
    if (!patch || !self) return;
    if (patch.ownerId === net.selfId) runId = patch.runId;
    const result = self.maintenance.repairResult;
    if (runId && result?.runId === runId) {
      completed = true;
      station.finish("12 / 12", `Rack ${rackById(result.rackId)?.label} is back online · ${result.mistakes} wrong connections`);
      station.publish({ action: "Back to server room" }); return;
    }
    if (patch.ownerId !== net.selfId) {
      const owner = view.players.find((player) => player.id === patch.ownerId)?.name;
      station.publish({ score: "0 wired", progress: "Patch panel", busy: true, hint: owner ? `${owner} is repairing a rack.` : "Inspect a faulty rack, then return to the patch panel.", feedback: runId ? "Repair interrupted. Your rack still needs attention." : undefined });
      return;
    }
    const key = `${patch.runId}:${patch.stage}:${patch.connected}:${patch.mistakes}:${patch.nextAt}:${source}`;
    if (signature === key) return;
    signature = key;
    if (patch.stage !== previousStage) { source = -1; previousStage = patch.stage; }
    if (source >= 0 && patch.connected.includes(source)) source = -1;
    for (const part of cableParts) { part.removeFromParent(); part.geometry.dispose(); }
    cableParts.length = 0;
    ports[1].forEach(({ port }, index) => { port.position.y = 0.379 - PATCH_ORDERS[patch.stage][index] * 0.092; });
    ports.forEach((side, sideIndex) => side.forEach(({ plug }, index) => { plug.visible = patch.connected.includes(index) || sideIndex === 0 && source === index; }));
    for (const index of patch.connected) {
      const a = ports[0][index].port.position, b = ports[1][index].port.position;
      const sag = 0.084 + index * 0.027;
      const curve = new THREE.CubicBezierCurve3(new THREE.Vector3(a.x, a.y, a.z + 0.073),
        new THREE.Vector3(a.x * 0.6, Math.max(0.053, a.y - sag), 0.21 + index * 0.035),
        new THREE.Vector3(b.x * 0.6, Math.max(0.053, b.y - sag), 0.21 + index * 0.035), new THREE.Vector3(b.x, b.y, b.z + 0.073));
      cableParts.push(station.mesh(new THREE.TubeGeometry(curve, 26, 0.009, 7, false), wire[index], 0, 0, 0, cableBay));
    }
    station.publish({ progress: `Rack ${rackById(patch.rackId)?.label} · Panel ${patch.stage + 1} / 3`,
      score: `${patch.stage * 4 + patch.connected.length} wired`, busy: Boolean(patch.nextAt), action: "Connect",
      feedback: patch.nextAt ? "Panel linked" : `${patch.mistakes} wrong connections`,
      hint: source < 0 ? "Choose a source (1–4), then its matching destination (A–D)." : `Connect source ${LETTERS[source]} to destination ${LETTERS[source]}.`,
      repair: { rack: rackById(patch.rackId)?.label ?? "", stage: patch.stage, connected: [...patch.connected], source, mistakes: patch.mistakes } });
  }
  station.publish({ score: "0 wired", progress: "Patch panel", busy: true, hint: "Preparing the repair…" });
  return { update: sync, replay: () => useGame.getState().setWorldPanel(null), key(key, down) {
    if (!/^[1-4a-d]$/.test(key)) return false;
    if (!down) { held.delete(key); return true; }
    if (held.has(key)) return true;
    held.add(key);
    if (/^[1-4]$/.test(key)) { plugIn(0, Number(key) - 1); return true; }
    if (/^[a-d]$/.test(key)) { plugIn(1, key.charCodeAt(0) - 97); return true; }
    return false;
  } };
};

export const findBug: BuildActivity = (station) => {
  const devices = buildQaDevices(station);
  let signature = "", runId = "", completed = false;
  const held = new Set<string>();
  net.maintenance({ action: "start-qa" });
  const flag = (unit: number) => {
    const qa = net.latest?.maintenance.qa;
    if (qa?.ownerId === net.selfId && !qa.nextAt && !completed) net.maintenance({ action: "flag-unit", runId: qa.runId, batch: qa.batch, unit });
  };
  devices.probes.forEach((probe, index) => { if (index) station.choose(probe, () => flag(index)); });
  function sync() {
    if (completed) return;
    const view = net.latest, qa = view?.maintenance.qa;
    const self = view?.players.find((player) => player.id === net.selfId);
    if (!qa || !self) return;
    if (qa.ownerId === net.selfId) runId = qa.runId;
    const result = self.maintenance.qaResult;
    if (runId && result?.runId === runId) {
      completed = true; devices.summary(result.correct === result.total);
      station.finish(`${result.correct} / ${result.total}`, result.timedOut ? "Inspection timed out · unfinished units need review" : result.correct === result.total ? "Batch verified · all faulty units cleared" : "Inspection recorded · missed units need review");
      station.publish({ action: "Inspect another batch" }); return;
    }
    if (qa.ownerId !== net.selfId) {
      const owner = view.players.find((player) => player.id === qa.ownerId)?.name;
      station.publish({ score: "0 / 5", progress: "QA inspection", busy: true, hint: owner ? `${owner} is using the QA bench.` : "Preparing the QA bench…", feedback: runId ? "Inspection interrupted. Exit and start again." : undefined });
      return;
    }
    const remaining = Math.max(0, Math.ceil((qa.deadline - net.serverNow()) / 1000));
    const key = `${qa.runId}:${qa.batch}:${qa.choices}:${qa.nextAt}:${remaining}`;
    if (key === signature) return;
    signature = key;
    const choice = qa.choices[qa.batch], correct = choice === qa.faults[qa.batch];
    devices.apply(qa.batch, qa.faults[qa.batch], Boolean(choice && correct), choice && !correct ? choice : 0);
    const points = qa.choices.filter((choice, index) => choice === qa.faults[index]).length;
    station.publish({ score: `${points} / 5`, progress: `Batch ${qa.batch + 1} / 5 · ${remaining}s`, busy: Boolean(qa.nextAt), action: "Flag unit",
      feedback: choice ? correct ? "Fault isolated · unit cleared" : `Needs review · ${QA_DEFECTS[qa.batch]}` : "Compare each unit to the reference.",
      hint: "Tap the faulty device, or choose unit 1–3.", inspection: { correct: points, total: 5, remaining, choices: [...qa.choices] } });
  }
  station.publish({ score: "0 / 5", progress: "QA inspection", busy: true, hint: "Preparing the QA bench…" });
  return { update: sync, key(key, down) {
    if (!/^[1-3]$/.test(key)) return false;
    if (!down) { held.delete(key); return true; }
    if (!held.has(key)) { held.add(key); flag(Number(key)); }
    return true;
  } };
};
