import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { answerStimulus, finishFeedback, isSkippedSet, trainerCardIndex, muscleLabelCards, plannedSetText, sessionHeader, targetChip } from "../src/components/workout/flow.ts";

suite("calmer exercise card", () => {
  test("one chip combines the rep range and the effort", () => {
    assert.equal(targetChip({ min: 8, max: 12 }, 2), "8-12 reps · 2 reps left");
    assert.equal(targetChip({ min: 6, max: 10 }, 1), "6-10 reps · 1 rep left");
    assert.equal(targetChip({ min: 8, max: 12 }, 0), "To failure");
    assert.equal(targetChip({ min: 10, max: 15 }, undefined), "10-15 reps");
  });

  test("a planned set with no known weight shows reps only", () => {
    assert.equal(plannedSetText(0, 7), "7 reps");
    assert.equal(plannedSetText(0, 12, true), "BW × 12");
    assert.equal(plannedSetText(135, 11), "135 × 11");
  });

  test("a set saved as skipped reads as skipped, not logged", () => {
    assert.equal(isSkippedSet({ weight: 0, reps: 0, completed: true }), true);
    assert.equal(isSkippedSet({ weight: 0, reps: 0, completed: false }), false);
    assert.equal(isSkippedSet({ weight: 0, reps: 10, completed: true }), false);
    assert.equal(isSkippedSet({ weight: 60, reps: 8, completed: true }), false);
  });

  test("one trainer at a time: the Lesson bubble, else the current card's note", () => {
    assert.equal(trainerCardIndex(true, 2), -1);
    assert.equal(trainerCardIndex(false, 2), 2);
    assert.equal(trainerCardIndex(false, -1), -1);
  });

  test("the muscle label shows only on the first card for that muscle", () => {
    const muscle: Record<string, string> = { bench: "Chest", row: "Back", fly: "Chest", pulldown: "Back", curl: "Biceps" };
    const list = ["bench", "row", "fly", "pulldown", "curl"].map((exerciseId) => ({ exerciseId }));
    const shown = muscleLabelCards(list, (id) => (muscle[id] ? { primaryMuscle: muscle[id] as never } : undefined));
    assert.deepEqual([...shown].sort(), [0, 1, 4]);
  });

  test("the header reads short: week and day", () => {
    assert.equal(sessionHeader(3, 2), "Wk 3 · Day 2");
  });

  test("finishing takes joint pain from the exercise answers and never asks again", () => {
    assert.deepEqual(finishFeedback("mild", "  felt good "), { jointIssues: "mild", notes: "felt good" });
    assert.deepEqual(finishFeedback(null, ""), { jointIssues: "none", notes: undefined });
  });

  test("the week 1 effort answer never changes the pump answer, and the reverse", () => {
    // Effort first: nothing is saved until pump is answered too.
    const effort = answerStimulus(undefined, "challenge", 3);
    assert.deepEqual(effort, { draft: { challenge: 3 }, check: null });
    assert.deepEqual(answerStimulus(effort.draft, "pump", 0), { draft: { challenge: 3, pump: 0 }, check: { challenge: 3, pump: 0 } });
    // Changing one answer on a saved check keeps the other as it was.
    assert.deepEqual(answerStimulus({ challenge: 1, pump: 2 }, "challenge", 3).check, { challenge: 3, pump: 2 });
    assert.deepEqual(answerStimulus({ challenge: 1, pump: 2 }, "pump", 0).check, { challenge: 1, pump: 0 });
    // Pump first works the same way.
    assert.deepEqual(answerStimulus(undefined, "pump", 1), { draft: { pump: 1 }, check: null });
  });
});
