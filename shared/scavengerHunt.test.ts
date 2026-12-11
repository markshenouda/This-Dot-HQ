import assert from "node:assert/strict";
import test from "node:test";
import { isWalkable } from "./world";
import {
  HUNT_CLUE_STAGES, HUNT_FINALE_ID, HUNT_FINALE_TILES, HUNT_STAGES,
  huntOrderFor, huntStageById,
} from "./scavengerHunt";

test("the hunt has twelve clue stops and a finale", () => {
  assert.equal(HUNT_CLUE_STAGES.length, 12);
  assert.equal(HUNT_STAGES.length, 13);
  assert.equal(HUNT_STAGES.at(-1)?.id, HUNT_FINALE_ID);
  assert.equal(new Set(HUNT_STAGES.map((stage) => stage.id)).size, HUNT_STAGES.length);
});

test("the clue seals spell WORKTOGETHER", () => {
  assert.equal(HUNT_CLUE_STAGES.map((stage) => stage.seal).join(""), "WORKTOGETHER");
  assert.deepEqual(
    [...HUNT_FINALE_TILES].sort(),
    [...HUNT_CLUE_STAGES.map((stage) => stage.seal ?? "")].sort(),
  );
});

test("every search point and clue chip is walkable", () => {
  for (const stage of HUNT_STAGES) {
    assert.ok(isWalkable(stage.x, stage.z, 0.32, stage.floor), `${stage.id} search point is blocked`);
    for (const chip of stage.chips ?? [])
      assert.ok(isWalkable(chip.x, chip.z, 0.32, stage.floor), `${stage.id}/${chip.id} chip is blocked`);
  }
});

test("every personal panel is mounted on its room prop near the search point", () => {
  for (const stage of HUNT_STAGES) {
    const distance = Math.hypot(stage.mount.x - stage.x, stage.mount.z - stage.z);
    assert.ok(distance <= 2.5, `${stage.id} panel is ${distance.toFixed(2)}m from its search point`);
    assert.ok(stage.mount.scale > 0, `${stage.id} has no panel scale`);
    assert.ok(stage.mount.y > 0.5, `${stage.id} panel is below the floor`);
  }
});

test("every local puzzle target has the right shape", () => {
  for (const stage of HUNT_STAGES) {
    if (stage.puzzle.kind === "letters") continue;
    const target = stage.puzzle.target;
    assert.ok(target, `${stage.id} has no target`);
    if (stage.puzzle.kind === "levers" || stage.puzzle.kind === "dial")
      assert.equal(target.length, 3, `${stage.id} needs three controls`);
    if (stage.puzzle.kind === "sequence")
      assert.equal(target.length, 4, `${stage.id} needs a four-button sequence`);
    if (stage.puzzle.kind === "lights") {
      assert.equal(target.length, 9, `${stage.id} needs a 3x3 grid`);
      assert.equal(stage.puzzle.start?.length, 9, `${stage.id} needs a start grid`);
    }
  }
});

test("the lights consoles start solvable with the centre and south-east cells", () => {
  const click = (grid: boolean[], index: number) => {
    const row = Math.floor(index / 3), column = index % 3;
    for (const [dr, dc] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const r = row + dr, c = column + dc;
      if (r < 0 || r > 2 || c < 0 || c > 2) continue;
      grid[r * 3 + c] = !grid[r * 3 + c];
    }
  };
  for (const stage of HUNT_STAGES.filter((entry) => entry.puzzle.kind === "lights")) {
    const grid = [...(stage.puzzle.start ?? [])];
    click(grid, 4);
    click(grid, 8);
    assert.deepEqual(grid, [...(stage.puzzle.target ?? [])], stage.id);
  }
});

test("huntOrderFor is deterministic, complete and keeps the elevator off first", () => {
  const order = huntOrderFor("hunt-a", "player-a");
  assert.deepEqual(order, huntOrderFor("hunt-a", "player-a"));
  assert.equal(order.length, HUNT_STAGES.length);
  assert.equal(new Set(order).size, HUNT_STAGES.length);
  assert.equal(order.at(-1), HUNT_FINALE_ID);
  assert.notEqual(order[0], "elevator");
  assert.notEqual(order.join(","), huntOrderFor("hunt-a", "player-b").join(","));
});

test("every ordered id resolves to a stage", () => {
  for (const id of huntOrderFor("hunt-b", "player-c")) assert.ok(huntStageById(id), `missing ${id}`);
});
