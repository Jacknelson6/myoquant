import assert from "node:assert/strict";
import { after, before, beforeEach, mock, suite, test } from "node:test";
import { afterSetLogged, nextSetLabel, sessionJoint, stimulusHosts } from "../src/components/workout/flow.ts";
import { applyExerciseOverride, constrainRepRange, stepChoice, WEIGHT_STEP_CHOICES } from "../src/components/workout/exercise-settings.ts";
import type { CompletedWorkoutRecord, MuscleGroup, WorkoutExercise, WorkoutSet } from "../src/lib/training/types.ts";
import { prepareChange } from "../src/lib/agents/domain.ts";
import type { Snapshot } from "../src/lib/agents/types.ts";
import { applyPatch, fixtureMesocycle, fixtureSnapshot, fixtureWorkout, NOW } from "./fixtures.ts";

const ORIGIN = "https://workoutflow.example.invalid";
const storage = new Map<string, string>();
const previousEnv = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
let useAppStore: typeof import("../src/lib/store.ts").useAppStore;
let supabase: typeof import("../src/lib/supabase.ts").supabase;
let mesocycleWrites: string[];
let historyWrites: string[] = [];

const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } });
const meso = () => useAppStore.getState().mesocycles[0];
const done = (weight: number, reps: number): WorkoutSet => ({ weight, reps, completed: true });
const weekOneRecord = (workoutId: string, exerciseId: string): CompletedWorkoutRecord => ({
  workoutId, week: 1, completedAt: 1_700_000_000_000 + (workoutId === "workout-a" ? 0 : 1000),
  exercises: [{ exerciseId, targetSets: 3, targetReps: 10, sets: [done(60, 10), done(60, 9), done(60, 8)],
    ...(workoutId === "workout-a" ? { stimulus: { challenge: 0 as const, pump: 0 as const } } : {}) }],
});

before(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = ORIGIN;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "synthetic-anon-key";
  const { idbStorage } = await import("../src/lib/idb-storage.ts");
  mock.method(idbStorage, "getItem", async (name: string) => storage.get(name) ?? null);
  mock.method(idbStorage, "setItem", async (name: string, value: string) => { storage.set(name, value); });
  mock.method(idbStorage, "removeItem", async (name: string) => { storage.delete(name); });
  mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init), url = new URL(request.url);
    assert.equal(url.origin, ORIGIN, "No real network calls are allowed");
    if (url.pathname === "/rest/v1/mesocycles" && request.method === "POST") mesocycleWrites.push(await request.text());
    if (url.pathname === "/rest/v1/workout_history" && request.method === "POST") historyWrites.push(await request.text());
    return json([]);
  });
  ({ supabase } = await import("../src/lib/supabase.ts"));
  mock.method(supabase.auth, "getSession", async () => ({ data: { session: { access_token: "tok", user: { id: "user-1" } } }, error: null }));
  mock.method(supabase.auth, "getUser", async () => ({ data: { user: { id: "user-1" } }, error: null }));
  ({ useAppStore } = await import("../src/lib/store.ts"));
  await useAppStore.persist.rehydrate();
});
beforeEach(() => {
  mesocycleWrites = []; historyWrites = [];
  const base = fixtureMesocycle();
  useAppStore.setState({
    profile: fixtureSnapshot().profile,
    mesocycles: [{ ...base, completedWorkouts: [weekOneRecord("workout-a", "bb-flat-bench"), weekOneRecord("workout-b", "lat-pulldown")] }],
    activeWorkout: null, ownerId: "user-1", cloudEpoch: 1, hydrated: true,
  });
});
after(async () => {
  await (await import("../src/lib/outbox.ts")).settleOutbox();
  await supabase?.auth.stopAutoRefresh(); mock.restoreAll();
  if (previousEnv.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previousEnv.url;
  if (previousEnv.key === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousEnv.key;
});

suite("weekly decision on the first workout of a week", () => {
  test("runs once, writes adaptiveSets for the week, and syncs the plan", async () => {
    const checkIn = { Chest: 0, Back: 0 } as const;
    useAppStore.getState().startWorkout({ ...fixtureWorkout("workout-a"), targetWeek: 2 }, checkIn);
    const first = meso();
    assert.deepEqual(first.decidedWeeks, [2]);
    const chest = first.adaptiveSets?.Chest;
    assert.ok(chest && typeof chest[1] === "number", "week 2 chest sets are decided");
    assert.equal(chest[1], 4, "week one barely challenged chest, but its one exercise holds 4 sets, so that is the target");
    assert.ok(useAppStore.getState().activeWorkout, "the workout still starts");
    await (await import("../src/lib/outbox.ts")).settleOutbox();
    assert.ok(mesocycleWrites.length > 0, "saved through the plan write so the outbox syncs it");

    // Second workout of the same week: the decision must not run again.
    useAppStore.getState().cancelWorkout();
    const row = first.adaptiveSets!.Chest!;
    useAppStore.getState().updateMesocycle(first.id, { adaptiveSets: { ...first.adaptiveSets, Chest: [row[0], 99, ...row.slice(2)] } });
    useAppStore.getState().startWorkout({ ...fixtureWorkout("workout-b", "lat-pulldown"), targetWeek: 2 }, checkIn);
    assert.equal(meso().adaptiveSets?.Chest?.[1], 99, "a second start leaves the decided sets alone");
    assert.deepEqual(meso().decidedWeeks, [2]);
  });

  test("a skipped check-in still decides the week once, as if every muscle healed", () => {
    useAppStore.getState().startWorkout({ ...fixtureWorkout("workout-a"), targetWeek: 2 });
    const skipped = meso();
    assert.deepEqual(skipped.decidedWeeks, [2]);
    assert.ok(typeof skipped.adaptiveSets?.Chest?.[1] === "number", "week 2 chest sets are decided");
    useAppStore.getState().cancelWorkout();
    useAppStore.getState().startWorkout({ ...fixtureWorkout("workout-b", "lat-pulldown"), targetWeek: 2 }, {});
    assert.deepEqual(meso().decidedWeeks, [2], "an empty check-in on a second start does not run it again");
    // Same result as an explicit all-healed check-in.
    useAppStore.getState().cancelWorkout();
    useAppStore.setState({ mesocycles: [{ ...meso(), adaptiveSets: undefined, decidedWeeks: undefined }] });
    useAppStore.getState().startWorkout({ ...fixtureWorkout("workout-a"), targetWeek: 2 }, Object.fromEntries(Object.keys(meso().volumeProgression).map(k => [k, 0])));
    assert.deepEqual(meso().adaptiveSets, skipped.adaptiveSets);
  });

  test("never decides week 1, and skipping still honours the other guards", () => {
    useAppStore.getState().startWorkout({ ...fixtureWorkout("workout-a"), targetWeek: 1 });
    assert.equal(meso().decidedWeeks, undefined);
    useAppStore.getState().cancelWorkout();
    useAppStore.setState({ mesocycles: [{ ...meso(), completedWorkouts: [] }] });
    useAppStore.getState().startWorkout({ ...fixtureWorkout("workout-a"), targetWeek: 1 }, { Chest: 0 });
    assert.equal(meso().decidedWeeks, undefined);
  });
  test("automatic progression off: Start skips the check-in, decides nothing, and repeats last time", async () => {
    useAppStore.getState().updateAutoProgression(false);
    assert.equal(useAppStore.getState().profile?.autoProgression, false);
    useAppStore.getState().requestStart({ ...fixtureWorkout("workout-a"), targetWeek: 2 });
    assert.equal(useAppStore.getState().pendingStart, null, "no soreness check-in sheet");
    const started = useAppStore.getState().activeWorkout;
    assert.ok(started, "the workout starts straight away");
    assert.equal(meso().decidedWeeks, undefined, "weekly sets are not decided");
    assert.deepEqual(started.exercises[0].sets.map(s => [s.weight, s.reps]), [[60, 10], [60, 9], [60, 8], [60, 8]]);
    await (await import("../src/lib/outbox.ts")).settleOutbox();
    useAppStore.getState().cancelWorkout();
    useAppStore.getState().updateAutoProgression(true);
    useAppStore.getState().requestStart({ ...fixtureWorkout("workout-a"), targetWeek: 2 });
    assert.ok(useAppStore.getState().pendingStart, "back on, Start asks for the check-in again");
    useAppStore.getState().clearPendingStart();
  });
});

test("repsInReserve and stimulus persist into completedWorkouts", async () => {
  useAppStore.setState({ mesocycles: [{ ...meso(), completedWorkouts: [] }] });
  const s = useAppStore.getState();
  s.startWorkout(fixtureWorkout("workout-a"));
  const sets = useAppStore.getState().activeWorkout!.exercises[0].sets;
  sets.forEach((set, i) => useAppStore.getState().updateWorkoutSet(0, i, { weight: 60, reps: 8, completed: true }));
  useAppStore.getState().setRepsInReserve(0, 2);
  useAppStore.getState().setStimulus(0, { challenge: 2, pump: 3 });
  useAppStore.getState().completeWorkout(1);
  const saved = meso().completedWorkouts!.at(-1)!.exercises[0];
  assert.equal(saved.repsInReserve, 2);
  assert.deepEqual(saved.stimulus, { challenge: 2, pump: 3 });
  await (await import("../src/lib/outbox.ts")).settleOutbox();
  assert.ok(mesocycleWrites.some((w) => w.includes('"repsInReserve":2') && w.includes('"stimulus":{"challenge":2,"pump":3}')), "the synced plan row carries both answers");
});

test("reps left is kept between 0 and 4", () => {
  useAppStore.getState().startWorkout(fixtureWorkout("workout-a"));
  useAppStore.getState().setRepsInReserve(0, 9);
  assert.equal(useAppStore.getState().activeWorkout!.exercises[0].repsInReserve, 4);
});

const ex = (overrides: Partial<WorkoutExercise>, sets: WorkoutSet[]): WorkoutExercise =>
  ({ exerciseId: "bb-flat-bench", targetSets: sets.length, targetReps: 8, sets, ...overrides });
const range = { min: 6, max: 10 };
const nobody = () => false;

suite("coaching after a set is logged", () => {
  const planned = (): WorkoutSet[] => [
    { weight: 60, reps: 8, completed: true, target: { weight: 60, reps: 8 } },
    { weight: 60, reps: 7, completed: false, target: { weight: 60, reps: 7 } },
    { weight: 60, reps: 6, completed: false, target: { weight: 60, reps: 6 } },
  ];

  test("a stronger set raises the targets for the sets still to do", () => {
    // One rep over target: stronger, but not "easy" enough for a heavier nudge.
    const sets = planned(); sets[0].reps = 9;
    const out = afterSetLogged({ exercise: ex({ targetRIR: 3 }, sets), setIdx: 0, range, step: 2.5, isTyped: nobody });
    assert.equal(out.nudge, undefined);
    assert.deepEqual(out.patches.map((p) => [p.setIdx, p.patch.reps]), [[1, 8], [2, 7]]);
    assert.deepEqual(out.patches[0].patch.target, { weight: 60, reps: 8 });
  });

  test("a clearly easy set nudges the next set heavier and its reps follow the new weight", () => {
    const sets = planned(); sets[0].reps = 10;
    const out = afterSetLogged({ exercise: ex({ targetRIR: 3 }, sets), setIdx: 0, range, step: 2.5, isTyped: nobody });
    assert.deepEqual(out.nudge, { setIdx: 1, weight: 62.5 });
    const set1 = out.patches.find((p) => p.setIdx === 1)!;
    assert.equal(set1.patch.weight, 62.5);
    assert.ok(set1.patch.reps! >= range.min && set1.patch.reps! < 9, "reps drop to match the heavier weight");
    assert.deepEqual(set1.patch.target, { weight: 62.5, reps: set1.patch.reps });
  });

  test("a weaker set lowers the targets and turns a set below the range into a lighter one", () => {
    const sets = planned(); sets[0].reps = 6;
    const out = afterSetLogged({ exercise: ex({ targetRIR: 2 }, sets), setIdx: 0, range, step: 2.5, isTyped: nobody });
    const last = out.patches.find((p) => p.setIdx === 2)!;
    assert.ok(last.patch.target!.downSet, "below the range becomes a lighter set");
    assert.ok(last.patch.weight! < 60 && last.patch.target!.reps >= range.min, "lighter weight, reps back in range");
    for (const p of out.patches) assert.ok(p.patch.target!.reps >= range.min, "no target below the range");
  });

  test("retargeting never changes reps or weights the lifter typed", () => {
    const sets = planned(); sets[0].reps = 10;
    const out = afterSetLogged({ exercise: ex({ targetRIR: 3 }, sets), setIdx: 0, range, step: 2.5, isTyped: (i) => i === 2 });
    const set2 = out.patches.find((p) => p.setIdx === 2)!;
    assert.equal(set2.patch.reps, undefined);
    assert.equal(set2.patch.weight, undefined);
  });

  test("retargeting from a middle set measures the drop-off from that set", () => {
    const sets = planned(); sets[1] = { weight: 60, reps: 8, completed: true, target: { weight: 60, reps: 7 } };
    const out = afterSetLogged({ exercise: ex({ targetRIR: 3 }, sets), setIdx: 1, range, step: 2.5, isTyped: nobody });
    assert.deepEqual(out.patches.map((p) => [p.setIdx, p.patch.reps]), [[2, 7]], "one rep below set 2, not two below set 1");
  });

  test("first exposure fills the later sets from set 1, with the normal drop-off", () => {
    const sets: WorkoutSet[] = [{ weight: 40, reps: 10, completed: true }, { weight: 0, reps: 10, completed: false }, { weight: 0, reps: 10, completed: false }];
    const out = afterSetLogged({ exercise: ex({ firstExposure: true }, sets), setIdx: 0, range, step: 2.5, isTyped: nobody });
    assert.equal(out.nudge, undefined);
    assert.deepEqual(out.patches.map((p) => [p.setIdx, p.patch.weight, p.patch.reps]), [[1, 40, 9], [2, 40, 8]]);
    assert.deepEqual(out.patches[0].patch.target, { weight: 40, reps: 9 });
  });

  test("first exposure leaves anything the lifter typed", () => {
    const sets: WorkoutSet[] = [{ weight: 40, reps: 10, completed: true }, { weight: 35, reps: 7, completed: false }, { weight: 0, reps: 10, completed: false }];
    const out = afterSetLogged({ exercise: ex({ firstExposure: true }, sets), setIdx: 0, range, step: 2.5, isTyped: (i, f) => i === 1 && f === "w" });
    assert.equal(out.patches[0].patch.weight, undefined, "typed weight kept");
    assert.equal(out.patches[0].patch.reps, 9, "reps were not typed, so they follow the drop-off");
    assert.equal(out.patches[1].patch.weight, 40);
  });

  const easy = (): WorkoutSet[] => [
    { weight: 60, reps: 14, completed: true, target: { weight: 60, reps: 8 } },
    { weight: 60, reps: 8, completed: false, target: { weight: 60, reps: 8 } },
    { weight: 60, reps: 8, completed: false, target: { weight: 60, reps: 8 } },
  ];

  test("an easy set offers a heavier weight on the next set", () => {
    const out = afterSetLogged({ exercise: ex({ targetRIR: 2 }, easy()), setIdx: 0, range, step: 2.5, isTyped: nobody });
    assert.deepEqual(out.nudge, { setIdx: 1, weight: 62.5 });
    assert.equal(out.patches[0].patch.weight, 62.5);
  });

  test("the nudge never overrides a weight the lifter typed", () => {
    const out = afterSetLogged({ exercise: ex({ targetRIR: 2 }, easy()), setIdx: 0, range, step: 2.5, isTyped: (i, f) => i === 1 && f === "w" });
    assert.equal(out.nudge, undefined);
    const set1 = out.patches.find((p) => p.setIdx === 1)!;
    assert.equal(set1.patch.weight, undefined, "typed weight kept");
    assert.equal(set1.patch.reps, 10, "untyped reps still follow what was lifted, capped at the top of the range");
  });

  test("a set on target gives no nudge", () => {
    const sets = easy(); sets[0].reps = 8;
    const out = afterSetLogged({ exercise: ex({ targetRIR: 2 }, sets), setIdx: 0, range, step: 2.5, isTyped: nobody });
    assert.equal(out.nudge, undefined);
    assert.deepEqual(out.patches.map((p) => [p.setIdx, p.patch.weight, p.patch.reps]), [[1, undefined, 7], [2, undefined, 6]],
      "same weight; reps taper from the logged set");
  });
});

test("stimulus question lands on the last exercise for a muscle, once every one is done", () => {
  const lookup = (id: string) => ({ primaryMuscle: (id.startsWith("chest") ? "Chest" : "Back") as MuscleGroup });
  const finished = [done(50, 10)], open = [{ weight: 50, reps: 10, completed: false }];
  const lift = (exerciseId: string, sets: WorkoutSet[]) => ex({ exerciseId }, sets);
  assert.deepEqual([...stimulusHosts([lift("chest-1", finished), lift("back-1", open), lift("chest-2", open)], lookup)], []);
  assert.deepEqual([...stimulusHosts([lift("chest-1", finished), lift("back-1", open), lift("chest-2", finished)], lookup)], [[2, "Chest"]]);
  assert.deepEqual([...stimulusHosts([lift("chest-1", finished), lift("chest-2", [done(0, 0)])], lookup)], [[0, "Chest"]], "a skipped last lift hands it to the one before");
});

// ---- A1: the app and the MCP share one session lifecycle ------------------------------------

suite("one lifecycle for the app and the MCP", () => {
  const snapshotOf = (): Snapshot => ({ ...fixtureSnapshot(), mesocycles: structuredClone(useAppStore.getState().mesocycles) });

  test("a week 2 start makes the same weekly decision and session in the app and over MCP", () => {
    const mcp = prepareChange(snapshotOf(), { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 2 }, NOW);
    useAppStore.getState().startWorkout({ ...fixtureWorkout("workout-a"), targetWeek: 2 });
    const app = meso();
    const viaMcp = mcp.patch.mesocycles?.find((m) => m.id === "meso-a");
    assert.ok(viaMcp, "the MCP start writes the decision too");
    assert.deepEqual(viaMcp.adaptiveSets, app.adaptiveSets);
    assert.deepEqual(viaMcp.decidedWeeks, app.decidedWeeks);
    assert.deepEqual(mcp.patch.preferences!.activeWorkout!.exercises, useAppStore.getState().activeWorkout!.exercises);
  });

  test("app and MCP completion produce identical records for the same input", () => {
    useAppStore.setState({ mesocycles: [{ ...meso(), completedWorkouts: [] }] });
    let state = snapshotOf();
    state = applyPatch(state, prepareChange(state, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 1 }, NOW).patch);
    state = applyPatch(state, prepareChange(state, { action: "log_set", exerciseIndex: 0, setIndex: 0, weight: 60, reps: 8, completed: true, repsInReserve: 2 }, NOW + 1).patch);
    state = applyPatch(state, prepareChange(state, { action: "set_exercise_feedback", exerciseIndex: 0, stimulus: { challenge: 1, pump: 2 } }, NOW + 2).patch);
    const finishedAt = NOW + 500;
    const viaMcp = applyPatch(state, prepareChange(state, { action: "finish_workout" }, finishedAt).patch);

    useAppStore.setState({ mesocycles: structuredClone(state.mesocycles), activeWorkout: structuredClone(state.preferences.activeWorkout) });
    const clock = mock.method(Date, "now", () => finishedAt);
    try { useAppStore.getState().completeWorkout(); } finally { clock.mock.restore(); }
    assert.deepEqual(useAppStore.getState().mesocycles, viaMcp.mesocycles);
    assert.equal(useAppStore.getState().activeWorkout, null);
  });

  test("app completion uses targetWeek and the owning mesocycle even when another is active", async () => {
    const owner = { ...meso(), active: false, completedWorkouts: [] };
    const other = { ...fixtureMesocycle(), id: "meso-b", name: "Other block", active: true, completedWorkouts: [] };
    useAppStore.setState({ mesocycles: [owner, other], activeWorkout: {
      ...fixtureWorkout("workout-a"), targetWeek: 3, mesocycleId: "meso-a", startedAt: NOW,
      exercises: [{ exerciseId: "bb-flat-bench", targetSets: 1, targetReps: 8, sets: [done(60, 8)] }],
    } });
    useAppStore.getState().completeWorkout();
    const [a, b] = useAppStore.getState().mesocycles;
    assert.deepEqual(a.completedWorkouts!.map((r) => r.week), [3], "week comes from the workout, not a count of past sessions");
    assert.deepEqual(b.completedWorkouts, [], "the active block that does not own the workout is untouched");
    await (await import("../src/lib/outbox.ts")).settleOutbox();
    assert.ok(historyWrites.some((w) => w.includes('"mesocycle_id":"meso-a"')), "history points at the owning block");
    assert.ok(!historyWrites.some((w) => w.includes('"mesocycle_id":"meso-b"')));
  });
});

suite("per-exercise rep range and weight step", () => {
  const withWeekOverride = () => {
    const m = fixtureMesocycle();
    m.workouts[0].exercises.push({ exerciseId: "bb-curl", targetSets: 3, targetReps: 12, sets: [] });
    m.weekWorkouts = { "2": structuredClone(m.workouts), "3": structuredClone(m.workouts) };
    return m;
  };

  test("writes the override to the template and every week override holding that exercise", () => {
    const next = applyExerciseOverride(withWeekOverride(), "workout-a", "bb-flat-bench", { repRange: { min: 6, max: 12 }, loadStep: 1.25 });
    for (const ws of [next.workouts, next.weekWorkouts!["2"], next.weekWorkouts!["3"]]) {
      const bench = ws.find((w) => w.id === "workout-a")!.exercises.find((e) => e.exerciseId === "bb-flat-bench")!;
      assert.deepEqual(bench.repRange, { min: 6, max: 12 });
      assert.equal(bench.loadStep, 1.25);
    }
  });

  test("leaves other exercises and other workouts alone, and does not mutate the input", () => {
    const before = withWeekOverride();
    const snapshot = structuredClone(before);
    const next = applyExerciseOverride(before, "workout-a", "bb-flat-bench", { repRange: { min: 6, max: 12 } });
    assert.deepEqual(before, snapshot);
    assert.equal(next.workouts[0].exercises[1].repRange, undefined, "other exercise in the same workout");
    assert.equal(next.workouts[1].exercises[0].repRange, undefined, "other workout");
    assert.equal(next.weekWorkouts!["2"][1].exercises[0].repRange, undefined);
    assert.equal(next.workouts[0].exercises[0].loadStep, undefined, "a field not mentioned is kept as it was");
  });

  test("null puts an exercise back on its defaults; no week overrides stays that way", () => {
    const set = applyExerciseOverride(fixtureMesocycle(), "workout-a", "bb-flat-bench", { repRange: { min: 6, max: 12 }, loadStep: 2 });
    const cleared = applyExerciseOverride(set, "workout-a", "bb-flat-bench", { repRange: null, loadStep: null });
    assert.equal("repRange" in cleared.workouts[0].exercises[0], false);
    assert.equal("loadStep" in cleared.workouts[0].exercises[0], false);
    assert.deepEqual(cleared.weekWorkouts, {});
  });

  test("invalid ranges are constrained to whole reps, 3 to 40, min below max", () => {
    assert.deepEqual(constrainRepRange({ min: 1, max: 100 }), { min: 3, max: 40 });
    assert.deepEqual(constrainRepRange({ min: 12, max: 12 }), { min: 12, max: 13 });
    assert.deepEqual(constrainRepRange({ min: 15, max: 8 }), { min: 15, max: 16 });
    assert.deepEqual(constrainRepRange({ min: 40, max: 40 }), { min: 39, max: 40 });
    assert.deepEqual(constrainRepRange({ min: 5.6, max: Number.NaN }), { min: 6, max: 40 });
    const next = applyExerciseOverride(fixtureMesocycle(), "workout-a", "bb-flat-bench", { repRange: { min: 0, max: 0 } });
    assert.deepEqual(next.workouts[0].exercises[0].repRange, { min: 3, max: 4 });
  });

  test("a zero or negative weight step is ignored", () => {
    const next = applyExerciseOverride(fixtureMesocycle(), "workout-a", "bb-flat-bench", { loadStep: 0 });
    assert.equal(next.workouts[0].exercises[0].loadStep, undefined);
  });

  test("weight step choices walk the unit's list, even from a default that is not on it", () => {
    assert.equal(stepChoice(WEIGHT_STEP_CHOICES.kg, 2, 1), 2.5);
    assert.equal(stepChoice(WEIGHT_STEP_CHOICES.kg, 2, -1), 1.25);
    assert.equal(stepChoice(WEIGHT_STEP_CHOICES.kg, 5, 1), 5, "stops at the top");
    assert.equal(stepChoice(WEIGHT_STEP_CHOICES.lbs, 1, -1), 1, "stops at the bottom");
    assert.equal(stepChoice(WEIGHT_STEP_CHOICES.lbs, 5, 1), 10);
  });
});

suite("workout screen helpers", () => {
  test("the session joint answer is the worst exercise answer, or null when none were given", () => {
    assert.equal(sessionJoint([{}, {}]), null);
    assert.equal(sessionJoint([{ feedback: { jointFeel: "good" } }, { feedback: { jointFeel: "mild" } }]), "mild");
    assert.equal(sessionJoint([{ feedback: { jointFeel: "mild" } }, { feedback: { jointFeel: "pain" } }, {}]), "severe");
  });

  test("the rest line names the next set, wrapping to earlier exercises and naming a different lift", () => {
    const ex = (id: string, sets: WorkoutSet[]) => ({ exerciseId: id, sets });
    const list = [ex("a", [done(60, 8), { weight: 60, reps: 8, completed: false }]), ex("b", [done(40, 10)]), ex("c", [{ weight: 20, reps: 12, completed: false }])];
    assert.deepEqual(nextSetLabel(list, 0, "kg", () => "Name"), { label: "Next: set 2", chip: "60 kg × 8" });
    assert.deepEqual(nextSetLabel(list, 1, "kg", (id) => (id === "c" ? "Curl" : undefined)), { label: "Next: Curl, set 1", chip: "20 kg × 12" });
    assert.deepEqual(nextSetLabel([ex("d", [{ weight: 0, reps: 0, completed: false }])], 0, "kg", () => "x"), { label: "Next: set 1", chip: undefined });
    assert.equal(nextSetLabel([ex("b", [done(40, 10)])], 0, "kg", () => "x"), undefined);
  });
});

suite("changing the rep range mid-session", () => {
  test("sets still to do move into the new range, going lighter when needed, and typed values stay", async () => {
    const { retargetForRange } = await import("../src/components/workout/exercise-settings.ts");
    const sets: WorkoutSet[] = [
      { weight: 100, reps: 15, completed: true, target: { weight: 100, reps: 15 } },
      { weight: 100, reps: 14, completed: false, target: { weight: 100, reps: 14 } },
      { weight: 100, reps: 13, completed: false, target: { weight: 100, reps: 13 } },
    ];
    const out = retargetForRange({ sets, range: { min: 20, max: 30 }, step: 2.5, isTyped: (i, f) => i === 2 && f === "r" });
    const s1 = out.find((p) => p.setIdx === 1)!;
    assert.ok(s1.patch.target!.reps >= 20, "reps now inside the new range");
    assert.ok(s1.patch.weight! < 100, "lighter so the higher reps are doable");
    assert.equal(out.find((p) => p.setIdx === 2)!.patch.reps, undefined, "typed reps kept");
  });

  test("before any set is logged, reps move into the new range at the same weight", async () => {
    const { retargetForRange } = await import("../src/components/workout/exercise-settings.ts");
    const sets: WorkoutSet[] = [{ weight: 60, reps: 15, completed: false, target: { weight: 60, reps: 15 } }];
    const out = retargetForRange({ sets, range: { min: 5, max: 10 }, step: 2.5, isTyped: () => false });
    assert.deepEqual(out[0].patch, { target: { weight: 60, reps: 10 }, reps: 10 });
  });
});

suite("ending or deleting a mesocycle while a workout is in progress", () => {
  const startA = () => useAppStore.getState().startWorkout({ ...fixtureWorkout("workout-a"), targetWeek: 2 }, { Chest: 0, Back: 0 });

  test("deleting the plan under a workout in progress is refused and nothing changes", () => {
    startA();
    const result = useAppStore.getState().deleteMesocycle(meso().id);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.reason, /workout in progress/i);
    assert.equal(useAppStore.getState().mesocycles.length, 1);
    assert.ok(useAppStore.getState().activeWorkout);
  });

  test("ending the plan under a workout in progress is refused and it stays active", () => {
    startA();
    const result = useAppStore.getState().endMesocycle(meso().id);
    assert.equal(result.ok, false);
    assert.equal(meso().active, true);
  });

  test("with no workout open, ending goes through; deleting needs a plan with no logged sessions", () => {
    useAppStore.getState().updateMesocycle(meso().id, { completedWorkouts: [{ workoutId: "workout-a", week: 1, completedAt: NOW, exercises: [] }] });
    assert.deepEqual(useAppStore.getState().endMesocycle(meso().id), { ok: true });
    assert.equal(meso().active, false);
    assert.match(String((useAppStore.getState().deleteMesocycle(meso().id) as { reason?: string }).reason), /logged sessions/);
    useAppStore.getState().updateMesocycle(meso().id, { completedWorkouts: [] });
    assert.deepEqual(useAppStore.getState().deleteMesocycle(meso().id), { ok: true });
    assert.equal(useAppStore.getState().mesocycles.length, 0);
  });

  test("viewing a finished workout does not block ending the plan", () => {
    useAppStore.setState({ activeWorkout: { ...fixtureWorkout("workout-a"), isReview: true, completed: true } });
    assert.deepEqual(useAppStore.getState().endMesocycle(meso().id), { ok: true });
  });

  test("a workout that belongs to a different mesocycle does not block deleting this one", () => {
    useAppStore.setState({ activeWorkout: { ...fixtureWorkout("workout-a"), mesocycleId: "some-other-meso" } });
    useAppStore.getState().updateMesocycle(meso().id, { completedWorkouts: [] });
    assert.deepEqual(useAppStore.getState().deleteMesocycle(meso().id), { ok: true });
  });
});

suite("creating a mesocycle", () => {
  test("the profile's training days follow the new plan's days a week", () => {
    useAppStore.setState({ profile: { ...fixtureSnapshot().profile!, availableDays: 4 } });
    const plan = { ...fixtureMesocycle(), id: "meso-3day", workouts: [fixtureWorkout("d1"), fixtureWorkout("d2"), fixtureWorkout("d3")] };
    useAppStore.getState().createMesocycle(plan);
    assert.equal(useAppStore.getState().profile?.availableDays, 3);
  });

  test("a plan that already matches leaves the profile alone", () => {
    const profile = { ...fixtureSnapshot().profile!, availableDays: 2 };
    useAppStore.setState({ profile });
    useAppStore.getState().createMesocycle({ ...fixtureMesocycle(), id: "meso-2day" });
    assert.equal(useAppStore.getState().profile, profile);
  });
});

suite("recovery data at the Check-in (spec #52)", () => {
  const lowToday = async () => {
    const { localDay } = await import("../src/lib/training/recovery.ts");
    useAppStore.getState().setRecovery({ fetchedAt: Date.now(), connection: { provider: "oura", status: "connected", connectedAt: 1, lastSyncedAt: Date.now() },
      days: [{ day: localDay(), provider: "oura", readinessScore: 58, sleepMinutes: 300 }] });
  };
  const bench = () => useAppStore.getState().activeWorkout!.exercises[0];

  test("a low reading holds load and is kept on the Session", async () => {
    const { READINESS_HOLD_REASON } = await import("../src/lib/training/engine/progression.ts");
    await lowToday();
    useAppStore.getState().startWorkout({ ...fixtureWorkout("workout-a"), targetWeek: 2 }, { Chest: 0 });
    assert.equal(bench().targetReason, READINESS_HOLD_REASON);
    assert.ok(bench().sets.every(s => s.weight === 60), "last session's weight");
    assert.equal(useAppStore.getState().activeWorkout!.readiness?.level, "low");
  });

  test("Ignore recovery data today leaves Targets as they would be without it", async () => {
    useAppStore.getState().setRecovery(null);
    useAppStore.getState().startWorkout({ ...fixtureWorkout("workout-a"), targetWeek: 2 }, { Chest: 0 });
    const plain = bench().sets.map(s => [s.weight, s.reps]);
    useAppStore.setState({ activeWorkout: null, mesocycles: [{ ...meso(), decidedWeeks: [], adaptiveSets: undefined }] });
    await lowToday();
    useAppStore.getState().startWorkout({ ...fixtureWorkout("workout-a"), targetWeek: 2 }, { Chest: 0 }, { ignoreReadiness: true });
    assert.deepEqual(bench().sets.map(s => [s.weight, s.reps]), plain);
    assert.equal(useAppStore.getState().activeWorkout!.readiness?.ignored, true, "the record says it was ignored");
  });

  test("an unhealthy connection, or yesterday's reading, changes nothing", async () => {
    const { READINESS_HOLD_REASON } = await import("../src/lib/training/engine/progression.ts");
    await lowToday();
    const r = useAppStore.getState().recovery!;
    useAppStore.getState().setRecovery({ ...r, connection: { ...r.connection!, status: "needs_reconnect" } });
    useAppStore.getState().startWorkout({ ...fixtureWorkout("workout-a"), targetWeek: 2 }, { Chest: 0 });
    assert.notEqual(bench().targetReason, READINESS_HOLD_REASON);
    assert.equal(useAppStore.getState().activeWorkout!.readiness, undefined);
    useAppStore.getState().setRecovery(null);
  });
});
