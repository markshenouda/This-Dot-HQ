import assert from "node:assert/strict";
import test from "node:test";
import { readAppearance } from "./avatar";

const saved = { skin: "tan", hairStyle: "quiff", hairColor: "brown", outfit: "coral", glasses: true };

test("looks saved before body shapes keep the original proportions and customizations", () => {
  const restored = readAppearance(saved);
  assert.ok(restored);
  assert.equal(restored.bodyShape, "a");
  assert.deepEqual(readAppearance({ ...saved, bodyShape: "b" }), { ...restored, bodyShape: "b" });
});

test("a submitted look must use a supported body shape", () => {
  for (const bodyShape of ["d", "constructor", 1, null]) {
    assert.equal(readAppearance({ ...saved, bodyShape }), null);
  }
});
