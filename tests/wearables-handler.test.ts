// The wearables edge function handler (spec #52) against an in-memory store and a fake Oura sandbox.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { handleRequest, SYNC_THROTTLE_MS, type Connection, type HandlerDeps, type OAuthState, type SealedTokens, type WearableStore } from "../supabase/functions/myoquant-wearables/handler.ts";
import { decryptToken, encryptToken, importTokenKey } from "../src/lib/wearables/crypto.ts";
import { OURA_SANDBOX_API, pkceChallenge } from "../src/lib/wearables/oura.ts";
import type { RecoveryDay } from "../src/lib/training/recovery.ts";

const USER = "user-1";
const T0 = Date.parse("2026-12-06T12:00:00Z");
const KEY = Buffer.alloc(32, 7).toString("base64");

class MemoryStore implements WearableStore {
  states = new Map<string, OAuthState>();
  conns = new Map<string, Connection>();
  tokens = new Map<string, SealedTokens>();
  days = new Map<string, RecoveryDay>();
  lease = new Map<string, number>();
  async createState(s: OAuthState) { this.states.set(s.state, s); }
  async takeState(state: string) { const s = this.states.get(state) ?? null; this.states.delete(state); return s; }
  async getConnection(userId: string) { const c = [...this.conns.values()].find(c => c.userId === userId); return c ? { ...c } : null; }
  async connect(userId: string, scopes: string[], now: number) {
    const id = (await this.getConnection(userId))?.id ?? "conn-1";
    const c: Connection = { id, userId, provider: "oura", status: "connected", scopes, connectedAt: now, lastSyncedAt: null, lastError: null };
    this.conns.set(id, c); return { ...c };
  }
  async updateConnection(id: string, patch: Partial<Connection>) { this.conns.set(id, { ...this.conns.get(id)!, ...patch }); }
  async getTokens(id: string) { return this.tokens.get(id) ?? null; }
  async saveTokens(id: string, _u: string, t: SealedTokens) { this.tokens.set(id, t); }
  async claimRefreshLease(id: string, now: number, until: number) { if ((this.lease.get(id) ?? 0) > now) return false; this.lease.set(id, until); return true; }
  async releaseRefreshLease(id: string) { this.lease.delete(id); }
  async upsertDays(_u: string, days: RecoveryDay[]) { for (const d of days) this.days.set(d.day, d); }
  async lastDay() { return [...this.days.keys()].sort().at(-1) ?? null; }
  async listDays(_u: string, since: string) { return [...this.days.values()].filter(d => d.day >= since).sort((a, b) => a.day.localeCompare(b.day)); }
  async pruneDays(_u: string, before: string) { for (const k of this.days.keys()) if (k < before) this.days.delete(k); }
  async deleteAll() {
    const counts = { connections: this.conns.size, recoveryDays: this.days.size };
    this.states.clear(); this.conns.clear(); this.tokens.clear(); this.days.clear();
    return counts;
  }
}

interface Call { url: URL; init?: RequestInit }
let store: MemoryStore, calls: Call[], now: number, deps: HandlerDeps;
/** Oura status for data requests and for the token endpoint; 200 by default. */
let dataStatus = 200, tokenStatus = 200, tokenCounter = 0;

const fakeOura = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  calls.push({ url, init });
  if (url.pathname === "/oauth/token") {
    if (tokenStatus !== 200) return new Response("{}", { status: tokenStatus });
    tokenCounter++;
    return Response.json({ access_token: `access-${tokenCounter}`, refresh_token: `refresh-${tokenCounter}`, expires_in: 86_400, token_type: "bearer", scope: "daily heartrate" });
  }
  if (url.pathname === "/oauth/revoke") return new Response(null, { status: 200 });
  if (dataStatus !== 200) return new Response("{}", { status: dataStatus, headers: dataStatus === 429 ? { "retry-after": "120" } : {} });
  const start = url.searchParams.get("start_date")!, end = url.searchParams.get("end_date")!;
  const span: string[] = [];
  for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 86_400_000) span.push(new Date(t).toISOString().slice(0, 10));
  if (url.pathname.endsWith("/daily_readiness")) {
    return Response.json({ data: span.map(day => ({ day, score: 60, temperature_deviation: 0.1, timestamp: `${day}T08:00:00Z`,
      contributors: { hrv_balance: 70, resting_heart_rate: 80, sleep_balance: 60, previous_day_activity: 75, body_temperature: 90 } })), next_token: null });
  }
  if (url.pathname.endsWith("/sleep")) {
    return Response.json({ data: span.flatMap(day => [
      { day, type: "long_sleep", total_sleep_duration: 6.5 * 3600, average_hrv: 42, lowest_heart_rate: 51, heart_rate: { items: [60, 61] } },
      { day, type: "rest", total_sleep_duration: 1200, average_hrv: 30, lowest_heart_rate: 60 },
    ]), next_token: null });
  }
  return new Response("{}", { status: 404 });
}) as typeof fetch;

beforeEach(async () => {
  store = new MemoryStore(); calls = []; now = T0; dataStatus = 200; tokenStatus = 200; tokenCounter = 0;
  deps = {
    allowedOrigins: ["https://myoquant.com"], settingsUrl: "https://myoquant.com/settings",
    oura: { clientId: "client-id", clientSecret: "client-secret", redirectUri: "https://myoquant.com/api/wearables/oura/callback", apiBase: OURA_SANDBOX_API, fetch: fakeOura },
    tokenKey: await importTokenKey(KEY), store, now: () => now,
    getUser: async token => (token === "good" ? { id: USER } : token === "other" ? { id: "user-2" } : token === "oauth-client" ? { id: USER, clientId: "c1" } : null),
  };
});

const post = (body: unknown, token = "good") => handleRequest(new Request("https://fn.test/myoquant-wearables", {
  method: "POST", headers: { authorization: `Bearer ${token}`, origin: "https://myoquant.com", "content-type": "application/json" }, body: JSON.stringify(body) }), deps);
const callback = (query: string) => handleRequest(new Request(`https://fn.test/myoquant-wearables/oura/callback?${query}`), deps);
const startState = async (token = "good") => new URL((await (await post({ action: "start" }, token)).json()).url).searchParams.get("state")!;
const complete = (state: string, token = "good", code = "abc") => post({ action: "complete", code, state }, token);

async function connect(): Promise<void> {
  assert.deepEqual(await (await complete(await startState())).json(), { connected: true });
}

test("start needs a first-party session and returns Oura's authorize URL with a stored single-use PKCE state", async () => {
  assert.equal((await post({ action: "start" }, "")).status, 401);
  assert.equal((await post({ action: "start" }, "bad")).status, 401);
  assert.equal((await post({ action: "start" }, "oauth-client")).status, 403, "AI connector tokens never reach wearables");
  const res = await post({ action: "start" });
  assert.equal(res.headers.get("access-control-allow-origin"), "https://myoquant.com");
  const url = new URL((await res.json()).url);
  assert.equal(url.origin + url.pathname, "https://cloud.ouraring.com/oauth/authorize");
  assert.equal(url.searchParams.get("scope"), "daily heartrate");
  assert.equal(url.searchParams.get("redirect_uri"), "https://myoquant.com/api/wearables/oura/callback");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  const saved = store.states.get(url.searchParams.get("state")!)!;
  assert.equal(saved.userId, USER);
  assert.equal(saved.expiresAt, T0 + 10 * 60_000);
  assert.equal(url.searchParams.get("code_challenge"), await pkceChallenge(saved.codeVerifier));
  assert.ok(saved.codeVerifier.length >= 43 && saved.codeVerifier.length <= 128);
});

test("callback changes nothing: it only hands the code and state back to Settings", async () => {
  const state = await startState();
  const res = await callback(`code=abc&state=${state}`);
  assert.equal(res.status, 302);
  const to = new URL(res.headers.get("location")!);
  assert.equal(to.origin + to.pathname, "https://myoquant.com/settings");
  assert.equal(to.searchParams.get("oura_code"), "abc");
  assert.equal(to.searchParams.get("oura_state"), state);
  assert.equal(calls.length, 0, "no token exchange without the lifter's session");
  assert.equal(store.states.size, 1, "the state is still unused");
  const cancelled = new URL((await callback(`error=access_denied&state=${state}`)).headers.get("location")!);
  assert.equal(cancelled.searchParams.get("oura"), "cancelled");
  assert.equal(cancelled.searchParams.get("oura_code"), null);
  const failed = new URL((await callback(`error=server_error&state=${state}`)).headers.get("location")!);
  assert.equal(failed.searchParams.get("oura"), "error", "an Oura failure is an error, not a cancel");
  const empty = new URL((await callback("")).headers.get("location")!);
  assert.equal(empty.searchParams.get("oura"), "cancelled", "back without a code is a cancel");
});

test("complete: exchanges the code with the verifier, stores encrypted tokens, backfills 28 days", async () => {
  const state = await startState();
  const verifier = store.states.get(state)!.codeVerifier;
  assert.equal((await complete(state, "")).status, 401);
  const res = await complete(state);
  assert.deepEqual(await res.json(), { connected: true });
  const token = calls.find(c => c.url.pathname === "/oauth/token")!;
  const form = new URLSearchParams(String(token.init!.body));
  assert.equal(form.get("grant_type"), "authorization_code");
  assert.equal(form.get("code_verifier"), verifier);
  assert.equal(form.get("client_secret"), "client-secret");
  assert.ok(new Headers(token.init!.headers).get("user-agent"), "every Oura request sends a User-Agent");
  const sealed = store.tokens.get("conn-1")!;
  assert.doesNotMatch(JSON.stringify(sealed), /access-1|refresh-1/, "tokens are encrypted at rest");
  assert.equal(await decryptToken(deps.tokenKey, sealed.accessTokenEnc), "access-1");
  const readiness = calls.find(c => c.url.pathname.endsWith("/daily_readiness"))!;
  assert.ok(readiness.url.href.startsWith(OURA_SANDBOX_API));
  assert.equal(readiness.url.searchParams.get("start_date"), "2026-11-08");
  assert.equal(readiness.url.searchParams.get("end_date"), "2026-12-06");
  assert.equal(store.days.size, 29);
  assert.deepEqual(store.days.get("2026-12-06"), { day: "2026-12-06", provider: "oura", readinessScore: 60, tempDeviationC: 0.1,
    contributors: { hrv_balance: 70, resting_heart_rate: 80, sleep_balance: 60, previous_day_activity: 75 }, sleepMinutes: 390, hrvMs: 42, restingHr: 51 },
    "the main sleep is used and nothing beyond the normalized fields is kept");
  assert.equal(store.states.size, 0, "the state is single use");
  assert.deepEqual(await (await complete(state)).json(), { error: "invalid_state" }, "replaying the state does nothing");
});

test("complete: a state started by another account is refused, so nobody can attach your Oura to their Myoquant", async () => {
  const attackers = await startState("other");
  const res = await complete(attackers, "good");
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: "invalid_state" });
  assert.equal(calls.filter(c => c.url.pathname === "/oauth/token").length, 0, "the code is never exchanged");
  assert.equal(store.conns.size, 0);
  assert.equal(store.states.size, 0, "the state is spent");
});

test("complete: an unknown or expired state, and a code Oura rejects, change nothing", async () => {
  assert.deepEqual(await (await complete("forged")).json(), { error: "invalid_state" });
  const expired = await startState();
  now = T0 + 11 * 60_000;
  assert.deepEqual(await (await complete(expired)).json(), { error: "invalid_state" });
  tokenStatus = 400;
  assert.deepEqual(await (await complete(await startState())).json(), { error: "oura_rejected" });
  assert.equal(store.conns.size, 0);
});

test("sync: throttled to every 15 minutes, re-reads from two days before the last stored day, returns today and the 7 before", async () => {
  await connect();
  calls = [];
  let body = await (await post({ action: "sync", today: "2026-12-06" })).json();
  assert.equal(calls.length, 0, "just synced: no Oura call");
  assert.equal(body.connection.status, "connected");
  assert.deepEqual(body.days.map((d: RecoveryDay) => d.day), ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
  assert.equal(JSON.stringify(body).includes("access"), false, "tokens never leave the server");
  now = T0 + SYNC_THROTTLE_MS + 1;
  body = await (await post({ action: "sync", today: "2026-12-07" })).json();
  const readiness = calls.find(c => c.url.pathname.endsWith("/daily_readiness"))!;
  assert.equal(readiness.url.searchParams.get("start_date"), "2026-12-04");
  assert.equal(readiness.url.searchParams.get("end_date"), "2026-12-07");
  assert.equal(body.days.at(-1).day, "2026-12-07");
});

test("sync: prunes days older than 60, and ignores a client day far from the server's", async () => {
  await connect();
  store.days.set("2026-10-01", { day: "2026-10-01", provider: "oura", readinessScore: 70 });
  now = T0 + SYNC_THROTTLE_MS + 1;
  await post({ action: "sync", today: "2030-01-01" });
  assert.equal(store.days.has("2026-10-01"), false);
  assert.ok([...store.days.keys()].every(d => d <= "2026-12-06"), "a forged future day falls back to the server's day");
});

test("sync: an expired token refreshes under the lease and saves the new single-use refresh token first", async () => {
  await connect();
  now = T0 + 2 * 86_400_000;
  calls = [];
  await post({ action: "sync", today: "2026-12-08" });
  const refresh = calls.filter(c => c.url.pathname === "/oauth/token");
  assert.equal(refresh.length, 1);
  assert.equal(new URLSearchParams(String(refresh[0].init!.body)).get("refresh_token"), "refresh-1");
  assert.equal(await decryptToken(deps.tokenKey, store.tokens.get("conn-1")!.refreshTokenEnc), "refresh-2");
  const data = calls.find(c => c.url.pathname.endsWith("/daily_readiness"))!;
  assert.equal(new Headers(data.init!.headers).get("authorization"), "Bearer access-2");
  assert.equal(store.lease.size, 0, "the lease is released");
});

test("sync: a refresh already in flight is never run twice", async () => {
  await connect();
  now = T0 + 2 * 86_400_000;
  store.lease.set("conn-1", now + 10_000);
  calls = [];
  const body = await (await post({ action: "sync", today: "2026-12-08" })).json();
  assert.equal(body.busy, true);
  assert.equal(calls.length, 0);
});

test("sync: 401 means reconnect, 403 means not sharing, and neither returns data; 429 backs off and stays healthy", async () => {
  await connect();
  now = T0 + SYNC_THROTTLE_MS + 1;
  dataStatus = 429;
  let body = await (await post({ action: "sync", today: "2026-12-06" })).json();
  assert.equal(body.retryAfter, 120);
  assert.equal(body.connection.status, "connected");
  dataStatus = 403;
  body = await (await post({ action: "sync", today: "2026-12-06" })).json();
  assert.equal(body.connection.status, "not_sharing");
  assert.deepEqual(body.days, [], "data from an unhealthy connection is never used");
  store.conns.set("conn-1", { ...store.conns.get("conn-1")!, status: "connected" });
  dataStatus = 401;
  body = await (await post({ action: "sync", today: "2026-12-06" })).json();
  assert.equal(body.connection.status, "needs_reconnect");
  calls = []; dataStatus = 200;
  await post({ action: "sync", today: "2026-12-06", force: true });
  assert.equal(calls.length, 0, "a connection that needs reconnecting is not called");
});

test("sync: a rejected refresh token means reconnect", async () => {
  await connect();
  now = T0 + 2 * 86_400_000;
  tokenStatus = 400;
  const body = await (await post({ action: "sync", today: "2026-12-08" })).json();
  assert.equal(body.connection.status, "needs_reconnect");
});

test("disconnect revokes at Oura and deletes tokens, connection and every reading", async () => {
  await connect();
  const body = await (await post({ action: "disconnect" })).json();
  assert.deepEqual(body, { revoked: true, connections: 1, recoveryDays: 29 });
  const revoke = calls.find(c => c.url.pathname === "/oauth/revoke")!;
  assert.equal(revoke.url.searchParams.get("access_token"), "access-1");
  assert.equal(store.tokens.size + store.conns.size + store.days.size, 0);
  assert.deepEqual(await (await post({ action: "sync" })).json(), { connection: null, days: [] });
  assert.deepEqual(await (await post({ action: "disconnect" })).json(), { revoked: false, connections: 0, recoveryDays: 0 }, "disconnecting twice is harmless");
});

test("token encryption uses a fresh IV per value and rejects a wrong key", async () => {
  const a = await encryptToken(deps.tokenKey, "same"), b = await encryptToken(deps.tokenKey, "same");
  assert.notEqual(a, b);
  await assert.rejects(decryptToken(await importTokenKey(Buffer.alloc(32, 9).toString("base64")), a));
  await assert.rejects(importTokenKey(Buffer.alloc(16).toString("base64")));
});
