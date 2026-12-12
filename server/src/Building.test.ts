import assert from "node:assert/strict";
import test from "node:test";
import { BOARD_CAPACITY } from "../../shared/activities";
import { BASEMENT_FLOOR, DISCO_FLOOR, GROUND_FLOOR } from "../../shared/constants";

import {
  announce, buildingReport, buildingStatus, checkAccess, createBuilding, dispatchElevator, dotNetView,
  postNote, readPage, syncBuilding,
} from "./Building";
import { advanceSystem, createDotOS, dotOSView, partitionLoad } from "./DotOS";
import { runDotCommand } from "./DotShell";
import { createMainframe, measureLoad, readMainframe } from "./Mainframe";

const note = (id: string) => ({ id, author: "Sam", text: "Message " + id });
const desk = { name: "Lee", connected: true, usingComputer: true, floor: 1, seatId: "desk" } as const;
const active = { phase: "running", startedAt: 2000, runId: "host-1" } as const;

test("protected services charge machine transactions and remain live through OPS shutdown and hardware saturation", () => {
  const machine = createMainframe(0);
  const os = createDotOS(0);
  const load = measureLoad([]);
  const run = (line: string) => runDotCommand(os, readMainframe(machine, load, partitionLoad(os)),
    { id: "operator", name: "Lou" }, { line, cwd: "/work" }, machine.sampledAt);
  advanceSystem(machine, os, 3000, load);
  assert.match(run("services").text, /whiteboard +running.*SYSTEM\ndotnet +running.*SYSTEM/);
  for (const name of ["whiteboard", "dotnet", "elevator", "access", "announcements"]) assert.ok(run("service " + name + " stop").error);
  run("shutdown confirm");
  advanceSystem(machine, os, 5000, load);
  assert.equal(os.phase, "halted");
  assert.equal(postNote(os.system, machine, note("confidential")), "published");
  readPage(os.system, machine);
  assert.equal(machine.pending, 3);
  const completed = machine.completed;
  advanceSystem(machine, os, 6000, load);
  assert.equal(machine.completed - completed, 8 + 3);
  assert.equal(machine.pending, 0);
  assert.match(run("building").text, /1 published.*\n.*1 page read/);
  assert.doesNotMatch(JSON.stringify([dotOSView(os), run("building")]), /confidential|Sam/);
  machine.hardware.networkLinks = 0;
  advanceSystem(machine, os, 900_000, load);
  const overflow = machine.overflow;
  assert.equal(postNote(os.system, machine, note("still live")), "published");
  assert.equal(machine.overflow, overflow + 2);
  assert.equal(buildingStatus(os.system).cachedAt, null);
});

test("DotNet freezes public presence and awards only for the active blackout, including across a restore", () => {
  const players = new Map([
    ["a", desk], ["b", { ...desk, name: "Pat", floor: DISCO_FLOOR } as const], ["c", { ...desk, connected: false }],
  ]);
  const awards = [{ title: "Winner", winner: "Lee", detail: "Original" }];
  const machine = createMainframe(0);
  const system = createBuilding([note("legacy")]);
  assert.equal(dotNetView(system, new Map(), []), null);
  syncBuilding(system, machine, active, players, awards, 2000);
  postNote(system, machine, note("hidden"));
  const restored = structuredClone(system);
  players.delete("b");
  awards[0].detail = "New";
  const extended = { ...active, endsAt: 90000, fakeHealthyUntil: 80000 };
  assert.equal(syncBuilding(restored, machine, extended, players, awards, 6000), null);
  readPage(restored, machine);
  const cached = dotNetView(restored, players, awards)!;
  assert.deepEqual(cached.people.map((p) => p.floor), [1, null]);
  assert.equal(cached.awards[0].detail, "Original");
  assert.equal(machine.pending, 0);
  const status = buildingStatus(restored);
  assert.deepEqual(status, {
    mode: "blackout", cachedAt: 2000, queued: 1, published: 1, pageReads: 1, cacheHits: 1,
    trips: 0, grants: 0, denials: 0, announcements: 0, announcementQueued: false,
  });
  assert.doesNotMatch(JSON.stringify([cached, status, restored.board, buildingReport(restored)]), /hidden/);
  syncBuilding(restored, machine, { ...active, phase: "results" }, players, awards, 8000);
  const live = dotNetView(restored, players, awards)!;
  assert.equal(live.people.length, 1);
  assert.equal(live.awards[0].detail, "New");
  assert.deepEqual(restored.board, [note("legacy"), note("hidden")]);
});

test("repair, timeout, host stop and idle recovery all replay the bounded queue once in arrival order", () => {
  for (const phase of ["results", "idle"] as const) {
    const machine = createMainframe(0);
    const system = createBuilding([note("old")]);
    syncBuilding(system, machine, active, new Map(), [], 2000);
    const notes = Array.from({ length: BOARD_CAPACITY }, (_, i) => note(String(i)));
    for (const entry of notes) assert.equal(postNote(system, machine, entry), "queued");
    assert.equal(postNote(system, machine, note("extra")), "full");
    assert.deepEqual(system.board, [note("old")]);
    const ended = { ...active, phase };
    syncBuilding(system, machine, ended, new Map(), [], 4000);
    assert.equal(syncBuilding(system, machine, ended, new Map(), [], 4000), null);
    assert.deepEqual(system.board, notes);
    assert.equal(system.published, 1 + BOARD_CAPACITY);
    assert.equal(machine.pending, BOARD_CAPACITY * 2);
    assert.equal(system.incident, null);
  }
});

test("access checks and dispatch keep egress open during a blackout and never retain a private destination", () => {
  const machine = createMainframe(0);
  const system = createBuilding();
  assert.equal(checkAccess(system, machine, false), false);
  assert.equal(dispatchElevator(system, machine, false, 1, 2), null);
  assert.equal(system.trips, 0);
  assert.equal(dispatchElevator(system, machine, true, 2, DISCO_FLOOR)?.destination, DISCO_FLOOR);
  assert.equal(system.lastRoute, "F2 → [REDACTED]");
  assert.equal(machine.pending, 5);
  syncBuilding(system, machine, active, new Map(), [], 2000);
  assert.equal(checkAccess(system, machine, true), true);
  for (const to of [2, 3, DISCO_FLOOR] as const)
    assert.equal(dispatchElevator(system, machine, true, 1, to)?.destination, to);
  assert.equal(system.trips, 4);
  assert.equal(dispatchElevator(system, machine, true, DISCO_FLOOR, BASEMENT_FLOOR)?.route, "[REDACTED] → B1");
  assert.equal(dispatchElevator(system, machine, true, BASEMENT_FLOOR, GROUND_FLOOR)?.route, "B1 → F1");
  assert.equal(system.denials, 2);
  assert.equal(system.grants, 7);
  syncBuilding(system, machine, { ...active, phase: "idle" }, new Map(), [], 5000);
  assert.equal(dispatchElevator(system, machine, true, 1, 3)?.destination, 3);
  assert.equal(system.trips, 7);
});

test("host notices hold one private draft across restarts and get a full minute on recovery", () => {
  for (const phase of ["results", "idle"] as const) {
    const machine = createMainframe(0);
    const system = createBuilding();
    const send = { id: "first", text: "normal" };
    const held = { id: "second", text: "private draft" };
    assert.equal(announce(system, machine, send, 500, false), "sent");
    assert.deepEqual(system.notice, { ...send, until: 60500 });
    syncBuilding(system, machine, active, new Map(), [], 2000);
    assert.equal(announce(system, machine, held, 3000, false), "queued");
    assert.equal(announce(system, machine, send, 4000, false), "full");
    const restored = structuredClone(system);
    assert.equal(syncBuilding(restored, machine, active, new Map(), [], 5000), null);
    assert.equal(announce(restored, machine, { id: "urgent", text: "priority notice" }, 6000, true), "sent");
    assert.equal(restored.notice?.id, "urgent");
    assert.equal(buildingStatus(restored).announcementQueued, true);
    assert.doesNotMatch(JSON.stringify([buildingStatus(restored), buildingReport(restored)]), /private draft|priority notice/);
    const ended = { ...active, phase };
    syncBuilding(restored, machine, ended, new Map(), [], 250000);
    assert.deepEqual(restored.notice, { ...held, until: 310000 });
    assert.equal(syncBuilding(restored, machine, ended, new Map(), [], 251000), null);
    assert.equal(buildingStatus(restored).announcementQueued, false);
    assert.equal(restored.announcements, 3);
    assert.equal(machine.pending, 7);
  }
});
