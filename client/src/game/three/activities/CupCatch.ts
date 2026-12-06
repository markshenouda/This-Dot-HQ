import * as THREE from "three";
import { CUP_CATCH } from "@shared/cupCatch";
import { clamp, shuffle, type BuildActivity } from "./StationActivity";

const { taps, hearts, trayY, spoutY, spoutZ, depth } = CUP_CATCH;
const NOZZLE = spoutY - trayY;
const RIM = 0.157;
const CUP_OPENING = 0.087;
const CUP_SPEED = 1.85;
const DROP_RADIUS = 0.019;
const DROP_GRAVITY = 2;
const CUE_SECONDS = 0.31;
const SPLASH_SECONDS = 0.24;
const LEFT_KEYS = ["arrowleft", "a"];
const RIGHT_KEYS = ["arrowright", "d"];

export const cupCatch: BuildActivity = (station) => {
  const water = station.color("#66d1f2", { roughness: 0.23, emissive: "#164a6b", emissiveIntensity: 0.9 });
  const acrylic = station.color("#a9d6e3", { roughness: 0.28, side: THREE.DoubleSide, transparent: true, opacity: 0.52 });
  const rim = station.color("#cadfe2", { roughness: 0.32 });
  const lit = station.color("#85eaff", { emissive: "#34bde7", emissiveIntensity: 1.4 });
  const tappable = station.color("#223d4b");
  const indicators = taps.map((x) => station.box(0.041, 0.015, 0.01, tappable,
    x, NOZZLE + 0.109, depth / 2 + 0.022));

  const cup = new THREE.Group();
  cup.position.z = spoutZ;
  station.group.add(cup);
  station.cylinder(0.061, 0.06, 0.012, rim, 0, 0.012, 0, cup);
  const sleeve = station.mesh(new THREE.CylinderGeometry(CUP_OPENING, 0.061, 0.141, 32, 1, true),
    acrylic, 0, 0.083, 0, cup);
  sleeve.castShadow = false;
  station.torus(CUP_OPENING, 0.0055, rim, 0, RIM, 0, cup).rotation.x = Math.PI / 2;
  const liquid = station.cylinder(0.077, 0.06, 1, water, 0, 0.02, 0, cup);
  liquid.visible = false;
  liquid.castShadow = false;

  const dropShape = new THREE.LatheGeometry([
    new THREE.Vector2(0, -0.026),
    new THREE.Vector2(0.012, -0.021),
    new THREE.Vector2(DROP_RADIUS, -0.011),
    new THREE.Vector2(DROP_RADIUS * 0.92, 0.003),
    new THREE.Vector2(0.010, 0.018),
    new THREE.Vector2(0, 0.037),
  ], 16);
  const drop = station.mesh(dropShape, water, 0, NOZZLE, spoutZ);
  drop.visible = false;

  const splashMaterial = station.color("#83e1ff", { emissive: "#248ed0", transparent: true, opacity: 0, depthWrite: false });
  const ripple = station.torus(0.04, 0.005, splashMaterial, 0, 0.016, spoutZ);
  ripple.rotation.x = -Math.PI / 2;
  const sprayShape = new THREE.SphereGeometry(0.007, 8, 6);
  const spray = Array.from({ length: 6 }, () => station.mesh(sprayShape, splashMaterial, 0, 0, spoutZ));
  ripple.visible = false;
  for (const particle of spray) particle.visible = false;

  let lives: number = hearts;
  let score = 0;
  let lane = 1;
  let source = 1;
  let queue = [0, 2];
  let untilDrop = 1.0;
  let fallTime = 0;
  let aboveRim = true;
  let splashTime = SPLASH_SECONDS;
  let splashX = 0;
  let splashY = 0;
  const heldKeys = new Set<string>();

  function updateHud() {
    station.publish({ score: String(score), progress: "", lives, hint: "← →  Move cup" });
  }

  function resolveDrop(caught: boolean) {
    splashTime = 0;
    splashX = drop.position.x;
    splashY = caught ? RIM - 0.022 : 0.015;
    drop.visible = false;
    indicators[source].material = tappable;

    if (caught) {
      score++;
      liquid.scale.y = Math.min(0.095, 0.014 + score * 0.008);
      liquid.position.y = 0.017 + liquid.scale.y / 2;
      liquid.visible = true;
    } else lives--;
    updateHud();

    if (lives === 0) {
      station.finish(String(score), "Game over");
      return;
    }
    if (!queue.length) queue = shuffle([0, 1, 2]);
    source = queue.shift()!;
    untilDrop = Math.max(0.32, 0.91 - score * 0.033);
  }

  updateHud();
  return {
    joystick(x, _y, active) {
      if (active) lane = x < -0.3 ? 0 : x > 0.3 ? taps.length - 1 : 1;
    },
    key(key, down) {
      const direction = LEFT_KEYS.includes(key) ? -1 : RIGHT_KEYS.includes(key) ? 1 : 0;
      if (!direction) return false;
      if (!down) heldKeys.delete(key);
      else if (!heldKeys.has(key)) {
        heldKeys.add(key);
        lane = clamp(lane + direction, 0, taps.length - 1);
      }
      return true;
    },
    update(dt) {
      if (splashTime < SPLASH_SECONDS) {
        splashTime += dt;
        const progress = Math.min(1, splashTime / SPLASH_SECONDS);
        ripple.visible = progress < 1;
        ripple.position.set(splashX, splashY, spoutZ);
        ripple.scale.setScalar(0.43 + 1.08 * progress);
        splashMaterial.opacity = (1 - progress) * 0.76;
        spray.forEach((particle, index) => {
          const angle = index * 2 * Math.PI / spray.length;
          const radius = 0.016 + progress * 0.073;
          particle.visible = progress < 1;
          particle.position.set(splashX + Math.cos(angle) * radius,
            splashY + Math.sin(Math.PI * progress) * (0.041 + (index % 2) * 0.02),
            spoutZ + Math.sin(angle) * radius);
        });
      }

      if (lives === 0) return;
      const startX = cup.position.x;
      cup.position.x += clamp(taps[lane] - startX, -CUP_SPEED * dt, CUP_SPEED * dt);

      if (!drop.visible) {
        untilDrop -= dt;
        if (untilDrop <= CUE_SECONDS) indicators[source].material = lit;
        if (untilDrop > 0) return;
        fallTime = 0;
        aboveRim = true;
        drop.position.set(taps[source], NOZZLE - DROP_RADIUS, spoutZ);
        drop.visible = true;
        return;
      }

      const previousY = drop.position.y;
      fallTime += dt;
      drop.position.y = NOZZLE - DROP_RADIUS - 0.05 * fallTime - DROP_GRAVITY * fallTime * fallTime / 2;
      if (aboveRim && drop.position.y <= RIM) {
        aboveRim = false;
        const contact = clamp((previousY - RIM) / (previousY - drop.position.y), 0, 1);
        const cupAtContact = THREE.MathUtils.lerp(startX, cup.position.x, contact);
        if (Math.abs(cupAtContact - drop.position.x) <= CUP_OPENING - DROP_RADIUS * 0.5) {
          resolveDrop(true);
          return;
        }
      }
      if (drop.position.y <= 0.025) resolveDrop(false);
    },
  };
};
