// Automatic progression switch: with it off, sessions repeat the last logged numbers and weekly sets never move.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { buildSession } from "../src/lib/training/engine/session.ts";
import { proposalsFor } from "../src/lib/training/engine/volume.ts";
import { decideWeek, explainWeek, prepareSession, weekDecisionDue } from "../src/lib/training/lifecycle.ts";
import { afterSetLogged } from "../src/components/workout/flow.ts";
import { profileFields } from "../src/lib/cloud-rows.ts";
import { prepareChange } from "../src/lib/agents/domain.ts";
import { getExerciseById } from "../src/lib/exercises.ts";
import type { CompletedWorkoutRecord, Exercise, Mesocycle, MuscleGroup, UserProfile, WorkoutExercise, WorkoutSet } from "../src/lib/training/types.ts";
import { applyPatch, fixtureMesocycle, fixtureSnapshot, NOW } from "./fixtures.ts";
import { applyPreview, createKey, openDatabase, previewOperation, readState, resetDatabase } from "./db-helper.ts";

const profile = (autoProgression?: boolean): UserProfile => ({ ...fixtureSnapshot().profile!, ...(autoProgression === undefined ? {} : { autoProgression }) });
const ON = profile(), OFF = profile(false);
const done = (weight: number, reps: number): WorkoutSet => ({ weight, reps, completed: true });

/** Week 1 of the fixture block done: bench 60 kg for 10, 10, 9, 8 at two reps left (easy enough to progress). */
function weekOneDone(): Mesocycle {
  const record = (workoutId: string, exerciseId: string, at: number): CompletedWorkoutRecord => ({
    workoutId, week: 1, completedAt: NOW - 10_000 + at,
    exercises: [{ exerciseId, targetSets: 4, targetReps: 10, targetRIR: 3, repsInReserve: 3,
      sets: [done(60, 10), done(60, 10), done(60, 9), done(60, 8)].map(s => ({ ...s, target: { weight: 60, reps: 10 } })) }],
  });
  return { ...fixtureMesocycle(), startWeek: 0, completedWorkouts: [record("workout-a", "bb-flat-bench", 0), record("workout-b", "lat-pulldown", 1)] };
}

const build = (meso: Mesocycle, p: UserProfile, week = 2) =>
  buildSession({ meso, workoutId: "workout-a", week, lookup: getExerciseById, weightUnit: "kg", profile: p });
const targets = (ex: WorkoutExercise) => ex.sets.map(s => [s.weight, s.reps]);

test("off: each set repeats what was last logged, and the set count is the plan's", () => {
  const meso = weekOneDone();
  const bench = build(meso, OFF).exercises[0];
  assert.deepEqual(targets(bench), [[60, 10], [60, 10], [60, 9], [60, 8]]);
  assert.equal(bench.targetSets, 4);
  assert.equal(bench.targetReason, "Same weight and reps as last time.");
  assert.doesNotMatch(bench.targetReason!, /more|heavier|try|up/i, "the coach line does not claim progression");
});

test("on: the same history progresses, so the switch really changes the targets", () => {
  const meso = weekOneDone();
  assert.notDeepEqual(targets(build(meso, ON).exercises[0]), targets(build(meso, OFF).exercises[0]));
  assert.notDeepEqual(targets(build(meso, profile(true)).exercises[0]), targets(build(meso, OFF).exercises[0]));
});

test("off: weekly sets ignore the ramp and earlier set decisions", () => {
  const ramped = { ...weekOneDone(), adaptiveSets: { Chest: [8, 20, 12, 4] } } as Mesocycle;
  assert.equal(build(ramped, OFF).exercises[0].sets.length, 4);
  assert.notEqual(build(ramped, ON).exercises[0].sets.length, 4, "on, the decided week changes the set count");
  // A week later still gives the same plan and the same numbers.
  assert.deepEqual(targets(build(ramped, OFF, 3).exercises[0]), targets(build(ramped, OFF, 2).exercises[0]));
});

test("off: with no history the plan's starting numbers are used", () => {
  const meso = fixtureMesocycle();
  meso.workouts[0].exercises[0] = { ...meso.workouts[0].exercises[0], suggestedWeight: 50, targetReps: 8 };
  const bench = build(meso, OFF, 1).exercises[0];
  assert.deepEqual(targets(bench), [[50, 8], [50, 8], [50, 8], [50, 8]]);
  assert.equal(bench.firstExposure, undefined);
  const blank = build(fixtureMesocycle(), OFF, 1).exercises[0];
  assert.equal(blank.firstExposure, true, "no weight known: the lifter picks one");
  assert.ok(blank.sets.every(s => s.weight === 0 && s.reps === 10));
});

test("off: the deload week keeps the same fixed numbers", () => {
  const meso = weekOneDone();
  assert.deepEqual(targets(build(meso, OFF, 4).exercises[0]), targets(build(meso, OFF, 2).exercises[0]));
});

test("off: starting week 2 decides no sets; on, it does", () => {
  const meso = weekOneDone();
  assert.equal(weekDecisionDue(meso, 2, OFF), false);
  assert.equal(weekDecisionDue(meso, 2, ON), true);
  const off = prepareSession({ meso, workoutId: "workout-a", week: 2, checkIn: { Chest: 0 }, profile: OFF, lookup: getExerciseById, weightUnit: "kg" });
  assert.equal(off.meso, meso, "the block is not touched");
  assert.equal(decideWeek({ meso, week: 2, profile: OFF, checkIn: { Chest: 0 }, lookup: getExerciseById }), meso);
  const on = prepareSession({ meso, workoutId: "workout-a", week: 2, checkIn: { Chest: 0 }, profile: ON, lookup: getExerciseById, weightUnit: "kg" });
  assert.deepEqual(on.meso.decidedWeeks, [2]);
});

test("off: explainWeek reports the plan's sets in plain English", () => {
  const meso = { ...weekOneDone(), decidedWeeks: [2], adaptiveSets: { Chest: [8, 20, 12, 4] } } as Mesocycle;
  const week = explainWeek({ meso, week: 2, profile: OFF, lookup: getExerciseById });
  assert.equal(week.decided, false);
  const chest = week.muscles.find(m => m.muscle === "Chest")!;
  assert.equal(chest.sets, 4); assert.equal(chest.setDelta, 0);
  assert.match(chest.reason, /Automatic progression is off/);
  assert.doesNotMatch(chest.reason, /—/);
});

test("off: no lighter-day or early deload proposals", () => {
  const LOOKUP: Record<string, MuscleGroup> = { "bb-squat": "Quads", bench: "Chest" };
  const lookup = (id: string) => (LOOKUP[id] ? ({ id, primaryMuscle: LOOKUP[id], secondaryMuscles: [] } as unknown as Exercise) : undefined);
  // Fewer reps than the same set last time, twice in a row.
  const bad = (id: string, reps = 6): WorkoutExercise => ({ exerciseId: id, targetSets: 3, targetReps: 10, targetRIR: 2, repsInReserve: 0,
    sets: Array.from({ length: 3 }, () => ({ weight: 100, reps, completed: true, target: { weight: 100, reps: 10 } })) });
  const rec = (week: number, at: number, exercises: WorkoutExercise[]): CompletedWorkoutRecord => ({ workoutId: "a", week, completedAt: at, exercises });
  const base = rec(1, -1, ["bb-squat", "bench"].map(id => ({ ...bad(id), repsInReserve: 2, sets: bad(id).sets.map(s => ({ ...s, reps: 10, target: undefined })) })));
  const meso = { ...fixtureMesocycle(), durationWeeks: 5, completedWorkouts: [base, rec(2, 1, [bad("bb-squat")]), rec(3, 2, [bad("bb-squat", 5)])] };
  assert.ok(proposalsFor({ meso, week: 3, lookup }).length > 0, "on by default");
  assert.deepEqual(proposalsFor({ meso, week: 3, lookup, profile: OFF }), []);
});

test("off: logging a set never retargets later sets or nudges heavier", () => {
  const sets: WorkoutSet[] = [
    { weight: 60, reps: 14, completed: true, target: { weight: 60, reps: 10 } },
    { weight: 60, reps: 10, completed: false, target: { weight: 60, reps: 10 } },
    { weight: 0, reps: 9, completed: false, target: { weight: 0, reps: 9 } },
  ];
  const input = { exercise: { sets, targetReps: 10, targetRIR: 2 }, setIdx: 0, range: { min: 8, max: 12 }, step: 2.5, isTyped: () => false };
  const on = afterSetLogged(input);
  assert.ok(on.nudge || on.patches.some(p => p.patch.target), "on, the coach reacts to an easy set");
  const off = afterSetLogged({ ...input, autoProgression: false });
  assert.equal(off.nudge, undefined);
  assert.deepEqual(off.patches, [{ setIdx: 2, patch: { weight: 60, bodyweight: undefined } }], "only a blank weight is filled in");
});

test("the setting round-trips into the cloud profile row, defaulting to on", () => {
  assert.equal(profileFields(ON).auto_progression, true);
  assert.equal(profileFields(OFF).auto_progression, false);
  assert.equal(profileFields(profile(true)).auto_progression, true);
});

test("MCP: an agent can turn it off, and starting a workout then follows the fixed numbers", () => {
  let state = fixtureSnapshot();
  state.mesocycles = [weekOneDone()];
  const change = prepareChange(state, { action: "update_settings", settings: { autoProgression: false } }, NOW);
  assert.equal(change.patch.profile?.autoProgression, false);
  state = applyPatch(state, change.patch);
  const start = prepareChange(state, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 2, checkIn: { Chest: 2 } }, NOW);
  assert.equal(start.patch.mesocycles, undefined, "no weekly set decision is written");
  assert.deepEqual(targets(start.patch.preferences!.activeWorkout!.exercises[0]), [[60, 10], [60, 10], [60, 9], [60, 8]]);
});

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

test("database: profiles default to on, and the agent snapshot and apply carry the setting", async () => {
  const key = await createKey(db);
  assert.equal((await readState(db, key.hash)).profile!.autoProgression, true);
  const preview = await previewOperation(db, key.hash, { action: "update_settings", settings: { autoProgression: false } });
  await applyPreview(db, key.hash, preview);
  assert.equal((await readState(db, key.hash)).profile!.autoProgression, false);
  const row = await db.query<{ auto_progression: boolean }>("select auto_progression from public.profiles order by name");
  assert.deepEqual(row.rows.map(r => r.auto_progression), [false, true]);
});
