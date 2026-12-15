import assert from "node:assert/strict";
import test from "node:test";
import { OFFICE_FLOOR_IDS } from "../../shared/constants";
import { ELEVATOR, SPAWNS, isWalkable } from "../../shared/world";
import { advanceVisit, answerTraining, createVisit, onPath, TRAINING } from "../../shared/security";
import { escortPath } from "./SecurityRoute";

test("guards reach reception and the aisles of each floor from the elevator", () => {
  for (const floor of OFFICE_FLOOR_IDS) {
    const destinations = floor === 1 ? [...SPAWNS] : [];
    for (let x = -9; x < 10; x += 2) {
      for (let z = -8; z <= 7; z += 2) {
        if (isWalkable(x, z, 0.35, floor)) destinations.push({ x, z });
      }
    }
    for (const {x, z} of destinations) {
      const path = escortPath(floor, x, z);
      assert.deepEqual(path[1], {x: ELEVATOR.landingX, z: ELEVATOR.z});
      const trip = createVisit(path, 120, 1000).escort!;
      const last = onPath(trip, trip.length);
      assert.ok(Math.hypot(last.x - x, last.z - z) < 0.25, JSON.stringify({floor, x, z, last}));
      for (let d = 0; d < trip.length; d += 0.05) {
        const p = onPath(trip, d);
        assert.ok(isWalkable(p.x, p.z, 0.2, floor), JSON.stringify({floor, x, z, p}));
      }
    }
  }
});

test("the room clock starts after pickup, training is sequential and the timeout always ends", () => {
  const visit = createVisit(escortPath(1, 0, 7.4), 120, 20);
  const { arrivesAt, endsAt } = visit;
  assert.equal(endsAt - arrivesAt, 120000);
  assert.ok(advanceVisit(visit, arrivesAt - 1)?.escort);
  assert.equal(answerTraining(visit, 0, 0, 22), false);
  const room = advanceVisit(visit, arrivesAt)!;
  assert.equal(room.escort, null);
  assert.equal(answerTraining(room, 0, 2, arrivesAt), false);
  assert.equal(answerTraining(room, 1, 1, arrivesAt), false);
  for (const [i, q] of TRAINING.entries()) {
    assert.equal(answerTraining(room, i, q.correct, arrivesAt), true);
    assert.equal(answerTraining(room, i, q.correct, arrivesAt), false);
  }
  assert.equal(advanceVisit(room, endsAt - 1)?.completed, TRAINING.length);
  assert.equal(advanceVisit(room, endsAt), undefined);
  assert.equal(advanceVisit(visit, endsAt + 1), undefined);
});
