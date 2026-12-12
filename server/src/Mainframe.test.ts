import assert from "node:assert/strict";
import test from "node:test";
import { DISCO_FLOOR, type FloorId } from "../../shared/constants";
import { MAINFRAME, REDACTED, redactConsoleText } from "../../shared/mainframe";
import { advanceMainframe, createMainframe, measureLoad, readMainframe } from "./Mainframe";

const player = (floor: FloorId, usingComputer = false) => ({ connected: true, floor, usingComputer });
const empty = measureLoad([]);
const busy = measureLoad(Array.from({ length: 90 }, (_, i) => player(1, i < 12)));

test("only connected sessions consume resources and nonpublic traffic has no location metadata", () => {
  const load = measureLoad([player(0), player(1, true), player(DISCO_FLOOR), { ...player(2, true), connected: false }]);
  const report = readMainframe(createMainframe(0), load);
  assert.equal(report.sessions, 3);
  assert.equal(report.desktops, 1);
  assert.deepEqual(report.ports, { B1: 1, F1: 1, F2: 0, F3: 0, [REDACTED]: 1 });
  assert.doesNotMatch(JSON.stringify(report), /floor|disco|dance|"9":/i);
  assert.equal(redactConsoleText("DOT-9: Floor 9, F9, 9F, Floor Nine, Hump Day Disco"),
    "DOT-9: " + Array(5).fill(REDACTED).join(", "));
  assert.equal(redactConsoleText("DOT-9 · B1 · Floor 1 · CPU 9%"), "DOT-9 · B1 · Floor 1 · CPU 9%");
  assert.equal(redactConsoleText("Level 09, FLOOR: Nine, ninth floor, Hump-Day Disco, F-09"),
    Array(5).fill(REDACTED).join(", "));
  assert.equal(redactConsoleText("elevator to 9"), "elevator " + REDACTED);
  assert.equal(redactConsoleText("Elevator   9 trips · Access 9 granted"), "Elevator   9 trips · Access 9 granted");
});

test("fixed steps are independent of update frequency, partial seconds and checkpoint boundaries", () => {
  let split = createMainframe(250);
  const uninterrupted = createMainframe(250);
  advanceMainframe(uninterrupted, 120_890, busy);
  for (let now = 250; now < 120_890; now += 173) {
    advanceMainframe(split, now, busy);
    if (now === 17_550) split = JSON.parse(JSON.stringify(split));
  }
  advanceMainframe(split, 120_890, busy);
  assert.equal(split.sampledAt, 120_250);
  advanceMainframe(split, 100, empty);
  assert.deepEqual(split, uninterrupted);
  assert.equal(split.completed, split.archivedMiB + split.journalMiB);
  assert.equal(split.completed + split.pending + split.overflow, 120 * (8 + 90 * 2 + 12 * 16));
  assert.equal(split.journalMiB, MAINFRAME.journalMiB);
});

test("an idle machine accounts for a year of sleep and automatically rotates tapes", () => {
  const machine = createMainframe(0);
  const year = 365 * 24 * 3600;
  advanceMainframe(machine, year * 1000, empty);
  assert.equal(machine.completed, year * 8);
  assert.equal(machine.archivedMiB, machine.completed);
  assert.equal(readMainframe(machine, empty).tapeUsedMiB, machine.completed % MAINFRAME.cartridgeMiB);
});

test("desktop traffic increases work, memory, fan speed, temperature and power", () => {
  const machine = createMainframe(0);
  const base = readMainframe(machine, measureLoad([player(1)]));
  const desktop = measureLoad([player(1, true)]);
  advanceMainframe(machine, 30_000, desktop);
  const office = readMainframe(machine, desktop);
  for (const field of ["cpuPercent", "usedMiB", "fanPercent", "temperatureC", "watts", "networkMbps", "ioMiBps"] as const)
    assert.ok(office[field] > base[field], field);
  machine.hardware.fans = 0;
  advanceMainframe(machine, 90_000, busy);
  const hot = readMainframe(machine, busy);
  assert.equal(hot.throttled, true);
  assert.ok(hot.cpuPercent <= 50);
  assert.equal(hot.fanPercent, 0);
  machine.hardware.fans = 2;
  advanceMainframe(machine, 300_000, empty);
  assert.equal(readMainframe(machine, empty).throttled, false);
  assert.equal(machine.pending, 0);
});

test("RAM, network, channels and tape independently limit throughput and recover without losing buffered writes", () => {
  const machine = createMainframe(0);
  const hw = machine.hardware;
  const report = () => readMainframe(machine, busy);
  hw.memoryBanks = 1;
  assert.equal(report().usedMiB, report().memoryMiB);
  assert.equal(report().cpuPercent, 0);
  hw.memoryBanks = 4;
  hw.networkLinks = 1;
  assert.equal(report().networkMbps, MAINFRAME.networkMbps / 2);
  hw.networkLinks = 2;
  hw.channelA = false;
  assert.equal(report().ioMiBps, MAINFRAME.channelMiBps);
  hw.channelB = false;
  advanceMainframe(machine, 1000, busy);
  assert.equal(machine.completed, 0);
  assert.ok(machine.pending > 0);
  hw.channelA = hw.channelB = true;
  hw.tapeMounted = false;
  advanceMainframe(machine, 60_000, busy);
  assert.equal(machine.journalMiB, MAINFRAME.journalMiB);
  assert.equal(machine.archivedMiB, 0);
  assert.equal(report().ioMiBps, 0);
  hw.tapeMounted = true;
  advanceMainframe(machine, 300_000, empty);
  assert.equal(machine.pending, 0);
  assert.equal(machine.completed, machine.archivedMiB);
});

test("battery runtime tracks actual draw, then power loss stalls work until mains recharge", () => {
  const machine = createMainframe(0);
  machine.hardware.mains = false;
  const battery = readMainframe(machine, empty);
  assert.equal(battery.power, "battery");
  assert.ok(battery.batterySeconds > readMainframe(machine, busy).batterySeconds);
  advanceMainframe(machine, 1000, empty);
  assert.equal(machine.batteryWs, MAINFRAME.batteryWh * 3600 - battery.watts);
  advanceMainframe(machine, 4_000_000, empty);
  const stopped = readMainframe(machine, empty);
  assert.equal(stopped.power, "offline");
  assert.equal(stopped.watts, 0);
  advanceMainframe(machine, 5_000_000, empty);
  assert.equal(machine.completed, stopped.completed);
  machine.hardware.mains = true;
  advanceMainframe(machine, 9_000_000, empty);
  assert.equal(readMainframe(machine, empty).batteryPercent, 100);
  assert.equal(machine.pending, 0);
});
