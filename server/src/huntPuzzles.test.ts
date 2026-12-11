import assert from "node:assert/strict";
import test from "node:test";
import { HUNT_STAGES, type HuntSolution } from "../../shared/scavengerHunt";
import { huntSealFor, validateHuntSolve } from "./huntPuzzles";

function targetSolution(stageId: string): HuntSolution {
  const stage = HUNT_STAGES.find((entry) => entry.id === stageId)!;
  if (stage.puzzle.kind === "letters") return { kind: "letters", values: [..."WORKTOGETHER"] };
  return { kind: stage.puzzle.kind, values: [...(stage.puzzle.target ?? [])] };
}

test("every stage accepts its target and rejects a changed value", () => {
  for (const stage of HUNT_STAGES) {
    const solution = targetSolution(stage.id);
    const chips = (stage.chips ?? []).map((chip) => chip.id);
    assert.deepEqual(validateHuntSolve(stage.id, solution, chips), { ok: true }, stage.id);
    if (stage.puzzle.kind === "letters") {
      assert.equal(validateHuntSolve(stage.id, { kind: "letters", values: [..."WRONG"] }, []).ok, false);
      continue;
    }
    const wrong: HuntSolution = { kind: solution.kind, values: [...solution.values] };
    const values = [...wrong.values];
    if (typeof values[0] === "boolean") values[0] = !values[0];
    else values[0] = (values[0] as number) + 1;
    assert.equal(validateHuntSolve(stage.id, { kind: wrong.kind, values }, chips).ok, false, stage.id);
  }
});

test("chip stages require exactly the two clue chips", () => {
  const stage = HUNT_STAGES.find((entry) => entry.id === "copier")!;
  const solution = targetSolution(stage.id);
  assert.equal(validateHuntSolve(stage.id, solution, []).reason, "chips");
  assert.equal(validateHuntSolve(stage.id, solution, [stage.chips![0].id]).reason, "chips");
  assert.equal(validateHuntSolve(stage.id, solution, ["wrong-chip", stage.chips![1].id]).reason, "chips");
  assert.equal(validateHuntSolve(stage.id, solution, stage.chips!.map((chip) => chip.id)).ok, true);
});

test("the finale accepts WORK TOGETHER regardless of case and spacing", () => {
  for (const value of ["worktogether", "WORK TOGETHER", "Work-Together", " work  together "])
    assert.equal(validateHuntSolve("finale", { kind: "letters", values: [...value] }, []).ok, true, value);
  assert.equal(validateHuntSolve("finale", { kind: "letters", values: [..."WRONG"] }, []).ok, false);
});

test("seal letters match the clue order", () => {
  assert.equal(HUNT_STAGES.filter((stage) => stage.seal).map((stage) => huntSealFor(stage.id)).join(""), "WORKTOGETHER");
});
