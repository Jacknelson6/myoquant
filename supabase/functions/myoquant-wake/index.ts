import { createClient } from "@supabase/supabase-js";
import { handleRequest, MAX_CHECKS_PER_DAY } from "./handler.ts";
import { OpenRouterError, postSystemOne } from "../myoquant-weekly-review/openrouter.ts";
import { WAKE_MODEL } from "../../../src/lib/wake/verdict.ts";
import type { WakeDay, WakeSettings } from "../../../src/lib/wake/types.ts";

const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const openrouterKey = Deno.env.get("OPENROUTER_API_KEY")?.trim();
if (!url || !anon || !serviceKey) throw new Error("Wake runtime configuration is missing.");
const model = Deno.env.get("WAKE_MODEL")?.trim() || WAKE_MODEL;
// Seeds the daily target. Optional: the service role key is always present in edge functions and never reaches a browser.
const targetSecret = Deno.env.get("WAKE_TARGET_SECRET")?.trim() || serviceKey;
const allowedOrigins = (Deno.env.get("MYOQUANT_ALLOWED_ORIGINS") ?? "").split(",").map(s => s.trim()).filter(Boolean);

// Every write is service-only, for the user the handler has already verified.
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

type Row = Record<string, unknown>;
const toSettings = (r: Row): WakeSettings => ({
  enabled: r.enabled as boolean, timezone: r.timezone as string, schedule: r.schedule as (string | null)[],
  graceMinutes: r.grace_minutes as number, stakeCents: r.stake_cents as number, recipientName: r.recipient_name as string,
  payUrl: r.pay_url as string, targets: r.targets as string[], offDates: (r.off_dates as string[]) ?? [],
  activeFrom: (r.active_from as string) ?? null, rulesFrom: (r.rules_from as string) ?? null,
});
const toDay = (r: Row): WakeDay => ({
  localDate: r.local_date as string, target: r.target as string, status: r.status as WakeDay["status"], approvedAt: (r.approved_at as string) ?? null,
  stakeCents: r.stake_cents as number, matchScore: (r.match_score as number) ?? null, attempts: r.attempts as number,
  deadlineAt: r.deadline_at ? Date.parse(r.deadline_at as string) : null, faultedAt: (r.faulted_at as string) ?? null,
});
const must = <T>({ data, error }: { data: T; error: unknown }) => { if (error) throw error; return data; };
const sum = (rows: Row[] | null, col: string) => (rows ?? []).reduce((s, r) => s + Number(r[col]), 0);

Deno.serve((req) => {
  const auth = req.headers.get("authorization") ?? "";
  const db = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: auth } } });
  return handleRequest(req, {
    allowedOrigins, model, targetSecret, now: () => Date.now(),
    getUser: async (token) => { const { data: { user } } = await db.auth.getUser(token); return user ? { id: user.id } : null; },
    getClaims: async (token) => { const { data } = await db.auth.getClaims(token); return data ? data.claims as Record<string, unknown> : null; },
    loadSettings: async (uid) => { const row = must(await admin.from("wake_settings").select("*").eq("user_id", uid).maybeSingle()); return row ? toSettings(row) : null; },
    saveSettings: async (uid, s) => { must(await admin.from("wake_settings").upsert({
      user_id: uid, enabled: s.enabled, timezone: s.timezone, schedule: s.schedule, grace_minutes: s.graceMinutes, stake_cents: s.stakeCents,
      recipient_name: s.recipientName, pay_url: s.payUrl, targets: s.targets, off_dates: s.offDates, active_from: s.activeFrom,
      rules_from: s.rulesFrom, updated_at: new Date().toISOString(),
    })); },
    loadDays: async (uid, since) => (must(await admin.from("wake_days").select("*").eq("user_id", uid).gte("local_date", since)) ?? []).map(toDay),
    claimCheck: async (uid, d) => {
      const rows = must(await admin.rpc("wake_claim_check", {
        p_user_id: uid, p_date: d.localDate, p_target: d.target, p_deadline_at: new Date(d.deadlineAt).toISOString(),
        p_stake_cents: d.stakeCents, p_max: MAX_CHECKS_PER_DAY,
      })) as Row[] | null;
      return rows && rows.length ? toDay(rows[0]) : null;
    },
    recordVerdict: async (uid, localDate, v) => Boolean(must(await admin.rpc("wake_record_verdict", {
      p_user_id: uid, p_date: localDate, p_approved: v.approved, p_score: v.score, p_at: v.at,
    }))),
    settleMissed: async (uid, rows) => { must(await admin.rpc("wake_settle_missed", { p_user_id: uid, p_rows: rows })); },
    markFault: async (uid, localDate) => Boolean(must(await admin.rpc("wake_mark_fault", { p_user_id: uid, p_date: localDate }))),
    // Plain insert, on conflict do nothing: an existing row (any status) is never touched.
    ensurePending: async (uid, d) => { must(await admin.from("wake_days").upsert({
      user_id: uid, local_date: d.localDate, target: d.target, status: "pending", attempts: 0,
      stake_cents: d.stakeCents, deadline_at: new Date(d.deadlineAt).toISOString(),
    }, { onConflict: "user_id,local_date", ignoreDuplicates: true })); },
    missedCents: async (uid) => sum(must(await admin.from("wake_days").select("stake_cents").eq("user_id", uid).eq("status", "missed")), "stake_cents"),
    paidCents: async (uid) => sum(must(await admin.from("wake_payments").select("amount_cents").eq("user_id", uid)), "amount_cents"),
    addPayment: async (uid, cents) => Boolean(must(await admin.rpc("wake_add_payment", { p_user_id: uid, p_cents: cents }))),
    // Stays below SETTLE_GRACE_MS (60 s) so a slow model call cannot outlive the settle margin. A timeout, a 5xx or no key
    // (status 0) marks a fault that excuses the morning; see isUpstreamFault in handler.ts.
    classify: (body) => openrouterKey
      ? postSystemOne(body, { apiKey: openrouterKey, timeoutMs: 45_000 })
      : Promise.reject(new OpenRouterError("wake_check_unavailable", 0)),
  });
});
