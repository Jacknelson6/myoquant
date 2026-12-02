import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { getCloudEpoch, getCloudOwner, setCloudEpoch, setCloudOwner, versionedCloudFetch } from "../src/lib/cloud-version.ts";
import { hasUnsyncedHistory } from "../src/lib/training/sync-history.ts";
import type { CompletedWorkoutRecord } from "../src/lib/training/types.ts";
import { completeSlot, fixtureSnapshot } from "./fixtures.ts";

beforeEach(() => { setCloudOwner(null); });

test("cloud epoch belongs to the current owner and late reads from an old account cannot replace it", () => {
  setCloudOwner("owner-a", 3);
  assert.equal(getCloudOwner(), "owner-a"); assert.equal(getCloudEpoch(), 3);
  setCloudEpoch("owner-a", 4);
  assert.equal(getCloudEpoch(), 4);
  setCloudOwner("owner-b", 1);
  setCloudEpoch("owner-a", 9);
  assert.equal(getCloudOwner(), "owner-b"); assert.equal(getCloudEpoch(), 1);
  setCloudOwner(null);
  assert.equal(getCloudOwner(), null); assert.equal(getCloudEpoch(), 0);
  setCloudEpoch("owner-b", 8);
  assert.equal(getCloudEpoch(), 0);
});

test("invalid persisted epochs reset safely when an account is loaded", () => {
  for (const value of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    setCloudOwner("owner-a", value);
    assert.equal(getCloudEpoch(), 0);
  }
  setCloudOwner("owner-a", 123);
  assert.equal(getCloudEpoch(), 123);
});

test("requests without a captured epoch receive the current epoch and retain existing headers", async t => {
  setCloudOwner("owner-a", 7);
  const requests: Headers[] = [];
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Headers(init?.headers));
    return new Response(null, { status: 204 });
  });
  await versionedCloudFetch("https://supabase.test/rest/v1/profiles", { method: "POST", headers: { authorization: "Bearer test-only", "content-type": "application/json" }, body: "{}" });
  assert.equal(requests[0].get("x-myoquant-epoch"), "7");
  assert.equal(requests[0].get("authorization"), "Bearer test-only");
  assert.equal(requests[0].get("content-type"), "application/json");
});

test("an explicit captured epoch is preserved after hydration advances the global epoch", async t => {
  setCloudOwner("owner-a", 3);
  const captured = new Headers({ "X-Myoquant-Epoch": String(getCloudEpoch()) });
  setCloudEpoch("owner-a", 4);
  let sent = "";
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    sent = new Headers(init?.headers).get("x-myoquant-epoch")!;
    return new Response(null, { status: 204 });
  });
  await versionedCloudFetch("https://supabase.test/rest/v1/user_preferences", { method: "POST", headers: captured, body: "{}" });
  assert.equal(sent, "3"); assert.equal(getCloudEpoch(), 4);
  assert.equal(captured.get("x-myoquant-epoch"), "3", "the caller's header object must not be mutated");
});

test("automatic epoch headers apply only to database writes, leaving Auth, Storage, and reads compatible", async t => {
  setCloudOwner("owner-a", 7);
  const requests: Headers[] = [];
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Headers(init?.headers));
    return new Response(null, { status: 204 });
  });
  for (const [path, method] of [
    ["/auth/v1/token", "POST"],
    ["/storage/v1/object/backups/workout.json", "POST"],
    ["/rest/v1/profiles", "GET"],
    ["/rest/v1/profiles", "HEAD"],
  ]) {
    await versionedCloudFetch(`https://supabase.test${path}`, { method });
    assert.equal(requests.at(-1)!.has("x-myoquant-epoch"), false, `${method} ${path}`);
  }
  await versionedCloudFetch(new Request("https://supabase.test/rest/v1/profiles", { method: "PATCH" }));
  assert.equal(requests.at(-1)!.get("x-myoquant-epoch"), "7");
  await versionedCloudFetch("https://supabase.test/rest/v1/rpc/agent_epoch", { method: "POST" });
  assert.equal(requests.at(-1)!.get("x-myoquant-epoch"), "7");
});

test("Request headers retain their captured epoch, while explicit init headers have fetch precedence", async t => {
  setCloudOwner("owner-a", 9);
  const request = new Request("https://supabase.test/rest/v1/profiles", { headers: { "x-myoquant-epoch": "2", authorization: "Bearer request-token" } });
  const requests: Headers[] = [];
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Headers(init?.headers)); return new Response(null, { status: 204 });
  });
  await versionedCloudFetch(request);
  await versionedCloudFetch(request, { headers: { "x-myoquant-epoch": "5", authorization: "Bearer init-token" } });
  assert.equal(requests[0].get("x-myoquant-epoch"), "2");
  assert.equal(requests[0].get("authorization"), "Bearer request-token");
  assert.equal(requests[1].get("x-myoquant-epoch"), "5");
  assert.equal(requests[1].get("authorization"), "Bearer init-token");
});

test("a deferred stale write keeps its original epoch and exposes the backend conflict after refresh", async t => {
  setCloudOwner("owner-a", 3);
  const capturedHeaders = { "x-myoquant-epoch": String(getCloudEpoch()) };
  const stalePayload = JSON.stringify({ active_workout: { name: "Old local session" } });
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  const requests: Array<{ epoch: string | null; body: BodyInit | null | undefined }> = [];
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const epoch = new Headers(init?.headers).get("x-myoquant-epoch");
    requests.push({ epoch, body: init?.body });
    return new Response(JSON.stringify({ message: epoch === "4" ? "unexpected_acceptance" : "agent_sync_conflict" }), { status: epoch === "4" ? 200 : 409, headers: { "content-type": "application/json" } });
  });
  const pendingWrite = (async () => {
    await delayed;
    return versionedCloudFetch("https://supabase.test/rest/v1/user_preferences", { method: "POST", headers: capturedHeaders, body: stalePayload });
  })();
  setCloudEpoch("owner-a", 4);
  release();
  const response = await pendingWrite;
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { message: "agent_sync_conflict" });
  assert.deepEqual(requests, [{ epoch: "3", body: stalePayload }]);
});

test("backend epoch conflicts dispatch one browser event without consuming the response body", async t => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const events = new EventTarget();
  Object.defineProperty(globalThis, "window", { value: events, configurable: true });
  t.after(() => {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
  });
  let count = 0; events.addEventListener("myoquant:sync-conflict", () => { count++; });
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ message: "agent_sync_conflict" }), { status: 409, headers: { "content-type": "application/json" } }));
  const response = await versionedCloudFetch("https://supabase.test/rest/v1/profiles");
  assert.equal(count, 1);
  assert.deepEqual(await response.json(), { message: "agent_sync_conflict" });
});

test("unrelated HTTP failures remain readable and do not become epoch conflicts", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response("Temporary service failure", { status: 503, headers: { "content-type": "text/plain" } }));
  const response = await versionedCloudFetch("https://supabase.test/rest/v1/profiles");
  assert.equal(response.status, 503); assert.equal(await response.text(), "Temporary service failure");
});

test("equal completion counts with different workout slots require reconciliation", () => {
  const local = fixtureSnapshot(), cloud = fixtureSnapshot();
  completeSlot(local, 1, 0); completeSlot(cloud, 1, 1);
  assert.equal(local.mesocycles[0].completedWorkouts!.length, cloud.mesocycles[0].completedWorkouts!.length);
  assert.equal(hasUnsyncedHistory(local.mesocycles, cloud.mesocycles), true);
});

test("a completion in another week or with changed logged content is unsynced", () => {
  const local = fixtureSnapshot(); completeSlot(local, 1);
  const mutations: Array<(record: CompletedWorkoutRecord) => void> = [
    record => { record.week = 2; },
    record => { record.completedAt++; },
    record => { record.exercises[0].sets[0].weight = 70; },
    record => { record.exercises[0].sets[0].reps = 8; },
    record => { record.exercises[0].sets[0].completed = false; },
    record => { record.exercises[0].sets[0].feedback = { performance: "hard", estimatedRIR: 0 }; },
    // Old saved data still carries fatigue.
    record => { record.feedback = { fatigue: "high", jointIssues: "mild" } as CompletedWorkoutRecord["feedback"]; },
  ];
  for (const mutate of mutations) {
    const cloud = structuredClone(local); mutate(cloud.mesocycles[0].completedWorkouts![0]);
    assert.equal(hasUnsyncedHistory(local.mesocycles, cloud.mesocycles), true);
  }
});

test("JSON object key order and omitted undefined properties do not create false history conflicts", () => {
  const local = fixtureSnapshot(); completeSlot(local, 1);
  const record = local.mesocycles[0].completedWorkouts![0];
  record.exercises[0].sets[0].feedback = { performance: "right", estimatedRIR: 2 };
  record.feedback = { fatigue: "moderate", jointIssues: "none", notes: undefined } as CompletedWorkoutRecord["feedback"];
  const cloud = structuredClone(local), remote = cloud.mesocycles[0].completedWorkouts![0];
  remote.exercises = [{ sets: [{ feedback: { estimatedRIR: 2, performance: "right" }, completed: true, reps: 10, weight: 60 }], targetReps: 10, targetSets: 4, exerciseId: "bb-flat-bench" }];
  remote.feedback = { jointIssues: "none", fatigue: "moderate" } as CompletedWorkoutRecord["feedback"];
  assert.equal(hasUnsyncedHistory(local.mesocycles, cloud.mesocycles), false);
});

test("cloud completion order and additional synced sessions do not imply local data loss", () => {
  const local = fixtureSnapshot(); completeSlot(local, 1, 0); completeSlot(local, 1, 1);
  const cloud = structuredClone(local); completeSlot(cloud, 2, 0);
  cloud.mesocycles[0].completedWorkouts!.reverse();
  assert.equal(hasUnsyncedHistory(local.mesocycles, cloud.mesocycles), false);
});

test("a missing cloud routine protects completed local history without treating an unused routine as history", () => {
  const local = fixtureSnapshot();
  assert.equal(hasUnsyncedHistory(local.mesocycles, []), false);
  completeSlot(local, 1);
  assert.equal(hasUnsyncedHistory(local.mesocycles, []), true);
  assert.equal(hasUnsyncedHistory([], local.mesocycles), false);
});

test("history comparison preserves both snapshots and ignores unrelated plan metadata", () => {
  const local = fixtureSnapshot(); completeSlot(local, 1);
  const cloud = structuredClone(local);
  cloud.mesocycles[0].name = "Agent renamed this routine";
  cloud.mesocycles[0].workouts[0].name = "Updated future target";
  const beforeLocal = structuredClone(local), beforeCloud = structuredClone(cloud);
  assert.equal(hasUnsyncedHistory(local.mesocycles, cloud.mesocycles), false);
  assert.deepEqual(local, beforeLocal); assert.deepEqual(cloud, beforeCloud);
});
