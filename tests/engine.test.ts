import assert from "node:assert/strict";
import test from "node:test";
import { exerciseHistory, lastSessionForMuscle, performanceTrend, topSet, worstJointFeel } from "../src/lib/training/engine/history.ts";
import type { CompletedWorkoutRecord, Exercise, Mesocycle, MuscleGroup, Workout, WorkoutExercise } from "../src/lib/training/types.ts";
import { fixtureMesocycle } from "./fixtures.ts";
import { buildSession } from "../src/lib/training/engine/session.ts";
import { plannedWorkout } from "../src/lib/training/weeks.ts";

const LOOKUP: Record<string, Partial<Exercise>> = {
  "bb-squat": { primaryMuscle: "Quads", recommendedRepRange: { min: 6, max: 10 } },
  "leg-ext": { primaryMuscle: "Quads", recommendedRepRange: { min: 10, max: 15 } },
  "rdl": { primaryMuscle: "Hamstrings", recommendedRepRange: { min: 6, max: 10 } },
  "bb-flat-bench": { primaryMuscle: "Chest", recommendedRepRange: { min: 6, max: 10 } },
  "incline-db": { primaryMuscle: "Chest", recommendedRepRange: { min: 8, max: 12 } },
  "pushdown": { primaryMuscle: "Triceps", recommendedRepRange: { min: 10, max: 15 } },
  "skullcrusher": { primaryMuscle: "Triceps", recommendedRepRange: { min: 8, max: 12 } },
};
export const lookup = (id: string) => (LOOKUP[id] ? ({ id, secondaryMuscles: [], ...LOOKUP[id] } as Exercise) : undefined);

function ex(exerciseId: string, sets: [number, number][], jointFeel: "good" | "mild" | "pain" = "good"): WorkoutExercise {
  return { exerciseId, targetSets: sets.length, targetReps: 8, feedback: { pump: 2, jointFeel },
    sets: sets.map(([weight, reps]) => ({ weight, reps, completed: true })) };
}
function record(workoutId: string, week: number, completedAt: number, exercises: WorkoutExercise[]): CompletedWorkoutRecord {
  return { workoutId, week, completedAt, exercises };
}

test("exercise history is oldest first across workouts", () => {
  const meso: Mesocycle = { ...fixtureMesocycle(), completedWorkouts: [
    record("legs-b", 1, 300, [ex("bb-squat", [[100, 8]])]),
    record("legs-a", 1, 100, [ex("bb-squat", [[95, 8]])]),
  ] };
  assert.deepEqual(exerciseHistory(meso, "bb-squat").map(h => h.completedAt), [100, 300]);
});

test("top set is heaviest, then most reps", () => {
  assert.deepEqual(topSet(ex("bb-squat", [[100, 6], [100, 8], [90, 12]])), { weight: 100, reps: 8, completed: true });
});

test("performance trend compares the last two top sets", () => {
  const h = (a: [number, number], b: [number, number]) => [
    { completedAt: 1, week: 1, exercise: ex("bb-squat", [a]) }, { completedAt: 2, week: 2, exercise: ex("bb-squat", [b]) }];
  assert.equal(performanceTrend(h([100, 8], [102.5, 8])), "up");
  assert.equal(performanceTrend(h([100, 8], [100, 9])), "up");
  assert.equal(performanceTrend(h([100, 8], [100, 6])), "down");
  assert.equal(performanceTrend(h([100, 8], [100, 8])), "same");
  assert.equal(performanceTrend(h([100, 8], [95, 8])), "same", "a chosen weight drop is not a decline");
  assert.equal(performanceTrend(h([100, 8], [100, 8]).slice(1)), "same", "one entry has no trend");
});

test("last session for a muscle is the most recent record training it", () => {
  const meso: Mesocycle = { ...fixtureMesocycle(), completedWorkouts: [
    record("legs-a", 1, 100, [ex("bb-squat", [[100, 8]])]),
    record("legs-b", 1, 300, [ex("rdl", [[80, 8]])]),
    record("legs-b2", 1, 200, [ex("leg-ext", [[50, 12]])]),
  ] };
  assert.equal(lastSessionForMuscle(meso, "Quads", lookup)?.workoutId, "legs-b2");
  assert.equal(lastSessionForMuscle(meso, "Chest", lookup), undefined);
});

test("worst joint feel wins", () => {
  assert.equal(worstJointFeel([ex("a", [[1, 1]], "good"), ex("b", [[1, 1]], "pain")]), "pain");
  assert.equal(worstJointFeel([{ exerciseId: "a", targetSets: 1, targetReps: 1, sets: [] }]), undefined);
});

// --- buildSession: RP per-set progression ---

function legsMeso(durationWeeks = 5): Mesocycle {
  const legs = (id: string, dayOfWeek: number): Workout => ({ id, name: id, dayOfWeek, completed: false,
    exercises: [{ exerciseId: "bb-squat", targetSets: 3, targetReps: 8, sets: [] }, { exerciseId: "rdl", targetSets: 3, targetReps: 8, sets: [] }] });
  const base = fixtureMesocycle();
  return { ...base, durationWeeks, workouts: [legs("legs-a", 1), legs("legs-b", 4)], weekWorkouts: {}, completedWorkouts: [],
    volumeProgression: { ...base.volumeProgression, Quads: [8, 10, 12, 14, 4], Hamstrings: [6, 8, 10, 12, 4] } };
}
const squatAt = (w: number, reps: number, sets = 4, jointFeel: "good" | "mild" | "pain" = "good") =>
  ex("bb-squat", Array.from({ length: sets }, () => [w, reps] as [number, number]), jointFeel);
type Profile = { trainingAge: "beginner" | "intermediate" | "advanced"; dietPhase: "hypercaloric" | "hypocaloric" | "maintenance" };
const build = (meso: Mesocycle, week: number, checkIn = {}, profile?: Profile) =>
  buildSession({ meso, workoutId: "legs-b", week, checkIn, lookup, weightUnit: "kg", profile });
const squat = (w: Workout) => w.exercises.find(e => e.exerciseId === "bb-squat")!;

test("every set gets a target, pre-filled weight and reps, the week's reps-left and one reason", () => {
  const meso = legsMeso();
  meso.completedWorkouts = [record("legs-a", 1, 1000, [squatAt(100, 8)])];
  const s = build(meso, 2, { Quads: 1 });
  for (const e of s.exercises) for (const set of e.sets) {
    assert.ok(set.target, `${e.exerciseId} has a target`);
    assert.equal(set.weight, set.target!.weight);
    assert.equal(set.reps, set.target!.reps);
    assert.equal(set.completed, false);
  }
  assert.equal(squat(s).targetRIR, 3, "week 2 of a 5-week block is 3 left");
  assert.deepEqual(squat(s).sets.slice(0, 4).map(x => [x.weight, x.reps]), [[100, 9], [100, 9], [100, 9], [100, 9]]);
  assert.equal(squat(s).targetReason, "Same weight, one more rep than last time on each set.");
  assert.equal(squat(s).engineNote, squat(s).targetReason, "the current UI keeps showing the reason");
  assert.equal(squat(s).firstExposure, undefined);
  assert.deepEqual(s.checkIn, { Quads: 1 }, "check-in is kept on the workout");
});

test("first exposure: no history flags the exercise and asks for a weight with about 4 reps left", () => {
  const s = build(legsMeso(), 1);
  assert.equal(squat(s).firstExposure, true);
  assert.match(squat(s).targetReason!, /about 4 more/);
  assert.match(squat(s).targetReason!, /about 8 times/, "bench-style 6-10 maps to the heavy 5-10 band, middle is 8");
});

test("top of rep range adds load and reps drop into range", () => {
  const meso = legsMeso();
  meso.completedWorkouts = [record("legs-a", 1, 1000, [squatAt(100, 10)])];
  const s = build(meso, 2);
  assert.equal(squat(s).sets[0].weight, 102.5);
  assert.ok(squat(s).sets[0].reps >= 5 && squat(s).sets[0].reps <= 10);
  assert.match(squat(s).targetReason!, /102\.5 kg/);
});

test("progression compounds across weeks instead of resetting to the template", () => {
  const meso = legsMeso();
  meso.completedWorkouts = [record("legs-a", 1, 1, [squatAt(100, 8)]), record("legs-b", 1, 2, [squatAt(100, 9)]), record("legs-a", 2, 3, [squatAt(100, 10)])];
  assert.equal(squat(build(meso, 2)).sets[0].weight, 102.5);
});

test("joint pain freezes progression on the exercise and suggests a swap", () => {
  const meso = legsMeso();
  meso.completedWorkouts = [record("legs-a", 1, 1000, [squatAt(100, 10, 4, "pain")])];
  const s = squat(build(meso, 2));
  assert.equal(s.painHold, true);
  assert.equal(s.swapSuggested, true);
  assert.ok(s.sets.every(x => x.weight === 100), "no load jump even at the top of the range");
  assert.deepEqual(s.sets.slice(0, 4).map(x => x.reps), [10, 10, 10, 10]);
  assert.match(s.targetReason!, /swap/);
});

test("mild joint discomfort holds the load with a technique note, no swap", () => {
  const meso = legsMeso();
  meso.completedWorkouts = [record("legs-a", 1, 1000, [squatAt(100, 10, 4, "mild")])];
  const s = squat(build(meso, 2));
  assert.ok(s.sets.every(x => x.weight === 100 && x.reps <= 10));
  assert.equal(s.painHold, undefined);
  assert.equal(s.swapSuggested, undefined);
  assert.match(s.targetReason!, /controlled/);
});

test("weekly sets come from the set algorithm's adaptiveSets when present", () => {
  const meso = legsMeso();
  meso.adaptiveSets = { Quads: [8, 6, 7, 14, 4] };
  assert.equal(squat(build(meso, 2)).targetSets, 3, "6 adaptive sets over 2 sessions");
  assert.equal(squat(build(meso, 3)).targetSets, 3, "7 over 2 sessions: the earlier session takes the extra, this is the second");
  assert.equal(squat(build(meso, 4)).targetSets, 4, "14 over 2 sessions is 7 each, held to the 4-set cap");
  meso.adaptiveSets = {};
  assert.equal(squat(build(meso, 2)).targetSets, 4, "falls back to the volume ramp: 10 over 2 sessions is 5 each, held to 4");
});

test("a recovery session halves that muscle's sets and reps and leaves the others alone", () => {
  const meso = legsMeso();
  meso.completedWorkouts = [record("legs-a", 1, 1000, [squatAt(100, 8), ex("rdl", [[80, 8], [80, 8]])])];
  meso.recoveryWeeks = [{ muscle: "Quads", week: 2 }];
  const s = build(meso, 2);
  assert.equal(squat(s).targetSets, 2, "4 planned (5 held to the cap), halved");
  assert.deepEqual(squat(s).sets.map(x => [x.weight, x.reps]), [[100, 4], [100, 4]]);
  assert.match(squat(s).targetReason!, /half the sets and reps/);
  const rdl = s.exercises.find(e => e.exerciseId === "rdl")!;
  assert.equal(rdl.targetSets, 4, "hamstrings keep 8 over 2 sessions");
  assert.equal(rdl.sets[0].reps, 9);
});

test("a recovery session is never the anchor for the next week", () => {
  const meso = legsMeso();
  meso.completedWorkouts = [record("legs-a", 1, 1000, [squatAt(100, 7)]), record("legs-a", 2, 2000, [squatAt(100, 4, 3)])];
  meso.recoveryWeeks = [{ muscle: "Quads", week: 2 }];
  const s = squat(build(meso, 3));
  assert.ok(s.sets[0].reps >= 5 && s.sets[0].weight >= 100, JSON.stringify(s.sets[0]));
});

test("deload weeks keep the planned workout", () => {
  const meso = legsMeso();
  const deload = build(meso, 5, { Quads: 2 });
  assert.deepEqual(deload.checkIn, { Quads: 2 });
  assert.deepEqual({ ...deload, checkIn: undefined }, { ...plannedWorkout(meso, "legs-b", 5), checkIn: undefined });
});

test("ramp splits a muscle's sets across its exercises with at least one each", () => {
  const meso = legsMeso();
  meso.workouts[1].exercises.push({ exerciseId: "leg-ext", targetSets: 3, targetReps: 12, sets: [] });
  const s = build(meso, 1);
  const quadSets = s.exercises.filter(e => ["bb-squat", "leg-ext"].includes(e.exerciseId)).map(e => e.targetSets);
  assert.deepEqual(quadSets, [3, 2], "week 1 ramp 8 over 3 exercise slots = 3, 3, 2; this session holds the last two slots' worth: 3 and 2");
});

test("agent week overrides keep the override's sets when the set algorithm has none", () => {
  const meso = legsMeso();
  meso.weekWorkouts = { "2": structuredClone(meso.workouts) };
  meso.weekWorkouts["2"][1].exercises[0].targetSets = 4;
  assert.equal(squat(build(meso, 2)).targetSets, 4, "not the volume ramp of 5");
});

test("weeks without an override keep the volume ramp", () => {
  const meso = fixtureMesocycle();
  meso.durationWeeks = 5;
  meso.volumeProgression = { ...meso.volumeProgression, Chest: [8, 10, 12, 14, 4] };
  meso.volumeProgression = { ...meso.volumeProgression, Chest: [8, 3, 12, 14, 4] };
  const s = buildSession({ meso, workoutId: "workout-a", week: 2, lookup, weightUnit: "kg" });
  assert.equal(s.exercises[0].targetSets, 3, "week 2 Chest ramp 3 in one session");
  meso.volumeProgression = { ...meso.volumeProgression, Chest: [8, 10, 12, 14, 4] };
  assert.equal(buildSession({ meso, workoutId: "workout-a", week: 2, lookup, weightUnit: "kg" }).exercises[0].targetSets, 4, "a ramp of 10 is held to the 4-set cap for one chest exercise");
});

// --- set caps: per exercise (4 big, 5 small) and per session (10) ---

function capsMeso(sessions: string[][], muscle: MuscleGroup, weekly: number[]): Mesocycle {
  const base = fixtureMesocycle();
  return { ...base, durationWeeks: 5, weekWorkouts: {}, completedWorkouts: [],
    workouts: sessions.map((ids, i) => ({ id: `s${i}`, name: `s${i}`, dayOfWeek: i + 1, completed: false,
      exercises: ids.map(exerciseId => ({ exerciseId, targetSets: 3, targetReps: 8, sets: [] })) })),
    volumeProgression: { ...base.volumeProgression, [muscle]: weekly } };
}
const setsIn = (meso: Mesocycle, workoutId: string, week = 1) =>
  buildSession({ meso, workoutId, week, lookup, weightUnit: "kg" }).exercises.map(e => e.targetSets);

test("one big-muscle exercise alone in its only session holds at most 4 sets", () => {
  assert.deepEqual(setsIn(capsMeso([["bb-flat-bench"]], "Chest", [9, 9, 9, 9, 4]), "s0"), [4]);
});

test("one small-muscle exercise alone in its only session holds at most 5 sets", () => {
  assert.deepEqual(setsIn(capsMeso([["pushdown"]], "Triceps", [7, 7, 7, 7, 4]), "s0"), [5]);
  assert.deepEqual(setsIn(capsMeso([["pushdown"]], "Triceps", [4, 4, 4, 4, 4]), "s0"), [4], "under the cap the weekly sets are used as they are");
});

test("two exercises for a muscle in one session split the sets and respect the caps", () => {
  assert.deepEqual(setsIn(capsMeso([["bb-flat-bench", "incline-db"]], "Chest", [7, 7, 7, 7, 4]), "s0"), [4, 3], "the first exercise takes the extra set");
  assert.deepEqual(setsIn(capsMeso([["bb-flat-bench", "incline-db"]], "Chest", [20, 20, 20, 20, 4]), "s0"), [4, 4], "8 is all two big exercises can hold");
  assert.deepEqual(setsIn(capsMeso([["pushdown", "skullcrusher"]], "Triceps", [9, 9, 9, 9, 4]), "s0"), [5, 4]);
  assert.deepEqual(setsIn(capsMeso([["pushdown", "skullcrusher"]], "Triceps", [20, 20, 20, 20, 4]), "s0"), [5, 5], "10 is the per-session cap for two small exercises");
});

test("a muscle holds at most 10 sets in a session: 3 big exercises are 4+4+4=12, capped to 10", () => {
  const sets = setsIn(capsMeso([["bb-flat-bench", "incline-db", "bb-flat-bench"]], "Chest", [30, 30, 30, 30, 4]), "s0");
  assert.equal(sets.reduce((a, b) => a + b, 0), 10);
  assert.ok(sets.every(n => n <= 4));
  assert.deepEqual(sets, [4, 3, 3]);
});

test("the week is split evenly over every exercise slot, not evenly over sessions", () => {
  const meso = capsMeso([["bb-squat", "leg-ext", "bb-squat"], ["bb-squat"]], "Quads", [8, 8, 8, 8, 4]);
  assert.deepEqual(setsIn(meso, "s0"), [2, 2, 2], "3 exercises on day A: 8 over 4 slots = 2 each");
  assert.deepEqual(setsIn(meso, "s1"), [2], "the lone exercise on day B does not carry half the week");
});

test("profile: beginners never drop below 2 left and cutting holds load a little longer", () => {
  const meso = legsMeso();
  meso.completedWorkouts = [record("legs-a", 1, 1000, [squatAt(100, 10)])];
  assert.equal(squat(build(meso, 4, {}, { trainingAge: "beginner", dietPhase: "maintenance" })).targetRIR, 2);
  assert.equal(squat(build(meso, 4)).targetRIR, 0, "defaults to intermediate");
  const cut = squat(build(meso, 2, {}, { trainingAge: "intermediate", dietPhase: "hypocaloric" }));
  assert.equal(cut.sets[0].weight, 100, "cutting: same weight, more reps first");
  assert.ok(cut.sets[0].reps > 10);
  assert.equal(squat(build(meso, 2)).sets[0].weight, 102.5, "defaults to maintenance");
});

// Note flags (pain mentioned in a workout note) can only make the next session more conservative.
const flagged = (muscle: MuscleGroup, r: CompletedWorkoutRecord): CompletedWorkoutRecord =>
  ({ ...r, noteFlags: [{ muscle, kind: "pain", probability: 0.9 }] });

test("a pain note flag holds the load, never swaps, and says why", () => {
  const rec = record("legs-a", 1, 1000, [squatAt(100, 10)]);
  const m = legsMeso(); m.completedWorkouts = [flagged("Quads", rec)];
  const s = squat(build(m, 2));
  assert.ok(s.sets.every(x => x.weight <= 100));
  assert.equal(s.swapSuggested, undefined, "a note never triggers a swap");
  assert.equal(s.targetReason, "Your last note mentioned pain here, so the weight stays the same.");
});

test("a note flag on another muscle has no effect, and a malformed noteFlags is ignored", () => {
  const rec = record("legs-a", 2, 1000, [squatAt(100, 8)]);
  const plain = legsMeso(); plain.completedWorkouts = [rec];
  const other = legsMeso(); other.completedWorkouts = [flagged("Chest", rec)];
  assert.deepEqual(build(other, 2), build(plain, 2));
  const bad = legsMeso(); bad.completedWorkouts = [{ ...rec, noteFlags: "nope" as unknown as CompletedWorkoutRecord["noteFlags"] }];
  assert.deepEqual(build(bad, 2), build(plain, 2));
});

test("property: a note flag never raises weight or sets, across weeks, reps and joint feel", () => {
  for (const week of [1, 2, 3, 4]) for (const reps of [6, 8, 10]) for (const feel of ["good", "mild", "pain"] as const) {
    const rec = record("legs-a", week, 1000, [squatAt(100, reps, 4, feel), ex("leg-ext", [[40, 12], [40, 10]])]);
    const a = legsMeso(); a.completedWorkouts = [rec];
    const b = legsMeso(); b.completedWorkouts = [flagged("Quads", rec)];
    for (const m of [a, b]) m.workouts[1].exercises.push({ exerciseId: "leg-ext", targetSets: 2, targetReps: 12, sets: [] });
    const x = build(a, week), y = build(b, week);
    const label = JSON.stringify({ week, reps, feel });
    for (const id of ["bb-squat", "leg-ext"]) {
      const ex1 = x.exercises.find(e => e.exerciseId === id)!, ex2 = y.exercises.find(e => e.exerciseId === id)!;
      assert.ok(Math.max(...ex2.sets.map(s => s.weight)) <= Math.max(...ex1.sets.map(s => s.weight)), `${id} ${label}`);
      assert.ok(Math.max(...ex2.sets.map(s => s.weight)) <= (id === "bb-squat" ? 100 : 40), `${id} no load increase ${label}`);
      assert.ok(ex2.targetSets <= ex1.targetSets, `${id} sets ${label}`);
    }
  }
});

test("bodyweight exercises progress by reps and never get load added", () => {
  const meso = legsMeso();
  meso.completedWorkouts = [record("legs-a", 2, 1000, [squatAt(0, 20, 4)])];
  const s = build(meso, 2);
  assert.ok(squat(s).sets.every(x => x.weight === 0 && x.bodyweight === true), "stays at 0 with the bodyweight flag");
  assert.ok(squat(s).sets[0].reps >= 20, "reps hold or climb");
});

test("skipped sets (0 reps) are never the top set", () => {
  assert.deepEqual(topSet(ex("bb-squat", [[0, 0], [60, 8]])), { weight: 60, reps: 8, completed: true });
});
