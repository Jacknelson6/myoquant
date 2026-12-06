// Every setting from the AI (#72): each profile field the app edits goes through update_settings, landmark overrides
// can be set and made automatic again with the app's rules, and set_workout_note adds a note to a finished workout.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { profileFields } from "../src/lib/cloud-rows.ts";
import type { UserProfile } from "../src/lib/training/types.ts";
import { applyPreview, createKey, openDatabase, previewOperation, previewPatch, readState, resetDatabase, rpc, service, USER_A, USER_B } from "./db-helper.ts";
import { prepareChange } from "../src/lib/agents/domain.ts";
import { AgentError } from "../src/lib/agents/types.ts";
import { automaticLandmarks, effectiveLandmarks, lifterOverrides } from "../src/lib/training/landmarks.ts";
import { VOLUME_DEFAULTS } from "../src/lib/volume-defaults.ts";
import { completeSession } from "../src/lib/training/lifecycle.ts";
import type { Snapshot } from "../src/lib/agents/types.ts";
import { applyPatch, fixtureSnapshot, NOW } from "./fixtures.ts";

test("a landmark override is stored for that muscle; \"automatic\" makes it automatic again, like the app's reset", () => {
  let state = fixtureSnapshot();
  const custom = { mv: 4, mev: 9, mav: 15, mrv: 21 };
  const set = prepareChange(state, { action: "update_settings", settings: { volumeLandmarks: { Chest: custom } } }, NOW);
  state = applyPatch(state, set.patch);
  assert.deepEqual(lifterOverrides(state.profile!), { Chest: custom });
  assert.deepEqual(effectiveLandmarks({ profile: state.profile!, mesocycles: state.mesocycles }).Chest, custom);

  const reset = prepareChange(state, { action: "update_settings", settings: { volumeLandmarks: { Chest: "automatic" } } }, NOW);
  state = applyPatch(state, reset.patch);
  assert.deepEqual(lifterOverrides(state.profile!), {});
  assert.deepEqual(state.profile!.volumeLandmarks.Chest, VOLUME_DEFAULTS.intermediate.Chest, "stored as the experience defaults, as the app's reset stores them");
  assert.deepEqual(effectiveLandmarks({ profile: state.profile!, mesocycles: state.mesocycles }),
    effectiveLandmarks({ profile: fixtureSnapshot().profile!, mesocycles: state.mesocycles }), "the automatic numbers are back");
  assert.deepEqual(automaticLandmarks({ profile: state.profile!, mesocycles: state.mesocycles }).Chest, VOLUME_DEFAULTS.intermediate.Chest);
});

test("landmark overrides keep the app editor's order and bounds: Keep <= Grow <= Sweet spot <= Limit, 0 to 40 sets", () => {
  const state = fixtureSnapshot();
  const rejects = (Chest: unknown) => assert.throws(() => prepareChange(state, { action: "update_settings", settings: { volumeLandmarks: { Chest } } }, NOW));
  rejects({ mv: 4, mev: 12, mav: 10, mrv: 20 });
  rejects({ mv: 4, mev: 8, mav: 12, mrv: 41 });
  rejects({ mv: -1, mev: 8, mav: 12, mrv: 20 });
  rejects({ mv: 4, mev: 8.5, mav: 12, mrv: 20 });
  rejects("auto");
  const edge = prepareChange(state, { action: "update_settings", settings: { volumeLandmarks: { Chest: { mv: 0, mev: 0, mav: 40, mrv: 40 } } } }, NOW);
  assert.deepEqual(edge.patch.profile!.volumeLandmarks.Chest, { mv: 0, mev: 0, mav: 40, mrv: 40 });
});

test("a lone goal change moves that goal to the top of the ranked list; a list replaces it", () => {
  let state = fixtureSnapshot();
  state = applyPatch(state, prepareChange(state, { action: "update_settings", settings: { goals: ["hypertrophy", "fat-loss", "strength"] } }, NOW).patch);
  assert.deepEqual([state.profile!.goal, state.profile!.goals], ["hypertrophy", ["hypertrophy", "fat-loss", "strength"]]);
  state = applyPatch(state, prepareChange(state, { action: "update_settings", settings: { goal: "strength" } }, NOW).patch);
  assert.deepEqual([state.profile!.goal, state.profile!.goals], ["strength", ["strength", "hypertrophy", "fat-loss"]]);
});

/** A plan with one workout finished the way the app and finish_workout finish it: a plan record and a history row. */
export function finishedSnapshot(): Snapshot {
  let state = fixtureSnapshot();
  state = applyPatch(state, prepareChange(state, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 1 }, NOW - 60_000).patch);
  const workout = state.preferences.activeWorkout!;
  workout.exercises[0].sets[0] = { ...workout.exercises[0].sets[0], weight: 60, reps: 10, completed: true };
  workout.feedback = { jointIssues: "mild" };
  const done = completeSession({ meso: state.mesocycles[0], workout, now: NOW - 30_000 });
  state.mesocycles[0] = done.meso; state.history.push(done.history); state.preferences.activeWorkout = null;
  return state;
}

test("set_workout_note writes the note on the finished workout's plan record and its history row, under workouts:write", () => {
  const state = finishedSnapshot();
  const change = prepareChange(state, { action: "set_workout_note", mesocycleId: "meso-a", completedAt: NOW - 30_000, notes: "  Elbow felt off on the last set.  " }, NOW);
  assert.equal(change.scope, "workouts:write");
  assert.equal(change.undoable, true);
  const after = applyPatch(state, change.patch);
  const record = after.mesocycles[0].completedWorkouts![0];
  assert.deepEqual(record.feedback, { jointIssues: "mild", notes: "Elbow felt off on the last set." }, "other feedback is kept");
  assert.deepEqual(change.patch.historyFeedback, [{ id: state.history[0].id, feedback: { jointIssues: "mild", notes: "Elbow felt off on the last set." } }]);
  assert.deepEqual(change.inverse.historyFeedback, [{ id: state.history[0].id, feedback: { jointIssues: "mild" } }]);
  assert.deepEqual(after.history[0].feedback, record.feedback);
  assert.equal(after.history.length, 1, "no new history row");
  // An empty note clears it; the rest of the feedback stays.
  const cleared = applyPatch(after, prepareChange(after, { action: "set_workout_note", mesocycleId: "meso-a", completedAt: NOW - 30_000, notes: "  " }, NOW).patch);
  assert.deepEqual(cleared.mesocycles[0].completedWorkouts![0].feedback, { jointIssues: "mild" });
  assert.deepEqual(cleared.history[0].feedback, { jointIssues: "mild" });
});

test("set_workout_note works on finished sessions only", () => {
  const state = finishedSnapshot();
  const refused = (s: Snapshot, op: Record<string, unknown>) => assert.throws(() => prepareChange(s, { action: "set_workout_note", notes: "Note", ...op }, NOW),
    (e: unknown) => e instanceof AgentError && e.code === "workout_not_finished" && /set_workout_feedback/.test(e.message));
  refused(state, { mesocycleId: "meso-a", completedAt: NOW - 1 });
  refused(state, { mesocycleId: "meso-other", completedAt: NOW - 30_000 });
  const started = applyPatch(state, prepareChange(state, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-b", week: 1 }, NOW).patch);
  refused(started, { mesocycleId: "meso-a", completedAt: started.preferences.activeWorkout!.startedAt! });
  assert.throws(() => prepareChange(state, { action: "set_workout_note", mesocycleId: "meso-a", completedAt: NOW - 30_000, notes: "x".repeat(2001) }, NOW));
});

// ---- Database: the connector's rows, compared with what the app's own row builders write -------------------------

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

const storedProfile = async () => (await db.query<{ row: Record<string, unknown> }>("select to_jsonb(p) as row from public.profiles p where id = $1", [USER_A])).rows[0].row;
const pick = (row: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.map(k => [k, row[k] ?? null]));

test("database: every field set through update_settings lands in the app's profile row and reads back the same", async () => {
  const key = await createKey(db);
  const custom = { mv: 2, mev: 7, mav: 13, mrv: 19 };
  const settings = { name: "Alex", trainingAge: "advanced", goals: ["strength", "fat-loss"], dietPhase: "hypocaloric", availableDays: 5,
    weightUnit: "lbs", autoProgression: false, notes: "Left shoulder is cranky.", volumeLandmarks: { Back: custom } } as const;
  const before = (await readState(db, key.hash)).profile!;
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings }));
  const expected: UserProfile = { ...before, name: "Alex", trainingAge: "advanced", goal: "strength", goals: ["strength", "fat-loss"], dietPhase: "hypocaloric",
    availableDays: 5, weightUnit: "lbs", autoProgression: false, notes: "Left shoulder is cranky.", volumeLandmarks: { ...before.volumeLandmarks, Back: custom } };
  const fields = profileFields(expected);
  assert.deepEqual(pick(await storedProfile(), Object.keys(fields)), pick(fields as Record<string, unknown>, Object.keys(fields)), "the row the app would have written");
  assert.deepEqual((await readState(db, key.hash)).profile, expected);
  assert.deepEqual(lifterOverrides(expected), { Back: custom });

  // Each field again on its own, one change at a time, reads back.
  const single: [Record<string, unknown>, Partial<UserProfile>][] = [
    [{ name: "Blair" }, { name: "Blair" }], [{ trainingAge: "beginner" }, { trainingAge: "beginner" }],
    [{ goal: "maintenance" }, { goal: "maintenance", goals: ["maintenance", "strength", "fat-loss"] }],
    [{ dietPhase: "hypercaloric" }, { dietPhase: "hypercaloric" }], [{ availableDays: 3 }, { availableDays: 3 }],
    [{ weightUnit: "kg" }, { weightUnit: "kg" }], [{ autoProgression: true }, { autoProgression: true }], [{ notes: "" }, { notes: undefined }],
    [{ volumeLandmarks: { Back: "automatic" } }, { volumeLandmarks: { ...expected.volumeLandmarks, Back: VOLUME_DEFAULTS.beginner.Back } }],
  ];
  for (const [i, [change, fieldsAfter]] of single.entries()) {
    const was = (await readState(db, key.hash)).profile!;
    await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: change }), `single-${i}-0000`);
    const now = (await readState(db, key.hash)).profile!;
    const want = { ...was, ...fieldsAfter }; if (fieldsAfter.notes === undefined && "notes" in fieldsAfter) delete want.notes;
    assert.deepEqual(now, want, `update_settings ${JSON.stringify(change)}`);
  }
  assert.deepEqual(lifterOverrides((await readState(db, key.hash)).profile!), {}, "Back is automatic again");
});

test("database: set_workout_note updates the plan record and the history row, and undo restores both", async () => {
  const key = await createKey(db);
  // Finish a workout through the connector, the same path the app's lifecycle takes.
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 1 }), "finish-0001");
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "log_set", exerciseIndex: 0, setIndex: 0, weight: 60, reps: 10, completed: true }), "finish-0002");
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "finish_workout" }), "finish-0003");
  const finished = await readState(db, key.hash);
  const completedAt = finished.history[0].completedAt!;

  const applied = await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "set_workout_note", mesocycleId: "meso-a", completedAt, notes: "Grip gave out first." }), "note-0001");
  const noted = await readState(db, key.hash);
  assert.equal(noted.mesocycles[0].completedWorkouts![0].feedback?.notes, "Grip gave out first.");
  assert.equal(noted.history[0].feedback?.notes, "Grip gave out first.");
  const row = (await db.query<{ completed_workouts: { feedback?: { notes?: string } }[] }>("select completed_workouts from public.mesocycles where id = 'meso-a'")).rows[0];
  assert.equal(row.completed_workouts[0].feedback?.notes, "Grip gave out first.", "the plan row the app syncs carries the note");
  assert.deepEqual(noted.history[0].exercises, finished.history[0].exercises, "the logged sets are untouched");

  const undo = await rpc<{ id: string }>(db, service, "agent_undo_preview", [key.hash, applied.auditId]);
  await applyPreview(db, key.hash, undo, "note-0002");
  const restored = await readState(db, key.hash);
  assert.deepEqual([restored.mesocycles, restored.history], [finished.mesocycles, finished.history]);

  // Another user's history row cannot be touched by a crafted patch.
  const other = await createKey(db, USER_B);
  await assert.rejects(applyPreview(db, other.hash, await previewPatch(db, other.hash, { historyFeedback: [{ id: finished.history[0].id, feedback: { jointIssues: "none", notes: "x" } }] })), /ownership_conflict/);
});
