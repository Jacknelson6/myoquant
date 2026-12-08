import { addDays, deadlineFor, localDateIn, WINDOW_LEAD_MINUTES, windowOpensAt } from "../../../src/lib/wake/schedule.ts";
import { settleMisses, SETTLE_LOOKBACK_DAYS, streak } from "../../../src/lib/wake/ledger.ts";
import { pickTarget } from "../../../src/lib/wake/target.ts";
import { parseSettingsInput } from "../../../src/lib/wake/settings.ts";
import { buildWakeCheckRequest, parseWakeVerdict } from "../../../src/lib/wake/verdict.ts";
import type { LocalDate, WakeDay, WakeSettings } from "../../../src/lib/wake/types.ts";

export const MAX_CHECKS_PER_DAY = 30;
export const MAX_IMAGE_CHARS = 1_500_000;
const MAX_BODY_CHARS = MAX_IMAGE_CHARS + 20_000;

/** A day row as first written. `deadlineAt` (epoch ms) and `stakeCents` (the stake in force) are fixed from then on. */
export interface WakeDayStart { localDate: LocalDate; target: string; deadlineAt: number; stakeCents: number }

/**
 * Every write is one atomic statement or RPC (Task 6), so concurrent requests cannot break its guard.
 * Recorded `missed` and `approved` rows are final: no operation here downgrades or overwrites them.
 */
export interface WakeDeps {
  allowedOrigins: string[];
  model: string;
  /** Server-only seed material for the daily target, so no one can work out a morning's target ahead of time. */
  targetSecret: string;
  now(): number;
  getUser(token: string): Promise<{ id: string } | null>;
  getClaims(token: string): Promise<Record<string, unknown> | null>;
  loadSettings(userId: string): Promise<WakeSettings | null>;
  saveSettings(userId: string, s: WakeSettings): Promise<void>;
  /** Rows on or after `since`. */
  loadDays(userId: string, since: LocalDate): Promise<WakeDay[]>;
  /** Inserts the day as pending with attempts 1, or adds an attempt only while the row is pending and under `MAX_CHECKS_PER_DAY`.
   *  Returns the row, or null when the row is not pending or the cap is reached. (wake_claim_check) */
  claimCheck(userId: string, day: WakeDayStart): Promise<WakeDay | null>;
  /** Sets match_score, and status approved plus approved_at when approved. Touches only a pending row and returns whether it did. (wake_record_verdict) */
  recordVerdict(userId: string, localDate: LocalDate, v: { approved: boolean; score: number; at: string }): Promise<boolean>;
  /** Inserts each as missed, or turns a pending row into missed. A pending row with a fixed deadline keeps its stored stake; one without
   *  (older rows) takes this stake. A pending row with a fault turns off with stake 0 instead. Never touches approved, missed or off. (wake_settle_missed) */
  settleMissed(userId: string, rows: { localDate: LocalDate; target: string; stakeCents: number; deadlineAt: number | null }[]): Promise<void>;
  /** Marks a model fault (server clock) on the day, only while it is pending. Returns whether it did. (wake_mark_fault) */
  markFault(userId: string, localDate: LocalDate): Promise<boolean>;
  /** Inserts a pending row with attempts 0 (and the given stake) when the day has no row. Otherwise does nothing. */
  ensurePending(userId: string, day: WakeDayStart): Promise<void>;
  /** All-time sum of stake_cents on missed rows. */
  missedCents(userId: string): Promise<number>;
  /** All-time sum of payments. */
  paidCents(userId: string): Promise<number>;
  /** Records the payment only if `cents` is at most what is owed at that moment (atomically). Returns whether it did. (wake_add_payment) */
  addPayment(userId: string, cents: number): Promise<boolean>;
  classify(body: Record<string, unknown>): Promise<unknown>;
}

/** A timeout or network failure (status 0), any 5xx, or no key configured (also status 0). Not a 4xx or a bad answer. */
export function isUpstreamFault(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" && (status === 0 || status >= 500);
}

export interface WakeState {
  settings: WakeSettings | null;
  today: { date: LocalDate; target: string | null; status: WakeDay["status"] | "open" | "none"; opensAt: number | null; deadline: number | null } | null;
  owedCents: number;
  streak: number;
  misses: { date: LocalDate; stakeCents: number }[];
}

export async function handleRequest(req: Request, deps: WakeDeps): Promise<Response> {
  const origin = req.headers.get("origin") ?? "";
  const headers = new Headers({
    "Cache-Control": "no-store", "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, content-type, apikey", "Access-Control-Allow-Methods": "POST, OPTIONS",
  });
  if (deps.allowedOrigins.includes(origin)) headers.set("Access-Control-Allow-Origin", origin);
  const fail = (error: string, status: number) => Response.json({ error }, { status, headers });
  const ok = (body: unknown) => Response.json(body, { status: 200, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return fail("method_not_allowed", 405);

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s*/i, "").trim();
  if (!token) return fail("unauthorized", 401);
  const user = await deps.getUser(token).catch(() => null);
  if (!user) return fail("unauthorized", 401);
  // Third-party OAuth client tokens carry a client_id claim and must not reach user data.
  const claims = await deps.getClaims(token).catch(() => null);
  if (!claims) return fail("unauthorized", 401);
  if (claims.client_id !== undefined) return fail("forbidden", 403);

  const text = await readCapped(req, MAX_BODY_CHARS);
  if (text === null) return fail("invalid_input", 400);
  let body: Record<string, unknown>;
  try { body = JSON.parse(text); } catch { return fail("invalid_input", 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("invalid_input", 400);

  const uid = user.id;
  const now = deps.now();
  // Same target all morning, unpredictable without the server secret.
  const targetFor = (d: LocalDate, targets: string[]) => pickTarget(`${deps.targetSecret}:${uid}`, d, targets);

  async function state(settings: WakeSettings | null): Promise<WakeState> {
    if (!settings) return { settings: null, today: null, owedCents: 0, streak: 0, misses: [] };
    const today = localDateIn(settings.timezone, now);
    let days = await deps.loadDays(uid, addDays(today, -SETTLE_LOOKBACK_DAYS));
    const newMisses = settleMisses(settings, days, now);
    if (newMisses.length) {
      const byDate = new Map(days.map(d => [d.localDate, d]));
      await deps.settleMissed(uid, newMisses.map(({ date }) => ({
        localDate: date, target: byDate.get(date)?.target ?? targetFor(date, settings.targets) ?? settings.targets[0],
        stakeCents: settings.stakeCents, deadlineAt: byDate.get(date)?.deadlineAt ?? deadlineFor(settings, date),
      })));
      days = await deps.loadDays(uid, addDays(today, -SETTLE_LOOKBACK_DAYS));
    }
    const row = days.find(d => d.localDate === today);
    const deadline = row?.deadlineAt ?? deadlineFor(settings, today);
    // A row with a fixed deadline exists only once its window opened, so its opening is at or before now.
    const opensAt = row?.deadlineAt != null ? Math.min(row.deadlineAt - (settings.graceMinutes + WINDOW_LEAD_MINUTES) * 60_000, now) : windowOpensAt(settings, today);
    const [missed, paid] = await Promise.all([deps.missedCents(uid), deps.paidCents(uid)]);
    return {
      settings,
      today: {
        date: today,
        // Hidden until the window opens, so the lifter cannot stage the photo the night before.
        target: opensAt !== null && now >= opensAt ? row?.target ?? targetFor(today, settings.targets) : null,
        status: row && row.status !== "pending" ? row.status : deadline === null ? "none" : "open",
        opensAt,
        deadline,
      },
      owedCents: Math.max(0, missed - paid),
      streak: streak(settings, days, now),
      misses: days.filter(d => d.status === "missed").map(d => ({ date: d.localDate, stakeCents: d.stakeCents })).sort((a, b) => b.date.localeCompare(a.date)),
    };
  }

  try {
    switch (body.action) {
      case "state":
        return ok(await state(await deps.loadSettings(uid)));

      case "save_settings": {
        const input = parseSettingsInput(body.settings);
        if (!input) return fail("invalid_input", 400);
        const existing = await deps.loadSettings(uid);
        const today = localDateIn(input.timezone, now);
        const draft: WakeSettings = { ...input, activeFrom: existing?.activeFrom ?? addDays(today, 1), rulesFrom: null };
        const opened = (s: WakeSettings, d: LocalDate) => { const at = windowOpensAt({ ...s, offDates: [] }, d); return at !== null && at <= now; };
        let rulesFrom: LocalDate | null = draft.activeFrom;
        if (existing) {
          // Everything already due is judged under the old rules first, and today keeps its old deadline once its window opened.
          await state(existing);
          const oldToday = localDateIn(existing.timezone, now);
          const oldDeadline = deadlineFor(existing, oldToday);
          const oldOpened = oldDeadline !== null && opened(existing, oldToday);
          if (oldOpened && !(await deps.loadDays(uid, oldToday)).some(d => d.localDate === oldToday)) {
            await deps.ensurePending(uid, { localDate: oldToday, target: targetFor(oldToday, existing.targets) ?? existing.targets[0], deadlineAt: oldDeadline, stakeCents: existing.stakeCents });
          }
          const rulesChanged = existing.enabled !== draft.enabled || existing.timezone !== draft.timezone || existing.graceMinutes !== draft.graceMinutes
            || JSON.stringify(existing.schedule) !== JSON.stringify(draft.schedule);
          // New rules never start on a morning whose window has opened, under the old rules or the new ones.
          rulesFrom = !rulesChanged ? existing.rulesFrom ?? null
            : oldOpened || opened(draft, today) ? addDays(today, 1) : today;
        }
        const next: WakeSettings = { ...draft, rulesFrom };
        // A newly added off date only counts while that morning's window has not opened, under the old or the new rules.
        const before = existing?.offDates ?? [];
        for (const d of next.offDates.filter(d => !before.includes(d))) {
          if (d < today || opened(next, d) || (existing && opened(existing, d))) return fail("too_late", 409);
        }
        // A removed off date stays off once that morning has begun, so dropping it cannot create a miss for the past.
        for (const d of before.filter(d => !next.offDates.includes(d))) {
          if (d < today || opened(next, d)) next.offDates.push(d);
        }
        next.offDates = next.offDates.filter(d => d >= addDays(today, -SETTLE_LOOKBACK_DAYS)).sort();
        await deps.saveSettings(uid, next);
        return ok(await state(next));
      }

      case "check": {
        const image = body.image;
        if (typeof image !== "string" || !image.startsWith("data:image/jpeg;base64,") || image.length > MAX_IMAGE_CHARS) return fail("invalid_input", 400);
        const settings = await deps.loadSettings(uid);
        if (!settings) return fail("not_set_up", 409);
        const today = localDateIn(settings.timezone, now);
        const loadToday = async () => (await deps.loadDays(uid, today)).find(d => d.localDate === today);
        const existing = await loadToday();
        const done = async () => ok({ approved: true, reason: "Already done today.", state: await state(settings) });
        if (existing?.status === "approved") return done();
        if (existing?.status === "missed" || existing?.status === "off") return fail("too_late", 409);
        // A row's deadline was fixed when its window opened; later settings edits do not move it.
        const deadline = existing?.deadlineAt ?? deadlineFor(settings, today);
        if (deadline === null) return fail("not_scheduled", 409);
        if (existing?.deadlineAt == null) {
          const opens = windowOpensAt(settings, today);
          if (opens === null) return fail("not_scheduled", 409);
          if (now < opens) return fail("too_early", 409);
        }
        if (now > deadline) return fail("too_late", 409);
        const target = existing?.target ?? targetFor(today, settings.targets) ?? settings.targets[0];
        const claimed = await deps.claimCheck(uid, { localDate: today, target, deadlineAt: deadline, stakeCents: settings.stakeCents });
        if (!claimed) {
          const current = await loadToday();
          if (current?.status === "pending") return fail("limit_reached", 429);
          if (current?.status === "approved") return done();
          return fail("too_late", 409);
        }
        const raw = await deps.classify(buildWakeCheckRequest(claimed.target, image, deps.model)).catch(async (err) => {
          // An upstream outage excuses the morning; a 4xx, refusal or unreadable answer does not (a bad image could cause those).
          if (isUpstreamFault(err)) await deps.markFault(uid, today).catch(e => console.error("myoquant-wake fault", e));
          return null;
        });
        const verdict = parseWakeVerdict(raw);
        if (!verdict) return fail("try_again", 502);
        const recorded = await deps.recordVerdict(uid, today, { approved: verdict.approved, score: verdict.score, at: new Date(now).toISOString() });
        // The day was settled while the model ran (only possible past SETTLE_GRACE_MS): the approval did not count.
        if (verdict.approved && !recorded) return ok({ approved: false, reason: "Too late for today.", state: await state(settings) });
        return ok({ approved: verdict.approved, reason: verdict.reason, state: await state(settings) });
      }

      case "pay": {
        const settings = await deps.loadSettings(uid);
        if (!settings) return fail("not_set_up", 409);
        const cents = body.amountCents;
        if (typeof cents !== "number" || !Number.isInteger(cents) || cents <= 0) return fail("invalid_input", 400);
        await state(settings); // settle first, so a miss that is due counts toward what can be paid
        // More than is owed right now (usually a stale screen): a distinct code, so the app does not blame the settings.
        if (!(await deps.addPayment(uid, cents))) return fail("nothing_owed", 409);
        return ok(await state(settings));
      }

      default:
        return fail("invalid_input", 400);
    }
  } catch (err) {
    console.error("myoquant-wake", err);
    return fail("try_again", 502);
  }
}

/** Reads the body as text, refusing it (null) once it passes maxBytes, without buffering the rest. */
async function readCapped(req: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { all.set(c, offset); offset += c.byteLength; }
  return new TextDecoder().decode(all);
}
