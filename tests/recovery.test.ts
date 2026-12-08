// Recovery data (spec #52, slice 1): the pure signal, and the one rule it drives. Low recovery holds load through
// the shared lifecycle; it never adds work, and nothing changes without a usable, un-ignored reading.
import assert from "node:assert/strict";
import { test } from "node:test";
import { completeSession, prepareSession } from "../src/lib/training/lifecycle.ts";
import { READINESS_HOLD_REASON } from "../src/lib/training/engine/progression.ts";
import { dayBefore, hrvBaseline, levelFor, readinessHoldsLoad, readinessSnapshot, type RecoveryDay } from "../src/lib/training/recovery.ts";
import { getExerciseById } from "../src/lib/exercises.ts";
import type { Mesocycle, ReadinessSnapshot, UserProfile, WorkoutExercise, WorkoutSet } from "../src/lib/training/types.ts";
import { fixtureMesocycle, fixtureSnapshot, NOW } from "./fixtures.ts";

const TODAY = "2026-12-06";
const day = (d: string, f: Partial<RecoveryDay> = {}): RecoveryDay => ({ day: d, provider: "oura", ...f });

test("levels: thresholds, short sleep and the illness pattern", () => {
  assert.equal(levelFor(undefined), "none");
  assert.equal(levelFor(day(TODAY)), "none", "a row with no score and no sleep is no signal");
  assert.equal(levelFor(day(TODAY, { readinessScore: 54 })), "very_low");
  assert.equal(levelFor(day(TODAY, { readinessScore: 55 })), "low");
  assert.equal(levelFor(day(TODAY, { readinessScore: 64 })), "low");
  assert.equal(levelFor(day(TODAY, { readinessScore: 65 })), "normal");
  assert.equal(levelFor(day(TODAY, { readinessScore: 84 })), "normal");
  assert.equal(levelFor(day(TODAY, { readinessScore: 85 })), "good");
  assert.equal(levelFor(day(TODAY, { readinessScore: 90, sleepMinutes: 4 * 60 + 59 })), "low", "under 5 hours of sleep is low whatever the score");
  assert.equal(levelFor(day(TODAY, { readinessScore: 90, sleepMinutes: 300 })), "good");
  assert.equal(levelFor(day(TODAY, { sleepMinutes: 200 })), "low", "short sleep counts even without a score");
  assert.equal(levelFor(day(TODAY, { readinessScore: 80, tempDeviationC: 1.2, contributors: { resting_heart_rate: 40 } })), "very_low");
  assert.equal(levelFor(day(TODAY, { readinessScore: 80, tempDeviationC: 1.2, contributors: { resting_heart_rate: 70 } })), "normal", "fever needs a weak resting heart rate too");
});

test("snapshot: only today's row counts; missing, stale or unhealthy data is no snapshot", () => {
  assert.equal(readinessSnapshot([], TODAY), undefined);
  assert.equal(readinessSnapshot([day(dayBefore(TODAY, 1), { readinessScore: 40 })], TODAY), undefined, "yesterday's reading is never used for today");
  assert.equal(readinessSnapshot([day(TODAY, { readinessScore: 40 })], TODAY, false), undefined, "a connection that needs reconnecting is ignored");
  const snap = readinessSnapshot([
    day(TODAY, { readinessScore: 60, sleepMinutes: 310, hrvMs: 41, restingHr: 52 }),
    day(dayBefore(TODAY, 1), { readinessScore: 50 }),
    day(dayBefore(TODAY, 2), { readinessScore: 80 }),
    day(dayBefore(TODAY, 4), { readinessScore: 58 }),
    day(dayBefore(TODAY, 7), { readinessScore: 30 }),
  ], TODAY)!;
  assert.deepEqual(snap, { day: TODAY, source: "oura", level: "low", score: 60, sleepMinutes: 310, hrvMs: 41, restingHr: 52, lowDays3: 2, lowDays7: 3 });
});

const profile = (over: Partial<UserProfile> = {}): UserProfile => ({ ...fixtureSnapshot().profile!, ...over });
const reading = (level: ReadinessSnapshot["level"], over: Partial<ReadinessSnapshot> = {}): ReadinessSnapshot =>
  ({ day: TODAY, source: "oura", level, score: 60, lowDays3: 1, lowDays7: 1, ...over });

test("holds load only for a low or very low reading the lifter did not ignore, with both switches on", () => {
  assert.equal(readinessHoldsLoad(reading("low"), profile()), true);
  assert.equal(readinessHoldsLoad(reading("very_low"), profile()), true);
  assert.equal(readinessHoldsLoad(reading("normal"), profile()), false);
  assert.equal(readinessHoldsLoad(reading("good"), profile()), false);
  assert.equal(readinessHoldsLoad(undefined, profile()), false);
  assert.equal(readinessHoldsLoad(reading("low", { ignored: true }), profile()), false);
  assert.equal(readinessHoldsLoad(reading("low"), profile({ recoveryAdjusts: false })), false);
  assert.equal(readinessHoldsLoad(reading("low"), profile({ autoProgression: false })), false);
});

const done = (weight: number, reps: number): WorkoutSet => ({ weight, reps, completed: true, target: { weight, reps } });
/** Week 1 bench at the top of its range: without recovery data, week 2 adds load (60 to 62.5 kg). */
function blockReadyToAddLoad(): Mesocycle {
  return { ...fixtureMesocycle(), completedWorkouts: [{ workoutId: "workout-a", week: 1, completedAt: NOW - 10_000,
    exercises: [{ exerciseId: "bb-flat-bench", targetSets: 4, targetReps: 10, targetRIR: 3, repsInReserve: 3, sets: [done(60, 10), done(60, 10), done(60, 10), done(60, 10)] }] }] };
}
const start = (readiness: ReadinessSnapshot | undefined, p = profile(), week = 2, meso = blockReadyToAddLoad()) =>
  prepareSession({ meso, workoutId: "workout-a", week, checkIn: { Chest: 0 }, readiness, profile: p, lookup: getExerciseById, weightUnit: "kg" });
const bench = (r: ReturnType<typeof start>): WorkoutExercise => r.workout.exercises[0];
const weights = (e: WorkoutExercise) => e.sets.map(s => s.weight);

test("low recovery holds last session's weight, with the Coach line saying why", () => {
  const baseline = bench(start(undefined));
  assert.ok(weights(baseline).every(w => w > 60), "without recovery data the load goes up");
  for (const level of ["low", "very_low"] as const) {
    const held = start(reading(level));
    assert.ok(weights(bench(held)).every(w => w === 60), `${level}: weight stays at 60 kg`);
    assert.equal(bench(held).targetReason, READINESS_HOLD_REASON);
    assert.ok(bench(held).sets.every((s, i) => s.reps <= Math.max(10, baseline.sets[i].reps)), "never more reps than the normal plan allows");
    assert.equal(bench(held).sets.length, baseline.sets.length, "recovery data never changes the set count");
    assert.deepEqual(held.workout.readiness, reading(level), "the Session keeps the reading it was coached with");
  }
});

test("good, normal, ignored, switched off and no reading change nothing", () => {
  const baseline = start(undefined).workout.exercises;
  for (const [why, r, p] of [["good", reading("good"), profile()], ["normal", reading("normal"), profile()], ["ignored", reading("low", { ignored: true }), profile()],
    ["switch off", reading("very_low"), profile({ recoveryAdjusts: false })]] as const) {
    assert.deepEqual(start(r, p).workout.exercises, baseline, why);
  }
});

test("the deload week, automatic progression off and a First exposure are untouched", () => {
  const meso = blockReadyToAddLoad();
  assert.deepEqual(start(reading("very_low"), profile(), 4, meso).workout.exercises, start(undefined, profile(), 4, meso).workout.exercises, "deload week");
  const off = profile({ autoProgression: false });
  assert.deepEqual(start(reading("very_low"), off).workout.exercises, start(undefined, off).workout.exercises, "fixed numbers stay fixed");
  const fresh = fixtureMesocycle();
  const first = start(reading("very_low"), profile(), 1, fresh).workout.exercises[0];
  assert.equal(first.firstExposure, true);
  assert.notEqual(first.targetReason, READINESS_HOLD_REASON, "no anchor to hold");
});

test("the completed-session record carries the readiness snapshot into the training log", () => {
  const { meso, workout } = start(reading("low"));
  const done = completeSession({ meso, workout: { ...workout, startedAt: NOW }, now: NOW + 1000 });
  assert.deepEqual(done.record.readiness, reading("low"));
  const plain = start(undefined);
  assert.equal("readiness" in completeSession({ meso: plain.meso, workout: plain.workout, now: NOW }).record, false);
});

test("an HRV night well under the lifter's own baseline caps an otherwise normal day at low", () => {
  const hist = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"].map(
    (day) => ({ day, provider: "oura" as const, readinessScore: 80, hrvMs: 60 }));
  assert.equal(hrvBaseline(hist, "2026-12-06"), 60);
  assert.equal(hrvBaseline(hist.slice(0, 4), "2026-12-06"), undefined, "too few readings");
  const dip = { day: "2026-12-06", provider: "oura" as const, readinessScore: 88, hrvMs: 40 };
  assert.equal(levelFor(dip), "good");
  assert.equal(levelFor(dip, 60), "low");
  assert.equal(levelFor({ ...dip, hrvMs: 50 }, 60), "good", "a small dip changes nothing");
  assert.equal(readinessSnapshot([...hist, dip], "2026-12-06")?.level, "low");
  assert.equal(levelFor({ ...dip, readinessScore: 50 }, 60), "very_low", "the baseline never lifts a day");
});
