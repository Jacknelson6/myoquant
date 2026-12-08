import assert from "node:assert/strict";
import test from "node:test";
import { handleRequest, MAX_CHECKS_PER_DAY, type WakeDeps } from "../supabase/functions/myoquant-wake/handler.ts";
import { pickTarget } from "../src/lib/wake/target.ts";
import { WAKE_ERRORS } from "../src/components/wake/use-wake.ts";
import type { WakeDay, WakeSettings } from "../src/lib/wake/types.ts";

const SETTINGS: WakeSettings = {
  enabled: true, timezone: "UTC", schedule: [null, "06:30", "06:30", "06:30", "06:30", "06:30", null],
  graceMinutes: 15, stakeCents: 500, recipientName: "Claire", payUrl: "https://venmo.com/u/claire",
  targets: ["a cup of coffee"], offDates: [], activeFrom: "2026-12-07", rulesFrom: "2026-12-07",
};
const INPUT = Object.fromEntries(Object.entries(SETTINGS).filter(([k]) => k !== "activeFrom" && k !== "rulesFrom")) as Omit<WakeSettings, "activeFrom" | "rulesFrom">;
const IMAGE = "data:image/jpeg;base64,AAAA";
const jev = (matches: number) => ({ answers: { matches: { noul: matches }, screen: { noul: 0.02 }, why: { choice: matches > 0.7 ? "shows_target" : "different_object" } } });
const row = (localDate: string, status: WakeDay["status"], over: Partial<WakeDay> = {}): WakeDay =>
  ({ localDate, target: "a cup of coffee", status, approvedAt: null, stakeCents: status === "missed" ? 500 : 0, matchScore: null, attempts: 1, deadlineAt: null, faultedAt: null, ...over });

/** In-memory store whose operations apply the same guards as the Task 6 SQL (see the wake_* functions in the migration). */
function deps(over: Omit<Partial<WakeDeps>, "now"> & { now?: number; settings?: WakeSettings | null; days?: WakeDay[]; paid?: number } = {}) {
  const { now, settings, days, paid, ...rest } = over;
  const store = { settings: settings === undefined ? SETTINGS : settings, days: [...(days ?? [])], paid: paid ?? 0, calls: 0, now: now ?? Date.parse("2026-12-08T06:40:00Z") };
  const find = (date: string) => store.days.find(x => x.localDate === date);
  const missed = () => store.days.reduce((sum, x) => sum + (x.status === "missed" ? x.stakeCents : 0), 0);
  const d: WakeDeps = {
    allowedOrigins: [], model: "typesafe/jev-1.14", targetSecret: "test-secret", now: () => store.now,
    getUser: async () => ({ id: "user-1" }), getClaims: async () => ({}),
    loadSettings: async () => store.settings, saveSettings: async (_u, s) => { store.settings = s; },
    loadDays: async (_u, since) => store.days.filter(x => x.localDate >= since).map(x => ({ ...x })),
    claimCheck: async (_u, day) => {
      const cur = find(day.localDate);
      if (!cur) { const r = row(day.localDate, "pending", { target: day.target, deadlineAt: day.deadlineAt, stakeCents: day.stakeCents, attempts: 1 }); store.days.push(r); return { ...r }; }
      if (cur.status !== "pending" || cur.attempts >= MAX_CHECKS_PER_DAY) return null;
      cur.attempts++;
      return { ...cur };
    },
    recordVerdict: async (_u, date, v) => {
      const cur = find(date);
      if (cur?.status !== "pending") return false;
      cur.matchScore = v.score;
      if (v.approved) { cur.status = "approved"; cur.approvedAt = v.at; }
      return true;
    },
    settleMissed: async (_u, rows) => {
      for (const r of rows) {
        const cur = find(r.localDate);
        if (!cur) store.days.push(row(r.localDate, "missed", { target: r.target, stakeCents: r.stakeCents, deadlineAt: r.deadlineAt, attempts: 0 }));
        else if (cur.status === "pending" && cur.faultedAt) { cur.status = "off"; cur.stakeCents = 0; }
        else if (cur.status === "pending") { cur.status = "missed"; if (cur.deadlineAt === null) cur.stakeCents = r.stakeCents; }
      }
    },
    markFault: async (_u, date) => { const cur = find(date); if (cur?.status !== "pending") return false; cur.faultedAt = new Date(store.now).toISOString(); return true; },
    ensurePending: async (_u, day) => { if (!find(day.localDate)) store.days.push(row(day.localDate, "pending", { target: day.target, deadlineAt: day.deadlineAt, stakeCents: day.stakeCents, attempts: 0 })); },
    missedCents: async () => missed(),
    paidCents: async () => store.paid,
    addPayment: async (_u, c) => { if (c > missed() - store.paid) return false; store.paid += c; return true; },
    classify: async () => { store.calls++; return jev(0.93); },
    ...rest,
  };
  return { d, store };
}
const post = (body: unknown, token = "t") => new Request("https://x/functions/v1/myoquant-wake", {
  method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body),
});

test("rejects missing tokens and OAuth client tokens", async () => {
  const { d } = deps();
  assert.equal((await handleRequest(post({ action: "state" }, ""), d)).status, 401);
  assert.equal((await handleRequest(post({ action: "state" }), { ...d, getClaims: async () => ({ client_id: "x" }) })).status, 403);
});

test("state settles past misses with the current stake and reports owed, today and streak", async () => {
  const { d, store } = deps({ now: Date.parse("2026-12-09T07:00:00Z"), days: [row("2026-12-08", "approved", { matchScore: 0.9 })] });
  const res = await handleRequest(post({ action: "state" }), d);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(store.days.filter(x => x.status === "missed").map(x => [x.localDate, x.stakeCents]), [["2026-12-07", 500], ["2026-12-09", 500]]);
  assert.equal(body.owedCents, 1000);
  assert.equal(body.today.date, "2026-12-09");
  assert.equal(body.today.status, "missed");
});

test("state before setup returns settings null", async () => {
  const { d } = deps({ settings: null });
  assert.equal((await (await handleRequest(post({ action: "state" }), d)).json()).settings, null);
});

test("check approves inside the window, records the day, and stores no image", async () => {
  const { d, store } = deps();
  const body = await (await handleRequest(post({ action: "check", image: IMAGE }), d)).json();
  assert.equal(body.approved, true);
  const today = store.days.find(x => x.localDate === "2026-12-08")!;
  assert.equal(today.status, "approved"); assert.equal(today.target, "a cup of coffee"); assert.equal(today.attempts, 1);
  assert.ok(!JSON.stringify(store).includes("base64"));
});

test("check refuses too early, too late, off days and over the daily cap, without calling the model", async () => {
  for (const [now, code] of [["2026-12-08T05:30:00Z", "too_early"], ["2026-12-08T06:46:00Z", "too_late"], ["2026-12-06T06:40:00Z", "not_scheduled"]] as const) {
    const { d, store } = deps({ now: Date.parse(now) });
    assert.equal((await (await handleRequest(post({ action: "check", image: IMAGE }), d)).json()).error, code);
    assert.equal(store.calls, 0);
  }
  const { d, store } = deps({ days: [row("2026-12-08", "pending", { attempts: 30 })] });
  assert.equal((await handleRequest(post({ action: "check", image: IMAGE }), d)).status, 429);
  assert.equal(store.calls, 0);
  assert.equal(store.days[0].attempts, 30);
});

test("a model failure or refusal is try_again and leaves the day pending", async () => {
  const { d, store } = deps({ classify: async () => { throw new Error("timeout"); } });
  const res = await handleRequest(post({ action: "check", image: IMAGE }), d);
  assert.equal(res.status, 502); assert.equal((await res.json()).error, "try_again");
  assert.equal(store.days.find(x => x.localDate === "2026-12-08")?.status, "pending");
});

test("a rejected photo returns the reason and stays pending", async () => {
  const { d, store } = deps({ classify: async () => jev(0.1) });
  const body = await (await handleRequest(post({ action: "check", image: IMAGE }), d)).json();
  assert.equal(body.approved, false); assert.equal(body.reason, "That's not it. Find the real thing.");
  assert.equal(store.days[0].status, "pending");
});

test("check rejects a non-jpeg or oversized image", async () => {
  const { d } = deps();
  assert.equal((await handleRequest(post({ action: "check", image: "data:image/png;base64,AA" }), d)).status, 400);
  assert.equal((await handleRequest(post({ action: "check", image: IMAGE + "A".repeat(1_500_001) }), d)).status, 400);
});

test("a body past the cap is refused, with or without a declared length", async () => {
  const { d } = deps();
  const big = "x".repeat(1_600_000);
  const declared = new Request("https://x/functions/v1/myoquant-wake", {
    method: "POST", headers: { authorization: "Bearer t", "content-length": String(big.length) }, body: big,
  });
  assert.equal((await handleRequest(declared, d)).status, 400);
  const stream = new ReadableStream<Uint8Array>({
    start(c) { for (let i = 0; i < 4; i++) c.enqueue(new TextEncoder().encode(big.slice(0, 500_000))); c.close(); },
  });
  const chunked = new Request("https://x/functions/v1/myoquant-wake", {
    method: "POST", headers: { authorization: "Bearer t" }, body: stream, duplex: "half",
  } as RequestInit);
  assert.equal((await handleRequest(chunked, d)).status, 400);
});

test("first save sets activeFrom to tomorrow; later saves keep it; a new off date is refused once its window opened", async () => {
  const input = INPUT;
  const first = deps({ settings: null });
  await handleRequest(post({ action: "save_settings", settings: input }), first.d);
  assert.equal(first.store.settings?.activeFrom, "2026-12-09");

  const later = deps();
  await handleRequest(post({ action: "save_settings", settings: { ...input, stakeCents: 1000 } }), later.d);
  assert.equal(later.store.settings?.activeFrom, "2026-12-07"); assert.equal(later.store.settings?.stakeCents, 1000);

  const res = await handleRequest(post({ action: "save_settings", settings: { ...input, offDates: ["2026-12-08"] } }), later.d);
  assert.equal(res.status, 409);
  const ok = await handleRequest(post({ action: "save_settings", settings: { ...input, offDates: ["2026-12-09"] } }), later.d);
  assert.equal(ok.status, 200);
});

test("pay records a payment up to the owed amount", async () => {
  const { d, store } = deps({ days: [row("2026-12-07", "missed")] });
  const over = await handleRequest(post({ action: "pay", amountCents: 600 }), d);
  assert.equal(over.status, 409); assert.equal((await over.json()).error, "nothing_owed");
  const body = await (await handleRequest(post({ action: "pay", amountCents: 500 }), d)).json();
  assert.equal(store.paid, 500); assert.equal(body.owedCents, 0);
});

const missedRows = (days: WakeDay[]) => days.filter(x => x.status === "missed").map(x => [x.localDate, x.stakeCents]).sort();
const save = (d: WakeDeps, settings: unknown) => handleRequest(post({ action: "save_settings", settings }), d);
const at = (iso: string) => Date.parse(iso);

test("finding 1: re-enabling after a disabled stretch backfills no misses", async () => {
  const { d, store } = deps({ now: at("2026-12-08T05:00:00Z"), settings: { ...SETTINGS, enabled: false, activeFrom: "2026-12-01", rulesFrom: "2026-12-01" } });
  assert.equal((await save(d, { ...INPUT, enabled: true })).status, 200);
  assert.deepEqual(missedRows(store.days), []);
  assert.equal(store.settings?.rulesFrom, "2026-12-08", "today's window had not opened, so today counts");
  store.now = at("2026-12-08T07:00:00Z");
  await handleRequest(post({ action: "state" }), d);
  assert.deepEqual(missedRows(store.days), [["2026-12-08", 500]]);
});

test("finding 2: adding weekdays creates no misses for their past dates", async () => {
  const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07"].map(x => row(x, "approved"));
  const { d, store } = deps({ now: at("2026-12-08T05:00:00Z"), settings: { ...SETTINGS, activeFrom: "2026-12-01", rulesFrom: "2026-12-01" }, days });
  assert.equal((await save(d, { ...INPUT, schedule: Array(7).fill("06:30") })).status, 200);
  assert.deepEqual(missedRows(store.days), [], "Sat 12-05 and Sun 12-06 were not scheduled at the time");
});

test("finding 3: lowering the stake after a missed deadline still records the miss at the old stake", async () => {
  const { d, store } = deps({ now: at("2026-12-08T07:00:00Z"), days: [row("2026-12-07", "approved")] });
  assert.equal((await save(d, { ...INPUT, stakeCents: 100 })).status, 200);
  assert.deepEqual(missedRows(store.days), [["2026-12-08", 500]]);
  assert.equal(store.settings?.stakeCents, 100);
});

test("finding 4: moving today's wake time later or turning today off cannot dodge today's miss", async () => {
  const variants: [string, unknown][] = [
    ["later wake time", { ...INPUT, schedule: [null, "06:30", "08:00", "06:30", "06:30", "06:30", null] }],
    ["unscheduled today", { ...INPUT, schedule: [null, "06:30", null, "06:30", "06:30", "06:30", null] }],
    ["disabled", { ...INPUT, enabled: false }],
  ];
  for (const [name, settings] of variants) {
    for (const savedAt of ["2026-12-08T06:40:00Z", "2026-12-08T07:00:00Z"]) { // window open, and deadline passed
      const { d, store } = deps({ now: at(savedAt), days: [row("2026-12-07", "approved")] });
      assert.equal((await save(d, settings)).status, 200, name);
      assert.equal(store.settings?.rulesFrom, "2026-12-09", `${name}: new rules start tomorrow`);
      store.now = at("2026-12-08T07:10:00Z");
      const state = await (await handleRequest(post({ action: "state" }), d)).json();
      assert.equal(state.today.status, "missed", `${name} saved at ${savedAt}`);
      assert.deepEqual(missedRows(store.days), [["2026-12-08", 500]], name);
      assert.equal((await (await handleRequest(post({ action: "check", image: IMAGE }), d)).json()).error, "too_late", name);
      assert.equal(store.calls, 0);
    }
  }
});

test("finding 4: after a mid-window wake time change, today is still judged by the old deadline", async () => {
  const { d, store } = deps({ now: at("2026-12-08T06:40:00Z"), days: [row("2026-12-07", "approved")] });
  await save(d, { ...INPUT, schedule: [null, "06:30", "08:00", "06:30", "06:30", "06:30", null] });
  store.now = at("2026-12-08T06:44:00Z"); // the new 08:00 window has not opened, the old one is still open
  const body = await (await handleRequest(post({ action: "check", image: IMAGE }), d)).json();
  assert.equal(body.approved, true);
  assert.equal(store.days.find(x => x.localDate === "2026-12-08")?.status, "approved");
});

test("finding 5: a check on a day already recorded missed is too_late and the row stays missed", async () => {
  const { d, store } = deps({ days: [row("2026-12-08", "missed", { attempts: 2 })] });
  assert.equal((await (await handleRequest(post({ action: "check", image: IMAGE }), d)).json()).error, "too_late");
  assert.deepEqual(store.days, [row("2026-12-08", "missed", { attempts: 2 })]);
  assert.equal(store.calls, 0);
});

test("finding 6: a rejected verdict or a stale second claim never downgrades an approved row", async () => {
  // A second request read the day before the first approved it; its claim fails because the row is no longer pending.
  const approved = row("2026-12-08", "approved", { matchScore: 0.95, approvedAt: "2026-12-08T06:35:00.000Z" });
  const stale = deps({ days: [approved] });
  const realLoad = stale.d.loadDays;
  stale.d.loadDays = async (u, since) => since === "2026-12-08" ? [] : realLoad(u, since);
  const res = await handleRequest(post({ action: "check", image: IMAGE }), stale.d);
  assert.equal(res.status, 409); assert.equal((await res.json()).error, "too_late", "the reload cannot see the row either");
  assert.deepEqual(stale.store.days, [approved]);
  assert.equal(stale.store.calls, 0);

  // Same race, but the reload after the failed claim sees the approval: the same answer as an approved pre-check.
  const once = deps({ days: [row("2026-12-07", "approved"), approved] });
  const load = once.d.loadDays;
  let first = true;
  once.d.loadDays = async (u, since) => { if (since === "2026-12-08" && first) { first = false; return []; } return load(u, since); };
  const done = await handleRequest(post({ action: "check", image: IMAGE }), once.d);
  assert.equal(done.status, 200);
  const doneBody = await done.json();
  assert.equal(doneBody.approved, true); assert.equal(doneBody.reason, "Already done today.");
  assert.deepEqual(once.store.days.find(x => x.localDate === "2026-12-08"), approved);
  assert.equal(once.store.calls, 0);

  // Two checks in flight: the other one approves while this one's model call runs, then this one is rejected.
  const racing = deps();
  racing.d.classify = async () => {
    const cur = racing.store.days.find(x => x.localDate === "2026-12-08")!;
    Object.assign(cur, { status: "approved", matchScore: 0.95, approvedAt: "2026-12-08T06:39:00.000Z" });
    return jev(0.1);
  };
  const body = await (await handleRequest(post({ action: "check", image: IMAGE }), racing.d)).json();
  assert.equal(body.approved, false);
  const after = racing.store.days.find(x => x.localDate === "2026-12-08")!;
  assert.equal(after.status, "approved"); assert.equal(after.matchScore, 0.95);
});

test("finding 7: owed counts misses and payments older than the 60-day window", async () => {
  const { d, store } = deps({ days: [row("2026-08-03", "missed"), row("2026-12-07", "approved")], paid: 500 });
  assert.equal((await (await handleRequest(post({ action: "state" }), d)).json()).owedCents, 0, "the old miss is paid off");
  store.now = at("2026-12-08T07:00:00Z");
  assert.equal((await (await handleRequest(post({ action: "state" }), d)).json()).owedCents, 500, "today's new miss is owed in full");
});

test("finding 9: pay before setup is not_set_up; a payment above owed is refused", async () => {
  const { d } = deps({ settings: null });
  const res = await handleRequest(post({ action: "pay", amountCents: 500 }), d);
  assert.equal(res.status, 409); assert.equal((await res.json()).error, "not_set_up");
  const refused = deps({ addPayment: async () => false, days: [row("2026-12-07", "missed")] });
  const res2 = await handleRequest(post({ action: "pay", amountCents: 500 }), refused.d);
  assert.equal(res2.status, 409); assert.equal((await res2.json()).error, "nothing_owed");
  assert.equal(WAKE_ERRORS.nothing_owed, "Couldn't mark that paid. Refresh and try again.");
  assert.equal((await handleRequest(post({ action: "pay", amountCents: 0 }), refused.d)).status, 400, "a bad amount is still invalid_input");
});

test("round 2: a stake edit mid-window never reprices today's miss", async () => {
  for (const stakeCents of [100, 1000]) {
    const { d, store } = deps({ now: at("2026-12-08T06:40:00Z"), days: [row("2026-12-07", "approved")] });
    assert.equal((await save(d, { ...INPUT, stakeCents })).status, 200);
    store.now = at("2026-12-08T07:00:00Z");
    await handleRequest(post({ action: "state" }), d);
    assert.deepEqual(missedRows(store.days), [["2026-12-08", 500]], `saved ${stakeCents}`);
  }
  // A check first creates the row at the stake in force, and a later edit does not move it either.
  const { d, store } = deps({ classify: async () => jev(0.1), days: [row("2026-12-07", "approved")] });
  await handleRequest(post({ action: "check", image: IMAGE }), d);
  assert.equal((await save(d, { ...INPUT, stakeCents: 2000 })).status, 200);
  store.now = at("2026-12-08T07:00:00Z");
  await handleRequest(post({ action: "state" }), d);
  assert.deepEqual(missedRows(store.days), [["2026-12-08", 500]]);
});

test("round 2: a state settle during the model call, within the settle margin, does not turn an on-time approval into a miss", async () => {
  const { d, store } = deps({ now: at("2026-12-08T06:44:30Z"), days: [row("2026-12-07", "approved")] });
  d.classify = async () => {
    await handleRequest(post({ action: "state" }), { ...d, now: () => at("2026-12-08T06:45:30Z") });
    return jev(0.93);
  };
  const body = await (await handleRequest(post({ action: "check", image: IMAGE }), d)).json();
  assert.equal(body.approved, true);
  assert.equal(store.days.find(x => x.localDate === "2026-12-08")?.status, "approved");
});

test("round 2: an approval that lands after the day was settled says it was too late", async () => {
  const { d, store } = deps({ now: at("2026-12-08T06:44:30Z"), days: [row("2026-12-07", "approved")] });
  d.classify = async () => {
    await handleRequest(post({ action: "state" }), { ...d, now: () => at("2026-12-08T06:47:00Z") });
    return jev(0.93);
  };
  const body = await (await handleRequest(post({ action: "check", image: IMAGE }), d)).json();
  assert.equal(body.approved, false); assert.equal(body.reason, "Too late for today.");
  assert.equal(store.days.find(x => x.localDate === "2026-12-08")?.status, "missed");
});

const upstream = (status: number) => Object.assign(new Error("note_check_unavailable"), { name: "OpenRouterError", status });

test("an upstream model fault (timeout, 5xx, no key) is try_again and marks the day so it settles off, not missed", async () => {
  for (const status of [0, 500, 503]) {
    const { d, store } = deps({ classify: async () => { throw upstream(status); }, days: [row("2026-12-07", "approved")] });
    const res = await handleRequest(post({ action: "check", image: IMAGE }), d);
    assert.equal(res.status, 502); assert.equal((await res.json()).error, "try_again");
    const today = store.days.find(x => x.localDate === "2026-12-08")!;
    assert.equal(today.status, "pending"); assert.ok(today.faultedAt, `status ${status} is a fault`);
    store.now = at("2026-12-08T07:00:00Z");
    const state = await (await handleRequest(post({ action: "state" }), d)).json();
    assert.equal(state.today.status, "off"); assert.equal(state.owedCents, 0);
    assert.deepEqual(missedRows(store.days), []);
    assert.equal(store.days.find(x => x.localDate === "2026-12-08")?.stakeCents, 0);
  }
});

test("a 4xx, a refusal or an unreadable answer is try_again but never excuses the morning", async () => {
  const failures: (() => Promise<unknown>)[] = [
    async () => { throw upstream(400); }, async () => { throw upstream(422); },
    async () => ({ answers: { matches: { type: "refusal" } } }), async () => ({ junk: true }),
  ];
  for (const classify of failures) {
    const { d, store } = deps({ classify, days: [row("2026-12-07", "approved")] });
    assert.equal((await (await handleRequest(post({ action: "check", image: IMAGE }), d)).json()).error, "try_again");
    assert.equal(store.days.find(x => x.localDate === "2026-12-08")?.faultedAt, null);
    store.now = at("2026-12-08T07:00:00Z");
    await handleRequest(post({ action: "state" }), d);
    assert.deepEqual(missedRows(store.days), [["2026-12-08", 500]]);
  }
});

test("a fault on an earlier try does not stop a later approval", async () => {
  let fail = true;
  const { d, store } = deps({ classify: async () => { if (fail) { fail = false; throw upstream(502); } return jev(0.93); } });
  await handleRequest(post({ action: "check", image: IMAGE }), d);
  const body = await (await handleRequest(post({ action: "check", image: IMAGE }), d)).json();
  assert.equal(body.approved, true);
  assert.equal(store.days.find(x => x.localDate === "2026-12-08")?.status, "approved");
});

test("state hides today's target until the window opens, then shows the server-seeded pick", async () => {
  const targets = ["a cup of coffee", "a full glass of water", "the sky, from outside", "running shoes on your feet"];
  const { d, store } = deps({ now: at("2026-12-08T05:59:00Z"), settings: { ...SETTINGS, targets }, days: [row("2026-12-07", "approved")] });
  const early = await (await handleRequest(post({ action: "state" }), d)).json();
  assert.equal(early.today.status, "open"); assert.equal(early.today.target, null);
  assert.equal(early.today.opensAt, at("2026-12-08T06:00:00Z"));
  store.now = at("2026-12-08T06:00:00Z");
  const open = await (await handleRequest(post({ action: "state" }), d)).json();
  assert.equal(open.today.target, pickTarget("test-secret:user-1", "2026-12-08", targets));
  // The browser knows only the user id: its guesses must not line up with the server's picks.
  const days = Array.from({ length: 14 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
  assert.notDeepEqual(days.map(x => pickTarget("test-secret:user-1", x, targets)), days.map(x => pickTarget("user-1", x, targets)));
  // The check photographs the same target the state showed.
  await handleRequest(post({ action: "check", image: IMAGE }), d);
  assert.equal(store.days.find(x => x.localDate === "2026-12-08")?.target, open.today.target);
});
