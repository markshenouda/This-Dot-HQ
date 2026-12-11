import {
  HUNT_STAGES, huntStageById, type HuntSolution, type HuntStage,
} from "../../shared/scavengerHunt";

/** Kept out of shared/ so the finale phrase never ships in the client bundle. */
const FINALE_ANSWER = "worktogether";

export interface HuntSolveCheck {
  ok: boolean;
  reason?: "chips" | "answer";
}

function normalizeLetters(values: readonly (number | boolean | string)[]): string {
  return values
    .filter((value): value is string => typeof value === "string")
    .join("")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function expectedChips(stage: HuntStage): string[] {
  return (stage.chips ?? []).map((chip) => chip.id).sort();
}

export function validateHuntSolve(
  stageId: string,
  solution: HuntSolution,
  chips: readonly string[],
): HuntSolveCheck {
  const stage = huntStageById(stageId);
  if (!stage || solution.kind !== stage.puzzle.kind) return { ok: false, reason: "answer" };

  const expected = expectedChips(stage);
  if (expected.length) {
    const actual = [...new Set(chips)].sort();
    if (actual.length !== expected.length || actual.some((chip, index) => chip !== expected[index]))
      return { ok: false, reason: "chips" };
  } else if (chips.length) {
    return { ok: false, reason: "chips" };
  }

  if (stage.puzzle.kind === "letters")
    return normalizeLetters(solution.values) === FINALE_ANSWER
      ? { ok: true }
      : { ok: false, reason: "answer" };

  const target = stage.puzzle.target;
  if (!target || solution.values.length !== target.length) return { ok: false, reason: "answer" };
  const matches = target.every((value, index) => solution.values[index] === value);
  return matches ? { ok: true } : { ok: false, reason: "answer" };
}

export function huntSealFor(stageId: string): string | undefined {
  return huntStageById(stageId)?.seal;
}

/** Every stage must have a validator-backed puzzle target. */
for (const stage of HUNT_STAGES) {
  if (stage.puzzle.kind === "letters") continue;
  if (!stage.puzzle.target) throw new Error(`Missing scavenger hunt target for stage ${stage.id}`);
}
