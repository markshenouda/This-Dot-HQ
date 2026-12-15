import assert from "node:assert/strict";
import test from "node:test";
import { applyRcFrame, rcFrame, type GroupRcView } from "./rcRace";

const grid: GroupRcView = {
  id: "race", startsAt: 100, endsAt: 10000, phase: "countdown",
  racers: [1, 2].map(number => ({
    number, id: "driver-" + number, name: "Player " + number,
    x: 0, z: 0, heading: 0, speed: 0, steering: 0, lap: 0, gate: 0, bumps: 0, finishedAt: 0, retired: false,
  })),
};

test("compact frames preserve ranking, finish and exact input acknowledgements across overtakes", () => {
  const ack = { inputAt: 1735101123456.875, simulatedMs: 37 };
  const race: GroupRcView = { ...grid, phase: "racing", racers: [
    { ...grid.racers[1], x: -2.12345, z: 1.0099, lap: 3, bumps: 2, finishedAt: 9213.625, driveAck: ack },
    { ...grid.racers[0], speed: 1.4, heading: -1.212, steering: 0.123, gate: 2 },
  ] };
  const frame = JSON.parse(JSON.stringify(rcFrame(race)));
  const result = applyRcFrame(grid, frame);
  assert.deepEqual(result, { ...race, racers: [{ ...race.racers[0], x: -2.123, z: 1.01 }, { ...race.racers[1], driveAck: undefined }] });
  assert.equal(grid.racers[0].speed, 0);
  assert.equal(race.racers[0].x, -2.12345);
});

test("a stale frame or unknown car cannot replace a new grid", () => {
  assert.equal(applyRcFrame(grid, rcFrame({ ...grid, id: "old" })), grid);
  const frame = rcFrame(grid);
  frame.cars[1][0] = 3;
  assert.equal(applyRcFrame(grid, frame), grid);
});
