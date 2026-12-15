import assert from "node:assert/strict";
import test from "node:test";
import { BASEMENT_FLOOR, PLAYER_RADIUS } from "./constants";
import { EQUIPMENT } from "./serverRoom";
import { OPERATIONS, REAR } from "./serverLayout";
import { POWER_PANEL, DISK_ARRAY } from "./serverLayout";
import { ELEVATOR, OFFICE, OFFICE_LEVELS, SPAWNS, circleIntersectsRect, distance, isWalkable, nearestStation } from "./world";

test("circleIntersectsRect covers overlap, edge contact and clearance", () => {
  const rect = { x: 0, z: 0, w: 2, d: 2 };
  assert.equal(circleIntersectsRect(1, 1, 0.2, rect), true);
  assert.equal(circleIntersectsRect(2.4, 1, 0.5, rect), true);
  assert.equal(circleIntersectsRect(3, 1, 0.5, rect), false);
  assert.equal(circleIntersectsRect(-0.5, -0.5, 0.5, rect), false);
});

test("isWalkable keeps the elevator landing inside and rejects the outside", () => {
  assert.equal(isWalkable(ELEVATOR.landingX, ELEVATOR.z), true);
  assert.equal(isWalkable(OFFICE.minX - 0.5, 0), false);
  assert.equal(isWalkable(0, OFFICE.maxZ + 0.5), false);
});

test("a full team can arrive at reception without overlapping each other or furniture", () => {
  assert.ok(SPAWNS.length >= 24);
  for (const [i, spot] of SPAWNS.entries()) {
    assert.ok(isWalkable(spot.x, spot.z, PLAYER_RADIUS));
    for (const other of SPAWNS.slice(0, i)) {
      assert.ok(distance(spot.x, spot.z, other.x, other.z) >= PLAYER_RADIUS * 2);
    }
  }
});

test("distance is plain euclidean", () => {
  assert.equal(distance(0, 0, 3, 4), 5);
  assert.equal(distance(-2, -2, -2, -2), 0);
});

test("B1 has a continuous route from the lift to every walk-up panel and repair point", () => {
  const walk = (x: number, z: number) => isWalkable(x, z, PLAYER_RADIUS, BASEMENT_FLOOR);
  assert.equal(walk(0, REAR.z), false);
  // Explore at sub-player resolution without rounding any test target into a wall.
  const step = 0.2;
  const seen = new Set<string>();
  const open = [[0, 0]];
  const key = (i: number, j: number) => i + "," + j;
  for (const [i, j] of open) {
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (seen.has(key(a, b)) || !walk(ELEVATOR.landingX + a * step, ELEVATOR.z + b * step)) continue;
      seen.add(key(a, b));
      open.push([a, b]);
    }
  }
  function reachable(x: number, z: number) {
    assert.ok(walk(x, z));
    assert.ok(seen.has(key(Math.round((x - ELEVATOR.landingX) / step), Math.round((z - ELEVATOR.z) / step))));
    return nearestStation(x, z, BASEMENT_FLOOR)?.station.id;
  }
  for (const unit of EQUIPMENT) {
    assert.equal(reachable(unit.approachX, unit.approachZ), "inspect:" + unit.id, unit.label);
  }
  assert.equal(OPERATIONS.length, 6);
  for (const desk of OPERATIONS) assert.equal(reachable(desk.x, desk.z), desk.id);
  assert.ok(OFFICE_LEVELS[BASEMENT_FLOOR].stations.every(s => s.icon !== "game"));
  for (let z = -4.9; z < 7; z += step) assert.ok(walk(0, z));
  assert.equal(reachable(DISK_ARRAY.x, DISK_ARRAY.approachZ), "inspect:server-rack-0-4");
  assert.equal(reachable(POWER_PANEL.x, POWER_PANEL.approachZ), "inspect:breaker-panel");
  assert.equal(reachable(ELEVATOR.landingX, ELEVATOR.z), "elevator");
});
