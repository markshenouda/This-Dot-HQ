import * as THREE from "three";
import { DOOR_MS, onPath, type SecurityVisit } from "@shared/security";
import { isWalkable } from "@shared/world";
import type { FloorId } from "@shared/constants";
import { Avatar3D } from "./Avatar3D";

export function makeGuard(partner = false) {
  const avatar = new Avatar3D({
    name: partner ? "Security · Quinn" : "Security · Pat",
    look: {
      skin: partner ? 0xda9461 : 0x8f5236, hair: 0x211d1b, hairStyle: "buzz",
      mustache: partner, build: "broad", shirt: 0x4799ed,
      accent: 0x102444, pants: 0x172944, shoes: 0x10151e,
    },
  });
  avatar.dressGuard();
  return avatar;
}

const smooth = THREE.MathUtils.smoothstep;

/** One clock and one route for the three bodies, including for late observers. */
export class SecurityEscort {
  private guards = [makeGuard(), makeGuard(true)];
  private spoke = false;
  private readonly reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  focus = { x: 0, z: 0 };
  constructor(scene: THREE.Scene, readonly startedAt: number) {
    for (const guard of this.guards) scene.add(guard.root);
  }

  update(player: Avatar3D, visit: SecurityVisit, floor: FloorId, now: number, dt: number, time: number) {
    const route = visit.escort!;
    const { length, pickupAt, departAt } = route;
    const start = this.startedAt + DOOR_MS, finish = visit.arrivesAt - DOOR_MS;
    const outbound = now < pickupAt;
    const returning = now > departAt;
    const turn = smooth(now, pickupAt, departAt - 450);
    const grip = smooth(now, departAt - 600, departAt);
    const at = length * THREE.MathUtils.clamp(outbound ? (now - start) / (pickupAt - start)
      : (finish - now) / (finish - departAt), 0, 1);
    const center = onPath(route, at);
    const before = onPath(route, at - 0.45), after = onPath(route, at + 0.45);
    const heading = Math.atan2(after.x - before.x, after.z - before.z);
    const angle = heading + Math.PI;
    const pickup = route.path[route.path.length - 1];
    const threshold = 0.74 * (1 - smooth(now, start - 220, start + 130) + smooth(now, finish - 140, finish + 240));
    player.setPosition(returning ? center.x + threshold : pickup.x, returning ? center.z : pickup.z);
    player.setMoving(false);
    player.setTargetAngle(angle);
    player.tick(dt, time);
    if (grip) player.dragged(angle, grip, now);
    // Only the escorted player's camera uses this focus point.
    this.focus = this.reduced ? { x: player.x, z: player.z } : center;
    if (!this.spoke && now >= pickupAt - 280 && now < departAt) {
      this.guards[0].showBubble("You’re coming with us.", departAt - now + 450);
      this.spoke = true;
    }

    for (const [i, guard] of this.guards.entries()) {
      const side = i === 0 ? -1 : 1;
      // Stagger the pair through narrow aisles instead of pushing them through desks.
      let { x, z } = onPath(route, at + side * 0.6);
      for (const width of [0.78, 0.66, 0.51, 0.32, 0]) {
        const lead = width < 0.6 ? side * 0.61 : 0.31 * grip;
        const testX = center.x + side * width * Math.cos(angle) + lead * Math.sin(angle);
        const testZ = center.z - side * width * Math.sin(angle) + lead * Math.cos(angle);
        if (at < 0.8 || isWalkable(testX, testZ, 0.23, floor)) {
          x = testX; z = testZ;
          break;
        }
      }
      if (at < 0.9) z = center.z + (z - center.z) * (0.82 + smooth(at, 0.15, 0.9) * 0.18);
      guard.setPosition(x + threshold, z);
      guard.setMoving(outbound || returning);
      guard.setTargetAngle(heading + Math.PI * turn);
      guard.tick(dt, time);
      if (grip) guard.holdArm(player, side, angle, grip);
    }
    return Math.max(
      smooth(now, this.startedAt, start - 100) * (1 - smooth(now, start + 300, start + 910)),
      smooth(now, finish - 1000, finish - 250) * (1 - smooth(now, finish + 100, visit.arrivesAt)),
    );
  }

  dispose() { for (const guard of this.guards) guard.destroy(); }
}
