import assert from "node:assert/strict";
import test from "node:test";
import { currentTrainingWeek, isBlockComplete, openWorkoutsForWeek, skipWorkouts } from "../src/lib/training/weeks.ts";
import { startTarget } from "../src/lib/home-summary.ts";
import { mesocyclePath } from "../src/lib/progress/path.ts";
import { trainingStateOf } from "../src/lib/cloud-rows.ts";
import { mergeTrainingState, trainingStateFromCloud } from "../src/lib/sync.ts";
import type { Mesocycle } from "../src/lib/training/types.ts";
import { fixtureMesocycle, NOW } from "./fixtures.ts";

function done(meso: Mesocycle, week: number, workoutId: string): void {
  (meso.completedWorkouts ??= []).push({ workoutId, week, completedAt: NOW - 1000, exercises: [] });
}

test("skipping the rest of a week moves the plan to the next week without a record", () => {
  const meso = fixtureMesocycle();
  done(meso, 1, "workout-a");
  assert.deepEqual(openWorkoutsForWeek(meso, 1).map(w => w.id), ["workout-b"]);

  const next = { ...meso, ...skipWorkouts(meso, 1, ["workout-b"], NOW) };
  assert.equal(currentTrainingWeek(next), 2);
  assert.equal(next.completedWorkouts?.length, 1, "no Session record is written");
  assert.deepEqual(next.skippedWorkouts, [{ workoutId: "workout-b", week: 1, skippedAt: NOW }]);
  const target = startTarget(next);
  assert.equal(target.kind, "workout");
  if (target.kind === "workout") assert.equal(target.week, 2);
});

test("only open slots in the named week are skipped", () => {
  const meso = fixtureMesocycle();
  done(meso, 1, "workout-a");
  const once = { ...meso, ...skipWorkouts(meso, 1, ["workout-a", "workout-b", "workout-b", "nope"], NOW) };
  assert.deepEqual(once.skippedWorkouts?.map(s => s.workoutId), ["workout-b"]);
  const twice = { ...once, ...skipWorkouts(once, 1, ["workout-b"], NOW + 1) };
  assert.equal(twice.skippedWorkouts?.length, 1);
  assert.throws(() => skipWorkouts(meso, 99, ["workout-a"]));
});

test("skipped slots show on the path and close the block like trained ones", () => {
  let meso = fixtureMesocycle();
  meso.active = true;
  for (let week = 1; week <= meso.durationWeeks; week++) meso = { ...meso, ...skipWorkouts(meso, week, ["workout-a", "workout-b"], NOW) };
  assert.ok(isBlockComplete(meso));
  const path = mesocyclePath(meso, null);
  assert.ok(path.weeks.every(w => w.state === "done" && w.nodes.every(n => n.state === "skipped")));
});

test("skipped slots round-trip through training_state and union on merge", () => {
  const meso = fixtureMesocycle();
  const local = { ...meso, ...skipWorkouts(meso, 1, ["workout-a"], NOW) };
  const cloud = { ...meso, ...skipWorkouts(meso, 1, ["workout-b"], NOW) };
  assert.deepEqual(trainingStateFromCloud(trainingStateOf(local)).skippedWorkouts, local.skippedWorkouts);
  const merged = mergeTrainingState(cloud, local);
  assert.equal(merged.added, true);
  assert.deepEqual(merged.state.skippedWorkouts?.map(s => s.workoutId).sort(), ["workout-a", "workout-b"]);
});
