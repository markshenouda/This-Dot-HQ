import * as THREE from "three";
import { SIGNAL, type Reading, type ServerRoomView } from "@shared/serverRoom";
import type { BuildingStatus } from "@shared/dotOS";

import type { OperatorDesk } from "@shared/serverLayout";

/** Repaint only when the values shown on this screen change. */
export class Display {
  private ctx: CanvasRenderingContext2D;
  private key = "";
  readonly material: THREE.MeshBasicMaterial;
  constructor(width: number, height: number) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    this.ctx = canvas.getContext("2d")!;
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    this.material = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  }
  change(key: string) {
    if (this.key === key) return false;
    this.key = key;
    this.fill(0, 0, this.ctx.canvas.width, this.ctx.canvas.height, "#0a1820");
    this.material.map!.needsUpdate = true;
    return true;
  }
  fill(x: number, y: number, w: number, h: number, color: string) {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(x, y, w, h);
  }
  text(text: string, x: number, y: number, size: number, color: string, max: number, right = false) {
    const ctx = this.ctx;
    ctx.font = "bold " + size + "px Menlo, monospace";
    ctx.textAlign = right ? "right" : "left";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y, max);
  }
  bar(x: number, y: number, w: number, h: number, fraction: number, color: string) {
    for (let i = 0; i < 20; i++) this.fill(x + i * w / 20, y, w / 20 - 3, h, i < fraction * 20 ? color : "#294451");
  }
}

export function fascia(screen: Display, r: Reading) {
  const { label, name } = r.device;
  const color = SIGNAL[r.state];
  if (!screen.change([r.status, r.value, r.state, Math.ceil(20 * r.fraction)].join("|"))) return;
  screen.fill(0, 0, 512, 160, "#161922");
  screen.text(label, 8, 92, 78, "#f8f8ff", 136);
  screen.text(name.toUpperCase(), 164, 54, 46, "#c4cbdd", 336);
  screen.text(r.status.toUpperCase(), 164, 109, 39, color, 156);
  screen.text(r.value, 500, 109, 38, "#e2f3f8", 168, true);
  screen.bar(8, 134, 500, 19, r.fraction, color);
}

export function instruments(screens: Map<OperatorDesk["address"], Display>, room: ServerRoomView,
  building: BuildingStatus) {
  const emergency = building.mode === "blackout";
  for (const [address, screen] of screens) {
    if (!screen.change([address, room.phase, room.machine.cpuPercent, emergency].join())) continue;
    const face = "#c6c6c6", navy = "#000080";
    screen.fill(0, 0, 448, 320, emergency ? "#005959" : "#008080");
    screen.fill(52, 52, 344, 206, "#111");
    screen.fill(48, 48, 344, 206, "#fff");
    screen.fill(51, 51, 341, 203, face);
    screen.fill(55, 55, 330, 42, navy);
    screen.text("DOT/OS 95", 65, 87, 32, "#fff", 220);
    screen.text(address, 370, 87, 30, "#fff", 88, true);
    screen.fill(62, 108, 316, 86, "#051307");
    screen.text("DOT-9  " + room.phase.toUpperCase(), 72, 145, 31, "#82ff96", 296);
    screen.bar(72, 162, 296, 20, room.machine.cpuPercent / 100, emergency ? "#ffc854" : "#58ff63");
    screen.text(emergency ? "BACKUP POWER" : "OPERATOR SIGN-IN", 68, 234, 29, "#141826", 302);
    screen.fill(0, 279, 448, 41, face);
    screen.fill(6, 285, 102, 30, "#f0f0f0");
    screen.text("Start", 13, 310, 26, "#111", 88);
  }
}
