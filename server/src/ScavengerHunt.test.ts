import assert from "node:assert/strict";
import test from "node:test";
import {
  HUNT_COUNTDOWN_MS, HUNT_ID, HUNT_ROUND_MS, HUNT_STAGES, HUNT_WRONG_LOCK_MS,
  huntOrderFor, type HuntSolution, type HuntStage,
} from "../../shared/scavengerHunt";
import { PlayerState } from "./state";
import { EventStandings } from "./EventStandings";
import { ScavengerHunt } from "./ScavengerHunt";

function solutionFor(stage: HuntStage): HuntSolution {
  if (stage.puzzle.kind === "letters") return { kind: "letters", values: [..."WORKTOGETHER"] };
  return { kind: stage.puzzle.kind, values: [...(stage.puzzle.target ?? [])] };
}

function setup(count: number, scored = true) {
  const standings = new EventStandings();
  const players = new Map<string, PlayerState>();
  for (let index = 0; index < count; index += 1) {
    const player = new PlayerState();
    player.name = `P${index}`;
    player.connected = true;
    player.floor = 1;
    players.set(`id${index}`, player);
  }
  const notes: string[] = [];
  const acks: Array<{ ok: boolean; reason?: string }> = [];
  const winners: string[] = [];
  const hunt = new ScavengerHunt(
    (id, floor) => { players.get(id)!.floor = floor; },
    (id) => `profile-${id}`,
    (game, roundId, endedAt, requested, results) =>
      standings.record(game, roundId, endedAt, requested, results.flatMap(({ id, profileId, ...result }) =>
        profileId ? [{ ...result, id, profileId }] : [])),
    (id) => winners.push(id),
    (id, text) => notes.push(text),
    (id, result) => acks.push({ ok: result.ok, reason: result.reason }),
  );
  const t0 = 5_000_000;
  assert.equal(hunt.start(players, scored, t0), true);
  const view = hunt.view!;
  return { hunt, standings, players, view, t0, notes, acks, winners };
}

function place(players: Map<string, PlayerState>, id: string, stage: HuntStage): void {
  const player = players.get(id)!;
  player.floor = stage.floor;
  player.x = stage.x;
  player.y = stage.z;
}

function solve(hunt: ScavengerHunt, players: Map<string, PlayerState>, huntId: string, id: string,
  stage: HuntStage, now: number, solution = solutionFor(stage)): void {
  place(players, id, stage);
  hunt.handle(id, players.get(id)!, {
    action: "solve", huntId, stageId: stage.id, solution,
    chips: (stage.chips ?? []).map((chip) => chip.id),
  }, now);
}

test("a full solo scored hunt pays first place and the reindeer", () => {
  const { hunt, standings, players, view, t0, winners } = setup(1);
  const order = huntOrderFor(view.id, "id0");
  order.forEach((id, index) => {
    const stage = HUNT_STAGES.find((entry) => entry.id === id)!;
    solve(hunt, players, view.id, "id0", stage, t0 + HUNT_COUNTDOWN_MS + 1_000 + index * 1_000);
  });
  assert.equal(hunt.results?.requestedScored, true);
  assert.equal(hunt.results?.competitive, false);
  assert.equal(hunt.results?.scored, true);
  assert.equal(hunt.results?.clueCount, 13);
  assert.equal(hunt.results?.standings[0].coins, 120);
  assert.equal(hunt.results?.standings[0].solved, 13);
  assert.deepEqual(winners, ["id0"]);
  assert.equal(standings.canScore(HUNT_ID), false);
});

test("a partial solo hunt pays nothing and leaves the scored slot available", () => {
  const { hunt, standings, players, view, t0 } = setup(1);
  const stage = HUNT_STAGES.find((entry) => entry.id === huntOrderFor(view.id, "id0")[0])!;
  solve(hunt, players, view.id, "id0", stage, t0 + HUNT_COUNTDOWN_MS + 1_000);
  hunt.tick(t0 + HUNT_COUNTDOWN_MS + HUNT_ROUND_MS + 1);
  assert.equal(hunt.results?.requestedScored, true);
  assert.equal(hunt.results?.scored, false);
  assert.equal(hunt.results?.competitive, false);
  assert.equal(hunt.results?.standings[0].coins, 0);
  assert.equal(standings.canScore(HUNT_ID), true);
});

test("two hunters keep the existing competitive payout", () => {
  const { hunt, standings, players, view, t0 } = setup(2);
  for (const id of ["id0", "id1"]) {
    const stage = HUNT_STAGES.find((entry) => entry.id === huntOrderFor(view.id, id)[0])!;
    solve(hunt, players, view.id, id, stage, t0 + HUNT_COUNTDOWN_MS + 1_000);
  }
  hunt.end(view.id, t0 + HUNT_COUNTDOWN_MS + 5_000);
  assert.equal(hunt.results?.competitive, true);
  assert.equal(hunt.results?.scored, true);
  assert.ok((hunt.results?.standings[0].coins ?? 0) > 0);
  assert.equal(standings.canScore(HUNT_ID), false);
});

test("a practice hunt records the round but pays no coins", () => {
  const { hunt, standings, players, view, t0 } = setup(2, false);
  for (const id of ["id0", "id1"]) {
    const stage = HUNT_STAGES.find((entry) => entry.id === huntOrderFor(view.id, id)[0])!;
    solve(hunt, players, view.id, id, stage, t0 + HUNT_COUNTDOWN_MS + 1_000);
  }
  hunt.end(view.id, t0 + HUNT_COUNTDOWN_MS + 5_000);
  assert.equal(hunt.results?.requestedScored, false);
  assert.equal(hunt.results?.scored, false);
  assert.equal(hunt.results?.standings[0].coins, 0);
  assert.equal(standings.canScore(HUNT_ID), true);
});

test("wrong answers lock the controls until the cooldown expires", () => {
  const { hunt, players, view, t0, acks } = setup(1);
  const stage = HUNT_STAGES.find((entry) => entry.id === huntOrderFor(view.id, "id0")[0])!;
  const values = [...(stage.puzzle.target ?? [])] as Array<number | boolean | string>;
  if (typeof values[0] === "boolean") values[0] = !values[0];
  else values[0] = (values[0] as number) + 1;
  const wrong: HuntSolution = { kind: stage.puzzle.kind, values };
  const now = t0 + HUNT_COUNTDOWN_MS + 1_000;
  solve(hunt, players, view.id, "id0", stage, now, wrong);
  assert.equal(acks.at(-1)?.ok, false);
  assert.equal(acks.at(-1)?.reason, "answer");
  solve(hunt, players, view.id, "id0", stage, now + 500);
  assert.equal(acks.at(-1)?.reason, "locked");
  solve(hunt, players, view.id, "id0", stage, now + HUNT_WRONG_LOCK_MS + 1);
  assert.equal(acks.at(-1)?.ok, true);
  assert.equal(hunt.view?.players[0].solved, 1);
});

test("a hunter must stand at the search point", () => {
  const { hunt, players, view, t0, acks } = setup(1);
  const stage = HUNT_STAGES.find((entry) => entry.id === huntOrderFor(view.id, "id0")[0])!;
  players.get("id0")!.floor = stage.floor;
  players.get("id0")!.x = stage.x + 8;
  players.get("id0")!.y = stage.z + 8;
  hunt.handle("id0", players.get("id0")!, {
    action: "solve", huntId: view.id, stageId: stage.id, solution: solutionFor(stage),
    chips: (stage.chips ?? []).map((chip) => chip.id),
  }, t0 + HUNT_COUNTDOWN_MS + 1_000);
  assert.equal(acks.at(-1)?.reason, "distance");
  assert.equal(hunt.view?.players[0].solved, 0);
});
