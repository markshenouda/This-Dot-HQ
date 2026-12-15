import * as THREE from "three";
import type { OfficeView } from "@shared/protocol";
import { EQUIPMENT, readEquipment, SIGNAL, type Device } from "@shared/serverRoom";
import { JOURNAL_RACK } from "@shared/blackout";
import type { OfficeMaterials } from "./officeAssets";
import { fasciaSize } from "../computerView";
import { Display, fascia, instruments } from "./ServerRoomDisplays";
import { badge, block, contactShadows, face, finish, glow, installHall, mount } from "./serverHall";

function meshDoor() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#474750";
  ctx.fillRect(0, 0, 32, 32);
  ctx.fillStyle = "#10101a";
  for (const [x, y] of [[8, 8], [24, 24]]) {
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, 2 * Math.PI);
    ctx.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(20, 19);
  return new THREE.MeshStandardMaterial({ map });
}

/** The origin of each assembly is the center of its front edge, at floor
 * level. Batch the fixed hardware, keeping articulated parts in live. */
export class ServerRoomScene {
  private readonly hall: ReturnType<typeof installHall>;
  get screens() { return this.hall.screens; }
  private panels = new Map<string, { screen: Display; lamp: THREE.MeshBasicMaterial }>();
  private fans: THREE.Group[] = [];
  private picker = new THREE.Group();
  private travel = 0;
  private channels: { label: string; pulse: THREE.Mesh; rate: number }[] = [];
  private door = new THREE.Group();
  private drive = new THREE.Group();
  private bay = new Display(256, 68);
  private healthyDrives = glow(SIGNAL.normal);
  private resetLight = glow("#421912");
  private lever = new THREE.Group();
  private spare = new THREE.Group();
  private lastRoom?: OfficeView["serverRoom"];
  private lastOperator?: OfficeView["operator"];
  private lastBuilding?: OfficeView["building"];
  private silver = finish("#a6a5af");
  private slate = finish("#545360");
  private graphite = finish("#333442");
  private black = finish("#171924");
  private indigo = finish("#29366b");
  private cobalt = finish("#3658af");
  private grille = meshDoor();
  private tapes = ["#df9d41", "#36c8cb", "#b685bc", "#5579c6", "#dee0db"].map(finish);

  constructor(live: THREE.Group, furniture: THREE.Group, private mats: OfficeMaterials) {
    const shade = contactShadows();
    this.hall = installHall(live, furniture, mats, shade);
    for (const device of EQUIPMENT) {
      const { x, z, label, zone, depth, height } = device;
      const width = device.width - 0.032;
      const body = mount(furniture, new THREE.Group(), x, 0, z + depth / 2);
      const parts = mount(live, new THREE.Group(), x, 0, z + depth / 2);
      shade(body, 0, -depth / 2, width, depth);
      const screen = new Display(512, 160);
      const lamp = glow("#193030");
      this.panels.set(label, { screen, lamp });
      const shell = zone === "core" ? this.graphite : zone === "power" ? this.slate : this.silver;
      block(body, this.black, 0, 0.08, -depth / 2, width - 0.04, 0.16, depth - 0.08);
      block(body, shell, 0, height / 2, -depth / 2, width, height - 0.28, depth, 0.043);
      block(body, zone === "core" ? this.slate : this.silver, 0, height - 0.08, -depth / 2,
        width, 0.16, depth, 0.033);
      block(body, this.black, 0, height - 0.17, 0, width - 0.02, 0.025, 0.019);
      const size = fasciaSize(zone);
      const [sx, sy, sz] = zone === "core" ? [-0.394, 1.64, 0.024]
        : zone === "power" || zone === "cooling" ? [0, 2.67, 0.02] : [-0.27, 1.858, 0.045];
      block(body, this.black, sx, sy, sz - 0.013, size.width + 0.044, size.height + 0.044, 0.024);
      this.screens.set(device.id, face(body, screen, sx, sy, sz, size.width, size.height));
      if (zone === "core") {
        this.mainframe(body, parts, label, lamp);
      } else if (zone === "power" || zone === "cooling") {
        this.utility(body, parts, device, lamp);
      } else {
        block(body, this.black, 0, 1.09, 0, width - 0.13, 1.87, 0.038);
        block(body, this.indigo, 0, 1.857, 0.022, width - 0.13, 0.33, 0.04);
        this.indicators(body, lamp, 0.44, 1.86);
        if (device.kind === "tape" || label === "B07") this.library(body, parts, label);
        else if (device.kind === "link") this.patchPanel(body, lamp);
        else this.array(body, parts, device, lamp);
      }
    }
  }

  private indicators(body: THREE.Group, lamp: THREE.Material, x: number, y: number) {
    for (let i = 0; i < 3; i++) block(body, lamp, x + i * 0.101, y, 0.058, 0.066, 0.053, 0.025);
  }

  private mainframe(body: THREE.Group, parts: THREE.Group, label: string, lamp: THREE.Material) {
    // Folded two-tone blue door with a recessed pull and a perforated intake.
    const fold = (points: number[][], mat: THREE.Material, z: number) => {
      const outline = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
      const geometry = new THREE.ExtrudeGeometry(outline, { depth: 0.042, bevelEnabled: false });
      mount(body, new THREE.Mesh(geometry, mat), 0, 0, z);
    };
    fold([[0.15, 0.17], [0.99, 0.17], [0.99, 3.03], [0.41, 3.03], [0.15, 2.37]], this.indigo, 0);
    fold([[0.15, 0.17], [0.37, 0.17], [0.69, 2.31], [0.99, 3.03], [0.41, 3.03], [0.15, 2.37]], this.cobalt, 0.014);
    block(body, this.black, 0.864, 1.92, 0.055, 0.118, 0.758, 0.036);
    block(body, this.silver, 0.867, 1.92, 0.126, 0.069, 0.674, 0.116, 0.022);
    block(body, this.black, -0.427, 0.718, 0, 1.128, 1.064, 0.034);
    mount(body, new THREE.Mesh(new THREE.PlaneGeometry(1.082, 1.02), this.grille), -0.427, 0.718, 0.019);
    block(body, this.black, -0.43, 2.736, 0, 1.15, 0.55, 0.032);
    this.indicators(body, lamp, -0.872, 2.776);
    if (label === "A01") badge(body, "DOT-9", -0.213, 2.746, 0.022, 0.705, 0.272);
    if (label === "A03" || label === "A04") {
      block(body, this.black, -0.43, 1.944, 0.01, 1.025, 0.065, 0.03);
      const pulse = block(parts, lamp, -0.87, 1.944, 0.032, 0.121, 0.041, 0.026);
      this.channels.push({ label, pulse, rate: 0 });
    }
  }

  private louvers(body: THREE.Group, width: number, y: number, height: number) {
    block(body, this.black, 0, y, 0.02, width, height, 0.055);
    const n = Math.floor(height / 0.068);
    for (let i = 1; i < n; i++) {
      block(body, this.silver, 0, y + height * (i / n - 0.5), 0.058, width, 0.029, 0.038);
    }
  }

  private utility(body: THREE.Group, parts: THREE.Group, device: Device, lamp: THREE.Material) {
    this.indicators(body, lamp, -0.346, 2.406);
    this.louvers(body, 0.94, 0.681, 0.881);
    if (device.kind === "fan") {
      block(body, this.black, 0, 1.76, 0.01, 0.94, 0.992, 0.052);
      const fan = mount(parts, new THREE.Group(), 0, 1.76, 0.058);
      this.fans.push(fan);
      for (let i = 0; i < 7; i++) {
        const a = i * Math.PI * 2 / 7;
        block(fan, this.slate, Math.cos(a) * 0.252, Math.sin(a) * 0.252, 0, 0.396, 0.129, 0.024).rotation.z = a + 0.37;
      }
      for (let i = -6; i <= 6; i++) block(body, this.silver, 0, 1.76 + i * 0.075, 0.102, 0.96, 0.031, 0.04);
    } else if (device.kind === "breaker") {
      for (let i = 0; i < 6; i++) {
        const x = i % 2 ? 0.186 : -0.186;
        const y = 2.12 - Math.floor(i / 2) * 0.273;
        block(body, this.black, x, y, 0.019, 0.234, 0.224, 0.04);
        if (i === 3) {
          mount(parts, this.lever, x, y, 0.057);
          block(this.lever, this.mats.orange, 0, 0.053, 0.025, 0.174, 0.09, 0.086);
        } else block(body, this.silver, x, y + 0.053, 0.065, 0.174, 0.09, 0.046);
      }
      block(body, this.mats.red, 0, 1.295, 0.069, 0.234, 0.117, 0.132);
      block(body, this.resetLight, 0.243, 1.295, 0.038, 0.095, 0.067, 0.071);
    } else {
      for (let i = 0; i < 3; i++) {
        const y = 1.412 + i * 0.322;
        block(body, this.graphite, 0, y, 0.025, 0.892, 0.302, 0.072);
        block(body, this.silver, -0.119, y, 0.07, 0.47, 0.047, 0.074);
        block(body, lamp, 0.313, y, 0.071, 0.053, 0.053, 0.027);
      }
    }
  }

  private library(body: THREE.Group, parts: THREE.Group, label: string) {
    for (let row = 0; row < 3; row++) {
      const y = 0.466 + row * 0.46;
      block(body, this.slate, 0, y - 0.198, 0.054, 1.553, 0.049, 0.108);
      for (let i = 0; i < 12; i++) {
        const x = (i - 5.5) * 0.117;
        block(body, this.graphite, x, y, 0.047, 0.102, 0.319, 0.072);
        const color = this.tapes[(i + row * 2 + Math.floor(i / 2)) % this.tapes.length];
        block(body, color, x, y - 0.035, 0.089, 0.067, 0.183, 0.014);
        block(body, this.silver, x, y + 0.095, 0.089, 0.067, 0.042, 0.014);
      }
    }
    if (label === "A07") {
      block(body, this.silver, 0.36, 0.934, 0.121, 0.078, 1.38, 0.038);
      mount(parts, this.picker, 0.36, 0.94, 0.146);
      block(this.picker, this.silver, 0, 0, 0, 0.332, 0.238, 0.066);
      block(this.picker, this.slate, 0, 0, 0.038, 0.265, 0.158, 0.021);
    }
    block(body, this.mats.glass, 0, 0.923, 0.207, 1.556, 1.442, 0.019);
    for (const y of [0.219, 1.641]) block(body, this.indigo, 0, y, 0.122, 1.567, 0.067, 0.19);
    for (const x of [-0.753, 0.753]) block(body, this.graphite, x, 0.938, 0.122, 0.062, 1.373, 0.19);
  }

  private array(body: THREE.Group, parts: THREE.Group, device: Device, lamp: THREE.Material) {
    this.louvers(body, 1.545, 0.344, 0.284);
    const journal = device.id === JOURNAL_RACK;
    for (let i = 0; i < 6; i++) {
      const y = 1.583 - i * 0.194;
      const spare = device.label === "A05" && i === 3;
      const removable = journal && i === 2;
      const tray = spare ? this.spare : removable ? this.drive : body;
      if (tray !== body) mount(parts, tray, 0, 0, 0);
      block(tray, spare ? this.indigo : this.graphite, 0, y, 0.041, 1.493, 0.174, 0.062);
      block(tray, this.cobalt, -0.621, y, 0.081, 0.139, 0.126, 0.058);
      block(tray, this.silver, -0.621, y + 0.018, 0.114, 0.084, 0.018, 0.012);
      if (spare) badge(tray, "2TB SPARE", -0.052, y, 0.084, 0.78, 0.146);
      else if (removable) face(body, this.bay, -0.054, y, 0.088, 0.832, 0.146);
      else block(tray, this.slate, -0.199, y, 0.089, 0.544, 0.053, 0.056);
      for (const x of [0.535, 0.642]) {
        block(tray, journal && !removable ? this.healthyDrives : lamp, x, y, 0.083, 0.052, 0.036, 0.026);
      }
    }
    if (!journal) return;
    mount(parts, this.door, -0.766, 0, 0.157);
    block(this.door, this.mats.glass, 0.766, 1.101, 0, 1.526, 1.187, 0.018);
    for (const x of [0.017, 1.515]) block(this.door, this.slate, x, 1.101, 0, 0.045, 1.185, 0.042);
    for (const y of [0.517, 1.685]) block(this.door, this.slate, 0.766, y, 0, 1.534, 0.039, 0.042);
    block(this.door, this.silver, 1.515, 1.128, 0.049, 0.062, 0.294, 0.066);
  }

  private patchPanel(body: THREE.Group, lamp: THREE.Material) {
    this.louvers(body, 1.545, 0.344, 0.284);
    for (const y of [0.987, 1.551]) {
      block(body, this.slate, 0, y, 0.054, 1.434, 0.185, 0.076);
      for (let i = 0; i < 14; i++) {
        const x = (i - 6.5) * 0.096;
        block(body, this.black, x, y, 0.102, 0.08, 0.081, 0.026);
        block(body, lamp, x, y + 0.058, 0.102, 0.038, 0.019, 0.021);
      }
      for (let i = 0; i < 7; i++) {
        const x = (i - 6.5) * 0.096;
        const bottom = y - 0.57 + i * 0.048;
        const path = new THREE.CubicBezierCurve3(new THREE.Vector3(x, y, 0.11),
          new THREE.Vector3(x, bottom, 0.26), new THREE.Vector3(-x, bottom, 0.26),
          new THREE.Vector3(-x, y, 0.11));
        mount(body, new THREE.Mesh(new THREE.TubeGeometry(path, 16, 0.023, 6), this.cobalt), 0, 0, 0);
      }
    }
  }

  update(view: OfficeView, dt: number, fade: number, outageMs: number | null) {
    // During briefing there is building power information but no private machine yet.
    // Only the overhead fixtures dip. Terminal glass and rack displays
    // have their own power supply and remain readable.
    const cycle = outageMs === null ? Infinity : outageMs % 12500;
    const dip = cycle < 190 || (cycle >= 540 && cycle < 710);
    this.hall.setEmergency(fade, dip);
    const { serverRoom: room, building, operator } = view;
    const cabinet = operator?.cabinet;
    this.door.visible = !!room;
    if (!room) return;
    const target = cabinet?.door ? -1.82 : 0;
    this.door.rotation.y += (target - this.door.rotation.y) * Math.min(1, dt * 7);
    for (const [i, fan] of this.fans.entries()) {
      if (i < room.fans) fan.rotation.z -= dt * room.machine.fanPercent * 0.12;
    }
    this.travel += dt * room.machine.tapeMiBps * 0.05;
    this.picker.position.y = 0.94 + Math.sin(this.travel) * 0.46;
    for (const { pulse, rate } of this.channels) {
      pulse.visible = rate > 0;
      pulse.position.x = -0.87 + (pulse.position.x + 0.87 + dt * rate) % 0.88;
    }
    if (this.lastRoom === room && this.lastBuilding === building && this.lastOperator === operator) return;
    this.lastRoom = room;
    this.lastOperator = operator;
    this.lastBuilding = building;
    this.drive.visible = cabinet?.drive !== "empty";
    this.spare.visible = !cabinet?.spare;
    this.lever.rotation.z = cabinet?.powerOff ? Math.PI : 0;
    this.healthyDrives.color.set(cabinet?.powerOff || room.machine.power === "offline" ? "#132629" : SIGNAL.normal);
    this.resetLight.color.set(cabinet?.isolated ? SIGNAL.watch : SIGNAL.normal);
    const readings = readEquipment(room,building,cabinet);
    for (const r of readings) {
      const { screen, lamp } = this.panels.get(r.device.label)!;
      fascia(screen, r);
      lamp.color.set(SIGNAL[r.state]);
      if (r.device.id === JOURNAL_RACK && this.bay.change(r.status)) {
        this.bay.text("03  " + r.status.toUpperCase(), 9, 48, 38, SIGNAL[r.state], 238);
      }
    }
    for (const channel of this.channels) {
      const load = readings.find(r => r.device.label === channel.label)!.fraction;
      channel.rate = load > 0 ? 0.5 + 5 * load : 0;
    }
    instruments(this.hall.displays, room, building);
  }
}
