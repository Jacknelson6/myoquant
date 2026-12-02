import assert from "node:assert/strict";
import test, { before, mock } from "node:test";

let supabase: typeof import("../src/lib/supabase.ts").supabase;
let client: typeof import("../src/lib/review/client.ts");

before(async () => {
  ({ supabase } = await import("../src/lib/supabase.ts"));
  client = await import("../src/lib/review/client.ts");
  mock.method(supabase.auth, "getSession", async () => ({ data: { session: { access_token: "tok" } }, error: null }));
});

test("requestReview resolves a typed timeout error when fetch never resolves", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = ((_: unknown, init?: RequestInit) => new Promise((_res, rej) => {
    init?.signal?.addEventListener("abort", () => rej(init.signal!.reason));
  })) as typeof fetch;
  try {
    const result = await client.requestReview({} as never, 20);
    assert.deepEqual(result, { error: client.REVIEW_TIMEOUT_COPY, code: "timeout" });
  } finally { globalThis.fetch = real; }
});

test("review timeout is 45s", () => assert.equal(client.REVIEW_TIMEOUT_MS, 45_000));
