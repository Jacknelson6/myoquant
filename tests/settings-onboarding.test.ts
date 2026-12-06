import assert from "node:assert/strict";
import { test } from "node:test";
import { VOLUME_DEFAULTS } from "../src/lib/volume-defaults.ts";
import { DEFAULT_WEIGHT_UNIT, landmarksWithDefaults, nameSaveResult } from "../src/lib/settings-logic.ts";
import { exportBackupFile, type ExportEnv } from "../src/lib/export-backup.ts";

test("landmarks: missing or malformed muscles fall back to the defaults", () => {
  const stored = { Chest: { mv: 1, mev: 2, mav: 3, mrv: 4 }, Back: { mv: 1 } } as never;
  const merged = landmarksWithDefaults("intermediate", stored);
  assert.deepEqual(merged.Chest, { mv: 1, mev: 2, mav: 3, mrv: 4 });
  assert.deepEqual(merged.Back, VOLUME_DEFAULTS.intermediate.Back);
  assert.deepEqual(merged.Quads, VOLUME_DEFAULTS.intermediate.Quads);
  assert.deepEqual(landmarksWithDefaults("beginner", undefined), VOLUME_DEFAULTS.beginner);
});

test("one weight unit fallback", () => {
  assert.equal(DEFAULT_WEIGHT_UNIT, "kg");
});

test("empty name gives feedback and does not save", () => {
  assert.deepEqual(nameSaveResult("   "), { ok: false, error: "Enter a name to save it." });
  assert.deepEqual(nameSaveResult("  Sam "), { ok: true, name: "Sam" });
});

function env(over: Partial<ExportEnv> = {}) {
  const calls: string[] = [];
  const e: ExportEnv = {
    share: undefined,
    createUrl: () => (calls.push("create"), "blob:x"),
    revokeUrl: () => void calls.push("revoke"),
    attachAndClick: () => void calls.push("click"),
    later: (fn) => (calls.push("later"), fn()),
    ...over,
  };
  return { e, calls };
}

test("export uses the share sheet with a file when available", async () => {
  let shared: File | undefined;
  const { e } = env({ share: async (file) => { shared = file; return true; } });
  assert.equal(await exportBackupFile("{}", "b.json", e), "shared");
  assert.equal(shared?.name, "b.json");
});

test("export falls back to a download and revokes later", async () => {
  const { e, calls } = env({ share: async () => false });
  assert.equal(await exportBackupFile("{}", "b.json", e), "downloaded");
  assert.deepEqual(calls, ["create", "click", "later", "revoke"]);
});

test("cancelled share and failures do not report success", async () => {
  const abort = Object.assign(new Error("x"), { name: "AbortError" });
  assert.equal(await exportBackupFile("{}", "b.json", env({ share: async () => { throw abort; } }).e), "cancelled");
  assert.equal(await exportBackupFile("{}", "b.json", env({ createUrl: () => { throw new Error("no"); } }).e), "failed");
});
