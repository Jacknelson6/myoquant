// Per-exercise form cues: every built-in exercise has setup, rep and mistake cues in Ember's short voice.
import assert from "node:assert/strict";
import { test } from "node:test";
import { EXERCISE_CUES } from "../src/lib/exercise-cues.ts";
import { EXERCISE_DATABASE } from "../src/lib/exercises.ts";

const ids = EXERCISE_DATABASE.map((e) => e.id);

test("every built-in exercise has cues", () => {
  const missing = ids.filter((id) => !EXERCISE_CUES[id]);
  assert.deepEqual(missing, []);
});

test("no cues for unknown exercises", () => {
  const known = new Set(ids);
  const extra = Object.keys(EXERCISE_CUES).filter((id) => !known.has(id));
  assert.deepEqual(extra, []);
});

test("cues are in catalog order", () => {
  assert.deepEqual(Object.keys(EXERCISE_CUES), ids);
});

test("each cue is short, non-empty, with no em dash or exclamation mark", () => {
  for (const [id, cues] of Object.entries(EXERCISE_CUES)) {
    for (const key of ["setup", "rep", "mistake"] as const) {
      const text = cues[key];
      assert.equal(typeof text, "string", `${id}.${key}`);
      assert.ok(text.trim().length > 0, `${id}.${key} is empty`);
      assert.ok(text.length < 110, `${id}.${key} is ${text.length} chars`);
      assert.ok(!text.includes("—"), `${id}.${key} has an em dash`);
      assert.ok(!text.includes("!"), `${id}.${key} has an exclamation mark`);
    }
  }
});
