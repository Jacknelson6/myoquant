import { createClient } from "@supabase/supabase-js";
import { handleRequest, type Connection, type WearableStore } from "./handler.ts";
import { importTokenKey } from "../../../src/lib/wearables/crypto.ts";
import { OURA_SANDBOX_API } from "../../../src/lib/wearables/oura.ts";
import type { RecoveryDay } from "../../../src/lib/training/recovery.ts";

const env = (name: string) => Deno.env.get(name)?.trim() || undefined;
const url = env("SUPABASE_URL"), anon = env("SUPABASE_ANON_KEY"), serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
const clientId = env("OURA_CLIENT_ID"), clientSecret = env("OURA_CLIENT_SECRET"), tokenKeyB64 = env("WEARABLE_TOKEN_KEY");
if (!url || !anon || !serviceKey || !clientId || !clientSecret || !tokenKeyB64) throw new Error("Wearables runtime configuration is missing.");
const redirectUri = env("OURA_REDIRECT_URI") ?? "https://myoquant.com/api/wearables/oura/callback";
const settingsUrl = env("MYOQUANT_SETTINGS_URL") ?? "https://myoquant.com/settings";
// OURA_USE_SANDBOX=true reads Oura's sandbox data instead of real rings (for testing before review).
const apiBase = env("OURA_USE_SANDBOX") === "true" ? OURA_SANDBOX_API : env("OURA_API_BASE");
const allowedOrigins = (env("MYOQUANT_ALLOWED_ORIGINS") ?? "").split(",").map(s => s.trim()).filter(Boolean);
const tokenKey = await importTokenKey(tokenKeyB64);

// Service role: these tables are written only by this function (ADR 0004). Every query names the user.
const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const ms = (t: string | null) => (t ? Date.parse(t) : null);
const iso = (t: number) => new Date(t).toISOString();
const must = <T>({ data, error }: { data: T; error: unknown }): T => { if (error) throw error; return data; };

type ConnRow = { id: string; user_id: string; provider: "oura"; status: Connection["status"]; scopes: string[]; connected_at: string; last_synced_at: string | null; last_error: string | null };
const toConnection = (r: ConnRow): Connection => ({ id: r.id, userId: r.user_id, provider: r.provider, status: r.status, scopes: r.scopes,
  connectedAt: Date.parse(r.connected_at), lastSyncedAt: ms(r.last_synced_at), lastError: r.last_error });
const CONN_COLS = "id, user_id, provider, status, scopes, connected_at, last_synced_at, last_error";

const store: WearableStore = {
  async createState(s) {
    must(await db.from("wearable_oauth_states").delete().lt("expires_at", iso(Date.now())));
    must(await db.from("wearable_oauth_states").insert({ state: s.state, user_id: s.userId, provider: s.provider, code_verifier: s.codeVerifier, expires_at: iso(s.expiresAt) }));
  },
  async takeState(state) {
    const rows = must(await db.from("wearable_oauth_states").delete().eq("state", state).select("state, user_id, provider, code_verifier, expires_at"));
    const r = rows?.[0];
    return r ? { state: r.state, userId: r.user_id, provider: r.provider, codeVerifier: r.code_verifier, expiresAt: Date.parse(r.expires_at) } : null;
  },
  async getConnection(userId) {
    const r = must(await db.from("wearable_connections").select(CONN_COLS).eq("user_id", userId).eq("provider", "oura").maybeSingle());
    return r ? toConnection(r as ConnRow) : null;
  },
  async connect(userId, scopes, now) {
    const r = must(await db.from("wearable_connections").upsert({ user_id: userId, provider: "oura", scopes, status: "connected", consented_at: iso(now),
      connected_at: iso(now), last_synced_at: null, last_error: null, refresh_lease_until: null }, { onConflict: "user_id,provider" }).select(CONN_COLS).single());
    return toConnection(r as ConnRow);
  },
  async updateConnection(id, patch) {
    const row: Record<string, unknown> = {};
    if (patch.status !== undefined) row.status = patch.status;
    if (patch.lastError !== undefined) row.last_error = patch.lastError;
    if (patch.lastSyncedAt !== undefined) row.last_synced_at = patch.lastSyncedAt === null ? null : iso(patch.lastSyncedAt);
    must(await db.from("wearable_connections").update(row).eq("id", id));
  },
  async getTokens(connectionId) {
    const r = must(await db.from("wearable_tokens").select("access_token_enc, refresh_token_enc, expires_at").eq("connection_id", connectionId).maybeSingle());
    return r ? { accessTokenEnc: r.access_token_enc, refreshTokenEnc: r.refresh_token_enc, expiresAt: Date.parse(r.expires_at) } : null;
  },
  async saveTokens(connectionId, userId, t) {
    must(await db.from("wearable_tokens").upsert({ connection_id: connectionId, user_id: userId, access_token_enc: t.accessTokenEnc,
      refresh_token_enc: t.refreshTokenEnc, expires_at: iso(t.expiresAt), updated_at: iso(Date.now()) }));
  },
  async claimRefreshLease(connectionId, now, until) {
    const rows = must(await db.from("wearable_connections").update({ refresh_lease_until: iso(until) }).eq("id", connectionId)
      .or(`refresh_lease_until.is.null,refresh_lease_until.lt.${iso(now)}`).select("id"));
    return (rows?.length ?? 0) > 0;
  },
  async releaseRefreshLease(connectionId) {
    must(await db.from("wearable_connections").update({ refresh_lease_until: null }).eq("id", connectionId));
  },
  async upsertDays(userId, days) {
    if (days.length === 0) return;
    must(await db.from("recovery_days").upsert(days.map(d => ({ user_id: userId, provider: d.provider, day: d.day, readiness_score: d.readinessScore ?? null,
      sleep_minutes: d.sleepMinutes ?? null, hrv_avg_ms: d.hrvMs ?? null, resting_hr_bpm: d.restingHr ?? null, temp_deviation_c: d.tempDeviationC ?? null,
      contributors: d.contributors ?? null, fetched_at: iso(Date.now()) }))));
  },
  async lastDay(userId) {
    const r = must(await db.from("recovery_days").select("day").eq("user_id", userId).order("day", { ascending: false }).limit(1).maybeSingle());
    return r?.day ?? null;
  },
  async listDays(userId, since) {
    const rows = must(await db.from("recovery_days").select("day, provider, readiness_score, sleep_minutes, hrv_avg_ms, resting_hr_bpm, temp_deviation_c, contributors")
      .eq("user_id", userId).gte("day", since).order("day"));
    return (rows ?? []).map((r): RecoveryDay => ({ day: r.day, provider: r.provider, readinessScore: r.readiness_score, sleepMinutes: r.sleep_minutes,
      hrvMs: r.hrv_avg_ms === null ? null : Number(r.hrv_avg_ms), restingHr: r.resting_hr_bpm === null ? null : Number(r.resting_hr_bpm),
      tempDeviationC: r.temp_deviation_c === null ? null : Number(r.temp_deviation_c), contributors: r.contributors }));
  },
  async pruneDays(userId, before) {
    must(await db.from("recovery_days").delete().eq("user_id", userId).lt("day", before));
  },
  async deleteAll(userId) {
    must(await db.from("wearable_tokens").delete().eq("user_id", userId));
    must(await db.from("wearable_oauth_states").delete().eq("user_id", userId));
    const conns = must(await db.from("wearable_connections").delete().eq("user_id", userId).select("id"));
    const days = must(await db.from("recovery_days").delete().eq("user_id", userId).select("day"));
    return { connections: conns?.length ?? 0, recoveryDays: days?.length ?? 0 };
  },
};

Deno.serve((req) => {
  const auth = req.headers.get("authorization") ?? "";
  const userDb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: auth } } });
  return handleRequest(req, {
    allowedOrigins, settingsUrl, tokenKey, store, now: () => Date.now(),
    oura: { clientId, clientSecret, redirectUri, apiBase },
    getUser: async (token) => {
      const { data: { user } } = await userDb.auth.getUser(token);
      if (!user) return null;
      const { data } = await userDb.auth.getClaims(token);
      if (!data) return null;
      const claims = data.claims as Record<string, unknown>;
      return { id: user.id, ...(claims.client_id !== undefined ? { clientId: String(claims.client_id) } : {}) };
    },
  });
});
