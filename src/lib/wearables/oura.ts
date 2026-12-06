// Oura API client (spec #52): authorize URL with PKCE, code exchange, refresh, revoke and normalized daily
// summaries. Runs in the myoquant-wearables edge function (Deno) and in node tests; it uses only fetch and
// WebCrypto. `apiBase` points at the sandbox for tests and local work.
import type { RecoveryDay } from "../training/recovery.ts";

export const OURA_AUTHORIZE_URL = "https://cloud.ouraring.com/oauth/authorize";
export const OURA_TOKEN_URL = "https://api.ouraring.com/oauth/token";
export const OURA_REVOKE_URL = "https://api.ouraring.com/oauth/revoke";
export const OURA_API = "https://api.ouraring.com/v2/usercollection";
/** Oura's sandbox serves made-up data on the same paths, so the whole flow can run without a ring. */
export const OURA_SANDBOX_API = "https://api.ouraring.com/v2/sandbox/usercollection";
/** Only what the rules use: daily summaries and overnight heart rate. */
export const OURA_SCOPES = ["daily", "heartrate"] as const;
/** Oura can answer 403 to requests without a User-Agent. */
export const USER_AGENT = "Myoquant/1.0 (+https://myoquant.com)";

export interface OuraConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  apiBase?: string;
  fetch?: typeof fetch;
}

export interface TokenSet { accessToken: string; refreshToken: string; expiresAt: number }

/** An Oura answer the caller acts on: 401 means reconnect, 403 means not sharing, 429 means back off. */
export class OuraError extends Error {
  constructor(readonly status: number, readonly retryAfter?: number) { super(`oura_${status}`); }
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A 64-character PKCE verifier (Oura accepts 43 to 128) and a random state value. */
export function randomToken(bytes = 48): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function pkceChallenge(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

export async function authorizeUrl(cfg: Pick<OuraConfig, "clientId" | "redirectUri">, state: string, verifier: string): Promise<string> {
  const url = new URL(OURA_AUTHORIZE_URL);
  url.search = new URLSearchParams({
    response_type: "code", client_id: cfg.clientId, redirect_uri: cfg.redirectUri, scope: OURA_SCOPES.join(" "), state,
    code_challenge: await pkceChallenge(verifier), code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

async function tokenRequest(cfg: OuraConfig, body: Record<string, string>, now: number): Promise<TokenSet & { scope?: string }> {
  const res = await (cfg.fetch ?? fetch)(OURA_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": USER_AGENT },
    body: new URLSearchParams({ ...body, client_id: cfg.clientId, client_secret: cfg.clientSecret }).toString(),
  });
  if (!res.ok) throw new OuraError(res.status === 400 ? 401 : res.status, retryAfterOf(res));
  const json = await res.json() as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string };
  if (!json.access_token || !json.refresh_token) throw new OuraError(502);
  return { accessToken: json.access_token, refreshToken: json.refresh_token, expiresAt: now + (json.expires_in ?? 86_400) * 1000, scope: json.scope };
}

export const exchangeCode = (cfg: OuraConfig, code: string, verifier: string, now: number) =>
  tokenRequest(cfg, { grant_type: "authorization_code", code, redirect_uri: cfg.redirectUri, code_verifier: verifier }, now);

/** Oura refresh tokens are single use: store the returned refresh token before using the new access token. */
export const refreshTokens = (cfg: OuraConfig, refreshToken: string, now: number) =>
  tokenRequest(cfg, { grant_type: "refresh_token", refresh_token: refreshToken }, now);

/** Best effort: a failure here never blocks deleting our copy. */
export async function revokeToken(cfg: OuraConfig, accessToken: string): Promise<boolean> {
  try {
    const res = await (cfg.fetch ?? fetch)(`${OURA_REVOKE_URL}?access_token=${encodeURIComponent(accessToken)}`,
      { method: "POST", headers: { "User-Agent": USER_AGENT } });
    return res.ok;
  } catch { return false; }
}

function retryAfterOf(res: Response): number | undefined {
  const v = Number(res.headers.get("retry-after"));
  return Number.isFinite(v) && v > 0 ? v : undefined;
}

async function getAll<T>(cfg: OuraConfig, accessToken: string, path: string, start: string, end: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | undefined;
  for (let page = 0; page < 10; page++) {
    const url = new URL(`${cfg.apiBase ?? OURA_API}/${path}`);
    url.search = new URLSearchParams({ start_date: start, end_date: end, ...(next ? { next_token: next } : {}) }).toString();
    const res = await (cfg.fetch ?? fetch)(url.toString(), { headers: { Authorization: `Bearer ${accessToken}`, "User-Agent": USER_AGENT } });
    if (!res.ok) throw new OuraError(res.status, retryAfterOf(res));
    const json = await res.json() as { data?: T[]; next_token?: string | null };
    out.push(...(json.data ?? []));
    next = json.next_token ?? undefined;
    if (!next) break;
  }
  return out;
}

interface OuraReadiness { day: string; score?: number | null; temperature_deviation?: number | null; contributors?: Record<string, number | null> }
interface OuraSleep { day: string; type?: string; total_sleep_duration?: number | null; average_hrv?: number | null; lowest_heart_rate?: number | null }

/** The contributor scores the rules may use. Everything else in the payload is dropped. */
const KEPT_CONTRIBUTORS = ["hrv_balance", "resting_heart_rate", "sleep_balance", "previous_day_activity"];

/**
 * Normalized daily summaries for `start` to `end` (YYYY-MM-DD, inclusive). Readiness gives the score, temperature
 * deviation and contributors; the day's main sleep ("long_sleep", else the longest) gives sleep minutes, HRV and
 * the lowest heart rate. Raw payloads are never returned.
 */
export async function fetchDays(cfg: OuraConfig, accessToken: string, start: string, end: string): Promise<RecoveryDay[]> {
  const [readiness, sleep] = await Promise.all([
    getAll<OuraReadiness>(cfg, accessToken, "daily_readiness", start, end),
    getAll<OuraSleep>(cfg, accessToken, "sleep", start, end),
  ]);
  const mainSleep = new Map<string, OuraSleep>();
  for (const s of sleep) {
    const cur = mainSleep.get(s.day);
    const better = !cur || (s.type === "long_sleep" && cur.type !== "long_sleep")
      || ((s.type === "long_sleep") === (cur.type === "long_sleep") && (s.total_sleep_duration ?? 0) > (cur.total_sleep_duration ?? 0));
    if (better) mainSleep.set(s.day, s);
  }
  const days = new Set([...readiness.map(r => r.day), ...mainSleep.keys()]);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return [...days].sort().map(day => {
    const r = readiness.find(x => x.day === day);
    const s = mainSleep.get(day);
    const secs = num(s?.total_sleep_duration);
    return {
      day, provider: "oura" as const,
      readinessScore: num(r?.score), tempDeviationC: num(r?.temperature_deviation),
      contributors: r?.contributors ? Object.fromEntries(KEPT_CONTRIBUTORS.map(k => [k, num(r.contributors?.[k])])) : null,
      sleepMinutes: secs === null ? null : Math.round(secs / 60), hrvMs: num(s?.average_hrv), restingHr: num(s?.lowest_heart_rate),
    };
  });
}
