import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import type { Mesocycle } from "../src/lib/training/types.ts";
import { CloudRefreshError } from "../src/lib/cloud-refresh-error.ts";
import { completeSlot, fixtureCustomExercise, fixtureMesocycle, fixtureSnapshot } from "./fixtures.ts";

const OWNER = "00000000-0000-4000-8000-000000000001";
const OTHER_OWNER = "00000000-0000-4000-8000-000000000002";
const ORIGIN = "https://hydration.example.invalid";
const storage = new Map<string, string>();
const previousEnv = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
let useAppStore: typeof import("../src/lib/store.ts").useAppStore;
let hydrateFromCloud: typeof import("../src/lib/sync.ts").hydrateFromCloud;
let cloud: typeof import("../src/lib/cloud-version.ts");
let supabase: typeof import("../src/lib/supabase.ts").supabase;
let remote: ReturnType<typeof fixtureSnapshot>;
let epoch: number;
let snapshotOwner: string;
let requests: string[];
let responseSteps: Array<() => Response | Promise<Response>>;
let getUserCalls = 0;
/** rest_checkins rows the cloud snapshot carries, and check-in rows this device wrote back. */
let remoteCheckins: unknown[] | undefined;
let checkinWrites: unknown[];

function rawMesocycle(m: Mesocycle) {
  return { id: m.id, user_id: OWNER, name: m.name, split: m.split, active: m.active,
    duration_weeks: m.durationWeeks, start_week: m.startWeek, workouts: m.workouts,
    week_workouts: m.weekWorkouts ?? {}, volume_progression: m.volumeProgression,
    muscle_priorities: m.musclePriorities ?? null, completed_workouts: m.completedWorkouts ?? [],
    report: m.report ?? null, created_at: new Date(m.createdAt).toISOString() };
}
function snapshot() {
  const p = remote.profile, prefs = remote.preferences;
  return { version: 1, user_id: snapshotOwner, epoch,
    profile: p ? { id: OWNER, name: p.name, training_age: p.trainingAge, goal: p.goal,
      available_days: p.availableDays, volume_landmarks: p.volumeLandmarks,
      diet_phase: p.dietPhase, weight_unit: p.weightUnit, auto_progression: p.autoProgression !== false, recovery_adjusts: p.recoveryAdjusts !== false } : null,
    mesocycles: remote.mesocycles.map(rawMesocycle),
    preferences: { user_id: OWNER, favorite_exercises: prefs.favoriteExercises,
      custom_exercises: prefs.customExercises, custom_splits: prefs.customSplits,
      onboarding_complete: prefs.onboardingComplete, active_workout: prefs.activeWorkout },
    ...(remoteCheckins ? { rest_checkins: remoteCheckins } : {}) };
}
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
function brokenBody() {
  return new Response(new ReadableStream({ start(controller) {
    controller.error(new TypeError("Synthetic HTTP200 body interruption"));
  } }), { status: 200, headers: { "content-type": "application/json" } });
}
function localData() {
  const s = useAppStore.getState();
  return structuredClone({ profile: s.profile, mesocycles: s.mesocycles, activeWorkout: s.activeWorkout,
    customExercises: s.customExercises, customSplits: s.customSplits, favoriteExercises: s.favoriteExercises,
    onboardingComplete: s.onboardingComplete, ownerId: s.ownerId, cloudEpoch: s.cloudEpoch });
}

before(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = ORIGIN;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "synthetic-anon-key";
  const { idbStorage } = await import("../src/lib/idb-storage.ts");
  mock.method(idbStorage, "getItem", async (name: string) => storage.get(name) ?? null);
  mock.method(idbStorage, "setItem", async (name: string, value: string) => { storage.set(name, value); });
  mock.method(idbStorage, "removeItem", async (name: string) => { storage.delete(name); });
  // Real Supabase RPC/decoding/client-error conversion and persisted Zustand execute.
  mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init), url = new URL(request.url);
    assert.equal(url.origin, ORIGIN, "No real network calls are allowed");
    // Re-pushing kept local work (active workout, unsynced history) is a write, not a snapshot read.
    if (request.method !== "POST" || url.pathname !== "/rest/v1/rpc/app_read_state") {
      if (url.pathname === "/rest/v1/rest_checkins") { checkinWrites.push(JSON.parse(await request.text())); return new Response(null, { status: 204 }); }
      assert.ok(["/rest/v1/user_preferences", "/rest/v1/mesocycles"].includes(url.pathname), "Only kept local work may be written back");
      return new Response(null, { status: 204 });
    }
    requests.push(url.pathname);
    assert.equal(url.pathname, "/rest/v1/rpc/app_read_state", "Use one authenticated snapshot RPC");
    assert.equal(request.method, "POST");
    assert.deepEqual(JSON.parse(await request.text()), {}, "No owner argument may be sent");
    return responseSteps.shift()?.() ?? json(snapshot());
  });
  ({ supabase } = await import("../src/lib/supabase.ts"));
  mock.method(supabase.auth, "getSession", async () => ({ data: { session: null }, error: null }));
  mock.method(supabase.auth, "getUser", async () => { getUserCalls++; throw new Error("No extra auth request is needed"); });
  ({ useAppStore } = await import("../src/lib/store.ts"));
  await useAppStore.persist.rehydrate();
  assert.equal(useAppStore.persist.hasHydrated(), true);
  ({ hydrateFromCloud } = await import("../src/lib/sync.ts"));
  cloud = await import("../src/lib/cloud-version.ts");
});
beforeEach(() => {
  requests = []; responseSteps = []; getUserCalls = 0; epoch = 8; snapshotOwner = OWNER; remoteCheckins = undefined; checkinWrites = [];
  remote = fixtureSnapshot();
  remote.profile!.name = "Cloud profile"; remote.profile!.weightUnit = "lbs"; remote.profile!.autoProgression = false; remote.profile!.recoveryAdjusts = false;
  remote.preferences.customExercises = [fixtureCustomExercise()];
  remote.preferences.favoriteExercises = ["custom-curl"];
  remote.mesocycles[0].id = "new-cloud-block";
  remote.mesocycles[0].weekWorkouts = { "2": remote.mesocycles[0].workouts.map(w => ({ ...structuredClone(w), name: `${w.name} week 2` })) };
  completeSlot(remote, 1);
  const local = fixtureSnapshot(); local.profile!.name = "Stale local profile";
  useAppStore.setState({ ...local.preferences, profile: local.profile, mesocycles: local.mesocycles,
    activeWorkout: structuredClone(local.mesocycles[0].workouts[0]), ownerId: OWNER, cloudEpoch: 1, hydrated: false });
  cloud.setCloudOwner(OWNER, 1);
});
after(async () => {
  await supabase?.auth.stopAutoRefresh(); mock.restoreAll();
  if (previousEnv.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = previousEnv.url;
  if (previousEnv.key === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousEnv.key;
});

test("one snapshot RPC restores pinned plan metadata, completed history, units and persisted epoch", async () => {
  const localActive = structuredClone(useAppStore.getState().activeWorkout);
  assert.equal(await hydrateFromCloud(OWNER, { acceptRemote: true }), true);
  const state = useAppStore.getState();
  // A cloud row without ranked goals reads as [goal].
  assert.deepEqual(state.profile, { ...remote.profile!, goals: [remote.profile!.goal] });
  assert.deepEqual(state.mesocycles, [{ ...remote.mesocycles[0], musclePriorities: undefined, report: undefined }]);
  assert.deepEqual(state.customExercises, remote.preferences.customExercises);
  assert.deepEqual(state.favoriteExercises, ["custom-curl"]);
  // The local in-progress workout is kept when the cloud has none (was: wiped by the refresh).
  assert.deepEqual(state.activeWorkout, localActive); assert.equal(state.cloudEpoch, 8);
  assert.equal(cloud.getCloudEpoch(), 8); assert.equal(state.hydrated, true);
  const persisted = JSON.parse(storage.get("myoquant-store")!);
  assert.equal(persisted.state.cloudEpoch, 8); assert.equal(persisted.state.mesocycles[0].id, "new-cloud-block");
  assert.equal(persisted.state.customExercises[0].notes, "Personal setup");
  assert.equal(requests.length, 1); assert.equal(getUserCalls, 0);
});

test("HTTP200 body-read failure retries the real RPC once and restores the valid snapshot", async () => {
  responseSteps = [brokenBody];
  assert.equal(await hydrateFromCloud(OWNER, { acceptRemote: true }), true);
  assert.equal(requests.length, 2); assert.equal(useAppStore.getState().mesocycles[0].id, "new-cloud-block");
  assert.equal(cloud.getCloudEpoch(), 8); assert.equal(getUserCalls, 0);
});

test("permanent decoding failure stops after two calls and preserves the entire local cache", async () => {
  responseSteps = [brokenBody, brokenBody];
  const before = localData(), persistedBefore = storage.get("myoquant-store");
  await assert.rejects(hydrateFromCloud(OWNER, { acceptRemote: true }), (error: unknown) => {
    assert.ok(error instanceof CloudRefreshError);
    assert.equal(error.reference, "refresh-3-connection-type-0"); return true;
  });
  assert.equal(requests.length, 2); assert.deepEqual(localData(), before);
  assert.equal(storage.get("myoquant-store"), persistedBefore);
  assert.equal(cloud.getCloudEpoch(), 1); assert.equal(useAppStore.getState().hydrated, true);
});
for (const status of [502, 503, 504]) test(`snapshot HTTP ${status} retries once before applying`, async () => {
  responseSteps = [() => json({ code: "SYNTHETIC", message: "Temporary gateway failure" }, status)];
  assert.equal(await hydrateFromCloud(OWNER, { acceptRemote: true }), true); assert.equal(requests.length, 2);
});
for (const status of [400, 401, 403, 500]) test(`snapshot HTTP ${status} does not retry or replace local data`, async () => {
  responseSteps = [() => json({ code: "42501", message: "Synthetic denied request" }, status)];
  const before = localData(), persistedBefore = storage.get("myoquant-store");
  await assert.rejects(hydrateFromCloud(OWNER, { acceptRemote: true }), CloudRefreshError);
  assert.equal(requests.length, 1); assert.deepEqual(localData(), before);
  assert.equal(storage.get("myoquant-store"), persistedBefore); assert.equal(cloud.getCloudEpoch(), 1);
});

test("the snapshot owner must match the requested owner", async () => {
  snapshotOwner = OTHER_OWNER; const before = localData();
  await assert.rejects(hydrateFromCloud(OWNER, { acceptRemote: true }),
    (error: unknown) => error instanceof CloudRefreshError && error.reason === "account");
  assert.deepEqual(localData(), before); assert.equal(cloud.getCloudEpoch(), 1);
});
for (const nextOwner of [null, OTHER_OWNER]) test(`in-flight snapshot cannot apply after ${nextOwner ? "account switch" : "sign-out"}`, async () => {
  let release!: (response: Response) => void;
  let started!: () => void;
  const requestStarted = new Promise<void>(resolve => { started = resolve; });
  responseSteps = [() => new Promise<Response>(resolve => { release = resolve; started(); })];
  const pending = hydrateFromCloud(OWNER, { acceptRemote: true });
  const rejection = assert.rejects(pending, (error: unknown) => error instanceof CloudRefreshError && error.reason === "account");
  await requestStarted;
  cloud.setCloudOwner(nextOwner, 0);
  useAppStore.setState({ ownerId: nextOwner, profile: null, mesocycles: [], activeWorkout: null, cloudEpoch: 0, hydrated: false });
  const afterSwitch = localData(); release(json(snapshot())); await rejection;
  assert.deepEqual(localData(), afterSwitch); assert.equal(cloud.getCloudOwner(), nextOwner);
  assert.equal(cloud.getCloudEpoch(), 0); assert.equal(getUserCalls, 0);
  assert.equal(useAppStore.getState().hydrated, false, "An old response must not dismiss the new session's hydration guard");
});

test("malformed snapshot cannot partially replace the local cache", async () => {
  responseSteps = [() => json({ ...snapshot(), mesocycles: { unexpected: "synthetic-private-data" } })];
  const before = localData(), persistedBefore = storage.get("myoquant-store");
  await assert.rejects(hydrateFromCloud(OWNER, { acceptRemote: true }),
    (error: unknown) => error instanceof CloudRefreshError && error.reason === "snapshot");
  assert.equal(requests.length, 1); assert.deepEqual(localData(), before);
  assert.equal(storage.get("myoquant-store"), persistedBefore);
});
test("explicitly accepted empty authenticated snapshot clears local data", async () => {
  responseSteps = [() => json({ version: 1, user_id: OWNER, epoch: 8, profile: null, mesocycles: [], preferences: null })];
  assert.equal(await hydrateFromCloud(OWNER, { acceptRemote: true }), false);
  assert.equal(useAppStore.getState().profile, null); assert.deepEqual(useAppStore.getState().mesocycles, []);
  assert.notEqual(useAppStore.getState().activeWorkout, null, "an in-progress local workout is kept even when the cloud is empty");
  assert.equal(cloud.getCloudEpoch(), 8);
});
test("explicit refresh recovers from malformed inactive legacy history", async () => {
  const malformed = { ...fixtureMesocycle(), active: false, completedWorkouts: { legacy: true } };
  useAppStore.setState({ mesocycles: [fixtureMesocycle(), malformed as unknown as Mesocycle] });
  assert.equal(await hydrateFromCloud(OWNER, { acceptRemote: true }), true);
  assert.equal(useAppStore.getState().mesocycles[0].id, "new-cloud-block");
  assert.deepEqual(useAppStore.getState().mesocycles[0].completedWorkouts, remote.mesocycles[0].completedWorkouts);
});
test("same-epoch normal hydration preserves malformed history and requests explicit recovery", async t => {
  epoch = 1;
  const malformed = { ...fixtureMesocycle(), active: false, completedWorkouts: { legacy: true } };
  useAppStore.setState({ mesocycles: [fixtureMesocycle(), malformed as unknown as Mesocycle] });
  const before = localData(), persistedBefore = storage.get("myoquant-store");
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const events = new EventTarget(); let conflicts = 0;
  events.addEventListener("myoquant:sync-conflict", () => { conflicts++; });
  Object.defineProperty(globalThis, "window", { configurable: true, value: events });
  t.after(() => { if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow); else Reflect.deleteProperty(globalThis, "window"); });
  await assert.rejects(hydrateFromCloud(OWNER), (error: unknown) => error instanceof CloudRefreshError && error.reason === "local");
  assert.deepEqual(localData(), before); assert.equal(storage.get("myoquant-store"), persistedBefore); assert.equal(conflicts, 1);
});
test("normal hydration protects unsynced history when the agent epoch advances", async () => {
  const local = fixtureSnapshot(); completeSlot(local, 1);
  useAppStore.setState({ mesocycles: local.mesocycles, activeWorkout: null }); const before = localData();
  await assert.rejects(hydrateFromCloud(OWNER), /local backup and refresh/);
  assert.deepEqual(localData(), before); assert.equal(cloud.getCloudEpoch(), 1);
});

test("rest day check-ins from another device arrive on refresh; a day only this device has is written back", async () => {
  const outbox = await import("../src/lib/outbox.ts");
  await outbox.resetOutboxForTests();
  mock.method(supabase.auth, "getSession", async () => ({ data: { session: { user: { id: OWNER } } }, error: null }));
  epoch = 1; // another device's app writes never move the epoch
  remoteCheckins = [
    { day: "2027-01-11", soreness: {}, sleep: "poor", energy: null, updated_at: 50 },
    { day: "2027-01-12", soreness: { Chest: 2 }, sleep: null, energy: "okay", updated_at: 70 },
  ];
  useAppStore.setState({ restCheckins: [
    { day: "2027-01-11", soreness: {}, sleep: "good", updatedAt: 40 },
    { day: "2027-01-13", soreness: {}, energy: "fresh", updatedAt: 80 },
  ] });
  await hydrateFromCloud(OWNER);
  await outbox.settleOutbox();
  assert.deepEqual(useAppStore.getState().restCheckins, [
    { day: "2027-01-11", soreness: {}, sleep: "poor", updatedAt: 50 },
    { day: "2027-01-12", soreness: { Chest: 2 }, energy: "okay", updatedAt: 70 },
    { day: "2027-01-13", soreness: {}, energy: "fresh", updatedAt: 80 },
  ]);
  assert.deepEqual(checkinWrites.map(w => (w as { day: string }).day), ["2027-01-13"]);
  // An explicit refresh takes the cloud's days as they are.
  useAppStore.setState({ restCheckins: [{ day: "2027-01-20", soreness: {}, updatedAt: 1 }] });
  await hydrateFromCloud(OWNER, { acceptRemote: true });
  assert.deepEqual(useAppStore.getState().restCheckins.map(c => c.day), ["2027-01-11", "2027-01-12"]);
  await outbox.resetOutboxForTests();
});
