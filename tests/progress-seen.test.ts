import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import { fixtureSnapshot } from "./fixtures.ts";
import { EMPTY_PROGRESS_SEEN } from "../src/lib/progress/seen.ts";

const OWNER = "00000000-0000-4000-8000-000000000001";
const ORIGIN = "https://progress-seen.example.invalid";
const storage = new Map<string, string>();
const previousEnv = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
let useAppStore: typeof import("../src/lib/store.ts").useAppStore;
let onUserDataCleared: typeof import("../src/lib/store.ts").onUserDataCleared;
let outbox: typeof import("../src/lib/outbox.ts");
let cloud: typeof import("../src/lib/cloud-version.ts");
let backup: typeof import("../src/lib/backup.ts");
let hydrateFromCloud: typeof import("../src/lib/sync.ts").hydrateFromCloud;
let supabase: typeof import("../src/lib/supabase.ts").supabase;
let cloudSeen: unknown;
let online: boolean;

function snapshot() {
  const remote = fixtureSnapshot(), p = remote.profile!;
  return { version: 1, user_id: OWNER, epoch: 1,
    profile: { id: OWNER, name: p.name, training_age: p.trainingAge, goal: p.goal, available_days: p.availableDays,
      volume_landmarks: p.volumeLandmarks, diet_phase: p.dietPhase, weight_unit: p.weightUnit },
    mesocycles: [],
    preferences: { user_id: OWNER, favorite_exercises: [], custom_exercises: [], custom_splits: [], onboarding_complete: true,
      active_workout: null, progress_seen: cloudSeen } };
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
  ({ useAppStore, onUserDataCleared } = await import("../src/lib/store.ts"));
  await useAppStore.persist.rehydrate();
  outbox = await import("../src/lib/outbox.ts");
  cloud = await import("../src/lib/cloud-version.ts");
  backup = await import("../src/lib/backup.ts");
  ({ hydrateFromCloud } = await import("../src/lib/sync.ts"));
});

beforeEach(async () => {
  online = false; cloudSeen = null;
  await outbox.resetOutboxForTests();
  const local = fixtureSnapshot();
  useAppStore.setState({ ...local.preferences, profile: local.profile, mesocycles: local.mesocycles, activeWorkout: null,
    progressSeen: structuredClone(EMPTY_PROGRESS_SEEN), ownerId: OWNER, cloudEpoch: 1, hydrated: true });
  cloud.setCloudOwner(OWNER, 1);
});

after(async () => {
  await outbox?.resetOutboxForTests();
  await supabase?.auth.stopAutoRefresh(); mock.restoreAll();
  if (previousEnv.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previousEnv.url;
  if (previousEnv.key === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousEnv.key;
});

const queuedPrefs = async () => (await outbox.readOutbox()).filter(op => op.kind === "preferences.upsert");

test("claiming celebrations writes one preferences outbox entry, and claiming them again writes nothing", async () => {
  useAppStore.getState().markProgressSeen("claimed", ["session:s1", "level:2"]);
  await outbox.settleOutbox();
  assert.deepEqual(useAppStore.getState().progressSeen.claimed, ["session:s1", "level:2"]);
  const ops = await outbox.readOutbox();
  assert.equal(ops.length, 1);
  assert.equal(ops[0].kind, "preferences.upsert");
  assert.deepEqual((ops[0].payload as { progress_seen: { claimed: string[] } }).progress_seen.claimed, ["session:s1", "level:2"]);
  assert.equal(Object.keys(ops[0].payload).sort().join(","), "progress_seen,user_id", "only the seen state is written");

  await outbox.resetOutboxForTests();
  useAppStore.getState().markProgressSeen("claimed", ["level:2"]);
  await outbox.settleOutbox();
  assert.deepEqual(await outbox.readOutbox(), []);
});

test("turning trainer tips off is stored and queued", async () => {
  useAppStore.getState().setTrainerTips(false);
  await outbox.settleOutbox();
  assert.equal(useAppStore.getState().progressSeen.tips.on, false);
  const [op] = await queuedPrefs();
  assert.equal((op.payload as { progress_seen: { tips: { on: boolean } } }).progress_seen.tips.on, false);
});

test("hydrate unions this device's seen ids with the cloud's and pushes back what the cloud lacked", async () => {
  cloudSeen = { claimed: ["level:3"], lessons: ["deload"], opened: [], tips: { on: true, at: 0 } };
  useAppStore.setState({ progressSeen: { ...structuredClone(EMPTY_PROGRESS_SEEN), claimed: ["session:s1"] } });
  await hydrateFromCloud(OWNER);
  await outbox.settleOutbox();
  const seen = useAppStore.getState().progressSeen;
  assert.deepEqual(seen.claimed.sort(), ["level:3", "session:s1"]);
  assert.deepEqual(seen.lessons, ["deload"]);
  const [op] = await queuedPrefs();
  assert.deepEqual((op.payload as { progress_seen: { claimed: string[] } }).progress_seen.claimed.sort(), ["level:3", "session:s1"]);
});

test("hydrate with nothing new locally takes the cloud copy and pushes nothing", async () => {
  cloudSeen = { claimed: ["level:3"], lessons: [], opened: [], tips: { on: false, at: 5 } };
  await hydrateFromCloud(OWNER);
  await outbox.settleOutbox();
  assert.deepEqual(useAppStore.getState().progressSeen.claimed, ["level:3"]);
  assert.equal(useAppStore.getState().progressSeen.tips.on, false);
  assert.deepEqual(await queuedPrefs(), []);
});

test("a backup carries the seen state and restoring it merges and queues it", async () => {
  useAppStore.getState().markProgressSeen("lessons", ["reps-left"]);
  const file = JSON.stringify(backup.backupData(useAppStore.getState()));
  useAppStore.setState({ progressSeen: { ...structuredClone(EMPTY_PROGRESS_SEEN), claimed: ["level:9"] } });
  await outbox.settleOutbox(); await outbox.resetOutboxForTests();
  assert.equal(backup.importBackup(file).ok, true);
  await outbox.settleOutbox();
  const seen = useAppStore.getState().progressSeen;
  assert.deepEqual(seen.lessons, ["reps-left"]);
  assert.deepEqual(seen.claimed, ["level:9"], "restoring never forgets what was already celebrated");
  const [op] = await queuedPrefs();
  assert.deepEqual((op.payload as { progress_seen: { lessons: string[] } }).progress_seen.lessons, ["reps-left"]);
});

test("a malformed seen state in a backup is refused", () => {
  const file = JSON.stringify({ ...backup.backupData(useAppStore.getState()), progressSeen: { claimed: "all" } });
  assert.equal(backup.importBackup(file).ok, false);
});

test("the seen state is persisted and cleared with the user's data", async () => {
  useAppStore.getState().markProgressSeen("opened", ["guidebook"]);
  await new Promise(resolve => setTimeout(resolve, 0));
  const persisted = JSON.parse(storage.get("myoquant-store") ?? "{}") as { state?: { progressSeen?: { opened?: string[] } } };
  assert.deepEqual(persisted.state?.progressSeen?.opened, ["guidebook"]);
  useAppStore.getState().clearUserData();
  assert.deepEqual(useAppStore.getState().progressSeen, EMPTY_PROGRESS_SEEN);
});

test("clearing the user's data resets every progress cache, so nothing carries into another account", () => {
  let resets = 0;
  const off = onUserDataCleared(() => { resets++; });
  const session = new Map<string, string>([["myoquant-trainer-lessons", JSON.stringify({ shown: { "w:1": "reps-left" }, dismissed: [] })]]);
  const previous = (globalThis as { sessionStorage?: unknown }).sessionStorage;
  (globalThis as { sessionStorage?: unknown }).sessionStorage = { getItem: (k: string) => session.get(k) ?? null,
    setItem: (k: string, v: string) => void session.set(k, v), removeItem: (k: string) => void session.delete(k) };
  try {
    useAppStore.getState().clearUserData();
    assert.equal(resets, 1);
    assert.equal(session.has("myoquant-trainer-lessons"), false);
  } finally {
    off();
    (globalThis as { sessionStorage?: unknown }).sessionStorage = previous;
  }
});
