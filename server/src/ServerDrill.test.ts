import assert from "node:assert/strict";
import test from "node:test";
import { DRILL_COOLDOWN_MS, DRILL_DURATION_MS } from "../../shared/serverDrill";
import { ServerDrill } from "./ServerDrill";
import type { OfficeState } from "./state";

function makeDrill() {
  const messages: string[] = [];
  const office = { players: new Map() } as unknown as OfficeState;
  const drill = new ServerDrill(
    office,
    (_id, text) => messages.push(text),
    (text) => messages.push(text),
  );
  return { drill, messages };
}

test("the drill starts once and owns its timer", () => {
  const { drill } = makeDrill();
  assert.equal(drill.active, false);
  assert.equal(drill.start(1_000), true);
  assert.equal(drill.active, true);
  assert.equal(drill.view.startedAt, 1_000);
  assert.equal(drill.view.endsAt, 1_000 + DRILL_DURATION_MS);
  assert.equal(drill.start(2_000), false);
});

test("extend never shortens the active run", () => {
  const { drill } = makeDrill();
  drill.start(1_000);
  const before = drill.view.endsAt;
  drill.extend(30_000, 2_000);
  assert.equal(drill.view.endsAt, before + 30_000);
  drill.extend(-5_000, 3_000);
  assert.equal(drill.view.endsAt, before + 30_000);
});

test("ending fails the run and starts the cooldown", () => {
  const { drill, messages } = makeDrill();
  drill.start(1_000);
  drill.taunt("  DOT-9 \n is watching ", 2_000);
  assert.equal(drill.view.aiLine, "DOT-9 is watching");
  drill.end("Host", 4_000);
  assert.equal(drill.active, false);
  assert.equal(drill.view.phase, "failed");
  assert.equal(drill.view.durationMs, 3_000);
  assert.equal(drill.view.cooldownUntil, 4_000 + DRILL_COOLDOWN_MS);
  assert.match(drill.view.failedReason, /Host ended the drill/);
  assert.ok(messages.some((line) => line.includes("Containment failed")));
});
