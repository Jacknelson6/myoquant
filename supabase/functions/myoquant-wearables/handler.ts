// Everything that touches a wearable provider (spec #52, slice 1: Oura):
//   POST {action:"start"}       signed in: single-use state + PKCE verifier, returns Oura's authorize URL
//   GET  .../oura/callback      Oura redirects the browser here. It changes nothing: it hands `code` and `state` back
//                               to Settings, which finishes with its own session (so a link someone else started
//                               can never attach your Oura account to their Myoquant account)
//   POST {action:"complete"}    signed in: takes the state (single use, must belong to this user), exchanges the
//                               code with the PKCE verifier, stores encrypted tokens, backfills 28 days
//   POST {action:"sync"}        signed in: on demand, at most every 15 minutes, returns the connection and recent days
//   POST {action:"disconnect"}  signed in: revokes at Oura (best effort), deletes tokens, connection, states and days
// Storage and the clock are injected so tests run in node against an in-memory store and a fake Oura.
import { decryptToken, encryptToken } from "../../../src/lib/wearables/crypto.ts";
import { authorizeUrl, exchangeCode, fetchDays, OURA_SCOPES, OuraError, randomToken, refreshTokens, revokeToken, type OuraConfig, type TokenSet } from "../../../src/lib/wearables/oura.ts";
import { dayBefore, type RecoveryDay } from "../../../src/lib/training/recovery.ts";

export const STATE_TTL_MS = 10 * 60_000;
export const SYNC_THROTTLE_MS = 15 * 60_000;
export const BACKFILL_DAYS = 28;
export const RETAIN_DAYS = 60;
/** Oura revises recent days, so a sync re-reads from two days before the last stored one. */
export const REREAD_DAYS = 2;
const REFRESH_LEASE_MS = 30_000;
/** Days returned to the app: today and the 7 before it (the Check-in trend and the Settings strip). */
const RETURN_DAYS = 8;

export type ConnectionStatus = "connected" | "needs_reconnect" | "not_sharing";
export interface Connection { id: string; userId: string; provider: "oura"; status: ConnectionStatus; scopes: string[]; connectedAt: number; lastSyncedAt: number | null; lastError: string | null }
export interface SealedTokens { accessTokenEnc: string; refreshTokenEnc: string; expiresAt: number }
export interface OAuthState { state: string; userId: string; provider: "oura"; codeVerifier: string; expiresAt: number }

export interface WearableStore {
  createState(row: OAuthState): Promise<void>;
  /** Deletes and returns the state (single use), or null when unknown. */
  takeState(state: string): Promise<OAuthState | null>;
  getConnection(userId: string): Promise<Connection | null>;
  /** Creates or resets the user's Oura connection to connected, with fresh consent. */
  connect(userId: string, scopes: string[], now: number): Promise<Connection>;
  updateConnection(id: string, patch: Partial<Pick<Connection, "status" | "lastSyncedAt" | "lastError">>): Promise<void>;
  getTokens(connectionId: string): Promise<SealedTokens | null>;
  saveTokens(connectionId: string, userId: string, tokens: SealedTokens): Promise<void>;
  /** True when this caller now holds the refresh lease (no other unexpired lease). */
  claimRefreshLease(connectionId: string, now: number, until: number): Promise<boolean>;
  releaseRefreshLease(connectionId: string): Promise<void>;
  upsertDays(userId: string, days: RecoveryDay[]): Promise<void>;
  lastDay(userId: string): Promise<string | null>;
  listDays(userId: string, since: string): Promise<RecoveryDay[]>;
  pruneDays(userId: string, before: string): Promise<void>;
  /** Deletes tokens, states, the connection and every recovery day for the user. Returns counts. */
  deleteAll(userId: string): Promise<{ connections: number; recoveryDays: number }>;
}

export interface HandlerDeps {
  allowedOrigins: string[];
  /** Settings page the callback returns to, e.g. https://myoquant.com/settings. */
  settingsUrl: string;
  oura: OuraConfig;
  tokenKey: CryptoKey;
  store: WearableStore;
  /** Verifies a first-party session JWT. `clientId` is set for third-party OAuth tokens, which are refused. */
  getUser(token: string): Promise<{ id: string; clientId?: string } | null>;
  now(): number;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function handleRequest(req: Request, deps: HandlerDeps): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === "GET" && url.pathname.endsWith("/oura/callback")) return callback(url, deps);

  const origin = req.headers.get("origin") ?? "";
  const headers = new Headers({
    "Cache-Control": "no-store", "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, content-type, apikey", "Access-Control-Allow-Methods": "POST, OPTIONS",
  });
  if (deps.allowedOrigins.includes(origin)) headers.set("Access-Control-Allow-Origin", origin);
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  const user = token ? await deps.getUser(token).catch(() => null) : null;
  if (!user) return reply({ error: "unauthorized" }, 401);
  if (user.clientId !== undefined) return reply({ error: "forbidden" }, 403);

  let body: { action?: unknown; today?: unknown; force?: unknown; code?: unknown; state?: unknown };
  try { body = await req.json(); } catch { return reply({ error: "invalid_input" }, 400); }
  try {
    switch (body?.action) {
      case "start": return reply(await start(user.id, deps));
      case "complete": {
        if (typeof body.code !== "string" || typeof body.state !== "string" || body.code.length > 2048 || body.state.length > 256) return reply({ error: "invalid_input" }, 400);
        const result = await complete(user.id, body.code, body.state, deps);
        return reply(result, "error" in result ? 400 : 200);
      }
      case "sync": {
        const today = typeof body.today === "string" && DAY_RE.test(body.today) && nearNow(body.today, deps.now()) ? body.today : utcDay(deps.now());
        return reply(await sync(user.id, today, deps, body.force === true));
      }
      case "disconnect": return reply(await disconnect(user.id, deps));
      default: return reply({ error: "invalid_input" }, 400);
    }
  } catch (e) {
    console.error("wearables request failed", (e as Error).name, (e as Error).message);
    return reply({ error: "wearables_unavailable" }, 502);
  }
}

const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10);
/** The client's local day must be within a day of UTC today (time zones span about +/-14 hours). */
const nearNow = (day: string, now: number) => Math.abs(Date.parse(`${day}T12:00:00Z`) - now) <= 36 * 3_600_000;

async function start(userId: string, deps: HandlerDeps) {
  const state = randomToken(32), verifier = randomToken(48);
  await deps.store.createState({ state, userId, provider: "oura", codeVerifier: verifier, expiresAt: deps.now() + STATE_TTL_MS });
  return { url: await authorizeUrl(deps.oura, state, verifier) };
}

function callback(url: URL, deps: HandlerDeps): Response {
  const to = new URL(deps.settingsUrl);
  const code = url.searchParams.get("code"), state = url.searchParams.get("state");
  // The lifter saying no (or coming back without a code) is a cancel; any other Oura error is an error.
  const error = url.searchParams.get("error");
  if (error && error !== "access_denied") to.searchParams.set("oura", "error");
  else if (error || !code || !state) to.searchParams.set("oura", "cancelled");
  else { to.searchParams.set("oura_code", code); to.searchParams.set("oura_state", state); }
  return new Response(null, { status: 302, headers: { Location: to.toString(), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}

/** Finishes a connect for the signed-in user. The state must be theirs, unexpired and unused. */
async function complete(userId: string, code: string, stateValue: string, deps: HandlerDeps): Promise<{ connected: true } | { error: string }> {
  const state = await deps.store.takeState(stateValue);
  // Unknown, reused, expired or started by someone else: nothing changes (the state is spent either way).
  if (!state || state.expiresAt <= deps.now() || state.userId !== userId) return { error: "invalid_state" };
  let tokens: TokenSet & { scope?: string };
  try { tokens = await exchangeCode(deps.oura, code, state.codeVerifier, deps.now()); }
  catch (e) { if (e instanceof OuraError) return { error: "oura_rejected" }; throw e; }
  const scopes = tokens.scope ? tokens.scope.split(/\s+/).filter(Boolean) : [...OURA_SCOPES];
  const conn = await deps.store.connect(userId, scopes, deps.now());
  await deps.store.saveTokens(conn.id, userId, await seal(deps, tokens));
  // The baseline is ready on day one. A failed backfill does not fail the connect; the next sync retries it.
  await pull(conn, tokens.accessToken, utcDay(deps.now()), deps).catch(e => console.error("backfill failed", (e as Error).message));
  return { connected: true };
}

async function seal(deps: HandlerDeps, t: TokenSet): Promise<SealedTokens> {
  return { accessTokenEnc: await encryptToken(deps.tokenKey, t.accessToken), refreshTokenEnc: await encryptToken(deps.tokenKey, t.refreshToken), expiresAt: t.expiresAt };
}

/** Fetches from the last stored day minus 2 (or 28 days back) through today, stores it and prunes past 60 days. */
async function pull(conn: Connection, accessToken: string, today: string, deps: HandlerDeps) {
  const last = await deps.store.lastDay(conn.userId);
  const floor = dayBefore(today, BACKFILL_DAYS);
  const from = last && dayBefore(last, REREAD_DAYS) > floor ? dayBefore(last, REREAD_DAYS) : floor;
  const days = (await fetchDays(deps.oura, accessToken, from, today)).filter(d => d.day <= today && d.day >= floor);
  await deps.store.upsertDays(conn.userId, days);
  await deps.store.pruneDays(conn.userId, dayBefore(today, RETAIN_DAYS));
  await deps.store.updateConnection(conn.id, { lastSyncedAt: deps.now(), lastError: null });
}

/** A usable access token, refreshing under the lease when it expires within a minute. Null when another sync holds the lease. */
async function accessToken(conn: Connection, deps: HandlerDeps): Promise<string | null> {
  const sealed = await deps.store.getTokens(conn.id);
  if (!sealed) throw new OuraError(401);
  const now = deps.now();
  if (sealed.expiresAt - now > 60_000) return decryptToken(deps.tokenKey, sealed.accessTokenEnc);
  if (!await deps.store.claimRefreshLease(conn.id, now, now + REFRESH_LEASE_MS)) return null;
  try {
    const fresh = await refreshTokens(deps.oura, await decryptToken(deps.tokenKey, sealed.refreshTokenEnc), now);
    // Single-use refresh tokens: the new pair is saved before the new access token is used.
    await deps.store.saveTokens(conn.id, conn.userId, await seal(deps, fresh));
    return fresh.accessToken;
  } finally {
    await deps.store.releaseRefreshLease(conn.id);
  }
}

const publicConnection = (c: Connection | null) => c && { provider: c.provider, status: c.status, connectedAt: c.connectedAt, lastSyncedAt: c.lastSyncedAt };

async function sync(userId: string, today: string, deps: HandlerDeps, force: boolean) {
  let conn = await deps.store.getConnection(userId);
  const result = async (extra: Record<string, unknown> = {}) => {
    const fresh = conn && await deps.store.getConnection(userId);
    // Data from an unhealthy connection is never used, so it is not returned either.
    const days = fresh?.status === "connected" ? await deps.store.listDays(userId, dayBefore(today, RETURN_DAYS - 1)) : [];
    return { connection: publicConnection(fresh ?? null), days, ...extra };
  };
  if (!conn) return result();
  if (conn.status !== "connected") return result();
  if (!force && conn.lastSyncedAt !== null && deps.now() - conn.lastSyncedAt < SYNC_THROTTLE_MS) return result();
  try {
    const token = await accessToken(conn, deps);
    if (token === null) return result({ busy: true });
    await pull(conn, token, today, deps);
    return result();
  } catch (e) {
    if (!(e instanceof OuraError)) throw e;
    if (e.status === 401) await deps.store.updateConnection(conn.id, { status: "needs_reconnect", lastError: "401" });
    else if (e.status === 403) await deps.store.updateConnection(conn.id, { status: "not_sharing", lastError: "403" });
    else if (e.status === 429) return result({ retryAfter: e.retryAfter ?? 60 });
    else await deps.store.updateConnection(conn.id, { lastError: String(e.status) });
    conn = await deps.store.getConnection(userId);
    return result();
  }
}

async function disconnect(userId: string, deps: HandlerDeps) {
  const conn = await deps.store.getConnection(userId);
  let revoked = false;
  if (conn) {
    const sealed = await deps.store.getTokens(conn.id).catch(() => null);
    if (sealed) {
      const token = await decryptToken(deps.tokenKey, sealed.accessTokenEnc).catch(() => null);
      if (token) revoked = await revokeToken(deps.oura, token);
    }
  }
  const counts = await deps.store.deleteAll(userId);
  return { revoked, ...counts };
}
