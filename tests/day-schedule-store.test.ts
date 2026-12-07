import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import { fixtureSnapshot } from "./fixtures.ts";
import { EMPTY_PROGRESS_SEEN } from "../src/lib/progress/seen.ts";

const OWNER = "00000000-0000-4000-8000-000000000001";
const ORIGIN = "https://day-schedule.example.invalid";
const storage = new Map<string, string>();
const previousEnv = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
let useAppStore: typeof import("../src/lib/store.ts").useAppStore;
let outbox: typeof import("../src/lib/outbox.ts");
let cloud: typeof import("../src/lib/cloud-version.ts");
let backup: typeof import("../src/lib/backup.ts");
let hydrateFromCloud: typeof import("../src/lib/sync.ts").hydrateFromCloud;
let supabase: typeof import("../src/lib/supabase.ts").supabase;
let cloudDays: unknown;
let online: boolean;

function snapshot() {
  const remote = fixtureSnapshot(), p = remote.profile!;
  return { version: 1, user_id: OWNER, epoch: 1,
    profile: { id: OWNER, name: p.name, training_age: p.trainingAge, goal: p.goal, available_days: p.availableDays,
      volume_landmarks: p.volumeLandmarks, diet_phase: p.dietPhase, weight_unit: p.weightUnit },
    mesocycles: [],
    preferences: { user_id: OWNER, favorite_exercises: [], custom_exercises: [], custom_splits: [], onboarding_complete: true,
      active_workout: null, day_schedule: cloudDays } };
}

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
    if (url.pathname === "/rest/v1/rpc/app_read_state") {
      return new Response(JSON.stringify(snapshot()), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (!online) throw new TypeError("fetch failed");
    return new Response(null, { status: 204 });
  });
  ({ supabase } = await import("../src/lib/supabase.ts"));
  mock.method(supabase.auth, "getSession", async () => ({ data: { session: { user: { id: OWNER } } }, error: null }));
  mock.method(supabase.auth, "getUser", async () => ({ data: { user: { id: OWNER } }, error: null }));
  ({ useAppStore } = await import("../src/lib/store.ts"));
  await useAppStore.persist.rehydrate();
  outbox = await import("../src/lib/outbox.ts");
  cloud = await import("../src/lib/cloud-version.ts");
  backup = await import("../src/lib/backup.ts");
  ({ hydrateFromCloud } = await import("../src/lib/sync.ts"));
});

beforeEach(async () => {
  online = false; cloudDays = null;
  await outbox.resetOutboxForTests();
  const local = fixtureSnapshot();
  useAppStore.setState({ ...local.preferences, profile: local.profile, mesocycles: local.mesocycles, activeWorkout: null,
    progressSeen: structuredClone(EMPTY_PROGRESS_SEEN), daySchedule: { logs: [], since: {} }, ownerId: OWNER, cloudEpoch: 1, hydrated: true });
  cloud.setCloudOwner(OWNER, 1);
});

after(async () => {
  await outbox?.resetOutboxForTests();
  await supabase?.auth.stopAutoRefresh(); mock.restoreAll();
  if (previousEnv.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previousEnv.url;
  if (previousEnv.key === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousEnv.key;
});

const queuedPrefs = async () => (await outbox.readOutbox()).filter(op => op.kind === "preferences.upsert");
type Days = { day_schedule: { logs: { date: string; reason: string }[]; since: Record<string, number> } };

test("logging a Day off stores it and queues only the day schedule", async () => {
  useAppStore.getState().logDay({ date: "2026-12-01", reason: "sick", workoutId: "workout-a" });
  useAppStore.getState().logDay({ date: "2026-12-01", reason: "busy" });
  await outbox.settleOutbox();
  assert.deepEqual(useAppStore.getState().daySchedule.logs.map(l => l.reason), ["busy"], "one log per day, the later wins");
  const ops = await queuedPrefs();
  assert.equal(Object.keys(ops.at(-1)!.payload).sort().join(","), "day_schedule,user_id");
  assert.equal((ops.at(-1)!.payload as Days).day_schedule.logs[0].reason, "busy");
});

test("setting a Training day moves the Workout and starts following Training days once", async () => {
  useAppStore.getState().setWorkoutDay("meso-a", "workout-a", 2);
  const since = useAppStore.getState().daySchedule.since["meso-a"];
  assert.equal(typeof since, "number");
  useAppStore.getState().setWorkoutDay("meso-a", "workout-b", 5);
  await outbox.settleOutbox();
  const meso = useAppStore.getState().mesocycles[0];
  assert.deepEqual(meso.workouts.map(w => w.dayOfWeek), [2, 5]);
  assert.equal(useAppStore.getState().daySchedule.since["meso-a"], since, "the start never moves");
  const kinds = (await outbox.readOutbox()).map(op => op.kind);
  assert.ok(kinds.includes("mesocycle.upsert") && kinds.includes("preferences.upsert"));
});

test("hydrate merges days off per day and pushes back what the cloud lacked", async () => {
  cloudDays = { logs: [{ date: "2026-12-02", reason: "sore", at: 1 }], since: {} };
  useAppStore.getState().logDay({ date: "2026-12-01", reason: "tired" });
  await outbox.settleOutbox(); await outbox.resetOutboxForTests();
  await hydrateFromCloud(OWNER);
  await outbox.settleOutbox();
  assert.deepEqual(useAppStore.getState().daySchedule.logs.map(l => l.date), ["2026-12-01", "2026-12-02"]);
  const [op] = await queuedPrefs();
  assert.equal((op.payload as Days).day_schedule.logs.length, 2);
});

test("a backup carries days off, restoring merges them, and clearing the user's data drops them", async () => {
  useAppStore.getState().logDay({ date: "2026-12-01", reason: "sick" });
  const file = JSON.stringify(backup.backupData(useAppStore.getState()));
  useAppStore.setState({ daySchedule: { logs: [], since: { other: 5 } } });
  assert.equal(backup.importBackup(file).ok, true);
  assert.deepEqual(useAppStore.getState().daySchedule.logs.map(l => l.reason), ["sick"]);
  assert.deepEqual(useAppStore.getState().daySchedule.since, { other: 5 });
  assert.equal(backup.importBackup(JSON.stringify({ ...JSON.parse(file), daySchedule: { logs: "all" } })).ok, false);
  await new Promise(resolve => setTimeout(resolve, 0));
  const persisted = JSON.parse(storage.get("myoquant-store") ?? "{}") as { state?: { daySchedule?: { logs: unknown[] } } };
  assert.equal(persisted.state?.daySchedule?.logs.length, 1);
  useAppStore.getState().clearUserData();
  assert.deepEqual(useAppStore.getState().daySchedule, { logs: [], since: {} });
});
