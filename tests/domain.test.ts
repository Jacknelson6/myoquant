import assert from "node:assert/strict";
import test from "node:test";
import { exerciseCatalog, prepareChange } from "../src/lib/agents/domain.ts";
import { applyWeekDecisions, decideNextWeek } from "../src/lib/training/engine/volume.ts";
import type { RecoveryCheckIn } from "../src/lib/training/types.ts";
import { actionScopes, operationSchema, scopes } from "../src/lib/agents/schema.ts";
import { AgentError, type Snapshot } from "../src/lib/agents/types.ts";
import { currentTrainingWeek, isBlockComplete, plannedWorkout, workoutsForWeek } from "../src/lib/training/weeks.ts";
import { applyPatch, completeSlot, completeThroughWeek, fixtureCustomExercise, fixtureSnapshot, fixtureWorkout, NOW, weekEdit } from "./fixtures.ts";

function rejectsChange(state: Snapshot, operation: unknown, message: RegExp): void {
  const before = structuredClone(state);
  assert.throws(() => prepareChange(state, operation, NOW), error => error instanceof AgentError && error.code === "invalid_change" && message.test(error.message));
  assert.deepEqual(state, before, "rejected operations must leave the snapshot untouched");
}

function start(state = fixtureSnapshot()): Snapshot {
  return applyPatch(state, prepareChange(state, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: currentTrainingWeek(state.mesocycles[0]) }, NOW).patch);
}

function logged(state = start()): Snapshot {
  return applyPatch(state, prepareChange(state, { action: "log_set", exerciseIndex: 0, setIndex: 0, weight: 65, reps: 9, completed: true, feedback: { performance: "right", estimatedRIR: 2 } }, NOW + 100).patch);
}

test("week progression finds the earliest incomplete week, ignoring duplicate and out-of-order records", () => {
  const state = fixtureSnapshot();
  completeSlot(state, 2); completeSlot(state, 1); completeSlot(state, 1);
  assert.equal(currentTrainingWeek(state.mesocycles[0]), 1);
  completeSlot(state, 1, 1);
  assert.equal(currentTrainingWeek(state.mesocycles[0]), 2);
  assert.equal(isBlockComplete(state.mesocycles[0]), false);
});

test("only every scheduled slot in every week completes a block", () => {
  const state = fixtureSnapshot(); completeThroughWeek(state, 4);
  assert.equal(isBlockComplete(state.mesocycles[0]), true);
  state.mesocycles[0].completedWorkouts!.pop();
  assert.equal(isBlockComplete(state.mesocycles[0]), false);
});

test("editing a future week preserves the baseline, other weeks, progression, and history", () => {
  const state = fixtureSnapshot(); completeThroughWeek(state, 1);
  const before = structuredClone(state), operation = weekEdit(state, 3);
  operation.workouts[0].exercises[0].targetReps = 12;
  const change = prepareChange(state, operation, NOW);
  const result = applyPatch(state, change.patch).mesocycles[0];
  assert.deepEqual(state, before);
  assert.deepEqual(result.workouts, before.mesocycles[0].workouts);
  assert.deepEqual(workoutsForWeek(result, 2), before.mesocycles[0].workouts);
  assert.equal(workoutsForWeek(result, 3)[0].exercises[0].targetReps, 12);
  assert.deepEqual(result.completedWorkouts, before.mesocycles[0].completedWorkouts);
  assert.deepEqual(result.volumeProgression, before.mesocycles[0].volumeProgression);
  assert.equal(result.durationWeeks, 4);
  assert.equal(change.patch.history, undefined);
  assert.deepEqual(change.inverse.mesocycles, before.mesocycles);
});

test("current-week edits accept untouched completed slots while changing remaining slots", () => {
  const state = fixtureSnapshot(); completeSlot(state, 1);
  const operation = weekEdit(state); operation.workouts[1].exercises[0].targetReps = 12;
  const change = prepareChange(state, operation, NOW), result = change.patch.mesocycles![0];
  assert.deepEqual(result.weekWorkouts!["1"][0], state.mesocycles[0].workouts[0]);
  assert.equal(result.weekWorkouts!["1"][1].exercises[0].targetReps, 12);
  assert.deepEqual(result.completedWorkouts, state.mesocycles[0].completedWorkouts);
});

test("completed slots cannot have their names, sets, reps, or loads changed", () => {
  const state = fixtureSnapshot(); completeSlot(state, 1);
  for (const field of ["name", "targetSets", "targetReps", "suggestedWeight"] as const) {
    const operation = weekEdit(state);
    if (field === "name") operation.workouts[0].name = "Changed";
    else operation.workouts[0].exercises[0][field] = field === "targetSets" ? 5 : 20;
    rejectsChange(state, operation, /completed workout slot cannot be changed/);
  }
});

test("edits reject past weeks, weeks beyond the block, and completed blocks", () => {
  const state = fixtureSnapshot(); completeThroughWeek(state, 1);
  rejectsChange(state, weekEdit(state, 1), /current or a future week/);
  rejectsChange(state, weekEdit(state, 5), /current or a future week/);
  completeThroughWeek(state, 4);
  rejectsChange(state, weekEdit(state, 4), /plan is complete/);
});

test("week edits preserve workout identities, number of sessions, and schedule", () => {
  const state = fixtureSnapshot();
  const unknown = weekEdit(state); unknown.workouts[0].id = "new-workout";
  const duplicate = weekEdit(state); duplicate.workouts[1].id = duplicate.workouts[0].id;
  const missing = weekEdit(state); missing.workouts.pop();
  for (const operation of [unknown, duplicate, missing]) rejectsChange(state, operation, /same workout IDs/);
  const moved = weekEdit(state); moved.workouts[0].dayOfWeek = 3;
  rejectsChange(state, moved, /scheduled days stable/);
});

test("week edits reject unknown or duplicate exercises", () => {
  const state = fixtureSnapshot();
  const unknown = weekEdit(state); unknown.workouts[0].exercises[0].exerciseId = "imaginary-lift";
  rejectsChange(state, unknown, /Unknown exercise/);
  const duplicate = weekEdit(state); duplicate.workouts[0].exercises.push({ ...duplicate.workouts[0].exercises[0] });
  rejectsChange(state, duplicate, /only once per workout/);
});

test("week edits reject excess recoverable volume and warn above adaptive volume", () => {
  const state = fixtureSnapshot();
  state.profile!.volumeLandmarks.Chest = { mv: 1, mev: 2, mav: 4, mrv: 6 };
  const operation = weekEdit(state); operation.workouts[0].exercises[0].targetSets = 7;
  assert.throws(() => prepareChange(state, operation, NOW), (e: unknown) => e instanceof AgentError && e.code === "over_limit" && /over its Limit of 6/.test(e.message) && !/MRV/.test(e.message));
  operation.workouts[0].exercises[0].targetSets = 5;
  // The lifter reads these in the app (Apply on a weekly review): Sweet spot and Limit, never MAV or MRV.
  const sweet = prepareChange(state, operation, NOW).warnings.join(" ");
  assert.match(sweet, /Chest is above its Sweet spot/); assert.doesNotMatch(sweet, /MAV|MRV/);
  operation.workouts[0].exercises[0].targetSets = 7;
  const limit = prepareChange(state, operation, NOW, undefined, { allowAboveMrv: true }).warnings.join(" ");
  assert.match(limit, /Chest is above its Limit: 7 weighted sets \(Limit 6\)/); assert.doesNotMatch(limit, /MAV|MRV/);
});

test("an in-progress session blocks routine edits and activation changes", () => {
  const state = start();
  rejectsChange(state, weekEdit(state, 2), /Finish or cancel/);
  rejectsChange(state, { action: "set_routine_active", mesocycleId: "meso-a", active: false }, /Finish or cancel/);
});

test("deload planning halves sets, reduces performed reps, and resets logged completion", () => {
  const state = fixtureSnapshot(), meso = state.mesocycles[0];
  meso.workouts[0].exercises[0].targetSets = 5;
  completeSlot(state, 3);
  const before = structuredClone(state), workout = plannedWorkout(meso, "workout-a", 4);
  assert.equal(workout.exercises[0].targetSets, 3);
  assert.equal(workout.exercises[0].sets.length, 3);
  assert.ok(workout.exercises[0].sets.every(s => s.reps === 6 && s.weight === 60 && !s.completed));
  assert.equal(workout.targetWeek, 4);
  assert.deepEqual(state, before);
});

test("deload edits cannot increase sets, reps, load, or add exercises", () => {
  const state = fixtureSnapshot(); state.mesocycles[0].workouts[0].exercises[0].suggestedWeight = 60;
  for (const field of ["targetSets", "targetReps", "suggestedWeight"] as const) {
    const operation = weekEdit(state, 4); operation.workouts[0].exercises[0][field] = field === "targetSets" ? 5 : 70;
    rejectsChange(state, operation, /deload week cannot gain sets|Deload edits may reduce/);
  }
  const added = weekEdit(state, 4);
  added.workouts[0].exercises[0].targetSets = 2;
  added.workouts[0].exercises.push({ exerciseId: "db-flat-bench", targetSets: 1, targetReps: 8 });
  rejectsChange(state, added, /cannot add exercises/);
});

test("deload edits may reduce work and cannot restore it through a later preview", () => {
  const state = fixtureSnapshot(), operation = weekEdit(state, 4);
  operation.workouts[0].exercises[0].targetSets = 2;
  operation.workouts[0].exercises[0].targetReps = 8;
  const next = applyPatch(state, prepareChange(state, operation, NOW).patch);
  const restored = weekEdit(next, 4); restored.workouts[0].exercises[0].targetSets = 4;
  rejectsChange(next, restored, /deload week cannot gain sets/);
});

test("removing an explicit deload load cannot silently restore a heavier historical load", () => {
  const state = fixtureSnapshot();
  state.mesocycles[0].workouts[0].exercises[0].suggestedWeight = 40;
  completeThroughWeek(state, 3);
  const operation = weekEdit(state, 4);
  delete operation.workouts[0].exercises[0].suggestedWeight;
  const beforeLoad = plannedWorkout(state.mesocycles[0], "workout-a", 4).exercises[0].sets[0].weight;
  let next: Snapshot;
  try { next = applyPatch(state, prepareChange(state, operation, NOW).patch); }
  catch (error) { assert.ok(error instanceof AgentError && /deload/i.test(error.message)); return; }
  const afterLoad = plannedWorkout(next.mesocycles[0], "workout-a", 4).exercises[0].sets[0].weight;
  assert.ok(afterLoad <= beforeLoad, `deload load rose from ${beforeLoad} to ${afterLoad}`);
});

test("active workout editing cannot bypass the deload volume cap", () => {
  const state = fixtureSnapshot(); completeThroughWeek(state, 3);
  const active = start(state);
  rejectsChange(active, { action: "edit_active_workout", exercises: [{ exerciseId: "bb-flat-bench", targetSets: 10, targetReps: 20, suggestedWeight: 100 }] }, /deload/i);
});

test("start, log, and finish save one immutable completion and advance only after all slots", () => {
  const initial = fixtureSnapshot(), before = structuredClone(initial);
  const active = start(initial);
  assert.deepEqual(initial, before);
  assert.equal(active.preferences.activeWorkout!.startedAt, NOW);
  assert.equal(active.preferences.activeWorkout!.exercises[0].sets.length, 4, "week 1 ramp of 8 is held to the 4-set cap for one chest exercise");
  const activeBefore = structuredClone(active), withSet = logged(active);
  assert.equal(withSet.preferences.activeWorkout!.exercises[0].sets[0].weight, 65);
  assert.equal(withSet.preferences.activeWorkout!.exercises[0].sets[0].timestamp, NOW + 100);
  assert.deepEqual(active, activeBefore);
  const change = prepareChange(withSet, { action: "finish_workout" }, NOW + 200);
  const finished = applyPatch(withSet, change.patch);
  assert.equal(change.undoable, false);
  assert.equal(finished.preferences.activeWorkout, null);
  assert.equal(finished.history.length, 1);
  assert.equal(finished.history[0].completed, true);
  assert.equal(finished.history[0].mesocycleId, "meso-a");
  assert.equal(finished.mesocycles[0].completedWorkouts!.length, 1);
  assert.equal(currentTrainingWeek(finished.mesocycles[0]), 1);
  rejectsChange(finished, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 1 }, /already complete/);
});

test("finishing every slot advances a week while carrying weights without copying old rep targets", () => {
  let state = logged();
  state = applyPatch(state, prepareChange(state, { action: "finish_workout" }, NOW + 200).patch);
  state = applyPatch(state, prepareChange(state, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-b", week: 1 }, NOW + 300).patch);
  state = logged(state);
  state = applyPatch(state, prepareChange(state, { action: "finish_workout" }, NOW + 400).patch);
  assert.equal(currentTrainingWeek(state.mesocycles[0]), 2);
  state = start(state);
  assert.equal(state.preferences.activeWorkout!.targetWeek, 2);
  // 65 x 9 at 3 left in week 1; week 2 asks for 1 left, so +2 reps passes the 5-10 range and the load steps up.
  assert.equal(state.preferences.activeWorkout!.exercises[0].sets[0].weight, 67.5);
  assert.equal(state.preferences.activeWorkout!.exercises[0].sets[0].reps, 9);
  assert.equal(state.history.length, 2);
});

test("start rejects inactive routines and jumping ahead", () => {
  const state = fixtureSnapshot();
  rejectsChange(state, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 2 }, /current training week/);
  state.mesocycles[0].active = false;
  rejectsChange(state, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 1 }, /active, unfinished/);
});

test("finish rejects an empty session and duplicate completion from a stale session", () => {
  rejectsChange(start(), { action: "finish_workout" }, /at least one set/);
  const state = logged(); completeSlot(state, 1);
  rejectsChange(state, { action: "finish_workout" }, /already completed/);
});

test("log_set requires an active session and valid indices", () => {
  const operation = { action: "log_set", exerciseIndex: 0, setIndex: 0, weight: 50, reps: 8, completed: true };
  rejectsChange(fixtureSnapshot(), operation, /No in-progress workout/);
  rejectsChange(start(), { ...operation, setIndex: 9 }, /Set index does not exist/);
  rejectsChange(start(), { ...operation, exerciseIndex: 9 }, /Set index does not exist/);
});

test("active edits retain logged sets, and cannot remove a logged exercise or truncate logged sets", () => {
  const state = logged(), exercise = state.preferences.activeWorkout!.exercises[0];
  const operation = { action: "edit_active_workout", exercises: [{ exerciseId: exercise.exerciseId, targetSets: 5, targetReps: 12 }] };
  const next = applyPatch(state, prepareChange(state, operation, NOW).patch);
  assert.deepEqual(next.preferences.activeWorkout!.exercises[0].sets[0], exercise.sets[0]);
  assert.equal(next.preferences.activeWorkout!.exercises[0].sets.length, 5);
  rejectsChange(state, { ...operation, exercises: [{ exerciseId: "db-flat-bench", targetSets: 4, targetReps: 12 }] }, /Keep all logged sets/);
  const lastLogged = applyPatch(state, prepareChange(state, { action: "log_set", exerciseIndex: 0, setIndex: 3, weight: 60, reps: 8, completed: true }, NOW).patch);
  rejectsChange(lastLogged, { ...operation, exercises: [{ exerciseId: exercise.exerciseId, targetSets: 3, targetReps: 12 }] }, /Keep all logged sets/);
});

test("cancelling a workout preserves completed history", () => {
  const state = logged(); state.history.push({ ...fixtureWorkout("historic"), completed: true, mesocycleId: "meso-a" });
  const next = applyPatch(state, prepareChange(state, { action: "cancel_workout" }, NOW).patch);
  assert.equal(next.preferences.activeWorkout, null);
  assert.deepEqual(next.history, state.history);
  assert.deepEqual(next.mesocycles, state.mesocycles);
});

test("settings edits merge landmarks without changing stored training records", () => {
  const state = fixtureSnapshot(); completeSlot(state, 1);
  const before = structuredClone(state);
  const change = prepareChange(state, { action: "update_settings", settings: { name: "Alex", volumeLandmarks: { Chest: { mv: 4, mev: 8, mav: 17, mrv: 21 } } } }, NOW);
  assert.equal(change.patch.profile!.name, "Alex");
  assert.equal(change.patch.profile!.volumeLandmarks.Chest.mrv, 21);
  assert.deepEqual(change.patch.profile!.volumeLandmarks.Back, before.profile!.volumeLandmarks.Back);
  assert.equal(change.patch.mesocycles, undefined);
  assert.equal(change.patch.history, undefined);
  assert.deepEqual(state, before);
});

test("units may change before training data contains loads", () => {
  const state = fixtureSnapshot();
  assert.equal(prepareChange(state, { action: "update_settings", settings: { weightUnit: "lbs" } }, NOW).patch.profile!.weightUnit, "lbs");
});

test("units cannot relabel loads in history, completion records, plans, or active sessions", () => {
  const cases = [fixtureSnapshot(), fixtureSnapshot(), fixtureSnapshot(), start()];
  cases[0].history.push({ ...fixtureWorkout("historic"), completed: true, mesocycleId: "meso-a" });
  completeSlot(cases[1], 1);
  cases[2].mesocycles[0].workouts[0].exercises[0].suggestedWeight = 60;
  for (const state of cases) rejectsChange(state, { action: "update_settings", settings: { weightUnit: "lbs" } }, /Units cannot change/);
});

test("units cannot relabel loads stored only in future-week overrides", () => {
  const state = fixtureSnapshot();
  state.mesocycles[0].weekWorkouts = { "2": [fixtureWorkout(), fixtureWorkout("workout-b", "lat-pulldown", 4)] };
  state.mesocycles[0].weekWorkouts["2"][0].exercises[0].suggestedWeight = 60;
  rejectsChange(state, { action: "update_settings", settings: { weightUnit: "lbs" } }, /Units cannot change/);
});

test("schema rejects malformed landmarks, invalid numeric targets, and hidden extra mutation fields", () => {
  assert.equal(operationSchema.safeParse({ action: "update_settings", settings: { volumeLandmarks: { Chest: { mv: 8, mev: 4, mav: 12, mrv: 16 } } } }).success, false);
  const operation = weekEdit(fixtureSnapshot()); operation.workouts[0].exercises[0].targetSets = 0;
  assert.equal(operationSchema.safeParse(operation).success, false);
  assert.equal(operationSchema.safeParse({ action: "rename_routine", mesocycleId: "meso-a", name: "Renamed", durationWeeks: 1 }).success, false);
  rejectsChange(fixtureSnapshot(), { action: "update_settings", settings: {} }, /at least one setting/);
});

test("every mutation has the corresponding write scope", () => {
  const expected = {
    "plans:write": ["create_routine", "edit_week", "rename_routine", "set_routine_active", "delete_unused_routine", "skip_week", "duplicate_plan", "end_plan", "rename_plan", "delete_plan"],
    "settings:write": ["update_settings"],
    "library:write": ["set_favorite", "save_custom_exercise", "remove_custom_exercise", "save_custom_split", "remove_custom_split"],
    "workouts:write": ["start_workout", "log_set", "edit_active_workout", "set_workout_feedback", "set_exercise_feedback", "finish_workout", "cancel_workout"],
  };
  assert.equal(Object.keys(actionScopes).length, operationSchema.options.length);
  for (const [scope, actions] of Object.entries(expected)) for (const action of actions) assert.equal(actionScopes[action as keyof typeof actionScopes], scope);
  assert.ok(scopes.includes("data:read")); assert.ok(scopes.includes("data:export"));
  assert.equal(prepareChange(fixtureSnapshot(), { action: "rename_routine", mesocycleId: "meso-a", name: "Renamed" }, NOW).scope, "plans:write");
});

test("unused custom exercises can be removed with stale favorites cleaned up", () => {
  const state = fixtureSnapshot(); state.preferences.customExercises = [fixtureCustomExercise()];
  state.preferences.favoriteExercises = ["bb-flat-bench", "custom-curl"];
  const next = applyPatch(state, prepareChange(state, { action: "remove_custom_exercise", exerciseId: "custom-curl" }, NOW).patch);
  assert.deepEqual(next.preferences.customExercises, []);
  assert.deepEqual(next.preferences.favoriteExercises, ["bb-flat-bench"]);
});

test("custom exercise deletion preserves references in base plans, overrides, completions, history, and active sessions", () => {
  const cases = Array.from({ length: 5 }, () => { const state = fixtureSnapshot(); state.preferences.customExercises = [fixtureCustomExercise()]; return state; });
  cases[0].mesocycles[0].workouts[0].exercises[0].exerciseId = "custom-curl";
  cases[1].mesocycles[0].weekWorkouts = { "2": [fixtureWorkout("workout-a", "custom-curl")] };
  completeSlot(cases[2], 1); cases[2].mesocycles[0].completedWorkouts![0].exercises[0].exerciseId = "custom-curl";
  cases[3].history.push({ ...fixtureWorkout("historic", "custom-curl"), completed: true, mesocycleId: "meso-a" });
  cases[4].preferences.activeWorkout = fixtureWorkout("active", "custom-curl");
  for (const state of cases) rejectsChange(state, { action: "remove_custom_exercise", exerciseId: "custom-curl" }, /referenced by training data/);
});

test("custom exercise edits preserve analytics muscle assignments and built-in catalog entries", () => {
  const state = fixtureSnapshot(), exercise = fixtureCustomExercise(); state.preferences.customExercises = [exercise];
  rejectsChange(state, { action: "save_custom_exercise", exercise: { ...exercise, primaryMuscle: "Chest" } }, /Muscle assignments.*immutable/);
  rejectsChange(state, { action: "save_custom_exercise", exercise: { ...exercise, secondaryMuscles: ["Back"] } }, /Muscle assignments.*immutable/);
  rejectsChange(state, { action: "save_custom_exercise", exercise: { ...exercise, id: "bb-flat-bench" } }, /Built-in exercises/);
  const change = prepareChange(state, { action: "save_custom_exercise", exercise: { ...exercise, notes: "Updated setup cue" } }, NOW);
  assert.equal(change.patch.preferences!.customExercises[0].notes, "Updated setup cue");
  assert.equal(exercise.notes, "Personal setup");
});

test("custom libraries reject inconsistent exercise definitions and split day arrays", () => {
  const state = fixtureSnapshot(), exercise = fixtureCustomExercise();
  rejectsChange(state, { action: "save_custom_exercise", exercise: { ...exercise, recommendedRepRange: { min: 12, max: 8 } } }, /Minimum reps/);
  rejectsChange(state, { action: "save_custom_exercise", exercise: { ...exercise, secondaryMuscles: ["Biceps"] } }, /exclude the primary/);
  rejectsChange(state, { action: "save_custom_split", split: { id: "custom-split", name: "Custom", daysPerWeek: 2, dayLabels: ["Upper"], muscleGroupsPerDay: [["Chest"]] } }, /must match daysPerWeek/);
});

test("creating a routine assigns stable IDs and starts inactive without editing the current block", () => {
  const state = fixtureSnapshot(), before = structuredClone(state); let id = 0;
  const change = prepareChange(state, { action: "create_routine", name: "Next block", split: "Custom", durationWeeks: 5,
    workouts: [{ name: "Full body", dayOfWeek: 2, exercises: [{ exerciseId: "bb-flat-bench", targetSets: 3, targetReps: 10 }] }] }, NOW, () => String(++id));
  assert.deepEqual(state, before);
  assert.equal(change.patch.mesocycles!.length, 1);
  assert.equal(change.patch.mesocycles![0].active, false);
  assert.equal(change.patch.mesocycles![0].id, "meso-1");
  assert.equal(change.patch.mesocycles![0].workouts[0].id, "workout-2");
  assert.deepEqual(change.inverse.deleteMesocycleIds, ["meso-1"]);
});

test("activating a second routine and deleting trained routines cannot erase the active block", () => {
  const state = fixtureSnapshot(); state.mesocycles.push({ ...structuredClone(state.mesocycles[0]), id: "meso-b", active: false });
  rejectsChange(state, { action: "set_routine_active", mesocycleId: "meso-b", active: true }, /End the active routine/);
  state.mesocycles[0].active = false; completeSlot(state, 1);
  assert.throws(() => prepareChange(state, { action: "delete_unused_routine", mesocycleId: "meso-a" }, NOW), (e: unknown) => e instanceof AgentError && e.code === "plan_has_sessions");
});

test("creating a routine requires a profile, unique days, and catalog exercises", () => {
  const state = fixtureSnapshot();
  const operation = { action: "create_routine", name: "Next block", split: "Custom", durationWeeks: 4,
    workouts: [{ name: "Push", dayOfWeek: 1, exercises: [{ exerciseId: "bb-flat-bench", targetSets: 3, targetReps: 10 }] }] };
  const duplicate = structuredClone(operation); duplicate.workouts.push(structuredClone(duplicate.workouts[0]));
  rejectsChange(state, duplicate, /different training day/);
  const unknown = structuredClone(operation); unknown.workouts[0].exercises[0].exerciseId = "unknown-exercise";
  rejectsChange(state, unknown, /Unknown exercise/);
  state.profile = null;
  rejectsChange(state, operation, /training profile/);
});

test("MCP start_workout runs the adaptive engine with a check-in", () => {
  const state = fixtureSnapshot();
  completeSlot(state, 1); completeSlot(state, 1, 1);
  const change = prepareChange(state, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 2, checkIn: { Chest: 2 } }, NOW);
  const active = change.patch.preferences!.activeWorkout!;
  assert.deepEqual(active.checkIn, { Chest: 2 });
  assert.ok(active.exercises.every(e => e.targetReason && e.sets.every(s => s.target)), "every set carries an RP target");
  assert.equal(active.startedAt, NOW);
});

// ---- A1: one session lifecycle for the app and the MCP ----------------------------------

const allHealed = (meso: Snapshot["mesocycles"][number]) => Object.fromEntries(Object.keys(meso.volumeProgression).map(m => [m, 0])) as RecoveryCheckIn;

test("MCP start_workout in week 2 decides the week's sets exactly once, the same way as the app", () => {
  let state = fixtureSnapshot(); completeThroughWeek(state, 1);
  state.mesocycles[0].completedWorkouts![0].exercises[0].stimulus = { challenge: 0, pump: 0 };
  const before = state.mesocycles[0];
  const lookup = (id: string) => exerciseCatalog(state).find(e => e.id === id);
  const expected = applyWeekDecisions(before, decideNextWeek({ meso: before, week: 2, lookup, dietPhase: "maintenance",
    landmarks: state.profile!.volumeLandmarks, checkIn: allHealed(before) })).adaptiveSets;
  const first = prepareChange(state, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 2 }, NOW);
  const decided = first.patch.mesocycles?.find(m => m.id === "meso-a");
  assert.ok(decided, "the start writes the plan");
  assert.deepEqual(decided.decidedWeeks, [2]);
  assert.deepEqual(decided.adaptiveSets, expected);
  assert.equal(decided.adaptiveSets!.Chest![1], 4, "week one barely challenged chest, but its one exercise can hold only 4 sets, so that is the target");
  state = applyPatch(state, first.patch);
  state = applyPatch(state, prepareChange(state, { action: "cancel_workout" }, NOW + 1).patch);
  const second = prepareChange(state, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-b", week: 2, checkIn: { Back: 2 } }, NOW + 2);
  assert.equal(second.patch.mesocycles, undefined, "a second start in the week leaves the decision alone");
  assert.equal(second.patch.preferences!.activeWorkout!.targetWeek, 2);
});

test("log_set records reps left in the tank, and finishing keeps it", () => {
  const state = start();
  const next = applyPatch(state, prepareChange(state, { action: "log_set", exerciseIndex: 0, setIndex: 0, weight: 60, reps: 8, completed: true, repsInReserve: 2 }, NOW + 100).patch);
  assert.equal(next.preferences.activeWorkout!.exercises[0].repsInReserve, 2);
  const finished = applyPatch(next, prepareChange(next, { action: "finish_workout" }, NOW + 200).patch);
  assert.equal(finished.mesocycles[0].completedWorkouts![0].exercises[0].repsInReserve, 2);
  assert.equal(operationSchema.safeParse({ action: "log_set", exerciseIndex: 0, setIndex: 0, weight: 60, reps: 8, completed: true, repsInReserve: 5 }).success, false);
});

test("set_exercise_feedback records reps left and the week 1 stimulus check without joint feedback", () => {
  const state = logged();
  const next = applyPatch(state, prepareChange(state, { action: "set_exercise_feedback", exerciseIndex: 0, repsInReserve: 1, stimulus: { challenge: 2, pump: 3 } }, NOW).patch);
  const ex = next.preferences.activeWorkout!.exercises[0];
  assert.equal(ex.repsInReserve, 1);
  assert.deepEqual(ex.stimulus, { challenge: 2, pump: 3 });
  assert.equal(ex.feedback, undefined);
  rejectsChange(state, { action: "set_exercise_feedback", exerciseIndex: 0 }, /at least one/);
  assert.equal(operationSchema.safeParse({ action: "set_exercise_feedback", exerciseIndex: 0, stimulus: { challenge: 4, pump: 0 } }).success, false);
});

test("MCP finish uses the workout's target week and owning mesocycle even when another is active", () => {
  const state = start();
  const other = { ...structuredClone(state.mesocycles[0]), id: "meso-b", name: "Other block", active: true };
  state.mesocycles[0].active = false; state.mesocycles.push(other);
  state.preferences.activeWorkout!.exercises[0].sets[0] = { weight: 60, reps: 8, completed: true };
  const finished = applyPatch(state, prepareChange(state, { action: "finish_workout" }, NOW + 200).patch);
  assert.deepEqual(finished.mesocycles[0].completedWorkouts!.map(r => r.week), [1]);
  assert.deepEqual(finished.mesocycles[1].completedWorkouts, []);
  assert.equal(finished.history[0].mesocycleId, "meso-a");
  assert.equal(finished.mesocycles[0].workouts[0].completed, true, "the template mirror the app reads is kept in step");
});

test("mesocycle action names are aliases of the routine actions", () => {
  const state = fixtureSnapshot();
  const plan = { name: "Next block", split: "PPL", durationWeeks: 4, workouts: [{ name: "Push", dayOfWeek: 1,
    exercises: [{ exerciseId: "bb-flat-bench", targetSets: 3, targetReps: 8, repRange: { min: 6, max: 10 }, loadStep: 2, targetRIR: 3 }] }] };
  const ids = () => { let n = 0; return () => `id-${n++}`; };
  const routine = prepareChange(state, { action: "create_routine", ...plan }, NOW, ids());
  const meso = prepareChange(state, { action: "create_mesocycle", ...plan }, NOW, ids());
  assert.deepEqual(meso.patch, routine.patch);
  assert.equal(meso.scope, "plans:write");
  assert.deepEqual(meso.patch.mesocycles![0].workouts[0].exercises[0].repRange, { min: 6, max: 10 });
  assert.equal(meso.patch.mesocycles![0].workouts[0].exercises[0].loadStep, 2);
  state.mesocycles[0].active = false;
  assert.deepEqual(prepareChange(state, { action: "set_mesocycle_active", mesocycleId: "meso-a", active: true }, NOW).patch,
    prepareChange(state, { action: "set_routine_active", mesocycleId: "meso-a", active: true }, NOW).patch);
  assert.equal(actionScopes.create_mesocycle, "plans:write");
  assert.equal(actionScopes.set_mesocycle_active, "plans:write");
});
