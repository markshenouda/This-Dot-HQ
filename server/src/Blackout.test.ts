import { test } from "node:test";
import assert from "node:assert/strict";
import { BlackoutRace, execute, updateSession, type Session } from "./Blackout";
import { EventStandings, type RecordGame } from "./EventStandings";
import { operate, progress } from "./Operations";
import { BLACKOUT_MS, elapsed, type Control, type DeviceLabel } from "../../shared/blackout";
import { eventRoundCoins, formatEventScore } from "../../shared/eventStandings";
import type { Scenario } from "../../shared/defense";

function round(scored = true, scenario?: Scenario) {
  const winners: string[] = [];
  const race = new BlackoutRace((profileId) => {
    winners.push(profileId);
    return true;
  });
  const board = new EventStandings();
  const record: RecordGame = (game, id, time, score, rows) =>
    board.record(
      game,
      id,
      time,
      score,
      rows.map((r) => ({ ...r, profileId: r.id })),
    );
  const host = (action: "start-blackout" | "end-blackout" | "cancel-blackout" | "extend-blackout", now = 5000) =>
    race.host({ action, runId: "test" }, now, record, () => "test");
  race.host({ action: "trigger-blackout", scored, scenario }, 1000, record, () => "test");
  assert.equal(race.enter({ id: "a", name: "A" }), undefined);
  assert.equal(host("start-blackout"), true);
  const enter = (id: string) => race.enter({ id, name: id })!;
  return { race, board, host, record, enter, winners };
}
function command(s: Session, line: string, now = 5000) {
  return execute(s.cluster, s.os, s.machine, updateSession(s, now), s, { cwd: "/work", line }, now, s.hints);
}
function panel(s: Session, device: DeviceLabel, control: Control) {
  return operate(s.cluster, s.machine, { action: "hardware", device, control });
}
function restore(s: Session, tag = "4.7") {
  command(s, "queue pause");
  panel(s, "B06", "feed");
  panel(s, "P04", "power");
  panel(s, "B05", "door");
  panel(s, "B05", "drive");
  panel(s, "A05", "spare");
  panel(s, "B05", "drive");
  panel(s, "B05", "door");
  panel(s, "P04", "power");
  panel(s, "B06", "reset");
  panel(s, "B06", "feed");
  for (const line of [
    "journal restore",
    "reconcile J42",
    "reconcile J44",
    "deploy " + tag,
    "queue replay",
    "queue resume",
    "monitor origin",
  ])
    assert.equal(command(s, line).error, false, line);
  assert.equal(progress(s.cluster, s.os), 6);
  assert.equal(command(s, "verify-live").verified, true);
}

test("Blackout evidence agrees across private tools and safe shell filters", () => {
  const { enter } = round();
  const a = enter("a"),
    b = enter("b");
  assert.deepEqual(a.cluster, b.cluster);
  assert.match(command(a, "probe mobile").text, /absent/);
  assert.match(command(a, "trace | grep HQ-815 | wc -l").text, /1/);
  assert.match(command(a, "ledger | grep HQ-815 | wc -l").text, /2/);
  assert.equal(command(a, "verify-live").verified, false);
  assert.match(panel(a, "B05", "drive"), /isolate/);
  assert.match(panel(a, "B05", "feed"), /Unknown control/);
  assert.match(command(a, "write foo private").text, /Saved/);
  assert.equal(command(b, "cat foo").error, true);
  command(a, "hint");
  assert.equal(b.hints.length, 0);
  assert.equal(enter("a"), a);
  const copy = structuredClone(a);
  restore(copy, "4.9");
  assert.equal(command(b, "verify-live").error, true);
  assert.equal(command(a, "verify-live").error, true);
  panel(copy, "A07", "tape");
  assert.equal(command(copy, "verify-live").error, true);
  panel(copy, "A07", "tape");
  assert.equal(command(copy, "verify-live").verified, true);
});

test("the incident clock and original evidence survive a long investigation", () => {
  const s = round().enter("A");
  for (let n = 0; n < 50; n++) command(s, "probe mobile", 5000 + n * 1000);
  assert.equal(s.cluster.logs.length, 40);
  assert.match(command(s, "trace Northstar").text, /09:00/);
  assert.match(command(s, "trace | tail 1").text, /09:05:49/);
});

test("a reboot does not repair a bad deployment and sustained retries trip the worker again", () => {
  const s = round().enter("engineer");
  command(s, "reboot confirm");
  updateSession(s, 14000);
  assert.equal(s.os.phase, "online");
  assert.equal(s.cluster.release, "4.8");
  assert.equal(s.cluster.cabinet.drive, "fault");
  restore(s);
  command(s, "deploy 4.8", 15000);
  updateSession(s, 150000);
  assert.equal(s.cluster.cabinet.trip, true);
  assert.equal(command(s, "verify-live", 151000).verified, false);
});

test("a 100-player field has independent clocks, a single winner bonus and one unicorn", () => {
  const { race, board, host, enter, winners } = round();
  const players = Array.from({ length: 100 }, (_, i) => enter("P" + i));
  for (const p of players) updateSession(p, 905000);
  for (const p of players.slice(0, 3)) restore(p);
  race.verify(players[0], 905000);
  race.verify(players[1], 905000);
  assert.equal(race.deadline, 5000 + 20 * 60_000);
  assert.equal(host("extend-blackout", race.deadline - 1000), true);
  assert.equal(race.deadline, 5000 + BLACKOUT_MS + 300000);
  race.verify(players[2], 1205000);
  race.verify(players[0], 1305000);
  assert.equal(race.view.results.length, 0);
  assert.equal(race.active, true);
  assert.deepEqual(winners, []);
  assert.equal(host("end-blackout", 1405000), true);
  assert.equal(host("end-blackout", 1405100), false);
  assert.deepEqual(winners, ["P0"]);
  assert.equal(race.view.unicornAwarded, true);
  assert.equal(race.view.results.length, 100);
  assert.deepEqual(
    race.view.results.slice(0, 4).map((r) => r.coins),
    [121, 90, 65, 0],
  );
  assert.equal(race.view.results[0].name, "P0");
  assert.equal(race.view.results[3].time, null);
  assert.equal(board.profile("P0")?.prizeCoins, 121);
  assert.equal(board.canScore("blackout"), false);
  assert.equal(eventRoundCoins("blackout", 4, 1), 50);
  assert.equal(formatEventScore("blackout", 900007), "15:00.007");
  assert.equal(elapsed(1000, false), "00:01");
  assert.equal(race.entries.size, 0);
});

test("practice, deadline, cancellation and stale controls never grant extra prizes", () => {
  const { race, host, record, enter, board, winners } = round(false);
  const p = enter("P");
  restore(p);
  race.verify(p, 71000);
  const q = enter("Q");
  race.verify(q, race.deadline);
  assert.equal(q.time, null);
  race.finish(race.deadline, record);
  assert.equal(race.view.results[0].time, 66000);
  assert.equal(board.profile("P")?.prizeCoins, 0);
  assert.deepEqual(winners, []);
  assert.equal(board.canScore("blackout"), true);
  assert.equal(host("start-blackout"), false);
  const another = round();
  another.race.verify(another.enter("winner"), 9000);
  assert.equal(another.host("cancel-blackout", 10000), true);
  assert.deepEqual(another.winners, []);
  assert.equal(another.race.active, false);
  assert.equal(another.board.canScore("blackout"), true);
});

test("the deadline awards a unicorn only for a scored, verified recovery", () => {
  const unfinished = round();
  unfinished.enter("unfinished");
  unfinished.race.finish(unfinished.race.deadline, unfinished.record);
  assert.deepEqual(unfinished.winners, []);
  assert.equal(unfinished.board.canScore("blackout"), true);

  const complete = round();
  complete.race.verify(complete.enter("first"), 9000);
  complete.race.finish(complete.race.deadline, complete.record);
  assert.deepEqual(complete.winners, ["first"]);
});

test("team progress survives a checkpoint and pays active profiles once at timeout", () => {
  const { race, enter, record, board, winners } = round(true, "release");
  const team = enter("spectator");
  assert.deepEqual(race.admin(new Map()).objectives, { completed: 0, total: 5 });
  for (const id of ["one", "two", "one"]) race.recordOperator({ id, name: "Alex" });
  command(team, "monitor origin");
  command(team, "contain " + team.cluster.incident!.suspect);
  const resumed = new BlackoutRace();
  resumed.entries = structuredClone(race.entries);
  resumed.view = structuredClone(race.view);
  resumed.finish(resumed.deadline, record);
  assert.deepEqual(resumed.view.objectives, { completed: 2, total: 5 });
  assert.deepEqual(resumed.view.results.map(row => row.coins), [48, 48]);
  // A repeated settlement from the old checkpoint cannot pay a second time.
  race.finish(race.deadline, record);
  for (const id of ["one", "two"]) {
    const profile = board.profile(id)!;
    assert.equal(profile.prizeCoins, 48);
    assert.equal(profile.games["blackout-defense"]?.wins, 0);
    assert.equal(profile.games["blackout-defense"]?.recent[0].place, null);
  }
  assert.equal(board.profile("spectator"), undefined);
  assert.equal(board.canScore("blackout-defense"), false);
  assert.equal(board.canScore("blackout"), true);
  assert.deepEqual(winners, []);
});

test("practice, cancellation and zero progress leave the defense prize available", () => {
  for (const mode of ["practice", "cancel", "untouched"]) {
    const { race, enter, board, host } = round(mode !== "practice", "release");
    const team = enter("operator");
    race.recordOperator({ id: "operator", name: "Operator" });
    if (mode !== "untouched") command(team, "monitor origin");
    assert.ok(host(mode === "cancel" ? "cancel-blackout" : "end-blackout", 9000));
    assert.equal(board.canScore("blackout-defense"), true);
    assert.equal(board.profile("operator")?.prizeCoins ?? 0, 0);
    assert.equal(race.view.results[0]?.coins ?? 0, 0);
  }
});
