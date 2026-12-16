import * as THREE from "three";
import { audioMuted } from "../../audio";
import type { RcCar } from "../rcCar";
import { clamp, type StationActivity } from "./StationActivity";

// One draw call per layer, with a fixed budget even on a crowded grid.
function tireLayer(station: StationActivity, name: string, count: number, color: number, texture: THREE.Texture) {
  const geometry = new THREE.PlaneGeometry();
  const tint = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  tint.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("color", tint);
  const material = new THREE.MeshBasicMaterial({
    color, map: texture, vertexColors: true, transparent: true, depthWrite: false,
  });
  station.own(material);
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  station.group.add(mesh);
  const pose = new THREE.Object3D();
  function draw(opacity: number) {
    const i = mesh.count++;
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
    tint.setXYZW(i, 1, 1, 1, opacity);
  }
  function upload() {
    if (mesh.count) mesh.instanceMatrix.needsUpdate = tint.needsUpdate = true;
  }
  return { pose, mesh, draw, upload };
}

interface Patch {
  x: number;
  z: number;
  age: number;
  strength: number;
  angle: number;
  length: number;
}

const pool = (size: number): Patch[] => Array.from({ length: size }, () =>
  ({ x: 0, z: 0, age: 1, strength: 0, angle: 0, length: 0 }));

/** Local tire feedback. No particles, track history or sound events go on the wire. */
export function buildRcTires(station: StationActivity) {
  const puffs = pool(64);
  const marks = pool(128);
  const dust = tireLayer(station, "rc-dust", puffs.length, 0xe3d2b7, station.texture(64, 64, ctx => {
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, "#fff");
    gradient.addColorStop(0.45, "#ffffff99");
    gradient.addColorStop(1, "#ffffff00");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
  }));
  const rubber = tireLayer(station, "rc-tracks", marks.length, 0x211e1d, station.texture(32, 8, ctx => {
    const gradient = ctx.createLinearGradient(0, 0, 32, 0);
    gradient.addColorStop(0, "#ffffff00");
    gradient.addColorStop(0.25, "#fff");
    gradient.addColorStop(0.75, "#fff");
    gradient.addColorStop(1, "#ffffff00");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 32, 8);
  }));
  let puffIndex = 0;
  let markIndex = 0;
  const previous = new WeakMap<RcCar, { x: number; z: number; heading: number; speed: number; dust: number }>();
  const sound = new TireSound();

  function trace(car: RcCar, speed: number, slip: number, dt: number, local: boolean) {
    const { x, z } = car.root.position;
    const heading = car.root.rotation.y;
    let last = previous.get(car);
    if (!last) {
      last = { x, z, heading, speed, dust: 0 };
      previous.set(car, last);
    }
    const distance = Math.hypot(x - last.x, z - last.z);
    // Don't draw a line across the floor on a reposition or reconciliation snap.
    if (distance > 0.0001 && distance < 0.3 && speed > 0.45) {
      const acceleration = (speed - last.speed) / Math.max(dt, 0.001);
      const braking = local && acceleration < -6 && speed > 1 ? 0.85 : 0;
      const skid = Math.max(braking, clamp((Math.abs(slip) - 0.08) / 0.15, 0, 1));
      const launch = local && acceleration > 3 && speed < 2.2 ? 0.4 : 0;
      const strength = Math.max(skid, launch, clamp((speed - 3) * 0.45, 0, 0.3));
      if (local && skid > 0) sound.skid(skid, speed);
      last.dust += distance * strength * (local ? 12 : 3);
      const emit = last.dust >= 1;
      if (emit) last.dust %= 1;
      if (emit || (local && skid > 0)) {
        // The wheel pivots are symmetric about the rig origin.
        const axle = car.front[0].position;
        const sin = Math.sin(heading), cos = Math.cos(heading);
        const priorSin = Math.sin(last.heading), priorCos = Math.cos(last.heading);
        for (const side of [-1, 1]) {
          const offset = side * Math.abs(axle.x);
          const tireX = x - sin * axle.z + cos * offset;
          const tireZ = z - cos * axle.z - sin * offset;
          if (emit) {
            const puff = puffs[puffIndex++ % puffs.length];
            puff.x = tireX;
            puff.z = tireZ;
            puff.age = 0;
            puff.strength = strength * (local ? 0.67 : 0.24);
            puff.angle = heading + side * (0.55 + Math.random() * 0.9);
            puff.length = 0.1 + Math.random() * 0.12;
          }
          if (local && skid > 0) {
            const dx = tireX - (last.x - priorSin * axle.z + priorCos * offset);
            const dz = tireZ - (last.z - priorCos * axle.z - priorSin * offset);
            const mark = marks[markIndex++ % marks.length];
            mark.x = tireX - dx / 2;
            mark.z = tireZ - dz / 2;
            mark.age = 0;
            mark.strength = skid * 0.58;
            mark.angle = Math.atan2(dx, dz);
            mark.length = Math.hypot(dx, dz) + 0.002;
          }
        }
      }
    }
    last.x = x;
    last.z = z;
    last.speed = speed;
    last.heading = heading;
  }

  function render(camera: THREE.Camera, dt: number) {
    dust.mesh.count = rubber.mesh.count = 0;
    for (const mark of marks) {
      if (mark.age >= 1) continue;
      mark.age = Math.min(1, mark.age + dt / 1.35);
      rubber.pose.position.set(mark.x, 0.021, mark.z);
      rubber.pose.rotation.set(-Math.PI / 2, mark.angle, 0, "YXZ");
      rubber.pose.scale.set(0.036, mark.length, 1);
      rubber.draw(mark.strength * (1 - mark.age ** 2));
    }
    dust.pose.quaternion.copy(camera.quaternion);
    for (const puff of puffs) {
      if (puff.age >= 1) continue;
      const t = puff.age = Math.min(1, puff.age + dt / 0.42);
      const drift = puff.length * t;
      dust.pose.position.set(puff.x + Math.sin(puff.angle) * drift, 0.05 + 0.13 * t, puff.z + Math.cos(puff.angle) * drift);
      dust.pose.scale.setScalar(0.09 + t * 0.29);
      dust.draw(puff.strength * (1 - t) ** 2);
    }
    rubber.upload();
    dust.upload();
  }

  return {
    trace, render, unlock: () => sound.unlock(),
    dispose() {
      rubber.mesh.dispose();
      dust.mesh.dispose();
      sound.dispose();
    },
  };
}

/** Filtered rubber hiss. Each update fades itself out even if the tab goes to sleep. */
class TireSound {
  private context?: AudioContext;
  private filter?: BiquadFilterNode;
  private volume?: GainNode;

  unlock() {
    if (audioMuted() || typeof AudioContext === "undefined") return;
    try {
      this.context ??= new AudioContext();
      if (this.context.state === "suspended") void this.context.resume().catch(() => {});
    } catch { /* Driving remains available without audio. */ }
  }

  skid(amount: number, speed: number) {
    const ctx = this.context;
    if (!ctx || ctx.state !== "running" || audioMuted() || document.hidden) return;
    if (!this.volume || !this.filter) {
      const noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const source = ctx.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      this.filter = ctx.createBiquadFilter();
      this.filter.type = "bandpass";
      this.filter.Q.value = 5;
      this.volume = ctx.createGain();
      this.volume.gain.value = 0;
      source.connect(this.filter).connect(this.volume).connect(ctx.destination);
      source.start();
    }
    const now = ctx.currentTime;
    this.filter.frequency.setTargetAtTime(650 + 220 * speed, now, 0.025);
    const gain = this.volume.gain;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(amount * 0.12, now, 0.015);
    gain.setTargetAtTime(0, now + 0.04, 0.035);
  }

  dispose() {
    void this.context?.close().catch(() => {});
  }
}
