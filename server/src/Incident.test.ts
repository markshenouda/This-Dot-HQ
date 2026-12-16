import assert from "node:assert/strict";
import { test } from "node:test";
import { cases, type Scenario } from "../../shared/defense";
import { BlackoutRace, execute, updateSession } from "./Blackout";
import { guide } from "./TannerGuide";
import { operate } from "./Operations";
import type { RecordGame } from "./EventStandings";
import type { DeviceLabel, Control } from "../../shared/blackout";

function round(scenario: Scenario = "release") {
  const game = new BlackoutRace();
  const record: RecordGame = () => {
    throw Error("Team mode cannot settle race coins");
  };
  const id = () => "seed-27";
  assert.ok(game.host({ action: "trigger-blackout", scenario, scored: false }, 0, record, id));
  assert.ok(game.host({ action: "start-blackout", runId: id() }, 1000, record, id));
  const s = game.enter({ id: "a", name: "Anna" })!;
  const c = s.cluster;
  const d = c.incident!;
  const run = (line: string, at = c.last, node?: "api-01") =>
    execute(
      c,
      s.os,
      s.machine,
      updateSession(s, at),
      { id: "a", name: "Anna" },
      { cwd: "/work", line, node },
      at,
      s.hints,
    );
  return { s, c, d, run, game, record };
}

test("The office can stay on emergency power indefinitely before the host starts the clock", () => {
  const game = new BlackoutRace();
  const runId = "briefing";
  const act = (input: Parameters<BlackoutRace["host"]>[0], at: number) =>
    game.host(
      input,
      at,
      () => {
        throw Error("Unexpected settlement");
      },
      () => runId,
    );
  assert.ok(act({ action: "trigger-blackout", scored: false, scenario: "release" }, 100));
  assert.equal(game.deadline, 0);
  assert.equal(game.enter({ id: "a", name: "Anna" }), undefined);
  game.advance(3_600_000);
  assert.equal(game.team, undefined);
  assert.equal(game.deadline, 0);
  assert.ok(act({ action: "start-blackout", runId }, 3_600_000));
  assert.equal(game.deadline, 3_600_000 + 20 * 60_000);
  const session = game.enter({ id: "a", name: "Anna" })!;
  assert.equal(session.cluster.incident!.offlineSeconds, 0);
  assert.equal(session.cluster.cabinet.trip, false);
});

test("Shell operates on the virtual logs, quoted arguments, redirects and live streams", () => {
  const { run, c } = round();
  assert.match(run("ls -la /var/log").text, /booking-api.log/);
  assert.match(run("grep -i warn /var/log/audit.log").text, /no approval/);
  assert.equal(run('cat /var/log/audit.log | grep "no approval" | wc -l').text, "1");
  assert.equal(run("grep nonexistent /log/bookings | wc -l").text, "0");
  assert.equal(run("tail -f /log/bookings").stream, "bookings");
  assert.equal(run("journalctl -u booking-api -f").stream, "bookings");
  assert.deepEqual(run("tail -f /log/bookings | grep -i warn").match, { value: "warn", insensitive: true });
  assert.match(run("systemctl status booking-api").text, /DEGRADED/);
  assert.equal(run('echo "two | words" > notes').error, false);
  assert.equal(run('echo "two | words" >> notes').error, false);
  assert.equal(run("sort notes | uniq -c").text, "2 two | words");
  assert.equal(run("echo data > /etc/booking.conf").error, true);
  assert.equal(run("queue pause | unknown").error, true);
  assert.equal(c.paused, false);
});

test("The virtual API node shares booking evidence but has its own WORK directory", () => {
  const { c, run } = round();
  const api = (line: string) => run(line, c.last, "api-01");
  assert.equal(run("hostname").text, "dot-9");
  assert.equal(api("hostname").text, "api-01");
  assert.equal(api("cat /var/log/audit.log").text, run("cat /var/log/audit.log").text);
  assert.equal(run("echo primary > note").error, false);
  assert.equal(api("cat note").error, true);
  assert.equal(api("echo worker > note").error, false);
  assert.equal(api("cat note").text, "worker");
  assert.equal(run("cat note").text, "primary");
  assert.equal(api("shutdown confirm").error, true);
  assert.equal(api("systemctl stop spooler").error, true);
  assert.match(run("systemctl status zeus").text, /ONLINE/);
});

test("Chat asks for live evidence and leaves every change to the player", () => {
  const { s, c, d, run } = round();
  const ctx = { cluster: c, os: s.os, mainframe: updateSession(s, c.last), links: 2 };
  let stage = "";
  function ask(text: string) {
    const before = structuredClone(ctx);
    const result = guide(ctx, text, stage);
    assert.deepEqual(ctx, before);
    stage = result.stage;
    return result.text;
  }
  assert.match(ask("The office is down. What do I do?"), /systemctl status zeus/);
  assert.match(ask("Where is the terminal?"), /F2/);
  assert.match(ask("Is it online or offline?"), /systemctl status zeus/);
  assert.match(ask("Can you fix it for me?"), /read-only.*systemctl status zeus/);
  assert.match(run("systemctl status zeus.service").text, /ONLINE/);
  assert.match(ask("Where is B06?"), /back wall/);
  assert.match(ask("offline"), /differs/);
  assert.match(ask("online"), /probe mobile/);
  assert.match(run("probe mobile").text, /202/);
  assert.match(ask("HTTP 202"), /queue pause/);
  assert.match(ask("can you do it?"), /read-only.*queue pause/);
  assert.equal(c.paused, false);
  run("queue pause");
  assert.match(ask("Done"), /monitor origin/);
  run("monitor origin");
  assert.match(ask("Now what?"), /grep WARN/);
  assert.match(ask(d.subjects.find((id) => id !== d.suspect)!), /approved change/);
  assert.match(ask(d.suspect), new RegExp("contain " + d.suspect));
  assert.equal(d.containedAt, undefined);
  run("contain " + d.suspect);
  assert.match(ask("done"), /releases/);
  assert.match(ask("4.7"), /deploy 4.7/);
  assert.equal(c.release, "4.8");
});

test("Team machine survives checkpoint and only explicit operator changes stop the damage", () => {
  const { game, s, c, d, run } = round();
  assert.equal(s, game.enter({ id: "b", name: "Bea" }));
  for (const cmd of ["assign investigate", "autonomy Autonomous", "approve queue pause", "decline queue pause"])
    assert.equal(run(cmd).error, true, cmd);
  assert.equal(c.paused, false);
  assert.equal(run("queue pause").error, false);
  const restored = new BlackoutRace();
  restored.entries = structuredClone(game.entries);
  restored.view = structuredClone(game.view);
  restored.advance(221000);
  const copy = restored.team!.cluster;
  assert.equal(copy.paused, true);
  assert.equal(copy.cabinet.trip, false);
  assert.equal(copy.cabinet.drive, "ready");
  assert.equal(copy.incident!.stage, 3);
  run("contain " + d.suspect);
  game.advance(221000);
  assert.equal(c.incident!.stage, 1);
});

test("Unanswered alerts leave recovery to the operators", () => {
  const { game, c, d, run } = round();
  game.advance(201000);
  assert.equal(c.cabinet.trip, true);
  assert.equal(c.cabinet.drive, "fault");
  assert.match(run("systemctl status zeus").text, /OFFLINE/);
  game.advance(205000);
  assert.equal(c.paused, false);
  assert.equal(c.source, "edge");
  assert.equal(d.containedAt, undefined);
  assert.equal(c.release, "4.8");
  assert.equal(run("contain " + d.subjects.find((x) => x !== d.suspect)).error, true);
  assert.equal(d.mistakes, 1);
});

for (const scenario of Object.keys(cases) as Scenario[])
  test(scenario + " can be contained and verified without a race payout", () => {
    const { game, c, d, s, run, record } = round(scenario);
    const objectives = game.admin(new Map()).objectives!;
    assert.equal(objectives.completed, 0);
    assert.equal(run("verify-live").error, true);
    const panel = (device: DeviceLabel, control: Control) =>
      operate(c, s.machine, { action: "hardware", device, control });
    run("queue pause");
    run("monitor origin");
    run("contain " + d.suspect);
    if (c.cabinet.trip || c.cabinet.drive === "fault") {
      panel("B06", "feed");
      if (c.cabinet.drive === "fault") {
        panel("P04", "power");
        panel("B05", "door");
        panel("B05", "drive");
        panel("A05", "spare");
        panel("B05", "drive");
        panel("B05", "door");
        panel("P04", "power");
      }
      if (c.cabinet.trip) panel("B06", "reset");
      panel("B06", "feed");
    }
    if (c.release !== "4.7") run("deploy 4.7");
    if (!c.receipts.some((r) => r.id === "J43")) {
      run("journal restore");
      run("reconcile J42");
      run("reconcile J44");
    }
    run("queue replay");
    run("queue resume");
    const result = run("verify-live", 10000);
    assert.ok(result.verified, result.text);
    game.verify(s, 10000);
    game.finish(10000, record);
    assert.ok(game.view.report?.verified);
    assert.equal(game.view.objectives?.completed, objectives.total);
    assert.equal(game.view.report?.metrics.length, 6);
    assert.equal(game.entries.size, 0);
  });
