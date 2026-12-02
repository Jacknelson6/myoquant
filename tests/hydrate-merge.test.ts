import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import type { Mesocycle, Workout } from "../src/lib/training/types.ts";
import { completeSlot, fixtureSnapshot } from "./fixtures.ts";

const OWNER = "00000000-0000-4000-8000-000000000001";
const ORIGIN = "https://hydrate-merge.example.invalid";
const storage = new Map<string, string>();
const previousEnv = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
let trainingStateOf: typeof import("../src/lib/cloud-rows.ts").trainingStateOf;
let outbox: typeof import("../src/lib/outbox.ts");
let failWrites = false;
let useAppStore: typeof import("../src/lib/store.ts").useAppStore;
let hydrateFromCloud: typeof import("../src/lib/sync.ts").hydrateFromCloud;
let cloud: typeof import("../src/lib/cloud-version.ts");
let supabase: typeof import("../src/lib/supabase.ts").supabase;
let remote: ReturnType<typeof fixtureSnapshot>;
let epoch: number;
let writes: Array<{ path: string; body: unknown }>;

function rawMesocycle(m: Mesocycle) {
  return { id: m.id, user_id: OWNER, name: m.name, split: m.split, active: m.active,
    duration_weeks: m.durationWeeks, start_week: m.startWeek, workouts: m.workouts,
    week_workouts: m.weekWorkouts ?? {}, volume_progression: m.volumeProgression,
    muscle_priorities: m.musclePriorities ?? null, completed_workouts: m.completedWorkouts ?? [],
    report: m.report ?? null, training_state: trainingStateOf(m), created_at: new Date(m.createdAt).toISOString() };
}
function snapshot() {
  const p = remote.profile!, prefs = remote.preferences;
  return { version: 1, user_id: OWNER, epoch,
    profile: { id: OWNER, name: p.name, training_age: p.trainingAge, goal: p.goal,
      available_days: p.availableDays, volume_landmarks: p.volumeLandmarks,
      diet_phase: p.dietPhase, weight_unit: p.weightUnit },
    mesocycles: remote.mesocycles.map(rawMesocycle),
    preferences: { user_id: OWNER, favorite_exercises: prefs.favoriteExercises,
      custom_exercises: prefs.customExercises, custom_splits: prefs.customSplits,
      onboarding_complete: prefs.onboardingComplete, active_workout: prefs.activeWorkout } };
}
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const session = (startedAt: number, completedSets: number): Workout => ({
  id: "workout-a", name: "Push", dayOfWeek: 1, completed: false, startedAt,
  exercises: [{ exerciseId: "bb-flat-bench", targetSets: 4, targetReps: 10,
    sets: Array.from({ length: 4 }, (_, i) => ({ weight: 60, reps: 10, completed: i < completedSets })) }],
});
const keys = (m: Mesocycle) => (m.completedWorkouts ?? []).map(r => `${r.workoutId}|${r.week}|${r.completedAt}`).sort();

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
    if (url.pathname === "/rest/v1/rpc/app_read_state") return json(snapshot());
    const text = await request.text();
    if (failWrites) throw new TypeError("fetch failed");
    writes.push({ path: url.pathname, body: text ? JSON.parse(text) : null });
    return new Response(null, { status: 204 });
  });
  ({ supabase } = await import("../src/lib/supabase.ts"));
  mock.method(supabase.auth, "getSession", async () => ({ data: { session: null }, error: null }));
  mock.method(supabase.auth, "getUser", async () => ({ data: { user: { id: OWNER } }, error: null }));
  ({ useAppStore } = await import("../src/lib/store.ts"));
  ({ trainingStateOf } = await import("../src/lib/cloud-rows.ts"));
  outbox = await import("../src/lib/outbox.ts");
  await useAppStore.persist.rehydrate();
  ({ hydrateFromCloud } = await import("../src/lib/sync.ts"));
  cloud = await import("../src/lib/cloud-version.ts");
});
beforeEach(async () => {
  await outbox.resetOutboxForTests();
  failWrites = false; writes = []; epoch = 1; remote = fixtureSnapshot();
  const local = fixtureSnapshot();
  useAppStore.setState({ ...local.preferences, profile: local.profile, mesocycles: local.mesocycles,
    activeWorkout: null, ownerId: OWNER, cloudEpoch: 1, hydrated: false });
  cloud.setCloudOwner(OWNER, 1);
});
after(async () => {
  await outbox?.resetOutboxForTests();
  await supabase?.auth.stopAutoRefresh(); mock.restoreAll();
  if (previousEnv.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = previousEnv.url;
  if (previousEnv.key === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousEnv.key;
});

test("a newer local activeWorkout survives hydrate and is pushed back to the cloud", async () => {
  remote.preferences.activeWorkout = session(1_000, 1);
  const mine = session(2_000, 3);
  useAppStore.setState({ activeWorkout: mine });
  await hydrateFromCloud(OWNER);
  await outbox.settleOutbox();
  assert.deepEqual(useAppStore.getState().activeWorkout, mine);
  const push = writes.find(w => w.path === "/rest/v1/user_preferences");
  assert.ok(push, "the kept workout must be re-pushed");
  assert.deepEqual((push.body as { active_workout: unknown }).active_workout, mine);
});

test("the same session with more local progress wins, and fewer local sets lose to the cloud", async () => {
  remote.preferences.activeWorkout = session(1_000, 1);
  useAppStore.setState({ activeWorkout: session(1_000, 3) });
  await hydrateFromCloud(OWNER);
  assert.equal(useAppStore.getState().activeWorkout!.exercises[0].sets.filter(s => s.completed).length, 3);
  remote.preferences.activeWorkout = session(1_000, 4);
  await hydrateFromCloud(OWNER);
  assert.equal(useAppStore.getState().activeWorkout!.exercises[0].sets.filter(s => s.completed).length, 4);
});

test("a local activeWorkout is kept when the cloud has none", async () => {
  const mine = session(2_000, 2);
  useAppStore.setState({ activeWorkout: mine });
  await hydrateFromCloud(OWNER);
  assert.deepEqual(useAppStore.getState().activeWorkout, mine);
});

test("two devices with equal counts but different sessions end with the union", async () => {
  completeSlot(remote, 1, 1);
  const local = fixtureSnapshot(); completeSlot(local, 1, 0);
  useAppStore.setState({ mesocycles: local.mesocycles });
  assert.equal(remote.mesocycles[0].completedWorkouts!.length, local.mesocycles[0].completedWorkouts!.length);
  await hydrateFromCloud(OWNER);
  await outbox.settleOutbox();
  assert.deepEqual(keys(useAppStore.getState().mesocycles[0]),
    ["workout-a|1|1799999999000", "workout-b|1|1799999999000"]);
  const push = writes.find(w => w.path === "/rest/v1/mesocycles");
  assert.ok(push, "the merged mesocycle must be pushed back");
  assert.equal(((push.body as { completed_workouts: unknown[] }).completed_workouts).length, 2);
});

test("a refresh after an agent change keeps the plan from the cloud and the unsynced local completions", async () => {
  epoch = 8;
  remote.mesocycles[0].name = "Agent rewrote this block";
  completeSlot(remote, 1, 1);
  const local = fixtureSnapshot(); completeSlot(local, 1, 0);
  const mine = session(1_800_000_000_000 + 5_000, 2);
  useAppStore.setState({ mesocycles: local.mesocycles, activeWorkout: mine });
  await hydrateFromCloud(OWNER, { acceptRemote: true });
  await outbox.settleOutbox();
  const state = useAppStore.getState();
  assert.equal(state.mesocycles[0].name, "Agent rewrote this block");
  assert.deepEqual(keys(state.mesocycles[0]), ["workout-a|1|1799999999000", "workout-b|1|1799999999000"]);
  assert.deepEqual(state.activeWorkout, mine);
  assert.equal(state.cloudEpoch, 8);
  assert.ok(writes.some(w => w.path === "/rest/v1/mesocycles"), "the union must be pushed back");
});

test("a workout finished on another device is not resurrected by a stale local copy", async () => {
  // Phone B finished workout-a: the cloud has the record and no active workout.
  completeSlot(remote, 1, 0);
  const stale = { ...session(1_800_000_000_000 - 5_000, 2), targetWeek: 1 };
  useAppStore.setState({ activeWorkout: stale });
  await hydrateFromCloud(OWNER);
  await outbox.settleOutbox();
  assert.equal(useAppStore.getState().activeWorkout, null);
  assert.equal(writes.some(w => w.path === "/rest/v1/user_preferences"), false, "a finished workout must not be pushed back");
  // A session started after that completion is still live work.
  useAppStore.setState({ activeWorkout: { ...stale, startedAt: 1_800_000_000_000 + 5_000 } });
  await hydrateFromCloud(OWNER);
  assert.notEqual(useAppStore.getState().activeWorkout, null);
});

const TRAINING = { adaptiveSets: { Chest: [10, 12, 14] }, decidedWeeks: [2], recoveryWeeks: [{ muscle: "Back" as const, week: 2 }], dismissedProposals: ["early_deload-3"] };

test("training_state survives mesocycleRow, the cloud, and hydrate", async () => {
  const { mesocycleRow } = await import("../src/lib/cloud-rows.ts");
  const row = mesocycleRow(OWNER, { ...remote.mesocycles[0], ...TRAINING });
  assert.deepEqual(row.training_state, TRAINING);
  assert.deepEqual(mesocycleRow(OWNER, remote.mesocycles[0]).training_state, {}, "undefined fields are left out");
  remote.mesocycles[0] = { ...remote.mesocycles[0], ...TRAINING };
  useAppStore.setState({ mesocycles: fixtureSnapshot().mesocycles });
  await hydrateFromCloud(OWNER, { acceptRemote: true });
  const m = useAppStore.getState().mesocycles[0];
  assert.deepEqual({ adaptiveSets: m.adaptiveSets, decidedWeeks: m.decidedWeeks, recoveryWeeks: m.recoveryWeeks, dismissedProposals: m.dismissedProposals }, TRAINING);
});

test("hydrate keeps a decided week the cloud lacks, unions the lists, and pushes it back", async () => {
  remote.mesocycles[0] = { ...remote.mesocycles[0], adaptiveSets: { Chest: [10, 12] }, decidedWeeks: [2], dismissedProposals: ["a"] };
  useAppStore.setState({ mesocycles: [{ ...fixtureSnapshot().mesocycles[0], adaptiveSets: { Chest: [10, 99, 14], Back: [8, 9, 10] }, decidedWeeks: [2, 3], recoveryWeeks: TRAINING.recoveryWeeks, dismissedProposals: ["b"] }] });
  await hydrateFromCloud(OWNER);
  await outbox.settleOutbox();
  const m = useAppStore.getState().mesocycles[0];
  assert.deepEqual(m.adaptiveSets, { Chest: [10, 12, 14], Back: [8, 9, 10] }, "cloud wins a week both decided; the local-only week 3 and Back are kept");
  assert.deepEqual(m.decidedWeeks, [2, 3]);
  assert.deepEqual(m.recoveryWeeks, TRAINING.recoveryWeeks);
  assert.deepEqual(m.dismissedProposals, ["a", "b"]);
  const push = writes.find(w => w.path === "/rest/v1/mesocycles");
  assert.ok(push, "local-only training state is pushed back");
  assert.deepEqual((push.body as { training_state: { decidedWeeks: number[] } }).training_state.decidedWeeks, [2, 3]);
});

test("a cloud row with no training_state does not drop local training state", async () => {
  useAppStore.setState({ mesocycles: [{ ...fixtureSnapshot().mesocycles[0], ...TRAINING }] });
  await hydrateFromCloud(OWNER);
  const m = useAppStore.getState().mesocycles[0];
  assert.deepEqual({ adaptiveSets: m.adaptiveSets, decidedWeeks: m.decidedWeeks, recoveryWeeks: m.recoveryWeeks, dismissedProposals: m.dismissedProposals }, TRAINING);
});

test("a hydrate re-push is queued in the outbox, not written directly", async () => {
  remote.preferences.activeWorkout = session(1_000, 1);
  const mine = session(2_000, 3);
  const local = fixtureSnapshot(); completeSlot(local, 1, 1);
  useAppStore.setState({ mesocycles: local.mesocycles, activeWorkout: mine });
  failWrites = true;
  await hydrateFromCloud(OWNER);
  await outbox.settleOutbox();
  const kinds = (await outbox.readOutbox()).map(op => op.kind).sort();
  assert.deepEqual(kinds, ["activeWorkout.upsert", "mesocycle.upsert"], "kept local work waits in the queue for a retry");
  assert.equal(writes.length, 0);
  failWrites = false;
  await outbox.flushOutbox({ force: true });
  assert.ok(writes.some(w => w.path === "/rest/v1/mesocycles") && writes.some(w => w.path === "/rest/v1/user_preferences"));
  assert.deepEqual(await outbox.readOutbox(), []);
});

test("merge does not resurrect weeks removed by a resize", async () => {
  const { mergeTrainingState, mergeCompletedWorkouts } = await import("../src/lib/sync.ts");
  // The local plan was shrunk to 4 weeks (deload is week 4); the older cloud row still has week 5.
  const base = fixtureSnapshot().mesocycles[0];
  const shrunk = { ...base, durationWeeks: 4, adaptiveSets: { Chest: [10, 12, 14] }, decidedWeeks: [2], recoveryWeeks: [] };
  const older = { ...base, durationWeeks: 6, adaptiveSets: { Chest: [10, 12, 14, 16, 18] }, decidedWeeks: [2, 4, 5],
    recoveryWeeks: [{ muscle: "Back" as const, week: 5 }, { muscle: "Chest" as const, week: 2 }] };
  const { state } = mergeTrainingState(older, shrunk, shrunk.durationWeeks);
  assert.deepEqual(state.decidedWeeks, [2]);
  assert.deepEqual(state.recoveryWeeks, [{ muscle: "Chest", week: 2 }]);
  assert.deepEqual(state.adaptiveSets, { Chest: [10, 12, 14, 16] });
  // Through the full merge, with the local (resized) plan owning the fields.
  const merged = mergeCompletedWorkouts(older, { ...shrunk, completedWorkouts: [] }, false);
  assert.equal(merged.mesocycle === older, merged.added === false);
});
