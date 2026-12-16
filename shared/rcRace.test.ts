import assert from "node:assert/strict";
import test from "node:test";
import {
  RC_INPUT_TIMEOUT_MS, RC_TOP_SPEED, applyRcFrame, driveRcCar, rcFrame, shouldSendRcInput,
  type GroupRcView, type RcCarMotion,
} from "./rcRace";

const grid: GroupRcView = {
  id: "race", startsAt: 100, endsAt: 10000, phase: "countdown",
  racers: [1, 2].map(number => ({
    number, id: "driver-" + number, name: "Player " + number,
    x: 0, z: 0, heading: 0, speed: 0, steering: 0, slip: 0, lap: 0, gate: 0, bumps: 0, finishedAt: 0, retired: false,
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

test("race frames preserve a slide through prediction and clear it when grip returns", () => {
  const driveAck = { inputAt: 1727000000102.25, simulatedMs: 91 };
  const drifting = { ...grid, racers: [
    { ...grid.racers[0], slip: -0.1953, driveAck },
    { ...grid.racers[1], slip: 0.134 },
  ] };
  const updated = applyRcFrame(grid, JSON.parse(JSON.stringify(rcFrame(drifting))));
  assert.equal(updated.racers[0].slip, -0.195);
  assert.deepEqual(updated.racers[0].driveAck, driveAck);
  assert.equal(updated.racers[1].slip, 0.134);
  assert.equal(updated.racers[1].driveAck, undefined);
  const straight = rcFrame(grid);
  assert.equal(straight.cars[0].length, 11);
  assert.deepEqual(applyRcFrame(updated, straight).racers.map(car => car.slip), [0, 0]);
});

const straightCar = (speed = RC_TOP_SPEED): RcCarMotion =>
  ({ x: -2, z: -2.32, heading: Math.PI / 2, speed, steering: 0, slip: 0 });

function drive(car: RcCarMotion, frames: number, steer: number, throttle = 1) {
  for (let i = 0; i < frames; i++) driveRcCar(car, { throttle, steer }, 1 / 60);
}

test("brief corrections stay small, while a held turn slips and recovers progressively", () => {
  const car = straightCar();
  drive(car, 6, 1);
  drive(car, 18, 0);
  const degrees = car.heading * 180 / Math.PI - 90;
  assert.ok(degrees > 4 && degrees < 10);

  for (const direction of [-1, 1]) {
    const turn = straightCar();
    drive(turn, 22, direction);
    const before = { ...turn };
    drive(turn, 1, direction);
    const travel = Math.atan2(before.x - turn.x, before.z - turn.z);
    assert.ok((turn.heading - travel) * direction > 0.15);
    assert.ok(turn.slip * direction > 0.18 && turn.slip * direction < 0.28);
    drive(turn, 2, 0);
    assert.ok(turn.slip * direction > 0.1);
    drive(turn, 32, 0);
    assert.ok(Math.abs(turn.slip) < 0.005);
  }
});

test("lifting tightens the line, and slow turns, braking to a stop and reverse retain grip", () => {
  const power = straightCar(), lift = straightCar();
  drive(power, 30, 1);
  drive(lift, 30, 1, 0);
  assert.ok(lift.x > power.x && lift.speed < power.speed);
  assert.ok(lift.slip < power.slip);
  drive(power, 20, 1, -1);
  assert.ok(power.speed <= 0);
  assert.equal(power.slip, 0);
  const slow = straightCar(1);
  drive(slow, 24, 1, 0.25);
  assert.equal(slow.slip, 0);
  const reverse = straightCar(-1);
  drive(reverse, 15, 1, -1);
  assert.ok(reverse.heading < Math.PI / 2);
  assert.equal(reverse.slip, 0);
});

test("held RC controls refresh well before expiry and a release never waits for the next refresh", () => {
  const idle = { throttle: 0, steer: 0 };
  const forward = { throttle: 1, steer: 0 };
  const left = { throttle: 1, steer: 1 };
  assert.equal(shouldSendRcInput(idle, idle, Infinity), false);
  assert.equal(shouldSendRcInput(forward, idle, Infinity), true);
  assert.equal(shouldSendRcInput(forward, forward, 300), false);
  assert.equal(shouldSendRcInput(forward, forward, RC_INPUT_TIMEOUT_MS / 2), true);
  assert.equal(shouldSendRcInput(left, forward, 60), true);
  assert.equal(shouldSendRcInput(forward, left, 1), true);
  assert.equal(shouldSendRcInput(idle, forward, 1), true);
});

test("RC joystick motion coalesces noisy samples against the last successful send", () => {
  const sent = { throttle: 0.6, steer: 0.3 };
  assert.equal(shouldSendRcInput({ ...sent, steer: 0.31 }, sent, 150), false);
  assert.equal(shouldSendRcInput({ ...sent, steer: 0.01 }, { ...sent, steer: 0 }, 150), false);
  assert.equal(shouldSendRcInput({ ...sent, steer: 0.4 }, sent, 50), false);
  assert.equal(shouldSendRcInput({ ...sent, steer: 0.4 }, sent, 100), true);
  assert.equal(shouldSendRcInput({ ...sent, throttle: -0.6 }, sent, 60), true);
});
