import assert from "node:assert/strict";
import test from "node:test";
import { DISCO_FLOOR } from "../../shared/constants";
import { SERVER_RACKS } from "../../shared/maintenance";
import { createCluster } from "./Operations";
import { readEquipment } from "../../shared/serverRoom";
import { buildingStatus } from "./Building";
import { advanceSystem, createDotOS, partitionLoad, serverRoomView } from "./DotOS";
import { runDotCommand } from "./DotShell";
import { createMainframe, measureLoad, readMainframe } from "./Mainframe";

function setup() {
  const machine = createMainframe(0);
  const os = createDotOS(0);
  const {cabinet} = createCluster(0);
  const load = measureLoad([{ connected: true, usingComputer: true, floor: DISCO_FLOOR }]);
  const tick = (now: number) => advanceSystem(machine, os, now, load);
  tick(3000);
  const reading = () => readMainframe(machine, load, partitionLoad(os));
  const room = () => serverRoomView(os, machine.hardware, reading());
  const all = (now = machine.sampledAt) => readEquipment(room(), buildingStatus(os.system), cabinet);
  const device = (label: string, now?: number) => all(now).find(r => r.device.label === label)!;
  const cmd = (line: string) => runDotCommand(os, reading(), { id: "private-id", name: "private-owner" },
    { line, cwd: "/work" }, machine.sampledAt);
  return { all, device, machine, os, cmd, tick, cabinet, room };
}

test("every cabinet has one physical location and only aggregate readings", () => {
  const { all, room, device, cmd } = setup();
  cmd("write private-path private-content");
  cmd("submit verify");
  assert.equal(device("A01").state, "normal");
  assert.equal(device("B03").status, "Live");
  assert.equal(room().files, 1);
  assert.equal(room().running, 1);
  const units = all();
  assert.equal(new Set(units.map(r => r.device.id)).size, 18);
  assert.deepEqual(units.slice(0, 14).map(r => r.device.id), SERVER_RACKS.map(r => r.id));
  assert.ok(units.every(r => r.fraction >= 0 && r.fraction <= 1));
  assert.doesNotMatch(JSON.stringify([room(), units]), /private-|ports|events|floor nine|disco/i);
});

test("stopping a worker, holding a job and halting OPS never take SYSTEM down", () => {
  const { cmd, device, room, tick } = setup();
  cmd("submit verify");
  assert.equal(device("B06").value, "1 / 2");
  cmd("service spooler stop");
  assert.equal(device("B06").status, "Stopped");
  assert.equal(room().waiting, 1);
  cmd("hold 1");
  cmd("service spooler start");
  assert.equal(room().held, 1);
  assert.equal(device("B06").value, "0 / 2");
  cmd("shutdown confirm");
  tick(4000);
  assert.equal(device("B01").status, "halted");
  assert.equal(device("B04").status, "Live");
  assert.equal(device("B03").status, "Live");
});

test("cabinet and cooling indicators reflect lost links, media, cooling and supply", () => {
  const { machine, device, tick } = setup();
  Object.assign(machine.hardware, { fans: 1, channelB: false, mains: false, tapeMounted: false });
  tick(4000);
  assert.equal(device("A03").status, "Linked");
  assert.equal(device("A04").fraction, 0);
  assert.equal(device("A04").state, "fault");
  assert.equal(device("C02").status, "Stopped");
  assert.ok(device("C01").fraction > 0);
  assert.equal(device("UPS").status, "battery");
  assert.equal(device("A07").status, "Ejected");
  machine.batteryWs = 0;
  tick(5000);
  assert.equal(device("C01").fraction, 0);
  assert.equal(device("A01").status, "Offline");
  assert.equal(device("B03").status, "Live");
});
