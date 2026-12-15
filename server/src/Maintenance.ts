import { createMaintenance, MAINTENANCE_STEP_MS, rackById, type MaintenancePayload, type MaintenanceGame } from "../../shared/maintenance";
import { nearOperations } from "../../shared/serverLayout";
import { BASEMENT_FLOOR } from "../../shared/constants";
import { distance, stationById } from "../../shared/world";
import type { OfficeState, PlayerState } from "./state";

/** Legacy maintenance state. */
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
    const now = Date.now(), { patch, racks } = this.state.maintenance;
    switch (payload.action) {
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
        if (!spec || !rack || player.floor !== BASEMENT_FLOOR || distance(player.x, player.y, spec.approachX, spec.approachZ) > 1.3) return;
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
    if (id === "server-console") return nearOperations(player.x, player.y, 0.4);
    const station = stationById(id, player.floor);
    return Boolean(station && distance(player.x, player.y, station.x, station.z) <= station.radius + 0.4);
  }
  release(id: string, game?: MaintenanceGame) {
    if ((!game || game === "patch-panel") && this.state.maintenance.patch.ownerId === id) this.state.maintenance.patch = createMaintenance().patch;
  }
  tick(now: number) {
    const { patch } = this.state.maintenance;
    if (patch.ownerId) {
      if (now >= patch.expiresAt) this.release(patch.ownerId, "patch-panel");
      else if (patch.nextAt && now >= patch.nextAt) {
        if (patch.stage === 2) this.finishRepair(now);
        else { patch.stage++; patch.connected = []; patch.nextAt = 0; }
      }
    }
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
    const { patch } = this.state.maintenance;
    return [patch.expiresAt, patch.nextAt].filter((at) => at > 0);
  }
}
