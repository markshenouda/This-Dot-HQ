import { createMaintenance, MAINTENANCE_STEP_MS, QA_LIMIT_MS, rackById, type MaintenancePayload, type MaintenanceGame } from "../../shared/maintenance";
import { BASEMENT_FLOOR } from "../../shared/constants";
import { ensureIncident, runIncidentCommand, startIncident } from "../../shared/incident";
import { distance, stationById } from "../../shared/world";
import type { OfficeState, PlayerState } from "./state";

/** Shared QA bench and the B1 on-call incident simulator. */
export class Maintenance {
  constructor(private state: OfficeState, private tell: (id: string, text: string) => void) {}
  handle(id: string, payload: MaintenancePayload) {
    const player = this.state.players.get(id);
    if (!player?.connected || !payload) return;
    if (payload.action === "cancel") { this.release(id, payload.game); return; }
    if (payload.action === "cancel-job") {
      this.release(id, "patch-panel"); player.maintenance.targetRackId = ""; player.maintenance.inspectedRackId = ""; return;
    }
    if (player.seatId || player.drinking || player.eatingUntil || player.usingComputer) return;
    if (payload.action === "incident-command" || payload.action === "new-incident") {
      if (!this.near(player, "server-console", BASEMENT_FLOOR)) return;
      const incident = this.state.maintenance.incident;
      if (payload.action === "new-incident") {
        if (incident.current?.phase === "active") {
          this.tell(id, "Resolve the active incident first, or keep investigating.");
          return;
        }
        startIncident(incident, Date.now());
      } else {
        runIncidentCommand(incident, payload.command, player.name, Date.now());
      }
      this.syncRacks();
      return;
    }
    const now = Date.now(), { qa, patch, racks } = this.state.maintenance;
    switch (payload.action) {
      case "start-qa":
        if (!this.near(player, "find-bug", 2)) return;
        if (qa.ownerId) {
          if (qa.ownerId !== id) this.tell(id, "A coworker is using the QA bench.");
          return;
        }
        player.maintenance.qaResult = null;
        Object.assign(qa, { ownerId: id, runId: crypto.randomUUID(), startedAt: now, deadline: now + QA_LIMIT_MS, batch: 0,
          faults: Array.from({ length: 5 }, () => 1 + Math.floor(Math.random() * 3)), choices: [], nextAt: 0 });
        break;
      case "flag-unit":
        if (qa.ownerId !== id || qa.runId !== payload.runId || qa.batch !== payload.batch || qa.nextAt || now >= qa.deadline || !this.near(player, "find-bug", 2)) return;
        if (!Number.isInteger(payload.unit) || payload.unit < 1 || payload.unit > 3) return;
        qa.choices.push(payload.unit); qa.nextAt = now + MAINTENANCE_STEP_MS;
        break;
      case "select-rack": {
        if (!this.near(player, "server-console", BASEMENT_FLOOR)) return;
        const rack = racks.find((rack) => rack.id === payload.rackId && rack.status === "fault");
        if (!rack) return;
        if (patch.ownerId === id) { this.tell(id, "Finish or leave your current repair first."); return; }
        if (player.maintenance.targetRackId !== rack.id) player.maintenance.inspectedRackId = "";
        player.maintenance.targetRackId = rack.id;
        break;
      }
      case "inspect-rack": {
        const spec = rackById(payload.rackId), rack = racks.find((rack) => rack.id === payload.rackId);
        if (!spec || !rack || player.floor !== BASEMENT_FLOOR || distance(player.x, player.y, spec.x, spec.approachZ) > 1.3) return;
        if (patch.ownerId === id) { this.tell(id, "Finish or leave your current repair first."); return; }
        player.maintenance.inspectedRackId = rack.id;
        if (rack.status === "fault") player.maintenance.targetRackId = rack.id;
        break;
      }
      case "start-repair": {
        if (!this.near(player, "patch-panel", BASEMENT_FLOOR)) return;
        const task = player.maintenance;
        const rack = racks.find((rack) => rack.id === task.targetRackId && rack.status === "fault");
        if (!rack || task.inspectedRackId !== rack.id) { this.tell(id, "Inspect a faulty rack before using the patch panel."); return; }
        if (patch.ownerId) { if (patch.ownerId !== id) this.tell(id, "A coworker is using the patch panel."); return; }
        player.maintenance.repairResult = null;
        Object.assign(patch, { ownerId: id, runId: crypto.randomUUID(), rackId: rack.id, startedAt: now, expiresAt: now + 90_000,
          stage: 0, connected: [], mistakes: 0, nextAt: 0 });
        break;
      }
      case "connect-port":
        if (patch.ownerId !== id || patch.runId !== payload.runId || patch.stage !== payload.stage || patch.nextAt || !this.near(player, "patch-panel", BASEMENT_FLOOR)) return;
        if (![payload.source, payload.destination].every((port) => Number.isInteger(port) && port >= 0 && port < 4) || patch.connected.includes(payload.source)) return;
        patch.expiresAt = Math.min(patch.startedAt + 300_000, now + 90_000);
        if (payload.source !== payload.destination) { patch.mistakes++; break; }
        patch.connected.push(payload.source);
        if (patch.connected.length === 4) patch.nextAt = now + MAINTENANCE_STEP_MS;
        break;
      case "new-repair-round":
        if (!this.near(player, "server-console", BASEMENT_FLOOR) || patch.ownerId || racks.some((rack) => rack.status === "fault")) return;
        this.state.maintenance.racks = createMaintenance().racks;
        break;
    }
  }
  private near(player: PlayerState, id: string, floor: number) {
    if (player.floor !== floor) return false;
    const station = stationById(id, player.floor);
    return Boolean(station && distance(player.x, player.y, station.x, station.z) <= station.radius + 0.4);
  }
  release(id: string, game?: MaintenanceGame) {
    if ((!game || game === "find-bug") && this.state.maintenance.qa.ownerId === id) {
      const lastResult = this.state.maintenance.qa.lastResult;
      this.state.maintenance.qa = { ...createMaintenance().qa, lastResult };
    }
    if ((!game || game === "patch-panel") && this.state.maintenance.patch.ownerId === id) this.state.maintenance.patch = createMaintenance().patch;
  }
  private syncRacks() {
    const incident = this.state.maintenance.incident.current;
    const activeRack = incident?.phase === "active" ? incident.rackId : "";
    for (const rack of this.state.maintenance.racks) {
      rack.status = rack.id === activeRack ? "fault" : "online";
      rack.fault = rack.status === "fault" ? incident?.title ?? "Service incident" : "";
      if (rack.status === "fault") {
        rack.repairedBy = "";
        rack.repairedAt = 0;
      } else if (incident?.phase === "resolved" && incident.rackId === rack.id && incident.resolvedAt !== rack.repairedAt) {
        rack.repairedBy = incident.resolvedBy;
        rack.repairedAt = incident.resolvedAt;
      }
    }
  }
  tick(now: number) {
    const { qa, patch } = this.state.maintenance;
    ensureIncident(this.state.maintenance.incident, now);
    this.syncRacks();
    if (qa.ownerId) {
      if (now >= qa.deadline || qa.nextAt && now >= qa.nextAt && qa.batch === 4) this.finishQa(now, now >= qa.deadline && qa.choices.length < 5);
      else if (qa.nextAt && now >= qa.nextAt) { qa.batch++; qa.nextAt = 0; }
    }
    if (patch.ownerId) {
      if (now >= patch.expiresAt) this.release(patch.ownerId, "patch-panel");
      else if (patch.nextAt && now >= patch.nextAt) {
        if (patch.stage === 2) this.finishRepair(now);
        else { patch.stage++; patch.connected = []; patch.nextAt = 0; }
      }
    }
  }
  private finishQa(now: number, timedOut: boolean) {
    const qa = this.state.maintenance.qa, player = this.state.players.get(qa.ownerId);
    const result = { runId: qa.runId, correct: qa.choices.filter((choice, index) => choice === qa.faults[index]).length,
      total: 5, author: player?.name ?? "Coworker", completedAt: now, timedOut };
    if (player) player.maintenance.qaResult = result;
    qa.lastResult = result; qa.ownerId = ""; qa.deadline = 0; qa.nextAt = 0;
  }
  private finishRepair(now: number) {
    const patch = this.state.maintenance.patch, player = this.state.players.get(patch.ownerId);
    const rack = this.state.maintenance.racks.find((rack) => rack.id === patch.rackId);
    if (rack && player) {
      rack.status = "online"; rack.repairedBy = player.name; rack.repairedAt = now;
      player.maintenance.repairResult = { runId: patch.runId, rackId: rack.id, mistakes: patch.mistakes, author: player.name, completedAt: now };
      for (const coworker of this.state.players.values()) {
        if (coworker.maintenance.targetRackId === rack.id) { coworker.maintenance.targetRackId = ""; coworker.maintenance.inspectedRackId = ""; }
      }
    }
    this.state.maintenance.patch = createMaintenance().patch;
  }
  get deadlines(): number[] {
    const { qa, patch, incident } = this.state.maintenance;
    return [qa.deadline, qa.nextAt, patch.expiresAt, patch.nextAt, incident.nextIncidentAt].filter((at) => at > 0);
  }
}
