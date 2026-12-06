import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { acceptsTap, parseRepsInput, parseWeightInput, undoLogPatches, unlogPatches, weightCommitPatches } from "../src/components/workout/set-input.ts";
import type { WorkoutSet } from "../src/lib/training/types.ts";

const todo = (weight: number, reps = 10, extra: Partial<WorkoutSet> = {}): WorkoutSet => ({ weight, reps, completed: false, ...extra });
const logged = (weight: number, reps = 10): WorkoutSet => ({ weight, reps, completed: true });
const nothingTyped = () => false;

suite("weight commit", () => {
  test("a comma decimal commits as a period decimal", () => {
    assert.deepEqual(parseWeightInput("62,5"), { weight: 62.5, bodyweight: false });
  });

  test("a trailing decimal mark commits the whole number", () => {
    assert.deepEqual(parseWeightInput("6."), { weight: 6, bodyweight: false });
  });

  test("typing 0 is a deliberate bodyweight entry", () => {
    assert.deepEqual(parseWeightInput("0"), { weight: 0, bodyweight: true });
  });

  test("an emptied field commits as no weight", () => {
    assert.deepEqual(parseWeightInput("  "), { weight: 0, bodyweight: false });
  });

  test("text that is not a weight commits nothing", () => {
    assert.equal(parseWeightInput("abc"), null);
    assert.equal(parseWeightInput("-5"), null);
    assert.equal(parseWeightInput("1,2,3"), null);
  });
});

suite("reps commit", () => {
  test("0 reps is kept as 0", () => {
    assert.equal(parseRepsInput("0"), 0);
  });

  test("an emptied field commits as 0 reps", () => {
    assert.equal(parseRepsInput(""), 0);
  });

  test("whole reps commit, anything else commits nothing", () => {
    assert.equal(parseRepsInput("12"), 12);
    assert.equal(parseRepsInput("8,5"), null);
    assert.equal(parseRepsInput("x"), null);
  });
});

suite("weight carry", () => {
  test("a weight carries to later sets still to do", () => {
    const sets = [todo(60), todo(60), todo(60)];
    assert.deepEqual(weightCommitPatches({ sets, setIdx: 0, value: { weight: 65, bodyweight: false }, isTyped: nothingTyped }), [
      { setIdx: 0, patch: { weight: 65, bodyweight: false } },
      { setIdx: 1, patch: { weight: 65, bodyweight: false } },
      { setIdx: 2, patch: { weight: 65, bodyweight: false } },
    ]);
  });

  test("a set the lifter typed keeps its own weight", () => {
    const sets = [todo(60), todo(60), todo(50)];
    const patches = weightCommitPatches({ sets, setIdx: 0, value: { weight: 65, bodyweight: false }, isTyped: (i) => i === 2 });
    assert.deepEqual(patches.map((p) => p.setIdx), [0, 1]);
  });

  test("earlier and logged sets are left alone", () => {
    const sets = [todo(60), todo(60), logged(60), todo(60)];
    const patches = weightCommitPatches({ sets, setIdx: 1, value: { weight: 70, bodyweight: false }, isTyped: nothingTyped });
    assert.deepEqual(patches.map((p) => p.setIdx), [1, 3]);
  });

  test("an emptied weight carries too, so no half-typed weight is left behind", () => {
    const sets = [todo(60), todo(6)];
    assert.deepEqual(weightCommitPatches({ sets, setIdx: 0, value: { weight: 0, bodyweight: false }, isTyped: nothingTyped }), [
      { setIdx: 0, patch: { weight: 0, bodyweight: false } },
      { setIdx: 1, patch: { weight: 0, bodyweight: false } },
    ]);
  });

  test("correcting a logged set changes only that set", () => {
    const sets = [logged(60), todo(60)];
    const patches = weightCommitPatches({ sets, setIdx: 0, value: { weight: 62.5, bodyweight: false }, isTyped: nothingTyped });
    assert.deepEqual(patches.map((p) => p.setIdx), [0]);
  });

  test("a top set does not carry into the lighter down sets", () => {
    const down = { target: { weight: 50, reps: 12, downSet: true } } as Partial<WorkoutSet>;
    const sets = [todo(60), todo(60), todo(50, 12, down)];
    const patches = weightCommitPatches({ sets, setIdx: 0, value: { weight: 65, bodyweight: false }, isTyped: nothingTyped });
    assert.deepEqual(patches.map((p) => p.setIdx), [0, 1]);
  });
});

suite("log button double tap", () => {
  test("the first tap counts", () => {
    assert.equal(acceptsTap(undefined, 1_000), true);
  });

  test("a second tap within about 400ms is ignored", () => {
    assert.equal(acceptsTap(1_000, 1_250), false);
    assert.equal(acceptsTap(1_000, 1_399), false);
  });

  test("a later tap counts again", () => {
    assert.equal(acceptsTap(1_000, 1_400), true);
  });
});

suite("undo a logged set", () => {
  test("undo un-logs the set and reverts the weights the log carried", () => {
    const before = [todo(60, 10), todo(60, 10), todo(60, 10)];
    const applied = [
      { setIdx: 0, patch: { completed: true, timestamp: 5 } },
      { setIdx: 1, patch: { weight: 62.5, reps: 9 } },
      { setIdx: 2, patch: { weight: 62.5, reps: 9 } },
    ];
    const now = [{ ...before[0], completed: true, timestamp: 5 }, todo(62.5, 9), todo(62.5, 9)];
    assert.deepEqual(undoLogPatches({ before, applied, now }), [
      { setIdx: 0, patch: { completed: false, timestamp: undefined } },
      { setIdx: 1, patch: { weight: 60, reps: 10 } },
      { setIdx: 2, patch: { weight: 60, reps: 10 } },
    ]);
  });

  test("a value the lifter changed after the log is kept", () => {
    const before = [todo(60, 10), todo(60, 10)];
    const applied = [
      { setIdx: 0, patch: { completed: true } },
      { setIdx: 1, patch: { weight: 62.5, reps: 9 } },
    ];
    const now = [{ ...before[0], completed: true }, todo(65, 9)];
    assert.deepEqual(undoLogPatches({ before, applied, now }), [
      { setIdx: 0, patch: { completed: false } },
      { setIdx: 1, patch: { reps: 10 } },
    ]);
  });
});

suite("un-log a logged set", () => {
  test("tapping a logged set's tick un-logs only that set and keeps its numbers", () => {
    const sets = [{ ...logged(60, 10), timestamp: 5 }, todo(60, 10)];
    assert.deepEqual(unlogPatches(sets, 0), [{ setIdx: 0, patch: { completed: false, timestamp: undefined } }]);
  });

  test("a set still to do has nothing to un-log", () => {
    assert.deepEqual(unlogPatches([todo(60, 10)], 0), []);
    assert.deepEqual(unlogPatches([todo(60, 10)], 3), []);
  });

  test("a skipped set is not un-logged by a tap", () => {
    assert.deepEqual(unlogPatches([{ weight: 0, reps: 0, completed: true }], 0), []);
  });

  test("undo after an un-log logs the set again with its old time", () => {
    const before = [{ ...logged(60, 10), timestamp: 5 }];
    const applied = unlogPatches(before, 0);
    const now = [{ ...before[0], completed: false, timestamp: undefined }];
    assert.deepEqual(undoLogPatches({ before, applied, now }), [{ setIdx: 0, patch: { completed: true, timestamp: 5 } }]);
  });
});
