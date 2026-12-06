import assert from "node:assert/strict";
import test from "node:test";
import { mesocyclePath, stageForWeek } from "../src/lib/progress/path.ts";
import { XP_TABLE } from "../src/lib/progress/engine.ts";
import { conceptById, STAGE_GATE } from "../src/lib/progress/curriculum.ts";
import type { Mesocycle, Workout } from "../src/lib/training/types.ts";
import { fixtureMesocycle, NOW } from "./fixtures.ts";

function done(meso: Mesocycle, week: number, workoutId: string): void {
  (meso.completedWorkouts ??= []).push({ workoutId, week, completedAt: NOW - 1000, exercises: [] });
}

function live(meso: Mesocycle, week: number, workoutId: string, edit?: Partial<Workout>): Workout {
  const w = structuredClone(meso.workouts.find(x => x.id === workoutId)!);
  return { ...w, targetWeek: week, mesocycleId: meso.id, ...edit };
}

test("nodes are grouped by week, one per Session, with the deload week marked", () => {
  const path = mesocyclePath(fixtureMesocycle(), null);
  assert.deepEqual(path.weeks.map(w => w.week), [1, 2, 3, 4]);
  assert.deepEqual(path.weeks.map(w => w.deload), [false, false, false, true]);
  for (const w of path.weeks) assert.deepEqual(w.nodes.map(n => n.workoutId), ["workout-a", "workout-b"]);
  assert.ok(path.weeks[3].nodes.every(n => n.deload));
  assert.ok(path.weeks[0].nodes.every(n => !n.deload));
});

test("a fresh block highlights its first Session and greys the weeks ahead", () => {
  const path = mesocyclePath(fixtureMesocycle(), null);
  assert.deepEqual(path.current, { week: 1, workoutId: "workout-a", resume: false });
  assert.deepEqual(path.weeks[0].nodes.map(n => n.state), ["current", "open"]);
  assert.equal(path.weeks[0].state, "current");
  for (const w of path.weeks.slice(1)) {
    assert.equal(w.state, "future");
    assert.ok(w.nodes.every(n => n.state === "locked"));
  }
});

test("completed Sessions are marked and the next one is current", () => {
  const meso = fixtureMesocycle();
  done(meso, 1, "workout-a");
  done(meso, 1, "workout-b");
  done(meso, 2, "workout-a");
  const path = mesocyclePath(meso, null);
  assert.equal(path.weeks[0].state, "done");
  assert.deepEqual(path.weeks[0].nodes.map(n => n.state), ["done", "done"]);
  assert.deepEqual(path.weeks[1].nodes.map(n => n.state), ["done", "current"]);
  assert.deepEqual(path.current, { week: 2, workoutId: "workout-b", resume: false });
  assert.equal(path.weeks[2].state, "future");
});

test("an in-progress Workout of this block is the current node and resumes", () => {
  const meso = fixtureMesocycle();
  const path = mesocyclePath(meso, live(meso, 1, "workout-b"));
  assert.deepEqual(path.current, { week: 1, workoutId: "workout-b", resume: true });
  assert.deepEqual(path.weeks[0].nodes.map(n => n.state), ["open", "current"]);
});

test("a review or another block's Workout does not move the current node", () => {
  const meso = fixtureMesocycle();
  assert.deepEqual(mesocyclePath(meso, live(meso, 1, "workout-b", { isReview: true })).current,
    { week: 1, workoutId: "workout-a", resume: false });
  assert.deepEqual(mesocyclePath(meso, live(meso, 1, "workout-b", { mesocycleId: "other" })).current,
    { week: 1, workoutId: "workout-a", resume: false });
});

test("a finished block has no current node and every week done", () => {
  const meso = fixtureMesocycle();
  for (let w = 1; w <= 4; w++) for (const id of ["workout-a", "workout-b"]) done(meso, w, id);
  const path = mesocyclePath(meso, null);
  assert.equal(path.current, null);
  assert.ok(path.weeks.every(w => w.state === "done"));
});

test("an inactive block shows its progress but no current node", () => {
  const meso = { ...fixtureMesocycle(), active: false };
  const path = mesocyclePath(meso, null);
  assert.equal(path.current, null);
  assert.ok(path.weeks[0].nodes.every(n => n.state === "open"));
  assert.equal(path.weeks[1].state, "future");
});

test("week overrides decide the Sessions shown for that week", () => {
  const meso = fixtureMesocycle();
  meso.weekWorkouts = { "2": [meso.workouts[0]] };
  const path = mesocyclePath(meso, null);
  assert.deepEqual(path.weeks[1].nodes.map(n => n.workoutId), ["workout-a"]);
});

test("the current node offers the Session XP from the engine", () => {
  assert.equal(mesocyclePath(fixtureMesocycle(), null).xp, XP_TABLE.session);
});

test("each week header points at the Guidebook entry for its stage of the block", () => {
  assert.equal(stageForWeek(1, 6), "basics");
  assert.equal(stageForWeek(2, 6), "progress");
  assert.equal(stageForWeek(STAGE_GATE.landmarks + 1, 6), "landmarks");
  assert.equal(stageForWeek(5, 6), "landmarks");
  assert.equal(stageForWeek(6, 6), "block");
  const path = mesocyclePath(fixtureMesocycle(), null);
  assert.deepEqual(path.weeks.map(w => w.stage), ["basics", "progress", "progress", "block"]);
  for (const w of path.weeks) assert.equal(conceptById(w.guide)?.stage, w.stage);
  assert.equal(path.weeks[3].guide, "deload");
});
