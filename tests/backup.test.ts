import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import { fixtureMesocycle, fixtureSnapshot } from "./fixtures.ts";

const OWNER = "00000000-0000-4000-8000-000000000001";
const ORIGIN = "https://backup.example.invalid";
const storage = new Map<string, string>();
const previousEnv = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
let useAppStore: typeof import("../src/lib/store.ts").useAppStore;
let outbox: typeof import("../src/lib/outbox.ts");
let cloud: typeof import("../src/lib/cloud-version.ts");
let backup: typeof import("../src/lib/backup.ts");
let supabase: typeof import("../src/lib/supabase.ts").supabase;
let sent: { method: string; path: string; body: unknown }[];
let online: boolean;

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
    const text = await request.text();
    if (!online) throw new TypeError("fetch failed");
    sent.push({ method: request.method, path: url.pathname, body: text ? JSON.parse(text) : null });
    return new Response(null, { status: 204 });
  });
  ({ supabase } = await import("../src/lib/supabase.ts"));
  mock.method(supabase.auth, "getSession", async () => ({ data: { session: { user: { id: OWNER } } }, error: null }));
  ({ useAppStore } = await import("../src/lib/store.ts"));
  await useAppStore.persist.rehydrate();
  outbox = await import("../src/lib/outbox.ts");
  cloud = await import("../src/lib/cloud-version.ts");
  backup = await import("../src/lib/backup.ts");
});

beforeEach(async () => {
  sent = []; online = false;
  await outbox.resetOutboxForTests();
  const local = fixtureSnapshot();
  useAppStore.setState({ ...local.preferences, profile: local.profile, mesocycles: local.mesocycles, activeWorkout: null,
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

const goodBackup = () => {
  const snap = fixtureSnapshot();
  return { ...snap.preferences, profile: { ...snap.profile!, name: "Restored", bodyweight: 80, sex: "male", birthYear: 1990 },
    mesocycles: [{ ...fixtureMesocycle(), id: "meso-restored", name: "Restored block" }],
    favoriteExercises: ["bb-flat-bench"], exportedAt: "2026-11-01T00:00:00.000Z", version: "0.2.0" };
};

test("bad backups are refused with a plain message and change nothing", async () => {
  const before = JSON.stringify(useAppStore.getState().mesocycles);
  const cases: [string, string, RegExp][] = [
    ["not json", "this is not json", /isn't a Myoquant backup/],
    ["an array", "[]", /isn't a Myoquant backup/],
    ["no version", JSON.stringify({ mesocycles: [] }), /isn't a Myoquant backup/],
    ["mesocycles not a list", JSON.stringify({ ...goodBackup(), mesocycles: "nope" }), /your plans/i],
    ["plan missing its id", JSON.stringify({ ...goodBackup(), mesocycles: [{ ...fixtureMesocycle(), id: undefined }] }), /plan 1/i],
    ["a bad weight unit", JSON.stringify({ ...goodBackup(), profile: { ...goodBackup().profile, weightUnit: "stone" } }), /profile/i],
    ["a bad sex value", JSON.stringify({ ...goodBackup(), profile: { ...goodBackup().profile, sex: "other" } }), /profile/i],
    ["a negative bodyweight", JSON.stringify({ ...goodBackup(), profile: { ...goodBackup().profile, bodyweight: -80 } }), /profile/i],
  ];
  for (const [label, json, expected] of cases) {
    const result = backup.importBackup(json);
    assert.equal(result.ok, false, label);
    if (!result.ok) {
      assert.match(result.error, expected, label);
      assert.ok(!/ZodError|invalid_type|\[object|undefined/.test(result.error), `${label}: readable error, got "${result.error}"`);
    }
  }
  await outbox.settleOutbox();
  assert.equal(JSON.stringify(useAppStore.getState().mesocycles), before, "state untouched");
  assert.deepEqual(await outbox.readOutbox(), [], "nothing queued");
});

test("a dry run validates without applying", async () => {
  const result = backup.importBackup(JSON.stringify(goodBackup()), { dryRun: true });
  assert.equal(result.ok, true);
  await outbox.settleOutbox();
  assert.equal(useAppStore.getState().mesocycles[0].id, "meso-a");
  assert.deepEqual(await outbox.readOutbox(), []);
});

test("a good backup is applied through queued writes, deletes before upserts", async () => {
  const result = backup.importBackup(JSON.stringify({ ...goodBackup(), someFutureField: { ok: true } }));
  assert.equal(result.ok, true);
  await outbox.settleOutbox();
  const state = useAppStore.getState();
  assert.deepEqual(state.mesocycles.map(m => m.id), ["meso-restored"]);
  assert.equal(state.profile?.name, "Restored");
  assert.deepEqual([state.profile?.bodyweight, state.profile?.sex, state.profile?.birthYear], [80, "male", 1990]);
  assert.deepEqual(state.favoriteExercises, ["bb-flat-bench"]);
  const queued = await outbox.readOutbox();
  assert.deepEqual(queued.map(op => `${op.kind}:${op.key}`),
    ["mesocycle.delete:meso-a", "mesocycle.upsert:meso-restored", `profile.upsert:${OWNER}`, `preferences.upsert:${OWNER}`]);
  assert.equal(sent.length, 0, "offline: the first try failed, nothing else sneaked out");
  online = true;
  await outbox.flushOutbox({ force: true });
  assert.deepEqual(sent.map(s => `${s.method} ${s.path}`),
    ["DELETE /rest/v1/mesocycles", "POST /rest/v1/mesocycles", "POST /rest/v1/profiles", "POST /rest/v1/user_preferences"]);
  assert.deepEqual(await outbox.readOutbox(), []);
});

test("backups round trip ranked goals; an older backup without them restores goals = [goal]", async () => {
  const ranked = goodBackup();
  const withGoals = { ...ranked, profile: { ...ranked.profile, goal: "strength", goals: ["fat-loss", "strength"] } };
  assert.equal(backup.importBackup(JSON.stringify(withGoals)).ok, true);
  assert.deepEqual(useAppStore.getState().profile?.goals, ["fat-loss", "strength"]);
  const exported = JSON.parse(JSON.stringify(backup.backupData(useAppStore.getState())));
  assert.deepEqual(exported.profile.goals, ["fat-loss", "strength"]);
  const legacy = { ...ranked, profile: { ...ranked.profile, goal: "maintenance" } };
  assert.equal(backup.importBackup(JSON.stringify(legacy)).ok, true);
  assert.deepEqual(useAppStore.getState().profile?.goals, ["maintenance"]);
  const bad = { ...ranked, profile: { ...ranked.profile, goals: ["cardio"] } };
  assert.equal(backup.importBackup(JSON.stringify(bad)).ok, false);
  await outbox.settleOutbox();
});

test("the export holds rest day check-ins; a restore merges them by day and queues only what the device lacked", async () => {
  useAppStore.setState({ restCheckins: [{ day: "2027-01-11", soreness: {}, sleep: "good", updatedAt: 50 }] });
  const exported = backup.backupData(useAppStore.getState());
  assert.deepEqual(exported.restCheckins, [{ day: "2027-01-11", soreness: {}, sleep: "good", updatedAt: 50 }]);
  const file = { ...goodBackup(), restCheckins: [
    { day: "2027-01-11", soreness: {}, sleep: "poor", updatedAt: 40 },
    { day: "2027-01-12", soreness: { Quads: 2, Nope: 1 }, energy: "run_down", updatedAt: 60 },
  ] };
  assert.equal(backup.importBackup(JSON.stringify(file)).ok, true);
  await outbox.settleOutbox();
  assert.deepEqual(useAppStore.getState().restCheckins, [
    { day: "2027-01-11", soreness: {}, sleep: "good", updatedAt: 50 },
    { day: "2027-01-12", soreness: { Quads: 2 }, energy: "run_down", updatedAt: 60 },
  ]);
  assert.deepEqual((await outbox.readOutbox()).filter(op => op.kind === "restCheckin.upsert").map(op => op.key), ["2027-01-12"]);
  assert.equal(backup.importBackup(JSON.stringify({ ...goodBackup(), restCheckins: [{ day: "Monday" }] })).ok, false);
});
