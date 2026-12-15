import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { FRONT, HALL_HEIGHT, OPERATIONS, type OperatorDesk } from "@shared/serverLayout";
import type { OfficeMaterials } from "./officeAssets";
import { DOT9_CRT } from "../computerView";
import { Display } from "./ServerRoomDisplays";

export const glow = (color: string) => new THREE.MeshBasicMaterial({ color, toneMapped: false });
export const finish = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.54, metalness: 0.12 });
export function mount<T extends THREE.Object3D>(parent: THREE.Group, part: T, x: number, y: number, z: number): T {
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}
export function block(parent: THREE.Group, mat: THREE.Material, x: number, y: number, z: number,
  w: number, h: number, d: number, radius = 0) {
  const shape = radius ? new RoundedBoxGeometry(w, h, d, 2, radius) : new THREE.BoxGeometry(w, h, d);
  const mesh = mount(parent, new THREE.Mesh(shape, mat), x, y, z);
  mesh.castShadow = h > 0.35 && d > 0.2;
  mesh.receiveShadow = true;
  return mesh;
}
export function face(parent: THREE.Group, screen: Display, x: number, y: number, z: number, w: number, h: number) {
  return mount(parent, new THREE.Mesh(new THREE.PlaneGeometry(w, h), screen.material), x, y, z);
}
export function badge(parent: THREE.Group, name: string, x: number, y: number, z: number, w: number, h: number) {
  const display = new Display(256, 72);
  display.change(name);
  display.fill(0, 0, 256, 72, "#24252c");
  display.text(name, 18, 57, 58, "#fffcec", 220);
  face(parent, display, x, y, z, w, h);
}

// A shallow, soft contact shadow grounds the rows even on devices that
// disable real-time shadows. The same texture is used for all footprints.
export function contactShadows() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.filter = "blur(7px)";
  ctx.fillRect(14, 14, 100, 100);
  const material = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false, opacity: 0.34,
  });
  return (parent: THREE.Group, x: number, z: number, width: number, depth: number) => {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(width * 1.28, depth * 1.28), material);
    mount(parent, plane, x, 0.005, z).rotation.x = -Math.PI / 2;
  };
}

/** Fixed aisle lights stay aligned with the equipment in both camera modes. */
function installHallLights(live: THREE.Group) {
  const normal = new THREE.Color(0xffecd4);
  const backup = new THREE.Color(0xff471a);
  const tube = glow("#fffdf2");
  const white = tube.color.clone();
  const amber = new THREE.Color(0xff7134);
  const lights = [
    mount(live, new THREE.PointLight(normal, 18, 6.7), -6.65, 3.52, -4.2),
    mount(live, new THREE.PointLight(normal, 19, 8.6), 0, 3.85, -4),
    mount(live, new THREE.PointLight(normal, 18, 6.7), 6.65, 3.52, -4.2),
    mount(live, new THREE.PointLight(normal, 13, 8), 0, 3.8, 3),
  ];
  return {
    tube,
    setEmergency(fade: number, dip: boolean) {
      const power = dip ? 0.12 : 1;
      tube.color.lerpColors(white, amber, fade).multiplyScalar(power);
      for (const light of lights) light.color.lerpColors(normal, backup, fade).multiplyScalar(power);
    },
  };
}

function surroundings(hall: THREE.Group, mats: OfficeMaterials, tube: THREE.Material) {
  const trim = finish("#706c70");
  const seam = finish("#b4a596");
  const aqua = finish("#16abc2");
  const blue = finish("#234599");
  // Rotate local wall coordinates so all the strips face into the room.
  function wall(x: number, z: number, angle: number, length: number, count: number) {
    const panel = mount(hall, new THREE.Group(), x, 0, z);
    panel.rotation.y = angle;
    for (let i = 1; i < count; i++) {
      block(panel, seam, length * (i / count - 0.5), HALL_HEIGHT / 2, 0, 0.023, HALL_HEIGHT, 0.025);
    }
    block(panel, trim, 0, 0.08, 0.016, length, 0.16, 0.04);
    block(panel, blue, 0, 1.7, 0.018, length, 0.163, 0.025);
    block(panel, aqua, 0, 1.83, 0.018, length, 0.085, 0.025);
    return panel;
  }
  const back = wall(0, -8.895, 0, 21.8, 14);
  wall(-10.895, -0.5, Math.PI / 2, 16.8, 11);
  wall(10.895, -2.13, -Math.PI / 2, 13.53, 9);
  for (const x of [-6.6, 0, 6.6]) {
    for (const dx of [-0.94, 0.94]) block(back, trim, x + dx, 3.81, 0.3, 0.05, 0.25, 0.05);
    block(back, mats.metal, x, 3.66, 0.3, 2.83, 0.18, 0.48, 0.035);
    block(back, tube, x, 3.59, 0.34, 2.68, 0.16, 0.46, 0.035);
  }
  for (const x of [-3.3, 3.3]) {
    block(back, trim, x, 3.6, 0.032, 1.44, 0.29, 0.05);
    for (let i = -2; i <= 2; i++) block(back, mats.black, x, 3.6 + i * 0.048, 0.064, 1.37, 0.029, 0.02);
  }
  mount(back, new THREE.Mesh(new THREE.PlaneGeometry(1.07, 1.07), mats.clock), 9.87, 2.56, 0.066);
  for (const x of [-3.85, 3.85]) for (const z of [-5.32, 0.62]) {
    block(hall, trim, x, 0.007, z, 3.12, 0.014, 0.36);
    block(hall, mats.black, x, 0.015, z, 3.04, 0.006, 0.29);
    for (let i = -21; i <= 21; i++) block(hall, mats.metal, x + i * 0.071, 0.02, z, 0.031, 0.01, 0.32);
  }
}

/** Keep each addressable screen separate from the batched desk geometry. */
export function installHall(live: THREE.Group, hall: THREE.Group, mats: OfficeMaterials, shade: ReturnType<typeof contactShadows>) {
  const { tube, setEmergency } = installHallLights(live);
  surroundings(hall, mats, tube);
  const displays = new Map<OperatorDesk["address"], Display>();
  const screens = new Map<string, THREE.Mesh>();
  const ash = finish("#a9a5aa");
  const steel = finish("#76737d");
  const plastic = finish("#595969");
  const blue = finish("#2e5595");
  const keys = finish("#f3e7d0");
  const led = glow("#c6ff62");
  for (const station of OPERATIONS) {
    const desk = mount(hall, new THREE.Group(), station.x, 0, FRONT.z);
    const top = FRONT.width - 0.018;
    shade(desk, 0, 0, top, FRONT.depth);
    shade(desk, 0, FRONT.chairZ - FRONT.z, 0.55, 0.55);
    block(desk, steel, 0, 0.56, -0.52, top - 0.08, 0.64, 0.09);
    block(desk, ash, 0, 0.887, 0, top, 0.105, FRONT.depth, 0.024);
    for (const side of [-1, 1]) {
      const x = side * 0.928;
      block(desk, mats.black, x, 0.43, 0, 0.435, 0.86, 1.17);
      block(desk, plastic, x, 0.46, -0.04, 0.458, 0.76, 1.1);
      for (let i = 0; i < 3; i++) {
        const y = 0.208 + i * 0.251;
        block(desk, steel, x, y, 0.565, 0.43, 0.237, 0.12, 0.01);
        block(desk, mats.metal, x, y + 0.053, 0.647, 0.178, 0.042, 0.045);
      }
    }

    // Deep CRT hood, pivot stand and inset glass.
    block(desk, plastic, 0, 0.993, -0.19, 0.74, 0.105, 0.47, 0.048);
    block(desk, steel, 0, 1.086, -0.21, 0.38, 0.17, 0.31);
    const monitor = mount(desk, new THREE.Group(), 0, 1.518, -0.129);
    monitor.rotation.x = -0.115;
    block(monitor, steel, 0, 0, -0.285, 0.864, 0.646, 0.49, 0.078);
    for (let i = -7; i <= 7; i++) block(monitor, plastic, i * 0.047, 0.324, -0.337, 0.023, 0.006, 0.182);
    block(monitor, ash, 0, 0, -0.046, 1.122, 0.885, 0.286, 0.051);
    block(monitor, plastic, 0, 0, 0.099, 1.074, 0.833, 0.047, 0.022);
    block(monitor, mats.black, 0, 0.022, 0.127, 0.937, 0.696, 0.026, 0.012);
    const screen = new Display(448, 320);
    displays.set(station.address, screen);
    screens.set(station.id, face(monitor, screen, 0, 0.022, 0.142, DOT9_CRT.width, DOT9_CRT.height));
    badge(monitor, station.address + "  DOT/OS", -0.242, -0.369, 0.126, 0.401, 0.056);
    block(monitor, led, 0.401, -0.37, 0.126, 0.047, 0.018, 0.013);
    for (let i = 0; i < 4; i++) block(monitor, steel, 0.142 + i * 0.05, -0.37, 0.126, 0.037, 0.022, 0.015);
    block(desk, keys, -0.07, 0.971, 0.403, 1.078, 0.053, 0.349, 0.02);
    for (let row = 0; row < 5; row++) for (let col = 0; col < 16; col++) {
      if (row === 4 && col > 3 && col < 9) continue;
      const space = row === 4 && col === 3;
      const key = row === 0 || col === 12 || (col === 0 && row > 2) ? blue : ash;
      block(desk, space ? keys : key, -0.551 + col * 0.064 + (space ? 0.16 : 0), 1.005,
        0.278 + row * 0.062, space ? 0.374 : 0.054, 0.026, 0.051);
    }
    block(desk, blue, 0.719, 0.947, 0.391, 0.365, 0.015, 0.37);
    block(desk, keys, 0.719, 0.998, 0.397, 0.14, 0.092, 0.206, 0.046);
    block(desk, plastic, 0.719, 1.044, 0.358, 0.016, 0.012, 0.043);
    const cord = new THREE.CubicBezierCurve3(new THREE.Vector3(0.72, 0.96, 0.35),
      new THREE.Vector3(0.76, 0.95, -0.14), new THREE.Vector3(0.51, 0.96, 0.233), new THREE.Vector3(0.31, 0.95, -0.62));
    mount(desk, new THREE.Mesh(new THREE.TubeGeometry(cord, 16, 0.009, 5), plastic), 0, 0, 0);
  }
  return { displays, screens, setEmergency };
}
