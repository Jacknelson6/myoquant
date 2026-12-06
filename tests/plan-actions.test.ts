// Plan menu actions from the AI (#70): skip this week, duplicate, end, rename and delete go through the connector with
// the app's own rules (src/lib/training/plan-menu.ts), so the same plan and input give the same result in both.
import assert from "node:assert/strict";
import test from "node:test";
import { prepareChange } from "../src/lib/agents/domain.ts";
import { AgentError, type Snapshot } from "../src/lib/agents/types.ts";
import { currentTrainingWeek, skipWorkouts } from "../src/lib/training/weeks.ts";
import { deleteBlocker, duplicatePlan, endBlocker, hasLoggedSessions, skipBlocker, skipThisWeek } from "../src/lib/training/plan-menu.ts";
import { applyPatch, completeSlot, fixtureSnapshot, NOW } from "./fixtures.ts";

function refuses(state: Snapshot, operation: unknown, code: string): void {
  const before = structuredClone(state);
  assert.throws(() => prepareChange(state, operation, NOW), (error: unknown) => {
    assert.ok(error instanceof AgentError);
    assert.equal(error.code, code);
    assert.match(error.message, /^[A-Z].*\.$/, "a plain sentence");
    return true;
  });
  assert.deepEqual(state, before, "a refusal leaves the snapshot untouched");
}

test("skip_week closes the current week's open workouts exactly as the app's skip does", () => {
  const state = fixtureSnapshot(); completeSlot(state, 1);
  const meso = state.mesocycles[0];
  const change = prepareChange(state, { action: "skip_week", mesocycleId: meso.id }, NOW);
  assert.equal(change.scope, "plans:write");
  assert.equal(change.undoable, true);
  assert.deepEqual(change.patch.mesocycles, [{ ...meso, ...skipWorkouts(meso, 1, ["workout-b"], NOW) }]);
  assert.deepEqual(change.inverse.mesocycles, [meso]);
  assert.equal(currentTrainingWeek(applyPatch(state, change.patch).mesocycles[0]), 2);
  assert.ok(change.diff.length > 0);
});

test("skip_week is refused while a workout from that plan is in progress, but not one from another plan", () => {
  const state = fixtureSnapshot();
  const started = applyPatch(state, prepareChange(state, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 1 }, NOW).patch);
  refuses(started, { action: "skip_week", mesocycleId: "meso-a" }, "workout_in_progress");
  const elsewhere = structuredClone(started);
  elsewhere.preferences.activeWorkout!.mesocycleId = "meso-other";
  assert.ok(prepareChange(elsewhere, { action: "skip_week", mesocycleId: "meso-a" }, NOW).patch.mesocycles);
});

test("skip_week refusals: inactive plan, finished plan, workouts that are not open this week", () => {
  const inactive = fixtureSnapshot(); inactive.mesocycles[0].active = false;
  refuses(inactive, { action: "skip_week", mesocycleId: "meso-a" }, "plan_not_active");
  const done = fixtureSnapshot();
  for (let week = 1; week <= 4; week++) { completeSlot(done, week, 0); completeSlot(done, week, 1); }
  refuses(done, { action: "skip_week", mesocycleId: "meso-a" }, "plan_complete");
  const partly = fixtureSnapshot(); completeSlot(partly, 1);
  refuses(partly, { action: "skip_week", mesocycleId: "meso-a", workoutIds: ["workout-a"] }, "workout_not_open");
  refuses(partly, { action: "skip_week", mesocycleId: "meso-a", workoutIds: ["nope"] }, "workout_not_open");
  const one = prepareChange(fixtureSnapshot(), { action: "skip_week", mesocycleId: "meso-a", workoutIds: ["workout-b"] }, NOW);
  assert.deepEqual(one.patch.mesocycles![0].skippedWorkouts, [{ workoutId: "workout-b", week: 1, skippedAt: NOW }]);
});

test("duplicate_plan adds an inactive copy under the new name with no logged sessions, like the app's Duplicate", () => {
  const state = fixtureSnapshot(); completeSlot(state, 1);
  const source = state.mesocycles[0];
  const change = prepareChange(state, { action: "duplicate_plan", mesocycleId: "meso-a", name: "  Summer block " }, NOW, () => "copy");
  assert.deepEqual(change.patch.mesocycles, [duplicatePlan(source, "Summer block", { id: "meso-copy", createdAt: NOW })]);
  const copy = change.patch.mesocycles![0];
  assert.equal(copy.name, "Summer block"); assert.equal(copy.active, false);
  assert.deepEqual(copy.completedWorkouts, []); assert.equal(copy.skippedWorkouts, undefined);
  assert.deepEqual(change.inverse.deleteMesocycleIds, ["meso-copy"]);
  assert.equal(applyPatch(state, change.patch).mesocycles[0].active, true, "the source plan is untouched");
});

test("end_plan keeps history; it is refused for an inactive plan or while its workout is in progress", () => {
  const state = fixtureSnapshot(); completeSlot(state, 1);
  const change = prepareChange(state, { action: "end_plan", mesocycleId: "meso-a" }, NOW);
  const ended = applyPatch(state, change.patch).mesocycles[0];
  assert.equal(ended.active, false);
  assert.deepEqual(ended.completedWorkouts, state.mesocycles[0].completedWorkouts);
  assert.equal(change.patch.history, undefined);
  const inactive = fixtureSnapshot(); inactive.mesocycles[0].active = false;
  refuses(inactive, { action: "end_plan", mesocycleId: "meso-a" }, "plan_not_active");
  const s = fixtureSnapshot();
  refuses(applyPatch(s, prepareChange(s, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 1 }, NOW).patch), { action: "end_plan", mesocycleId: "meso-a" }, "workout_in_progress");
});

test("delete_plan works only with no logged sessions, active or not, like the app's Delete", () => {
  const fresh = fixtureSnapshot();
  const change = prepareChange(fresh, { action: "delete_plan", mesocycleId: "meso-a" }, NOW);
  assert.deepEqual(change.patch.deleteMesocycleIds, ["meso-a"]);
  assert.deepEqual(change.inverse.mesocycles, fresh.mesocycles);
  const trained = fixtureSnapshot(); completeSlot(trained, 1);
  refuses(trained, { action: "delete_plan", mesocycleId: "meso-a" }, "plan_has_sessions");
  const withHistory = fixtureSnapshot();
  withHistory.history.push({ id: "h1", name: "Push", dayOfWeek: 1, completed: true, exercises: [], mesocycleId: "meso-a" });
  refuses(withHistory, { action: "delete_plan", mesocycleId: "meso-a" }, "plan_has_sessions");
  const s = fixtureSnapshot();
  refuses(applyPatch(s, prepareChange(s, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 1 }, NOW).patch), { action: "delete_plan", mesocycleId: "meso-a" }, "workout_in_progress");
});

test("rename_plan renames; the old routine names stay as aliases of the plan actions", () => {
  const state = fixtureSnapshot();
  const renamed = prepareChange(state, { action: "rename_plan", mesocycleId: "meso-a", name: "Spring" }, NOW);
  assert.equal(renamed.patch.mesocycles![0].name, "Spring");
  assert.deepEqual(prepareChange(state, { action: "rename_routine", mesocycleId: "meso-a", name: "Spring" }, NOW).patch, renamed.patch);
  const inactive = fixtureSnapshot(); inactive.mesocycles[0].active = false;
  assert.deepEqual(prepareChange(inactive, { action: "delete_unused_routine", mesocycleId: "meso-a" }, NOW).patch,
    prepareChange(inactive, { action: "delete_plan", mesocycleId: "meso-a" }, NOW).patch);
  assert.throws(() => prepareChange(state, { action: "rename_plan", mesocycleId: "meso-a", name: "Four-week block" }, NOW), /makes no change/);
});

test("delete_unused_routine keeps its old contract: inactive plans only; delete_plan may delete the active unused plan", () => {
  const state = fixtureSnapshot();
  assert.equal(state.mesocycles[0].active, true);
  refuses(state, { action: "delete_unused_routine", mesocycleId: "meso-a" }, "plan_is_active");
  assert.deepEqual(prepareChange(state, { action: "delete_plan", mesocycleId: "meso-a" }, NOW).patch.deleteMesocycleIds, ["meso-a"]);
});

test("the app's menu and the connector answer from the same rules", () => {
  const state = fixtureSnapshot(); completeSlot(state, 1);
  const meso = state.mesocycles[0], ctx = { activeWorkout: null, mesocycles: state.mesocycles };
  assert.equal(skipBlocker(meso, ctx), null);
  assert.equal(endBlocker(meso, ctx), null);
  assert.equal(deleteBlocker(meso, ctx)?.code, "plan_has_sessions");
  assert.equal(hasLoggedSessions(meso), true);
  const app = skipThisWeek(meso, ctx, undefined, NOW);
  assert.ok(app.ok);
  assert.deepEqual(prepareChange(state, { action: "skip_week", mesocycleId: "meso-a" }, NOW).patch.mesocycles![0].skippedWorkouts, app.fields.skippedWorkouts);
});
