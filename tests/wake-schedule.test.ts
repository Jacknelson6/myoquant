import assert from "node:assert/strict";
import test from "node:test";
import { addDays, deadlineFor, localDateIn, nextWindowAfter, weekdayOf, windowOpensAt, zonedToUtc } from "../src/lib/wake/schedule.ts";
import type { WakeSettings } from "../src/lib/wake/types.ts";

const base: WakeSettings = {
  enabled: true, timezone: "America/Chicago", schedule: [null, "06:30", "06:30", "06:30", "06:30", "06:30", "08:00"],
  graceMinutes: 15, stakeCents: 500, recipientName: "Claire", payUrl: "https://venmo.com/u/claire",
  targets: ["energy drink or pre-workout"], offDates: [], activeFrom: "2026-12-01", rulesFrom: null,
};

test("localDateIn uses the user's timezone, not UTC", () => {
  // 2026-12-08 03:00 UTC is still Dec 7 in Chicago (UTC-6).
  assert.equal(localDateIn("America/Chicago", Date.UTC(2026, 11, 8, 3, 0)), "2026-12-07");
  assert.equal(localDateIn("UTC", Date.UTC(2026, 11, 8, 3, 0)), "2026-12-08");
});

test("addDays and weekdayOf work across month and year ends", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");
  assert.equal(weekdayOf("2026-12-08"), 2); // Tuesday
});

test("zonedToUtc handles standard time and the DST jump", () => {
  assert.equal(zonedToUtc("2026-12-08", "06:30", "America/Chicago"), Date.UTC(2026, 11, 8, 12, 30)); // CST, UTC-6
  assert.equal(zonedToUtc("2026-07-08", "06:30", "America/Chicago"), Date.UTC(2026, 6, 8, 11, 30));  // CDT, UTC-5
  assert.equal(zonedToUtc("2027-03-14", "06:30", "America/Chicago"), Date.UTC(2027, 2, 14, 11, 30)); // the day DST starts
});

test("deadline is wake time plus grace on a scheduled day", () => {
  assert.equal(deadlineFor(base, "2026-12-08"), Date.UTC(2026, 11, 8, 12, 45));
  assert.equal(windowOpensAt(base, "2026-12-08"), Date.UTC(2026, 11, 8, 12, 0));
});

test("no deadline when off: unscheduled weekday, off date, before activeFrom, disabled", () => {
  assert.equal(deadlineFor(base, "2026-12-06"), null); // Sunday is null
  assert.equal(deadlineFor({ ...base, offDates: ["2026-12-08"] }, "2026-12-08"), null);
  assert.equal(deadlineFor(base, "2026-11-30"), null);
  assert.equal(deadlineFor({ ...base, activeFrom: null }, "2026-12-08"), null);
  assert.equal(deadlineFor({ ...base, enabled: false }, "2026-12-08"), null);
});

test("nextWindowAfter finds the first scheduled check after a date", () => {
  const fresh = { ...base, activeFrom: "2026-12-10" };
  assert.deepEqual(nextWindowAfter(fresh, "2026-12-09"), { date: "2026-12-10", opensAt: windowOpensAt(fresh, "2026-12-10") });
  // Saturday is scheduled, Sunday is not: from Saturday the next check is Monday.
  assert.equal(nextWindowAfter(base, "2026-12-12")?.date, "2026-12-14");
  assert.equal(nextWindowAfter({ ...base, offDates: ["2026-12-14"] }, "2026-12-12")?.date, "2026-12-15");
  assert.equal(nextWindowAfter({ ...base, enabled: false }, "2026-12-12"), null);
});
