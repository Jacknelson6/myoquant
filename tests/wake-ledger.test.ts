import assert from "node:assert/strict";
import test from "node:test";
import { owedCents, SETTLE_GRACE_MS, settleMisses, streak } from "../src/lib/wake/ledger.ts";
import type { WakeDay, WakeSettings } from "../src/lib/wake/types.ts";

const s: WakeSettings = {
  enabled: true, timezone: "UTC", schedule: [null, "06:30", "06:30", "06:30", "06:30", "06:30", null],
  graceMinutes: 15, stakeCents: 500, recipientName: "Claire", payUrl: "https://venmo.com/u/claire",
  targets: ["coffee"], offDates: [], activeFrom: "2026-12-07", rulesFrom: null, // a Monday
};
const day = (localDate: string, status: WakeDay["status"], stakeCents = 500): WakeDay =>
  ({ localDate, target: "coffee", status, approvedAt: null, stakeCents, matchScore: null, attempts: 1, deadlineAt: null, faultedAt: null });
const at = (d: string, hhmm: string) => Date.parse(`${d}T${hhmm}:00Z`);
const dates = (settled: { date: string }[]) => settled.map(x => x.date);

test("settles scheduled past mornings that have no row or are still pending", () => {
  const now = at("2026-12-10", "07:00"); // Thursday, past today's 06:45 deadline
  assert.deepEqual(dates(settleMisses(s, [day("2026-12-08", "approved"), day("2026-12-09", "pending")], now)), ["2026-12-07", "2026-12-09", "2026-12-10"]);
});

test("today is not settled before its deadline; off, approved and existing misses are skipped", () => {
  const now = at("2026-12-10", "06:40");
  const days = [day("2026-12-07", "missed"), day("2026-12-08", "approved")];
  assert.deepEqual(dates(settleMisses({ ...s, offDates: ["2026-12-09"] }, days, now)), []);
});

test("nothing settles before activeFrom or while disabled", () => {
  assert.deepEqual(dates(settleMisses({ ...s, activeFrom: "2026-12-20" }, [], at("2026-12-10", "09:00"))), []);
  assert.deepEqual(dates(settleMisses({ ...s, enabled: false }, [], at("2026-12-10", "09:00"))), []);
});

test("owed uses the stake recorded on each miss, minus payments, never below zero", () => {
  const days = [day("2026-12-07", "missed", 500), day("2026-12-08", "missed", 1000), day("2026-12-09", "approved")];
  assert.equal(owedCents(days, 0), 1500);
  assert.equal(owedCents(days, 500), 1000);
  assert.equal(owedCents(days, 5000), 0);
});

test("streak counts consecutive approved scheduled mornings; an open today does not break it", () => {
  const days = [day("2026-12-07", "missed"), day("2026-12-08", "approved"), day("2026-12-09", "approved")];
  assert.equal(streak(s, days, at("2026-12-10", "06:00")), 2);
  assert.equal(streak(s, [...days, day("2026-12-10", "approved")], at("2026-12-10", "06:20")), 3);
  assert.equal(streak(s, days, at("2026-12-10", "08:00")), 0, "today's deadline passed without approval");
});

test("a pending row with a past fixed deadline settles even when its weekday is now unscheduled or the feature is off", () => {
  const pending: WakeDay = { ...day("2026-12-09", "pending"), deadlineAt: at("2026-12-09", "06:45") };
  const unscheduled = { ...s, schedule: [null, "06:30", "06:30", null, "06:30", "06:30", null], rulesFrom: "2026-12-10" };
  const now = at("2026-12-09", "07:00");
  assert.deepEqual(dates(settleMisses(unscheduled, [day("2026-12-07", "approved"), day("2026-12-08", "approved"), pending], now)), ["2026-12-09"]);
  assert.deepEqual(dates(settleMisses({ ...s, enabled: false }, [pending], now)), ["2026-12-09"]);
  assert.deepEqual(dates(settleMisses(unscheduled, [pending], at("2026-12-09", "06:40"))), [], "not before the fixed deadline");
});

test("a date with no row settles only on or after rulesFrom", () => {
  const now = at("2026-12-10", "07:00");
  const withRules = { ...s, rulesFrom: "2026-12-09" };
  assert.deepEqual(dates(settleMisses(withRules, [], now)), ["2026-12-09", "2026-12-10"], "12-07 and 12-08 are before rulesFrom");
  assert.deepEqual(dates(settleMisses(withRules, [day("2026-12-08", "pending")], now)), ["2026-12-08", "2026-12-09", "2026-12-10"], "a pending row before rulesFrom still settles");
});

test("a day settles only once its deadline is more than SETTLE_GRACE_MS in the past", () => {
  assert.equal(SETTLE_GRACE_MS, 60_000);
  const deadline = at("2026-12-07", "06:45");
  const pending: WakeDay = { ...day("2026-12-07", "pending"), deadlineAt: deadline };
  assert.deepEqual(dates(settleMisses(s, [pending], deadline + SETTLE_GRACE_MS)), [], "fixed deadline, inside the margin");
  assert.deepEqual(dates(settleMisses(s, [pending], deadline + SETTLE_GRACE_MS + 1)), ["2026-12-07"]);
  assert.deepEqual(dates(settleMisses(s, [], deadline + SETTLE_GRACE_MS)), [], "no row, inside the margin");
  assert.deepEqual(dates(settleMisses(s, [], deadline + SETTLE_GRACE_MS + 1)), ["2026-12-07"]);
});

test("a pending row whose model check faulted settles off, owes nothing and keeps the streak", () => {
  const faulted: WakeDay = { ...day("2026-12-08", "pending", 500), deadlineAt: at("2026-12-08", "06:45"), faultedAt: "2026-12-08T06:40:00.000Z" };
  const plain: WakeDay = { ...day("2026-12-09", "pending", 500), deadlineAt: at("2026-12-09", "06:45") };
  assert.deepEqual(settleMisses(s, [day("2026-12-07", "approved"), faulted, plain], at("2026-12-09", "07:00")),
    [{ date: "2026-12-08", status: "off" }, { date: "2026-12-09", status: "missed" }]);
  const settled = [day("2026-12-07", "approved"), { ...faulted, status: "off" as const, stakeCents: 0 }, day("2026-12-09", "approved")];
  assert.equal(owedCents(settled, 0), 0);
  assert.equal(streak(s, settled, at("2026-12-10", "06:00")), 2, "the excused morning neither counts nor breaks the streak");
});
