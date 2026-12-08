import assert from "node:assert/strict";
import test from "node:test";
import { pickTarget, PRESET_TARGETS } from "../src/lib/wake/target.ts";
import { parseSettingsInput } from "../src/lib/wake/settings.ts";

test("the pick is stable for a user and day, and varies across days", () => {
  const t = ["a", "b", "c", "d"];
  assert.equal(pickTarget("user-1", "2026-12-08", t), pickTarget("user-1", "2026-12-08", t));
  const week = new Set(Array.from({ length: 14 }, (_, i) => pickTarget("user-1", `2026-12-${String(i + 1).padStart(2, "0")}`, t)));
  assert.ok(week.size > 1);
  assert.equal(pickTarget("user-1", "2026-12-08", []), null);
});

test("presets are short, non-empty and unique", () => {
  assert.equal(new Set(PRESET_TARGETS).size, PRESET_TARGETS.length);
  assert.ok(PRESET_TARGETS.every(p => p.length > 3 && p.length <= 60));
});

test("settings input: valid passes; bad timezone, times, stake, url or targets fail", () => {
  const ok = {
    enabled: true, timezone: "America/Chicago", schedule: [null, "06:30", "06:30", "06:30", "06:30", "06:30", "08:00"],
    graceMinutes: 15, stakeCents: 500, recipientName: "Claire", payUrl: "https://venmo.com/u/claire", targets: ["coffee"], offDates: [],
  };
  assert.ok(parseSettingsInput(ok));
  assert.equal(parseSettingsInput({ ...ok, timezone: "Mars/Base" }), null);
  assert.equal(parseSettingsInput({ ...ok, schedule: ["25:00", null, null, null, null, null, null] }), null);
  assert.equal(parseSettingsInput({ ...ok, schedule: [null] }), null);
  assert.equal(parseSettingsInput({ ...ok, stakeCents: 0 }), null);
  assert.equal(parseSettingsInput({ ...ok, payUrl: "javascript:alert(1)" }), null);
  assert.equal(parseSettingsInput({ ...ok, targets: [] }), null);
  assert.equal(parseSettingsInput({ ...ok, graceMinutes: 120 }), null);
  assert.equal(parseSettingsInput({ ...ok, activeFrom: "2026-01-01" }), null, "activeFrom is server-owned");
  assert.equal(parseSettingsInput({ ...ok, rulesFrom: "2026-01-01" }), null, "rulesFrom is server-owned");
});
