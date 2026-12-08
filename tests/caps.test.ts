import assert from "node:assert/strict";
import test from "node:test";
import { MAX_SETS_PER_SESSION, maxSetsPerExercise, sessionCapacity, splitAcross, splitFrom, weeklyCapacity } from "../src/lib/training/engine/caps.ts";
import type { MuscleGroup, Workout } from "../src/lib/training/types.ts";

const MUSCLE: Record<string, MuscleGroup> = { bench: "Chest", incline: "Chest", fly: "Chest", row: "Back", curl: "Biceps", pushdown: "Triceps" };
const muscleOf = (id: string) => MUSCLE[id];
const workout = (...ids: string[]): Workout => ({ id: ids.join("-"), name: "w", dayOfWeek: 1, completed: false,
  exercises: ids.map(exerciseId => ({ exerciseId, targetSets: 3, targetReps: 8, sets: [] })) });

test("per-exercise cap is 4 for big muscles and 5 for small ones", () => {
  for (const m of ["Chest", "Back", "Quads", "Hamstrings", "Glutes"] as MuscleGroup[]) assert.equal(maxSetsPerExercise(m), 4, m);
  for (const m of ["Shoulders", "Biceps", "Triceps", "Calves", "Abs"] as MuscleGroup[]) assert.equal(maxSetsPerExercise(m), 5, m);
  assert.equal(maxSetsPerExercise(undefined), 4, "unknown muscles use the big-muscle cap");
});

test("session capacity is exercises times the cap, never above 10", () => {
  assert.equal(MAX_SETS_PER_SESSION, 10);
  assert.equal(sessionCapacity("Chest", 1), 4);
  assert.equal(sessionCapacity("Chest", 2), 8);
  assert.equal(sessionCapacity("Chest", 3), 10, "3 x 4 = 12 held to 10");
  assert.equal(sessionCapacity("Triceps", 2), 10);
  assert.equal(sessionCapacity("Triceps", 1), 5);
  assert.equal(sessionCapacity("Chest", 0), 0);
});

test("weekly capacity adds up each session that trains the muscle", () => {
  const week = [workout("bench", "incline", "row"), workout("row"), workout("bench", "incline", "fly")];
  assert.equal(weeklyCapacity(week, "Chest", muscleOf), 8 + 10, "2 chest exercises hold 8, 3 hold 10");
  assert.equal(weeklyCapacity(week, "Back", muscleOf), 8, "one back exercise in each of two sessions");
  assert.equal(weeklyCapacity(week, "Biceps", muscleOf), 0, "a muscle with no exercises holds nothing");
  assert.equal(weeklyCapacity([], "Chest", muscleOf), 0);
  assert.equal(weeklyCapacity([workout("curl", "curl")], "Biceps", muscleOf), 10);
});

test("splitAcross splits evenly and earlier slots take the remainder", () => {
  assert.deepEqual(splitAcross(8, [4, 4]), [4, 4]);
  assert.deepEqual(splitAcross(7, [4, 4]), [4, 3]);
  assert.deepEqual(splitAcross(8, [4, 4, 4]), [3, 3, 2]);
  assert.deepEqual(splitAcross(0, [4, 4]), [0, 0]);
});

test("splitAcross moves overflow to slots with room", () => {
  const small = splitAcross(8, [2, 4, 4]);
  assert.equal(small[0], 2, "the full slot keeps only what it can hold");
  assert.equal(small.reduce((a, b) => a + b, 0), 8, "nothing is lost while other slots have room");
  assert.ok(small.every((n, i) => n <= [2, 4, 4][i]));
  assert.deepEqual(splitAcross(6, [1, 1, 10]), [1, 1, 4]);
  assert.deepEqual(splitAcross(9, [1, 5, 5]), [1, 4, 4]);
});

test("splitAcross drops what nothing can hold", () => {
  assert.deepEqual(splitAcross(20, [4, 4]), [4, 4]);
  assert.deepEqual(splitAcross(5, [0, 0]), [0, 0]);
});

test("splitAcross handles empty and odd inputs", () => {
  assert.deepEqual(splitAcross(5, []), []);
  assert.deepEqual(splitAcross(-3, [4, 4]), [0, 0]);
  assert.deepEqual(splitAcross(2.6, [4, 4]), [2, 1], "fractions round to whole sets");
});

test("splitFrom keeps the planned shape, adds evenly on top, trims from the biggest, and respects caps", () => {
  assert.deepEqual(splitFrom(6, [2, 4], [4, 4]), [2, 4], "week 1 runs as planned");
  assert.deepEqual(splitFrom(8, [2, 4], [4, 4]), [4, 4], "extra goes to the smallest first");
  assert.deepEqual(splitFrom(5, [2, 4], [4, 4]), [2, 3], "a lighter week comes off the biggest");
  assert.deepEqual(splitFrom(12, [3, 3], [4, 4]), [4, 4], "never past a cap");
  for (const total of [0, 3, 5, 7, 8]) {
    assert.deepEqual(splitFrom(total, [3, 3], [4, 4]), splitAcross(total, [4, 4]), `an even base matches splitAcross at ${total}`);
  }
});

test("splitFrom holds each group to its cap (a session's 10 sets for a muscle)", () => {
  // Six back exercises on one day planned at 3 each: the session holds 10.
  const six = splitFrom(18, [3, 3, 3, 3, 3, 3, 3], [4, 4, 4, 4, 4, 4, 4], { of: [0, 0, 0, 0, 0, 0, 1], caps: [10, 4] });
  assert.equal(six.slice(0, 6).reduce((a, b) => a + b, 0), 10);
  assert.equal(six[6], 4, "what the full session cannot hold goes to the other session");
  assert.deepEqual(splitFrom(6, [3, 3, 3], [4, 4, 4], { of: [0, 0, 1], caps: [8, 4] }), [2, 2, 2], "an even week still splits evenly");
});
