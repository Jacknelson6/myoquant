import assert from "node:assert/strict";
import test from "node:test";
import { canDeloadAt, deloadNow, plannedWorkout } from "../src/lib/training/weeks.ts";
import { fixtureMesocycle } from "./fixtures.ts";
import type { Mesocycle } from "../src/lib/training/types.ts";

function sixWeeks(): Mesocycle {
  const meso = { ...fixtureMesocycle(), durationWeeks: 6 };
  const w = (sets: number) => meso.workouts.map(x => ({ ...x, exercises: x.exercises.map(e => ({ ...e, targetSets: sets })) }));
  meso.weekWorkouts = { "2": w(5), "3": w(2), "4": w(6), "5": w(7) };
  meso.completedWorkouts = [{ workoutId: "workout-a", week: 1, completedAt: 1, exercises: [] }, { workoutId: "workout-a", week: 3, completedAt: 2, exercises: [] }];
  return meso;
}

test("deloadNow sets the new deload week and drops only the overrides after it", () => {
  const meso = sixWeeks();
  const next = deloadNow(meso, 3);
  assert.equal(next.durationWeeks, 3);
  assert.deepEqual(Object.keys(next.weekWorkouts ?? {}).sort(), ["2", "3"], "keys above 3 are gone");
  assert.equal(next.weekWorkouts?.["2"], meso.weekWorkouts?.["2"], "earlier overrides are untouched");
});

test("a swap applied to the new deload week survives and plannedWorkout halves its sets", () => {
  const meso = sixWeeks();
  const swapped = structuredClone(meso.workouts);
  swapped[0].exercises[0] = { ...swapped[0].exercises[0], exerciseId: "db-bench", targetSets: 4 };
  meso.weekWorkouts = { ...meso.weekWorkouts, "3": swapped };
  const next = deloadNow(meso, 3);
  assert.equal(next.weekWorkouts?.["3"], swapped, "the deload week's override is kept");
  const planned = plannedWorkout(next, "workout-a", 3);
  assert.equal(planned.exercises[0].exerciseId, "db-bench");
  assert.equal(planned.exercises[0].targetSets, 2, "deload halves 4 sets to 2");
});

test("deloadNow never touches completed history or mutates its input", () => {
  const meso = sixWeeks();
  const before = structuredClone(meso);
  const next = deloadNow(meso, 4);
  assert.deepEqual(next.completedWorkouts, before.completedWorkouts);
  assert.deepEqual(meso, before, "input is not mutated");
  assert.deepEqual(Object.keys(next.weekWorkouts ?? {}).sort(), ["2", "3", "4"]);
});

test("deloadNow refuses a block shorter than 3 weeks or a deload that is not earlier", () => {
  const meso = sixWeeks();
  assert.throws(() => deloadNow(meso, 2), /deload_too_early/);
  assert.throws(() => deloadNow(meso, 6), /deload_not_earlier/);
  assert.throws(() => deloadNow(meso, 7), /deload_not_earlier/);
  assert.equal(canDeloadAt(meso, 2), false);
  assert.equal(canDeloadAt(meso, 3), true);
  assert.equal(canDeloadAt(meso, 6), false);
});

test("deloadNow works without any overrides", () => {
  const meso = { ...fixtureMesocycle(), durationWeeks: 5, weekWorkouts: undefined };
  assert.deepEqual(deloadNow(meso, 3).weekWorkouts, {});
});
