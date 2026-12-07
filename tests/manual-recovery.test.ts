// Manual Recovery level (spec #81, ticket #86): sleep and energy from the day's Rest day check-in give lifters without
// an Oura reading a Recovery level, which drives the same "go easier today" rule Oura drives.
import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareSession } from "../src/lib/training/lifecycle.ts";
import { READINESS_HOLD_REASON } from "../src/lib/training/engine/progression.ts";
import { checkinLevel, dayBefore, todaysReadiness, type RecoveryDay } from "../src/lib/training/recovery.ts";
import { getExerciseById } from "../src/lib/exercises.ts";
import type { Mesocycle, ReadinessSnapshot, RestCheckin, UserProfile, WorkoutSet } from "../src/lib/training/types.ts";
import { fixtureMesocycle, fixtureSnapshot, NOW } from "./fixtures.ts";

const TODAY = "2026-12-06";
const checkin = (day: string, f: Partial<RestCheckin> = {}): RestCheckin => ({ day, soreness: {}, updatedAt: NOW, ...f });
const oura = (day: string, f: Partial<RecoveryDay> = {}): RecoveryDay => ({ day, provider: "oura", ...f });

test("level mapping: poor sleep and run down is very low, either is low, good and fresh is good, else normal", () => {
  assert.equal(checkinLevel({ sleep: "poor", energy: "run_down" }), "very_low");
  assert.equal(checkinLevel({ sleep: "poor", energy: "fresh" }), "low");
  assert.equal(checkinLevel({ sleep: "good", energy: "run_down" }), "low");
  assert.equal(checkinLevel({ sleep: "poor" }), "low", "poor sleep alone is low");
  assert.equal(checkinLevel({ energy: "run_down" }), "low", "run down alone is low");
  assert.equal(checkinLevel({ sleep: "good", energy: "fresh" }), "good");
  assert.equal(checkinLevel({ sleep: "ok", energy: "fresh" }), "normal");
  assert.equal(checkinLevel({ sleep: "good", energy: "okay" }), "normal");
  assert.equal(checkinLevel({ sleep: "good" }), "normal", "one good answer is not enough for good");
  assert.equal(checkinLevel({}), "none", "a check-in with only soreness is no recovery signal");
  assert.equal(checkinLevel(undefined), "none");
});

test("no Oura reading: today's check-in gives a snapshot with source checkin", () => {
  const snap = todaysReadiness({ checkins: [
    checkin(TODAY, { sleep: "poor", energy: "okay" }),
    checkin(dayBefore(TODAY, 1), { sleep: "poor", energy: "run_down" }),
    checkin(dayBefore(TODAY, 2), { sleep: "good", energy: "fresh" }),
    checkin(dayBefore(TODAY, 5), { energy: "run_down" }),
    checkin(dayBefore(TODAY, 7), { sleep: "poor" }),
  ] }, TODAY);
  assert.deepEqual(snap, { day: TODAY, source: "checkin", level: "low", sleep: "poor", energy: "okay", lowDays3: 2, lowDays7: 3 });
  assert.equal(todaysReadiness({ checkins: [checkin(dayBefore(TODAY, 1), { sleep: "poor" })] }, TODAY), undefined, "yesterday's check-in is never used for today");
  assert.equal(todaysReadiness({ checkins: [checkin(TODAY, { soreness: { Chest: 2 } })] }, TODAY), undefined, "soreness only: no level");
  assert.equal(todaysReadiness({}, TODAY), undefined);
});

test("Oura wins when it has a reading for today; the check-in fills in otherwise", () => {
  const checkins = [checkin(TODAY, { sleep: "poor", energy: "run_down" })];
  const withOura = todaysReadiness({ days: [oura(TODAY, { readinessScore: 90 })], connected: true, checkins }, TODAY);
  assert.equal(withOura?.source, "oura");
  assert.equal(withOura?.level, "good", "the Oura reading wins over a very low check-in");
  const noReading = todaysReadiness({ days: [oura(dayBefore(TODAY, 1), { readinessScore: 90 })], connected: true, checkins }, TODAY);
  assert.equal(noReading?.source, "checkin", "Oura with no reading today: the check-in is used");
  assert.equal(noReading?.level, "very_low");
  const unhealthy = todaysReadiness({ days: [oura(TODAY, { readinessScore: 90 })], connected: false, checkins }, TODAY);
  assert.equal(unhealthy?.source, "checkin", "a connection that needs reconnecting has no reading");
});

const profile = (over: Partial<UserProfile> = {}): UserProfile => ({ ...fixtureSnapshot().profile!, ...over });
const done = (weight: number, reps: number): WorkoutSet => ({ weight, reps, completed: true, target: { weight, reps } });
function blockReadyToAddLoad(): Mesocycle {
  return { ...fixtureMesocycle(), completedWorkouts: [{ workoutId: "workout-a", week: 1, completedAt: NOW - 10_000,
    exercises: [{ exerciseId: "bb-flat-bench", targetSets: 4, targetReps: 10, targetRIR: 3, repsInReserve: 3, sets: [done(60, 10), done(60, 10), done(60, 10), done(60, 10)] }] }] };
}
const manual = (c: Partial<RestCheckin>, ignored = false): ReadinessSnapshot | undefined => {
  const snap = todaysReadiness({ checkins: [checkin(TODAY, c)] }, TODAY);
  return snap && ignored ? { ...snap, ignored } : snap;
};
const start = (readiness: ReadinessSnapshot | undefined, p = profile(), week = 2, meso = blockReadyToAddLoad()) =>
  prepareSession({ meso, workoutId: "workout-a", week, checkIn: { Chest: 0 }, readiness, profile: p, lookup: getExerciseById, weightUnit: "kg" });

test("a low manual level holds load and never adds work", () => {
  const baseline = start(undefined).workout.exercises[0];
  assert.ok(baseline.sets.every(s => s.weight > 60), "without a check-in the load goes up");
  for (const c of [{ sleep: "poor" }, { sleep: "poor", energy: "run_down" }] as const) {
    const held = start(manual(c));
    const bench = held.workout.exercises[0];
    assert.ok(bench.sets.every(s => s.weight === 60), `${JSON.stringify(c)}: weight stays at 60 kg`);
    assert.equal(bench.targetReason, READINESS_HOLD_REASON);
    assert.equal(bench.sets.length, baseline.sets.length, "never changes the set count");
    assert.ok(bench.sets.every((s, i) => s.reps <= Math.max(10, baseline.sets[i].reps)), "never more reps");
    assert.equal(held.workout.readiness?.source, "checkin", "the Session keeps the manual reading it was coached with");
  }
});

test("good, normal, ignored and the Recovery data switch off change nothing", () => {
  const baseline = start(undefined).workout.exercises;
  assert.deepEqual(start(manual({ sleep: "good", energy: "fresh" })).workout.exercises, baseline, "good");
  assert.deepEqual(start(manual({ sleep: "ok", energy: "okay" })).workout.exercises, baseline, "normal");
  assert.deepEqual(start(manual({ sleep: "poor", energy: "run_down" }, true)).workout.exercises, baseline, "ignored today");
  assert.deepEqual(start(manual({ sleep: "poor", energy: "run_down" }), profile({ recoveryAdjusts: false })).workout.exercises, baseline, "switch off");
});

test("a low manual level skips the deload week and a First exposure", () => {
  const low = manual({ sleep: "poor", energy: "run_down" });
  const meso = blockReadyToAddLoad();
  assert.deepEqual(start(low, profile(), 4, meso).workout.exercises, start(undefined, profile(), 4, meso).workout.exercises, "deload week");
  const first = start(low, profile(), 1, fixtureMesocycle()).workout.exercises[0];
  assert.equal(first.firstExposure, true);
  assert.notEqual(first.targetReason, READINESS_HOLD_REASON, "no anchor to hold");
});
