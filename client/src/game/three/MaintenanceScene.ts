import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { BASEMENT_FLOOR, type FloorId } from "@shared/constants";
import { rackById, type MaintenanceState } from "@shared/maintenance";
import type { OfficeView, PlayerView } from "@shared/protocol";
import { SOLO_GAMES } from "@shared/soloGames";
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
    for (const rack of view.maintenance.racks) {
      const lamp = this.lights.get(rack.id);
      if (!lamp) continue;
      lamp.color.set(rack.status === "online" ? "#9feab4" : "#ff806c");
      if (rack.status === "fault") lamp.color.multiplyScalar(0.85 + Math.sin(time * 0.004) * 0.15);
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

export class RepairMarker {
  private group = new THREE.Group();
  private ring: THREE.Mesh;
  private label = document.createElement("div");
  constructor(scene: THREE.Scene) {
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.39, 40), new THREE.MeshBasicMaterial({ color: "#edce8b", transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; this.group.add(this.ring);
    this.label.className = "repair-marker";
    const caption = new CSS2DObject(this.label); caption.position.y = 0.65; this.group.add(caption);
    scene.add(this.group); this.group.visible = false;
  }
  update(view: OfficeView | null, player: PlayerView | undefined, visible: boolean, time: number) {
    const task = player?.maintenance;
    const rack = task && rackById(task.targetRackId);
    const faulty = view?.maintenance?.racks.find((entry) => entry.id === rack?.id)?.status === "fault";
    this.group.visible = Boolean(visible && player?.floor === BASEMENT_FLOOR && rack && faulty);
    if (!this.group.visible || !rack || !task) return;
    const atPanel = task.inspectedRackId === rack.id, panel = SOLO_GAMES["patch-panel"];
    this.group.position.set(atPanel ? panel.x : rack.x, 0.03, atPanel ? panel.z : rack.approachZ);
    this.ring.scale.setScalar(1 + Math.sin(time * 0.004) * 0.08);
    this.label.textContent = atPanel ? `PATCH PANEL · REPAIR ${rack.label}` : `INSPECT RACK ${rack.label}`;
  }
  dispose() {
    this.group.removeFromParent(); this.label.remove(); this.ring.geometry.dispose(); (this.ring.material as THREE.Material).dispose();
  }
}
