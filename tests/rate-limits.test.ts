// Per-grant rate limits (#74): a burst allowance plus a sustained rate, refused with a stable code and a retry hint
// that the connector turns into HTTP 429 with Retry-After.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { refusalFrom, RATE_BURST, RATE_PER_SECOND } from "../src/lib/agents/errors.ts";
import { AgentError } from "../src/lib/agents/types.ts";
import { asActor, createKey, openDatabase, resetDatabase, rpc, service, USER_A } from "./db-helper.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

const authorize = () => rpc(db, service, "agent_authorize", [USER_A, "client-1"]);
/** The refusal the connector sees for a database error, or undefined when the call went through. */
const refusalOf = async (call: Promise<unknown>) => { try { await call; return undefined; } catch (e) { return refusalFrom(e as { message: string }); } };
/** RATE_BURST calls in one transaction, so no time passes between them (now() is the transaction's start). */
const burst = () => asActor(db, service, async tx => {
  for (let i = 0; i < RATE_BURST; i++) await tx.query("select public.agent_authorize($1, 'client-1')", [USER_A]);
});
/** An empty allowance last refilled `seconds` ago. */
const idleFor = (seconds: number, id: string) =>
  db.query("update public.agent_credentials set rate_tokens = 0, rate_window = now() - make_interval(secs => $2) where id = $1", [id, seconds]);

test("a grant gets a burst of calls at once, then a refusal with a retry hint", async () => {
  await createKey(db, USER_A, "client-1");
  await burst();
  const refused = await refusalOf(authorize());
  assert.ok(refused instanceof AgentError);
  assert.equal(refused.code, "rate_limit_exceeded");
  assert.equal(refused.retryAfter, 1, "one call frees up within a second at the sustained rate");
  assert.match(refused.message, /^[^.!?]+[.!?]$/, "one plain sentence");
});

test("the sustained rate refills the allowance over time, up to the burst and no further", async () => {
  const key = await createKey(db, USER_A, "client-1");
  await burst();
  await idleFor(10, key.id);
  for (let i = 0; i < 10 * RATE_PER_SECOND; i++) assert.equal(await refusalOf(authorize()), undefined, "ten seconds of sustained rate");
  assert.equal((await refusalOf(authorize()))?.code, "rate_limit_exceeded");
  await idleFor(3600, key.id);
  await burst();
  assert.equal((await refusalOf(authorize()))?.code, "rate_limit_exceeded", "an idle hour still allows only one burst");
});

test("reads inside a call (uncounted authentication) never spend the allowance", async () => {
  const key = await createKey(db, USER_A, "client-1");
  for (let i = 0; i < RATE_BURST * 2; i++) await rpc(db, service, "agent_read_state", [key.hash]);
  assert.equal(await refusalOf(authorize()), undefined);
});
