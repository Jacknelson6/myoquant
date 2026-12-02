import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import { fixtureSnapshot } from "./fixtures.ts";

const OWNER = "00000000-0000-4000-8000-000000000001";
const ORIGIN = "https://delete-data.example.invalid";
const storage = new Map<string, string>();
const previousEnv = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
let useAppStore: typeof import("../src/lib/store.ts").useAppStore;
let outbox: typeof import("../src/lib/outbox.ts");
let supabase: typeof import("../src/lib/supabase.ts").supabase;
let deleteMyData: typeof import("../src/lib/delete-data.ts").deleteMyData;
let rpcCalls: string[];
let rpcError: { message: string } | null;
let online = true;

before(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = ORIGIN;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "synthetic-anon-key";
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { get onLine() { return online; } } });
  const { idbStorage } = await import("../src/lib/idb-storage.ts");
  mock.method(idbStorage, "getItem", async (name: string) => storage.get(name) ?? null);
  mock.method(idbStorage, "setItem", async (name: string, value: string) => { storage.set(name, value); });
  mock.method(idbStorage, "removeItem", async (name: string) => { storage.delete(name); });
  // The refresh after a delete reads the (empty) cloud; no other network is allowed.
  mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  ({ supabase } = await import("../src/lib/supabase.ts"));
  mock.method(supabase.auth, "getSession", async () => ({ data: { session: { user: { id: OWNER } } }, error: null }));
  mock.method(supabase, "rpc", async (name: string) => {
    rpcCalls.push(name);
    if (name === "delete_my_data") return { data: rpcError ? null : { mesocycles: 1 }, error: rpcError, status: rpcError ? 500 : 200 };
    return { data: null, error: { message: "offline" }, status: 0 };
  });
  ({ useAppStore } = await import("../src/lib/store.ts"));
  await useAppStore.persist.rehydrate();
  outbox = await import("../src/lib/outbox.ts");
  ({ deleteMyData } = await import("../src/lib/delete-data.ts"));
});

beforeEach(async () => {
  rpcCalls = []; rpcError = null; online = true;
  await outbox.resetOutboxForTests();
  const local = fixtureSnapshot();
  useAppStore.setState({ ...local.preferences, profile: local.profile, mesocycles: local.mesocycles, ownerId: OWNER, cloudEpoch: 1, hydrated: true });
  await outbox.queueWrites(userId => [{ kind: "profile.upsert", key: "profile", payload: { id: userId } } as never]);
});

after(async () => {
  await outbox?.resetOutboxForTests();
  await supabase?.auth.stopAutoRefresh(); mock.restoreAll();
  if (previousEnv.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previousEnv.url;
  if (previousEnv.key === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousEnv.key;
});

test("deleteMyData refuses while offline and changes nothing", async () => {
  online = false;
  assert.deepEqual(await deleteMyData(), { error: "You're offline. Connect to delete your data." });
  assert.deepEqual(rpcCalls, []);
  assert.ok(useAppStore.getState().mesocycles.length > 0);
});

test("a failed delete keeps local data and the queued saves", async () => {
  rpcError = { message: "boom" };
  const before = (await outbox.readOutbox()).length;
  const result = await deleteMyData();
  assert.ok("error" in result && /Nothing was changed/.test(result.error));
  assert.ok(useAppStore.getState().mesocycles.length > 0);
  assert.equal((await outbox.readOutbox()).length, before);
});

test("on success it calls the RPC, discards queued writes, and clears the store", async () => {
  assert.ok((await outbox.readOutbox()).length > 0, "a write is queued first");
  assert.deepEqual(await deleteMyData(), { ok: true });
  assert.equal(rpcCalls[0], "delete_my_data");
  assert.deepEqual(await outbox.readOutbox(), []);
  const state = useAppStore.getState();
  assert.equal(state.profile, null); assert.deepEqual(state.mesocycles, []); assert.equal(state.activeWorkout, null);
  assert.equal(state.onboardingComplete, false); assert.equal(state.ownerId, OWNER);
  const persisted = JSON.parse(storage.get("myoquant-store") ?? "{}") as { state?: { mesocycles?: unknown[]; profile?: unknown } };
  assert.deepEqual(persisted.state?.mesocycles, []); assert.equal(persisted.state?.profile, null);
});
