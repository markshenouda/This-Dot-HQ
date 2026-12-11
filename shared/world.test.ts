import assert from "node:assert/strict";
import test from "node:test";
import { ELEVATOR, OFFICE, circleIntersectsRect, distance, isWalkable } from "./world";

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

test("distance is plain euclidean", () => {
  assert.equal(distance(0, 0, 3, 4), 5);
  assert.equal(distance(-2, -2, -2, -2), 0);
});
