import * as THREE from "three";
import { clamp, frontPoint, type BuildActivity } from "./StationActivity";

const ATTEMPTS = 5;
const FLIGHT = 0.40;
const REST = 0.62;
const MAX_TURN = 0.9;

export const stickerFlick: BuildActivity = (station) => {
  const deck = station.color("#2b4146");
  const dark = station.color("#26282c");
  const red = station.color("#a45d4b", { metalness: 0.21 });
  const device = station.color("#86a7ae", { metalness: 0.35 });
  const matte = station.color("#e8deba");
  const warm = station.color("#ee6951", { emissive: "#552424" });
  station.box(1.18, 0.023, 0.55, deck, 0, 0.012, 0);
  station.box(1.13, 0.045, 0.08, dark, 0, 0.036, -0.065);
  station.box(1.08, 0.006, 0.016, device, 0, 0.062, -0.03);

  const target = new THREE.Group();
  const mug = new THREE.Group();
  const laptop = new THREE.Group();
  target.add(mug, laptop);
  station.group.add(target);
  station.cylinder(0.105, 0.082, 0.28, red, 0, 0, 0.005, mug);
  station.cylinder(0.115, 0.105, 0.041, dark, 0, 0.145, 0.005, mug);
  station.torus(0.074, 0.019, red, 0.087, 0.016, 0.005, mug);
  station.box(0.31, 0.211, 0.027, dark, 0, 0.004, 0.02, laptop);
  station.box(0.293, 0.193, 0.011, device, 0, 0.006, 0.035, laptop);
  station.box(0.32, 0.024, 0.23, dark, 0, -0.11, -0.079, laptop);
  const goal = station.torus(0.057, 0.004, matte, 0, 0.001, 0.117, target);
  const mark = station.box(0.009, 0.029, 0.007, matte, 0, 0.073, 0.119, target);
  const sticker = new THREE.Group();
  station.group.add(sticker);
  const face = station.cylinder(0.043, 0.043, 0.004, matte, 0, 0, 0, sticker, 32);
  face.rotation.x = Math.PI / 2;
  station.mesh(new THREE.CircleGeometry(0.032, 28), dark, 0, 0, 0.003, sticker);
  station.mesh(new THREE.CircleGeometry(0.011, 24), warm, 0, 0, 0.004, sticker);
  station.box(0.009, 0.022, 0.004, warm, 0, 0.039, 0.005, sticker);
  for (const yaw of [-1, 1]) {
    const curve = new THREE.TorusGeometry(0.022, 0.0022, 6, 14, 1.62);
    station.mesh(curve, matte, 0, 0, 0.004, sticker).rotation.z = (yaw === -1 ? Math.PI : 0) - 0.81;
  }

  const aim = new THREE.Vector3(0, 0.241, 0.131);
  const launch = new THREE.Vector3(0.42, 0.08, 0.66);
  const attached = new THREE.Vector2();
  let turn = 0, points = 0, shot = 0, streak = 0, elapsed = 0, age = 0, settled = 0;
  let flying = false, hit = false, feedback = "", attachedAngle = 0;
  let holding = false, spinPhase = 0;
  function readout() {
    station.publish({ progress: `${shot} / ${ATTEMPTS} stickers`, score: String(points), holding,
      hint: holding ? "Match the marks and release to flick" : "Drag or use arrows to aim · Hold to rotate · Q/E to adjust",
      action: "Flick", busy: flying || settled > 0, feedback });
  }
  function flick() {
    if (flying || settled > 0 || shot >= ATTEMPTS) return;
    holding = false;
    flying = true;
    age = 0;
    readout();
  }
  readout();
  return {
    primary: flick,
    hold(phase) {
      if (phase === "start") {
        holding = true;
        // Start from the angle set with Q/E so a quick tap preserves fine aim.
        spinPhase = Math.asin(turn / MAX_TURN);
        feedback = "";
        readout();
      } else if (holding) {
        if (phase === "release") flick();
        else { holding = false; readout(); }
      }
    },
    pointer(phase, ray) {
      if (flying || settled > 0 || (phase !== "move" && phase !== "down")) return;
      const point = frontPoint(ray, 0.142);
      if (point) aim.set(clamp(point.x, -0.59, 0.59), clamp(point.y, 0.065, 0.49), 0.142);
    },
    key(key, down) {
      if (!["q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) return false;
      if (!down || flying || settled > 0) return true;
      if (key === "q" || key === "e") {
        if (!holding) turn = clamp(turn + (key === "q" ? -0.2 : 0.2), -MAX_TURN, MAX_TURN);
      } else {
        aim.x = clamp(aim.x + (key === "arrowright" ? 0.027 : key === "arrowleft" ? -0.027 : 0), -0.59, 0.59);
        aim.y = clamp(aim.y + (key === "arrowup" ? 0.027 : key === "arrowdown" ? -0.027 : 0), 0.065, 0.49);
      }
      return true;
    },
    update(dt) {
      if (shot === ATTEMPTS && settled === 0) return;
      elapsed += dt;
      const current = settled > 0 ? shot - 1 : shot;
      const isMug = current % 2 === 0;
      const angle = Math.sin(elapsed * 1.23 + current * 0.9) * 0.69;
      if (holding) {
        spinPhase += dt * 3;
        turn = Math.sin(spinPhase) * MAX_TURN;
      }
      const aimAngle = turn;
      target.position.set(Math.sin(elapsed * (1.33 + current * 0.11)) * 0.41, isMug ? 0.236 : 0.192, -0.015);
      target.rotation.z = angle;
      goal.position.z = mark.position.z = isMug ? 0.117 : 0.044;
      mug.visible = isMug;
      laptop.visible = !isMug;
      if (flying) {
        age += dt;
        const progress = clamp(age / FLIGHT, 0, 1);
        sticker.position.lerpVectors(launch, aim, progress);
        sticker.position.y += Math.sin(progress * Math.PI) * 0.16;
        sticker.rotation.z = aimAngle + (1 - progress) * 1.8;
        if (progress === 1) {
          const distance = Math.hypot(aim.x - target.position.x, aim.y - target.position.y);
          const perfect = distance < 0.050 && Math.abs(aimAngle - angle) < 0.41;
          hit = distance < 0.086;
          points += perfect ? 3 + (streak > 0 ? 1 : 0) : hit ? 1 : 0;
          streak = perfect ? streak + 1 : 0;
          attached.set(aim.x - target.position.x, aim.y - target.position.y).rotateAround(new THREE.Vector2(), -angle);
          attachedAngle = aimAngle - angle;
          turn = 0;
          shot++;
          flying = false;
          settled = REST;
          feedback = perfect ? "Perfect!" : hit ? "Stuck" : "Miss";
          readout();
        }
        return;
      }
      if (settled > 0) {
        settled = Math.max(0, settled - dt);
        sticker.visible = hit;
        if (hit) {
          const offset = attached.clone().rotateAround(new THREE.Vector2(), angle);
          sticker.position.set(target.position.x + offset.x, target.position.y + offset.y, target.position.z + goal.position.z + 0.005);
          sticker.rotation.z = angle + attachedAngle;
        }
        if (settled === 0) {
          if (shot === ATTEMPTS) station.finish(`${points} / 19`, "Five stickers flicked");
          else readout();
        }
        return;
      }
      sticker.visible = true;
      sticker.position.copy(aim);
      sticker.rotation.z = aimAngle;
    },
  };
};
