import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import { fixtureMesocycle, fixtureWorkout } from "./fixtures.ts";

const ORIGIN = "https://noteflags.example.invalid";
const FN = `${ORIGIN}/functions/v1/myoquant-note-check`;
const storage = new Map<string, string>();
const previousEnv = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
let useAppStore: typeof import("../src/lib/store.ts").useAppStore;
let supabase: typeof import("../src/lib/supabase.ts").supabase;
let fnCalls: Array<{ headers: Headers; body: { note: string; muscles: string[] } }>;
let fnResponse: () => Response | Promise<Response>;
let hasSession: boolean;
let mesocycleWrites: unknown[];

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const settle = () => new Promise(r => setTimeout(r, 30));
const startAndComplete = (notes: string | undefined, exerciseId = "bb-flat-bench") => {
  const s = useAppStore.getState();
  s.startWorkout(fixtureWorkout("workout-a", exerciseId));
  s.updateWorkoutFeedback({ jointIssues: "none", notes });
  s.completeWorkout(1);
};
const records = () => useAppStore.getState().mesocycles[0].completedWorkouts ?? [];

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
    if (request.url === FN) { fnCalls.push({ headers: request.headers, body: JSON.parse(await request.text()) }); return fnResponse(); }
    if (url.pathname === "/rest/v1/mesocycles" && request.method === "POST") { mesocycleWrites.push(JSON.parse(await request.text())); }
    return json([]);
  });
  ({ supabase } = await import("../src/lib/supabase.ts"));
  mock.method(supabase.auth, "getSession", async () => ({ data: { session: hasSession ? { access_token: "tok", user: { id: "user-1" } } : null }, error: null }));
  mock.method(supabase.auth, "getUser", async () => ({ data: { user: { id: "user-1" } }, error: null }));
  ({ useAppStore } = await import("../src/lib/store.ts"));
  await useAppStore.persist.rehydrate();
});
beforeEach(() => {
  fnCalls = []; mesocycleWrites = []; hasSession = true;
  fnResponse = () => json({ flags: [{ muscle: "Chest", kind: "pain", probability: 0.9 }] });
  useAppStore.setState({ mesocycles: [fixtureMesocycle()], activeWorkout: null, ownerId: "user-1", cloudEpoch: 1, hydrated: true });
});
after(async () => {
  // Let queued cloud writes finish against the mocks before they are restored.
  await (await import("../src/lib/outbox.ts")).settleOutbox();
  await supabase?.auth.stopAutoRefresh(); mock.restoreAll();
  if (previousEnv.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previousEnv.url;
  if (previousEnv.key === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousEnv.key;
});

test("a pain note is checked after the workout is saved and the flag lands on that exact record", async () => {
  startAndComplete("left shoulder pinched on bench");
  assert.equal(records().length, 1, "the record is saved synchronously, before any check returns");
  assert.equal(records()[0].noteFlags, undefined);
  await settle();
  assert.equal(fnCalls.length, 1);
  assert.deepEqual(fnCalls[0].body, { note: "left shoulder pinched on bench", muscles: ["Chest"] });
  assert.equal(fnCalls[0].headers.get("authorization"), "Bearer tok");
  assert.equal(fnCalls[0].headers.get("apikey"), "synthetic-anon-key");
  assert.deepEqual(records()[0].noteFlags, [{ muscle: "Chest", kind: "pain", probability: 0.9 }]);
  assert.ok(mesocycleWrites.some(w => JSON.stringify(w).includes("noteFlags")), "flags are persisted through the mesocycle sync");
});

test("the note is trimmed and capped before sending", async () => {
  startAndComplete(`  ${"a".repeat(2500)}  `);
  await settle();
  assert.equal(fnCalls[0].body.note, "a".repeat(2000));
});

test("short or missing notes make no call", async () => {
  startAndComplete(undefined);
  useAppStore.setState({ activeWorkout: null });
  startAndComplete("  ok ");
  await settle();
  assert.equal(fnCalls.length, 0);
});

test("errors, empty results and signed-out users add no flags and never throw", async () => {
  for (const respond of [() => json({ error: "x" }, 500), () => json({ flags: [] }), () => json("garbage"), () => { throw new Error("offline"); }]) {
    fnResponse = respond;
    useAppStore.setState({ mesocycles: [fixtureMesocycle()], activeWorkout: null });
    startAndComplete("knee pain on squats");
    await settle();
    assert.equal(records()[0].noteFlags, undefined);
  }
  hasSession = false; fnCalls = [];
  useAppStore.setState({ mesocycles: [fixtureMesocycle()], activeWorkout: null });
  startAndComplete("knee pain on squats");
  await settle();
  assert.equal(fnCalls.length, 0);
  assert.equal(records()[0].noteFlags, undefined);
});

test("the noteFlags cloud write waits for the completion write of that record", async () => {
  // Writes go through the outbox one at a time and a mesocycle row is read at
  // send time, so the flags can never be overwritten by the completion write:
  // no plan write starts while another is in flight, and the last one carries the flags.
  const order: string[] = [];
  const bodies: string[] = [];
  let releaseFirst!: () => void;
  const gate = new Promise<void>(r => { releaseFirst = r; });
  const real = globalThis.fetch;
  (globalThis as { fetch: typeof fetch }).fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init), url = new URL(request.url);
    if (url.pathname === "/rest/v1/mesocycles" && request.method === "POST") {
      const n = bodies.push(await request.text());
      order.push(`start:${n}`);
      if (n === 1) await gate;
      order.push(`end:${n}`);
      return json([]);
    }
    return real(input, init);
  };
  try {
    startAndComplete("left shoulder pinched on bench");
    await settle();
    assert.deepEqual(order, ["start:1"], "no other plan write starts while the first is in flight");
    releaseFirst();
    await settle();
    for (let i = 0; i < order.length; i += 2) assert.deepEqual(order.slice(i, i + 2), [`start:${i / 2 + 1}`, `end:${i / 2 + 1}`]);
    assert.ok(bodies.at(-1)!.includes("noteFlags"), "the last plan write carries the flags");
  } finally { (globalThis as { fetch: typeof fetch }).fetch = real; }
});

test("setRecordNoteFlags only touches the matching record", () => {
  startAndComplete("elbow tweak");
  const [r] = records();
  const flags = [{ muscle: "Triceps" as const, kind: "pain" as const, probability: 0.8 }];
  useAppStore.getState().setRecordNoteFlags(r.workoutId, r.week, r.completedAt + 1, flags);
  assert.equal(records()[0].noteFlags, undefined);
  useAppStore.getState().setRecordNoteFlags(r.workoutId, r.week, r.completedAt, flags);
  assert.deepEqual(records()[0].noteFlags, flags);
});
