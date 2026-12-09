import { type BuildActivity } from "./StationActivity";
import { QA_DEFECTS } from "@shared/maintenance";
import { net } from "../../net";
import { buildQaDevices } from "./qaDevices";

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