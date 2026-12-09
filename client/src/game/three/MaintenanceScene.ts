import * as THREE from "three";
import type { FloorId } from "@shared/constants";
import type { OfficeView } from "@shared/protocol";
import { StationActivity } from "./activities/StationActivity";
import { buildQaDevices } from "./activities/qaDevices";

export class MaintenanceScene {
  private preview: StationActivity | null = null;
  private devices: ReturnType<typeof buildQaDevices> | null = null;
  private display: THREE.CanvasTexture | null = null;
  private signature = "";
  constructor(parent: THREE.Group, floor: FloorId, private lights: Map<string, THREE.MeshBasicMaterial>) {
    if (floor === 2) {
      this.preview = new StationActivity(parent, "find-bug", (station) => {
        this.devices = buildQaDevices(station);
        this.display = station.texture(512, 128, () => {});
        const face = station.mesh(new THREE.PlaneGeometry(1.15, 0.20), station.color("white", { map: this.display, emissive: "#333333" }), 0, 0.48, -0.25);
        face.castShadow = false;
        return {};
      }, () => {});
      this.preview.group.name = "qa-bench-devices";
    }
  }
  update(view: OfficeView, time: number, inspecting: boolean) {
    const drillRack = view.serverDrill?.phase === "active" ? view.serverDrill.rackId : "";
    for (const rack of view.maintenance.racks) {
      const lamp = this.lights.get(rack.id);
      if (!lamp) continue;
      const fault = rack.status !== "online" || rack.id === drillRack;
      lamp.color.set(fault ? "#ff806c" : "#9feab4");
      if (fault) lamp.color.multiplyScalar(0.85 + Math.sin(time * 0.004) * 0.15);
    }
    if (!this.preview || !this.devices || !this.display) return;
    this.preview.group.visible = !inspecting;
    const qa = view.maintenance.qa;
    const key = `${qa.runId}:${qa.ownerId}:${qa.batch}:${qa.choices}:${qa.lastResult?.runId}`;
    if (this.signature === key) return;
    this.signature = key;
    let title = "QA · READY TO INSPECT", detail = "Compare the devices with the reference";
    if (qa.ownerId) {
      const choice = qa.choices[qa.batch], correct = choice === qa.faults[qa.batch];
      this.devices.apply(qa.batch, qa.faults[qa.batch], Boolean(choice && correct), choice && !correct ? choice : 0);
      title = `INSPECTING · ${qa.batch + 1} / 5`;
      detail = view.players.find((player) => player.id === qa.ownerId)?.name ?? "Coworker";
    } else if (qa.lastResult) {
      const result = qa.lastResult;
      this.devices.summary(result.correct === result.total);
      title = result.correct === result.total ? "QA · BATCH VERIFIED" : "QA · NEEDS REVIEW";
      detail = `${result.correct} / ${result.total} checked · ${result.author}`;
    } else this.devices.summary(true);
    const ctx = (this.display.image as HTMLCanvasElement).getContext("2d")!;
    ctx.fillStyle = "#192c25"; ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = "#d9ecc1"; ctx.textAlign = "center"; ctx.font = "bold 34px sans-serif"; ctx.fillText(title, 256, 48, 490);
    ctx.fillStyle = "#d0d7c4"; ctx.font = "25px sans-serif"; ctx.fillText(detail, 256, 97, 490);
    this.display.needsUpdate = true;
  }
  dispose() { this.preview?.dispose(); this.preview = null; }
}