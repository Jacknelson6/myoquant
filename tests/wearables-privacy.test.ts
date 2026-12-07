// Recovery data never reaches an AI system (Oura API agreement; spec #52): not through any AI connector tool, not in
// the AI weekly review input, and Sessions the AI connector starts are built without it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createAgentServer } from "../src/lib/agents/server.ts";
import { prepareChange } from "../src/lib/agents/domain.ts";
import { scopes } from "../src/lib/agents/schema.ts";
import type { AgentRepository, Snapshot } from "../src/lib/agents/types.ts";
import { buildReviewInput } from "../src/lib/review/input.ts";
import { READINESS_HOLD_REASON } from "../src/lib/training/engine/progression.ts";
import { NEUTRAL_HOLD_REASON, scrubRecoveryData } from "../src/lib/wearables/privacy.ts";
import { getExerciseById } from "../src/lib/exercises.ts";
import type { ReadinessSnapshot, RestCheckin } from "../src/lib/training/types.ts";
import { localDay } from "../src/lib/training/recovery.ts";
import { completeSlot, fixtureSnapshot, NOW } from "./fixtures.ts";

const READING: ReadinessSnapshot = { day: "2026-12-06", source: "oura", level: "low", score: 58, sleepMinutes: 310, hrvMs: 41, restingHr: 52, lowDays3: 1, lowDays7: 2 };
const MARKERS = [/"readiness"/, /\b58\b.*readiness|readiness.*\b58\b/, /Recovery is low today/, /sleepMinutes/, /hrvMs/, /lowDays/];

/** A synced account whose training log and in-progress workout carry recovery data, as the app saves them. */
function stateWithRecovery(): Snapshot {
  const state = fixtureSnapshot();
  completeSlot(state, 1);
  const meso = state.mesocycles[0];
  const record = meso.completedWorkouts![0];
  record.readiness = READING;
  record.exercises = record.exercises.map(e => ({ ...e, targetReason: READINESS_HOLD_REASON, engineNote: READINESS_HOLD_REASON }));
  state.history = state.history.map(h => ({ ...h, readiness: READING, exercises: h.exercises.map(e => ({ ...e, targetReason: READINESS_HOLD_REASON })) }));
  const slot = meso.workouts[1];
  state.preferences.activeWorkout = { ...slot, mesocycleId: meso.id, targetWeek: 1, startedAt: NOW, readiness: READING,
    exercises: slot.exercises.map(e => ({ ...e, targetReason: READINESS_HOLD_REASON, engineNote: READINESS_HOLD_REASON, sets: [] })) };
  return state;
}

test("scrubRecoveryData removes snapshots and the readiness Coach line, deeply, without touching anything else", () => {
  const input = { a: { readiness: READING, keep: 1, list: [{ readiness: READING, targetReason: READINESS_HOLD_REASON }, "x"] }, recoveryDays: [1], note: "Recovery is low today in my notes" };
  const out = scrubRecoveryData(input);
  assert.deepEqual(out, { a: { keep: 1, list: [{ targetReason: NEUTRAL_HOLD_REASON }, "x"] }, note: "Recovery is low today in my notes" });
  assert.ok("readiness" in input.a, "the input is not mutated");
});

test("a readiness snapshot built from the lifter's own check-in answers reaches the AI; an Oura one never does (ADR 0004)", () => {
  const mine: ReadinessSnapshot = { day: "2026-12-06", source: "checkin", level: "low", sleep: "poor", energy: "okay", lowDays3: 1, lowDays7: 1 };
  const out = scrubRecoveryData({ workout: { readiness: mine }, other: { readiness: READING } });
  assert.deepEqual(out, { workout: { readiness: mine }, other: {} });
  // A check-in snapshot never carries wearable numbers through, even if some were attached to it.
  const smuggled = scrubRecoveryData({ readiness: { ...mine, score: 58, sleepMinutes: 310, hrvMs: 41, restingHr: 52 } });
  assert.deepEqual(smuggled, { readiness: mine });
});

test("no AI connector tool returns recovery data", async () => {
  const state = stateWithRecovery();
  const repo: AgentRepository = {
    authenticate: async () => ({ userId: "user-1", credentialId: "c", scopes: [...scopes] }),
    snapshot: async () => structuredClone(state),
    preview: async (revision, change) => ({ ...change, id: crypto.randomUUID(), revision, expiresAt: new Date(NOW + 900_000).toISOString() }),
    apply: async () => ({ auditId: "a", revision: 1, summary: "s", replayed: false }),
    audit: async () => [],
    undoPreview: async () => { throw new Error("unused"); },
  };
  const server = createAgentServer(repo, { userId: "user-1", credentialId: "c", scopes: [...scopes] });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "privacy-test", version: "1.0.0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  try {
    const meso = state.mesocycles[0];
    const calls: [string, Record<string, unknown>][] = [
      ["get_active_workout", {}], ["get_mesocycle", { mesocycleId: meso.id, week: 1 }], ["get_workout_history", {}], ["get_analytics", {}],
      ["export_data", { section: "mesocycles" }], ["export_data", { section: "history" }], ["export_data", { section: "preferences" }],
      ["preview_change", { change: { action: "rename_routine", mesocycleId: meso.id, name: "Renamed" } }],
    ];
    for (const [name, args] of calls) {
      const res = await client.callTool({ name, arguments: args });
      const text = JSON.stringify(res);
      assert.ok(!res.isError, `${name} succeeded: ${text.slice(0, 200)}`);
      for (const m of MARKERS) assert.doesNotMatch(text, m, `${name} leaks ${m}`);
    }
  } finally {
    await client.close();
  }
});

test("the AI weekly review input carries no recovery data", () => {
  const state = stateWithRecovery();
  const input = JSON.stringify(buildReviewInput(state.mesocycles[0], 1, getExerciseById, state.profile!.volumeLandmarks));
  for (const m of MARKERS) assert.doesNotMatch(input, m);
});

test("the review input keeps the lifter's own rest day check-ins while Oura readings stay out", () => {
  const state = stateWithRecovery();
  const day = localDay(NOW - 1000);
  const checkin = { day, soreness: { Chest: 2 as const }, sleep: "poor" as const, energy: "run_down" as const, updatedAt: 1,
    readiness: READING } as RestCheckin; // a reading smuggled onto a check-in is still dropped
  const built = buildReviewInput(state.mesocycles[0], 1, getExerciseById, state.profile!.volumeLandmarks, null, undefined, [checkin]);
  assert.equal(built.restCheckins?.length, 1);
  assert.deepEqual({ ...built.restCheckins![0], weekday: undefined }, { day, weekday: undefined, sleep: "poor", energy: "run_down", soreness: { Chest: 2 } });
  const text = JSON.stringify(built);
  for (const m of MARKERS) assert.doesNotMatch(text, m);
});

test("a Session the AI connector starts is built without recovery data", () => {
  const state = fixtureSnapshot();
  const meso = state.mesocycles[0];
  const change = prepareChange(state, { action: "start_workout", mesocycleId: meso.id, workoutId: meso.workouts[0].id, week: 1 }, NOW);
  const text = JSON.stringify(change);
  assert.doesNotMatch(text, /"readiness"/);
  assert.doesNotMatch(text, /Recovery is low today/);
});
