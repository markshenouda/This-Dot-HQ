import * as THREE from "three";
import type { StationActivity } from "./StationActivity";

/** Shared physical devices for the office bench and its inspection close-up. */
export function buildQaDevices(station: StationActivity) {
  const bench = station.color("#2c4246"), shell = station.color("#53626b", { metalness: 0.43 });
  const top = station.color("#a5ada6", { metalness: 0.34 }), plastic = station.color("#211f28");
  const green = station.color("#a0e09e", { emissive: "#4bba74", emissiveIntensity: 1.05 });
  const red = station.color("#fc8278", { emissive: "#cb4b3d", emissiveIntensity: 1.15 });
  const amber = station.color("#eac478", { emissive: "#a16b22", emissiveIntensity: 0.8 });
  const clear = station.color("#d8ba83");
  station.box(1.27, 0.023, 0.55, bench, 0, 0.012, 0);
  station.box(0.31, 0.051, 0.32, top, -0.43, 0.047, 0);
  station.label(["REFERENCE"], 0.24, 0.057, -0.43, 0.072, 0.177);
  station.label(["UNITS UNDER TEST"], 0.74, 0.057, 0.18, 0.297, -0.242);
  const lamps: THREE.Mesh[] = [], sockets: THREE.Mesh[] = [], antennae: THREE.Group[] = [], clips: THREE.Mesh[] = [];
  const probes = [-0.43, -0.10, 0.19, 0.48].map((x, i) => {
    const base = new THREE.Group(); base.position.set(x, i === 0 ? 0.066 : 0.026, -0.018); station.group.add(base);
    station.box(0.231, 0.144, 0.217, shell, 0, 0.075, 0, base);
    station.box(0.215, 0.015, 0.200, top, 0, 0.149, 0, base);
    station.box(0.202, 0.104, 0.017, plastic, 0, 0.087, 0.107, base);
    lamps.push(station.mesh(new THREE.SphereGeometry(0.019, 14, 8), green, -0.065, 0.103, 0.119, base));
    sockets.push(station.box(0.072, 0.029, 0.012, clear, 0.018, 0.073, 0.121, base));
    clips.push(station.box(0.052, 0.019, 0.109, clear, 0.069, 0.167, 0.023, base));
    const stem = new THREE.Group(); stem.position.set(-0.07, 0.158, -0.067); base.add(stem);
    station.cylinder(0.012, 0.018, 0.049, plastic, 0, 0.025, 0, stem, 12);
    station.cylinder(0.006, 0.008, 0.124, plastic, 0, 0.098, 0, stem, 12);
    station.mesh(new THREE.SphereGeometry(0.008, 10, 7), green, 0, 0.16, 0, stem); antennae.push(stem);
    station.label([i === 0 ? "REF" : String(i)], 0.060, 0.047, 0.064, 0.117, 0.121, { parent: base });
    return base;
  });
  return {
    probes,
    apply(batch: number, fault: number, repaired = false, missed = 0) {
      for (let index = 0; index < 4; index++) {
        const faulty = index === fault && !repaired;
        lamps[index].material = index > 0 && index === missed || faulty && (batch === 0 || batch === 4) ? red : green;
        sockets[index].rotation.z = faulty && batch === 1 ? Math.PI / 2 : 0;
        antennae[index].rotation.z = faulty && batch === 2 ? -0.93 : 0;
        clips[index].visible = !(faulty && batch === 3);
      }
    },
    summary(passed: boolean) { this.apply(0, -1); for (let i = 1; i < 4; i++) lamps[i].material = passed ? green : amber; },
  };
}
