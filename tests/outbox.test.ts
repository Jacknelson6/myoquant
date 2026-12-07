import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import { fixtureMesocycle, fixtureSnapshot } from "./fixtures.ts";

const OWNER = "00000000-0000-4000-8000-000000000001";
const ORIGIN = "https://outbox.example.invalid";
const storage = new Map<string, string>();
const previousEnv = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
let useAppStore: typeof import("../src/lib/store.ts").useAppStore;
let outbox: typeof import("../src/lib/outbox.ts");
let status: typeof import("../src/lib/sync-status.ts");
let cloud: typeof import("../src/lib/cloud-version.ts");
let supabase: typeof import("../src/lib/supabase.ts").supabase;

type Sent = { method: string; path: string; search: string; epoch: string | null; body: unknown };
let sent: Sent[];
let respond: (req: Sent) => Response | Promise<Response>;
let getUserCalls = 0;
/** Each time the queue was written to IndexedDB, how many requests had gone out by then. */
let queueSaves: number[] = [];

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const offline = () => { throw new TypeError("fetch failed"); };
const ok = () => new Response(null, { status: 201 });
const writesTo = (path: string) => sent.filter(s => s.path === path);

before(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = ORIGIN;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "synthetic-anon-key";
  const { idbStorage } = await import("../src/lib/idb-storage.ts");
  mock.method(idbStorage, "getItem", async (name: string) => storage.get(name) ?? null);
  mock.method(idbStorage, "setItem", async (name: string, value: string) => {
    if (name === "myoquant-outbox") queueSaves.push(sent.length);
    storage.set(name, value);
  });
  mock.method(idbStorage, "removeItem", async (name: string) => { storage.delete(name); });
  mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init), url = new URL(request.url);
    assert.equal(url.origin, ORIGIN, "No real network calls are allowed");
    const text = await request.text();
    const entry: Sent = { method: request.method, path: url.pathname, search: url.search,
      epoch: request.headers.get("x-myoquant-epoch"), body: text ? JSON.parse(text) : null };
    sent.push(entry);
    return respond(entry);
  });
  ({ supabase } = await import("../src/lib/supabase.ts"));
  mock.method(supabase.auth, "getSession", async () => ({ data: { session: { user: { id: OWNER } } }, error: null }));
  mock.method(supabase.auth, "getUser", async () => { getUserCalls++; throw new Error("getUser is a network round trip"); });
  ({ useAppStore } = await import("../src/lib/store.ts"));
  await useAppStore.persist.rehydrate();
  outbox = await import("../src/lib/outbox.ts");
  status = await import("../src/lib/sync-status.ts");
  cloud = await import("../src/lib/cloud-version.ts");
});

beforeEach(async () => {
  sent = []; respond = ok; getUserCalls = 0;
  await outbox.resetOutboxForTests();
  queueSaves = [];
  const local = fixtureSnapshot();
  const meso = local.mesocycles[0];
  useAppStore.setState({ ...local.preferences, profile: local.profile, mesocycles: local.mesocycles,
    activeWorkout: { ...structuredClone(meso.workouts[0]), startedAt: 1_000,
      exercises: meso.workouts[0].exercises.map(e => ({ ...e, sets: [{ weight: 60, reps: 10, completed: true }] })) },
    ownerId: OWNER, cloudEpoch: 1, hydrated: true });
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

test("completeWorkout while offline queues the history row and the mesocycle, after one failed try", async () => {
  respond = offline;
  useAppStore.getState().completeWorkout(1);
  await outbox.settleOutbox();
  const queued = await outbox.readOutbox();
  const kinds = queued.map(op => op.kind);
  assert.ok(kinds.includes("history.upsert"), `history op queued, got ${kinds.join(", ")}`);
  assert.ok(kinds.includes("mesocycle.upsert"), `mesocycle op queued, got ${kinds.join(", ")}`);
  assert.ok(kinds.indexOf("mesocycle.upsert") < kinds.indexOf("history.upsert"), "the plan row lands before history that references it");
  assert.equal(sent.length, 1, "only the first queued write is tried while offline");
  assert.equal(queued[0].attempts, 1);
  assert.match(queued[0].lastError ?? "", /fetch failed/);
  assert.equal(status.useSyncStatus.getState().state, "offline");
  assert.equal(status.useSyncStatus.getState().pending, queued.length);
  // Durable: the queue is in storage, not only in memory.
  assert.ok(storage.get("myoquant-outbox")?.includes("history.upsert"));
});

test("back online, a flush sends each queued write once, empties the queue, and a second flush sends nothing", async () => {
  respond = offline;
  useAppStore.getState().completeWorkout(1);
  await outbox.settleOutbox();
  const queued = await outbox.readOutbox();
  sent = []; respond = ok;
  await outbox.flushOutbox({ force: true });
  assert.equal(sent.length, queued.length, "one request per queued op");
  const history = writesTo("/rest/v1/workout_history");
  assert.equal(history.length, 1);
  assert.match(history[0].search, /on_conflict=id/, "history replays are upserts on the primary key");
  const row = history[0].body as { id: string; user_id: string };
  assert.match(row.id, /^workout-a-\d+$/); assert.equal(row.user_id, OWNER);
  const meso = writesTo("/rest/v1/mesocycles");
  assert.equal(meso.length, 1);
  assert.equal((meso[0].body as { completed_workouts: unknown[] }).completed_workouts.length, 1);
  assert.deepEqual(await outbox.readOutbox(), []);
  assert.equal(status.useSyncStatus.getState().state, "synced");
  assert.equal(status.useSyncStatus.getState().pending, 0);
  assert.ok(status.useSyncStatus.getState().lastSyncedAt);
  sent = [];
  await outbox.flushOutbox({ force: true });
  assert.equal(sent.length, 0, "an empty queue sends nothing");
});

test("a 503 keeps the op with one more attempt", async () => {
  respond = () => new Response("Temporary service failure", { status: 503, headers: { "content-type": "text/plain" } });
  useAppStore.getState().updateMesocycle("meso-a", { name: "Renamed" });
  await outbox.settleOutbox();
  let [op] = await outbox.readOutbox();
  assert.equal(op.kind, "mesocycle.upsert"); assert.equal(op.attempts, 1);
  await outbox.flushOutbox({ force: true });
  [op] = await outbox.readOutbox();
  assert.equal(op.attempts, 2);
  assert.ok(op.lastError);
  assert.equal(status.useSyncStatus.getState().state, "error");
});

test("an agent epoch conflict keeps the op, pauses sync, and replays with the new epoch after a refresh", async () => {
  respond = req => req.epoch === "1"
    ? json({ code: "P0001", message: "agent_sync_conflict", details: null, hint: "Refresh cloud data before saving." }, 400)
    : ok();
  useAppStore.getState().updateMesocycle("meso-a", { name: "Renamed" });
  await outbox.settleOutbox();
  assert.equal((await outbox.readOutbox()).length, 1);
  assert.equal(status.useSyncStatus.getState().state, "conflict");
  // While the epoch is unchanged, retrying would only conflict again.
  sent = [];
  await outbox.flushOutbox({ force: true });
  assert.equal(sent.length, 0);
  // A successful refresh advances the epoch; the header is read at send time.
  cloud.setCloudEpoch(OWNER, 2);
  await outbox.flushOutbox({ force: true });
  assert.equal(sent.length, 1); assert.equal(sent[0].epoch, "2");
  assert.deepEqual(await outbox.readOutbox(), []);
  assert.equal(status.useSyncStatus.getState().state, "synced");
});

test("getUserId reads the local session and never calls auth.getUser", async () => {
  assert.equal(await outbox.getUserId(), OWNER);
  respond = offline;
  useAppStore.getState().completeWorkout(1);
  await outbox.settleOutbox();
  // The debounced active-workout save uses the same session-based id.
  respond = ok; sent = [];
  useAppStore.setState({ activeWorkout: structuredClone(useAppStore.getState().mesocycles[0].workouts[1]) });
  useAppStore.getState().updateWorkoutSet(0, 0, { reps: 9 });
  await new Promise(resolve => setTimeout(resolve, 700));
  await outbox.settleOutbox();
  // The offline completion above is still queued ahead of it, so the save waits its turn.
  await outbox.flushOutbox({ force: true });
  assert.equal(writesTo("/rest/v1/user_preferences").length, 1, "the debounced save was sent, collapsed into the queued clear");
  assert.equal(getUserCalls, 0);
});

test("superseded mesocycle upserts collapse to one queued op carrying the latest state", async () => {
  respond = offline;
  const store = useAppStore.getState();
  // First write fails and stays queued, the rest arrive while offline.
  store.updateMesocycle("meso-a", { name: "One" });
  await outbox.settleOutbox();
  store.updateMesocycle("meso-a", { name: "Two" });
  store.updateMesocycle("meso-a", { name: "Three" });
  await outbox.settleOutbox();
  const queued = await outbox.readOutbox();
  assert.equal(queued.filter(op => op.kind === "mesocycle.upsert").length, 1);
  sent = []; respond = ok;
  await outbox.flushOutbox({ force: true });
  const meso = writesTo("/rest/v1/mesocycles");
  assert.equal(meso.length, 1);
  assert.equal((meso[0].body as { name: string }).name, "Three");
  assert.equal(fixtureMesocycle().id, "meso-a");
});

test("signing out discards that user's queued writes from the device", async () => {
  respond = offline;
  const meso = useAppStore.getState().mesocycles[0];
  useAppStore.getState().updateMesocycle(meso.id, { name: "Queued offline" });
  await outbox.settleOutbox();
  assert.ok((await outbox.readOutbox()).length > 0, "the offline edit is queued");
  await outbox.discardOutbox(OWNER);
  assert.deepEqual(await outbox.readOutbox(), []);
  assert.equal(storage.get("myoquant-outbox"), "[]", "nothing of the signed-out user lingers in IndexedDB");
  assert.equal(status.useSyncStatus.getState().state, "synced");
});

test("replay never substitutes live local state when the device has no known owner", async () => {
  respond = offline;
  const meso = useAppStore.getState().mesocycles[0];
  useAppStore.getState().updateMesocycle(meso.id, { name: "Captured when queued" });
  await outbox.settleOutbox();
  // Another account's data is now on screen and ownership is unknown.
  useAppStore.setState({ ownerId: null, mesocycles: useAppStore.getState().mesocycles.map(m => m.id === meso.id ? { ...m, name: "Someone else's plan" } : m) });
  respond = ok; sent = [];
  await outbox.flushOutbox({ force: true });
  await outbox.settleOutbox();
  const bodies = JSON.stringify(writesTo("/rest/v1/mesocycles").map(s => s.body));
  assert.ok(bodies.includes("Captured when queued"), "the queued payload is sent as captured");
  assert.ok(!bodies.includes("Someone else's plan"), "live state of an unknown owner is never sent");
});

test("pushLocalDataToCloud queues outbox writes and sends nothing directly", async () => {
  respond = offline;
  const { pushLocalDataToCloud } = await import("../src/lib/sync.ts");
  await pushLocalDataToCloud(OWNER);
  await outbox.settleOutbox();
  const kinds = (await outbox.readOutbox()).map(op => op.kind).sort();
  assert.deepEqual(kinds, ["activeWorkout.upsert", "mesocycle.upsert", "preferences.upsert", "profile.upsert"]);
  // The outbox stops at its first failed send. A direct write path would have tried every row.
  assert.equal(sent.length, 1, "only the outbox flush touched the network");
  // Back online, the queued rows land through the outbox and the queue empties.
  sent = []; respond = ok;
  await outbox.flushOutbox({ force: true });
  assert.deepEqual(sent.map(s => s.path).sort(), ["/rest/v1/mesocycles", "/rest/v1/profiles", "/rest/v1/user_preferences", "/rest/v1/user_preferences"]);
  assert.deepEqual(await outbox.readOutbox(), []);
});

test("active workout saves collapse to one queued op carrying the latest workout", async () => {
  respond = offline;
  const store = useAppStore.getState();
  store.updateWorkoutSet(0, 0, { reps: 8 });
  await new Promise(resolve => setTimeout(resolve, 650));
  await outbox.settleOutbox();
  useAppStore.getState().updateWorkoutSet(0, 0, { reps: 9 });
  await new Promise(resolve => setTimeout(resolve, 650));
  useAppStore.getState().updateWorkoutSet(0, 0, { reps: 10 });
  await new Promise(resolve => setTimeout(resolve, 650));
  await outbox.settleOutbox();
  const queued = (await outbox.readOutbox()).filter(op => op.kind === "activeWorkout.upsert");
  assert.equal(queued.length, 1, "later saves fold into the queued one");
  sent = []; respond = ok;
  await outbox.flushOutbox({ force: true });
  const body = writesTo("/rest/v1/user_preferences");
  assert.equal(body.length, 1);
  assert.equal((body[0].body as { active_workout: { exercises: { sets: { reps: number }[] }[] } }).active_workout.exercises[0].sets[0].reps, 10);
});

test("a pending active workout save is queued at once when the page is hidden", async () => {
  respond = offline;
  const { flushPendingWorkoutSync } = await import("../src/lib/store.ts");
  useAppStore.getState().updateWorkoutSets(0, [{ setIdx: 0, patch: { reps: 11 } }, { setIdx: 0, patch: { weight: 70 } }]);
  flushPendingWorkoutSync();
  await outbox.settleOutbox();
  const queued = (await outbox.readOutbox()).filter(op => op.kind === "activeWorkout.upsert");
  assert.equal(queued.length, 1, "queued without waiting out the debounce");
  sent = []; respond = ok;
  await outbox.flushOutbox({ force: true });
  const set = (writesTo("/rest/v1/user_preferences")[0].body as { active_workout: { exercises: { sets: { reps: number; weight: number }[] }[] } }).active_workout.exercises[0].sets[0];
  assert.deepEqual([set.weight, set.reps], [70, 11], "both patches landed in one write");
});

test("weekly review decisions are queued, collapse by review id (latest wins), and replay after offline as an update", async () => {
  const { saveDecisions } = await import("../src/lib/review/client.ts");
  respond = offline;
  await saveDecisions("review-1", { 0: "applied" });
  await outbox.settleOutbox();
  await saveDecisions("review-1", { 0: "applied", 1: "dismissed" });
  await outbox.settleOutbox();
  await saveDecisions("review-2", { 0: "dismissed" });
  await outbox.settleOutbox();
  const queued = (await outbox.readOutbox()).filter(op => op.kind === "weeklyReview.decisions");
  assert.equal(queued.length, 2, "one op per review");
  assert.deepEqual(queued.find(op => op.key === "review-1")!.payload.decisions, { 0: "applied", 1: "dismissed" });
  sent = []; respond = ok;
  await outbox.flushOutbox({ force: true });
  const writes = writesTo("/rest/v1/weekly_reviews");
  assert.equal(writes.length, 2);
  assert.ok(writes.every(w => w.method === "PATCH"), "an update, never an insert");
  const first = writes.find(w => w.search.includes("review-1"))!;
  assert.match(first.search, new RegExp(`user_id=eq.${OWNER}`));
  assert.deepEqual(first.body, { decisions: { 0: "applied", 1: "dismissed" } });
  assert.deepEqual(await outbox.readOutbox(), []);
});

test("saveDecisions resolves once queued, even offline, and the sync chip shows the trouble", async () => {
  const { saveDecisions } = await import("../src/lib/review/client.ts");
  respond = offline;
  await assert.doesNotReject(saveDecisions("review-3", { 0: "applied" }));
  await outbox.settleOutbox();
  assert.equal(status.useSyncStatus.getState().state, "offline");
  assert.equal(status.useSyncStatus.getState().pending, 1);
});

test("a row the server already accepted is not sent again when nothing in it changed", async () => {
  const store = useAppStore.getState();
  store.updateMesocycle("meso-a", { name: "Same" });
  await outbox.settleOutbox();
  assert.equal(writesTo("/rest/v1/mesocycles").length, 1);
  sent = [];
  useAppStore.getState().updateMesocycle("meso-a", { name: "Same" });
  useAppStore.getState().updateWeightUnit(useAppStore.getState().profile!.weightUnit);
  await outbox.settleOutbox();
  assert.equal(sent.length, 1, "only the profile row, never sent before, goes out");
  sent = [];
  useAppStore.getState().updateWeightUnit(useAppStore.getState().profile!.weightUnit);
  await outbox.settleOutbox();
  assert.equal(sent.length, 0, "the unchanged profile field is not re-sent");
  assert.deepEqual(await outbox.readOutbox(), []);
  // A real change still goes out.
  useAppStore.getState().updateMesocycle("meso-a", { name: "Different" });
  await outbox.settleOutbox();
  assert.equal(writesTo("/rest/v1/mesocycles").length, 1);
});

test("after a cloud refresh moves the epoch, an unchanged row is sent again", async () => {
  useAppStore.getState().updateMesocycle("meso-a", { name: "Same" });
  await outbox.settleOutbox();
  sent = [];
  cloud.setCloudEpoch(OWNER, 2);
  useAppStore.getState().updateMesocycle("meso-a", { name: "Same" });
  await outbox.settleOutbox();
  assert.equal(writesTo("/rest/v1/mesocycles").length, 1, "the cloud may hold something else now, so the row is re-sent");
  assert.equal(sent[0].epoch, "2");
});

test("another device's save read back by a refresh (same epoch) does not hide this device's next write of its old value", async () => {
  // Phone saves X; the server accepts it.
  useAppStore.getState().updateMesocycle("meso-a", { name: "X" });
  await outbox.settleOutbox();
  assert.equal(writesTo("/rest/v1/mesocycles").length, 1);
  // Desktop saves Y. An app write never moves the agent epoch, so the phone's refresh reads Y under epoch 1.
  const cloudMeso = { ...structuredClone(useAppStore.getState().mesocycles[0]), name: "Y" };
  const prefs = useAppStore.getState();
  respond = req => req.path === "/rest/v1/rpc/app_read_state"
    ? json({ version: 1, user_id: OWNER, epoch: 1, profile: null, preferences: { user_id: OWNER,
        favorite_exercises: prefs.favoriteExercises, custom_exercises: prefs.customExercises, custom_splits: prefs.customSplits,
        onboarding_complete: prefs.onboardingComplete, active_workout: prefs.activeWorkout },
      mesocycles: [{ id: cloudMeso.id, user_id: OWNER, name: cloudMeso.name, split: cloudMeso.split, active: cloudMeso.active,
        duration_weeks: cloudMeso.durationWeeks, start_week: cloudMeso.startWeek, workouts: cloudMeso.workouts,
        week_workouts: cloudMeso.weekWorkouts ?? {}, volume_progression: cloudMeso.volumeProgression, muscle_priorities: null,
        completed_workouts: cloudMeso.completedWorkouts ?? [], report: null, created_at: new Date(cloudMeso.createdAt).toISOString() }] })
    : ok();
  const { hydrateFromCloud } = await import("../src/lib/sync.ts");
  await hydrateFromCloud(OWNER);
  await outbox.settleOutbox();
  assert.equal(useAppStore.getState().mesocycles[0].name, "Y");
  assert.equal(cloud.getCloudEpoch(), 1);
  // Phone renames it back to X: the server holds Y, so the write must go out.
  sent = []; respond = ok;
  useAppStore.getState().updateMesocycle("meso-a", { name: "X" });
  await outbox.settleOutbox();
  const writes = writesTo("/rest/v1/mesocycles");
  assert.equal(writes.length, 1, "the server no longer holds X, so X is sent again");
  assert.equal((writes[0].body as { name: string }).name, "X");
});

test("writes made together are queued with one save and go out in one flush", async () => {
  const store = useAppStore.getState();
  store.updateMesocycle("meso-a", { name: "Batch" });
  store.updateWeightUnit(store.profile!.weightUnit === "kg" ? "lbs" : "kg");
  store.updateAutoProgression(!store.profile!.autoProgression);
  store.setOnboardingComplete(true);
  await outbox.settleOutbox();
  assert.equal(queueSaves.filter(n => n === 0).length, 1, "the burst is written to IndexedDB once before anything is sent");
  assert.deepEqual(sent.map(s => s.path).sort(), ["/rest/v1/mesocycles", "/rest/v1/profiles", "/rest/v1/user_preferences"],
    "the two profile fields fold into one row");
  assert.deepEqual(await outbox.readOutbox(), []);
});

test("a rest day check-in is saved offline, edits collapse into one op per day, and the replay upserts on (user_id, day)", async () => {
  useAppStore.setState({ restCheckins: [] });
  respond = offline;
  useAppStore.getState().saveRestCheckin({ day: "2027-01-12", soreness: { Chest: 2 }, sleep: "poor" });
  await outbox.settleOutbox();
  useAppStore.getState().saveRestCheckin({ day: "2027-01-12", soreness: { Chest: 1 }, sleep: "poor", energy: "okay" });
  await outbox.settleOutbox();
  const queued = (await outbox.readOutbox()).filter(op => op.kind === "restCheckin.upsert");
  assert.equal(queued.length, 1, "one op for the day");
  assert.deepEqual(useAppStore.getState().restCheckins.map(c => [c.day, c.soreness, c.energy]), [["2027-01-12", { Chest: 1 }, "okay"]]);
  sent = []; respond = ok;
  await outbox.flushOutbox({ force: true });
  const writes = writesTo("/rest/v1/rest_checkins");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].method, "POST");
  assert.match(decodeURIComponent(writes[0].search), /on_conflict=user_id,day/);
  const { updated_at, ...row } = writes[0].body as Record<string, unknown>;
  assert.equal(typeof updated_at, "number");
  assert.deepEqual(row, { user_id: OWNER, day: "2027-01-12", soreness: { Chest: 1 }, sleep: "poor", energy: "okay" });
  assert.deepEqual(await outbox.readOutbox(), []);
  // Saving the same answers again changes nothing and sends nothing.
  sent = [];
  useAppStore.getState().saveRestCheckin({ day: "2027-01-12", soreness: { Chest: 1 }, sleep: "poor", energy: "okay" });
  await outbox.settleOutbox();
  assert.equal(sent.length, 0);
});
