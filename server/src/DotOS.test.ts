import assert from "node:assert/strict";
import test from "node:test";
import { DISCO_FLOOR } from "../../shared/constants";
import { advanceSystem, createDotOS, dotOSView, MAX_FILES, partitionLoad, processes } from "./DotOS";
import { runDotCommand } from "./DotShell";
import { createMainframe, measureLoad, readMainframe } from "./Mainframe";

const operator = { id: "private-user-id", name: "Anna" };
const other = { id: "private-other-id", name: "Bea" };
const load = measureLoad([{ connected: true, usingComputer: false, floor: DISCO_FLOOR }]);

function setup(boot = true) {
  const os = createDotOS(0);
  const machine = createMainframe(0);
  const tick = (now: number) => advanceSystem(machine, os, now, load);
  const read = () => readMainframe(machine, load, partitionLoad(os));
  const cmd = (line: string, actor = operator, cwd = "/work") =>
    runDotCommand(os, read(), actor, { line, cwd }, machine.sampledAt);
  if (boot) tick(3000);
  return { os, machine, tick, read, cmd };
}

test("OPS boots in stages, shuts down separately and preserves files and interrupted jobs", () => {
  const { os, machine, tick, cmd } = setup(false);
  assert.equal(os.phase, "post");
  assert.ok(cmd("submit report").error);
  tick(1000);
  assert.equal(os.phase, "mount");
  tick(2000);
  assert.equal(os.phase, "starting");
  tick(3000);
  assert.equal(os.phase, "online");
  assert.match(cmd("ps").text, /kernel.*\n.*vfs.*\n.*spooler/);
  cmd("write note persistent");
  cmd("submit report");
  tick(6000);
  const before = os.jobs[0].remaining;
  assert.ok(cmd("shutdown").error);
  assert.equal(os.phase, "online");
  cmd("shutdown confirm");
  tick(12_000);
  assert.equal(os.phase, "halted");
  assert.equal(processes(os).length, 0);
  assert.ok(cmd("ls").error);
  assert.equal(os.jobs[0].remaining, before);
  cmd("boot");
  tick(15_000);
  assert.equal(os.phase, "online");
  assert.equal(cmd("cat note").text, "persistent");
  tick(25_000);
  assert.match(cmd("output 1").text, /CPU/);
  assert.equal(machine.startedAt, 0);
  assert.equal(os.bootedAt, 12_000);
});

test("scheduling consumes physical resources, survives a checkpoint and respects hardware stalls", () => {
  const { os, machine, cmd, read, tick } = setup();
  const idle = read();
  cmd("config slots 1");
  cmd("submit report");
  cmd("submit verify");
  assert.equal(os.jobs[1].status, "queued");
  assert.ok(read().cpuPercent > idle.cpuPercent && read().usedMiB > idle.usedMiB);
  machine.hardware.channelA = machine.hardware.channelB = false;
  tick(10_000);
  assert.equal(os.jobs[0].remaining, 240);
  machine.hardware.channelA = true;
  tick(11_000);
  assert.ok(os.jobs[0].remaining > 216 && os.jobs[0].remaining < 240);
  machine.hardware.channelB = true;
  const restored = JSON.parse(JSON.stringify({ machine, os }));
  tick(100_000);
  for (let now = 11_000; now <= 100_000; now += 1000) advanceSystem(restored.machine, restored.os, now, load);
  assert.deepEqual({ machine, os }, restored);
  assert.equal(os.jobs[1].status, "done");
  assert.match(cmd("cat /spool/2").text, /checksum/);
  assert.equal(read().cpuPercent, idle.cpuPercent);
});

test("delayed work, holds, cancellation and service dependencies control real workers", () => {
  const { os, cmd, tick } = setup();
  cmd("submit backup 10");
  cmd("service archive stop");
  tick(12_000);
  assert.equal(os.jobs[0].status, "scheduled");
  tick(13_000);
  assert.equal(os.jobs[0].status, "queued");
  cmd("service archive start");
  tick(14_000);
  assert.equal(os.jobs[0].status, "running");
  assert.ok(cmd("cancel 1", other).error);
  cmd("hold 1");
  assert.equal(os.jobs[0].pid, null);
  const held = os.jobs[0].remaining;
  tick(50_000);
  assert.equal(os.jobs[0].remaining, held);
  cmd("release 1");
  cmd("service spooler stop");
  assert.equal(os.jobs[0].status, "queued");
  cmd("service spooler start");
  assert.equal(os.jobs[0].status, "running");
  cmd("cancel 1");
  assert.ok(cmd("release 1").error);
  assert.equal(os.jobs[0].pid, null);
  assert.equal(os.backup, null);
});

test("virtual paths, ownership, backup, restore and indexing are shared safely", () => {
  const { cmd, tick } = setup();
  assert.ok(cmd("write ../../sys/version nope").error);
  assert.ok(cmd("rm /work").error);
  cmd("mkdir team");
  const dir = cmd("cd ./team").cwd;
  assert.equal(dir, "/work/team");
  cmd("write notes first", operator, dir);
  cmd("append team/notes second");
  assert.equal(cmd("cat team/notes", other).text, "first\nsecond");
  assert.ok(cmd("write team/notes nope", other).error);
  assert.ok(cmd("rm team").error);
  cmd("submit backup");
  cmd("submit index");
  tick(40_000);
  assert.equal(cmd("find notes").text, "/work/team/notes");
  cmd("rm team/notes");
  assert.ok(cmd("restore team/notes", other).error);
  cmd("restore team/notes");
  assert.equal(cmd("cat /tape/team/notes").text, "first\nsecond");
  cmd("cp team/notes copy");
  assert.equal(cmd("cat copy").text, "first\nsecond");
});

test("a staged update takes effect on reboot, with no duplicate installation", () => {
  const { os, cmd, tick } = setup();
  assert.ok(cmd("config slots 3").error);
  cmd("submit update");
  assert.ok(cmd("submit update").error);
  tick(40_000);
  assert.equal(os.release, "1.0");
  assert.ok(os.updateReady);
  cmd("reboot confirm");
  tick(44_000);
  assert.equal(os.release, "1.1");
  cmd("config slots 3");
  assert.equal(os.slots, 3);
  assert.match(cmd("cat /etc/scheduler.conf").text, /slots=3/);
});

test("backup blocks on a missing tape and recovers after loss of mains and UPS power", () => {
  const { os, machine, cmd, tick } = setup();
  cmd("write log recoverable");
  cmd("backup");
  tick(5000);
  const remaining = os.jobs[0].remaining;
  machine.hardware.tapeMounted = false;
  tick(20_000);
  assert.equal(os.jobs[0].status, "queued");
  assert.equal(os.jobs[0].remaining, remaining);
  assert.match(cmd("diagnose").text, /Tape not mounted/);
  assert.ok(cmd("ls /tape").error);
  machine.hardware.mains = false;
  machine.batteryWs = 0;
  tick(25_000);
  assert.equal(os.phase, "power-off");
  machine.hardware.mains = true;
  machine.hardware.tapeMounted = true;
  tick(30_000);
  assert.equal(os.phase, "online");
  tick(63_000);
  assert.equal(cmd("cat /tape/log").text, "recoverable");
});

test("private sources, contents and identity keys stay out of shared telemetry and shell echoes", () => {
  const { os, cmd } = setup();
  assert.match(cmd("network").text, /\[REDACTED\]\s+1 connected/);
  assert.doesNotMatch(cmd("write note Floor nine").input, /floor nine/i);
  assert.equal(cmd("cat note").text, "[REDACTED]");
  cmd("write second valuable-content");
  cmd("submit report", { ...other, name: "Disco" });
  assert.doesNotMatch(JSON.stringify(dotOSView(os)), /valuable-content|private-|disco|floor|dance/i);
  assert.ok(cmd("submit constructor").error);
  assert.ok(cmd("a".repeat(321)).error);
  assert.ok(cmd("cat /etc/passwd").error);
});

test("bounded queues, files and log history stay bounded after long idle catch-up", () => {
  const { os, cmd, tick } = setup();
  for (let i = 0; i < MAX_FILES; i++) assert.ok(!cmd("write record-" + i + " data").error);
  assert.ok(cmd("write overflow no").error);
  for (let i = 0; i < 30; i++) {
    cmd("submit report");
    cmd("cancel " + (i + 1));
  }
  assert.equal(os.jobs.length, 24);
  assert.equal(os.events.length, 48);
  for (let i = 0; i < 3; i++) cmd("submit report 3600");
  assert.ok(cmd("submit report").error);
  tick(365 * 24 * 3600_000);
  assert.equal(os.jobs.at(-1)?.status, "done");
  const { spool } = dotOSView(os);
  assert.equal(spool[0].id, os.jobs.at(-1)?.id);
  assert.ok(spool.length <= 6);
  assert.ok(spool.every(job => !("owner" in job) && !("output" in job)));
});
