import assert from "node:assert/strict";
import { test } from "node:test";
import { fixtureSnapshot, NOW } from "./fixtures.ts";
import type { Snapshot } from "../src/lib/agents/types.ts";
import type { CompletedWorkoutRecord, RecoveryCheckIn, WorkoutExercise } from "../src/lib/training/types.ts";
import { myoInsight, myoInsights } from "../src/lib/progress/myo-insights.ts";
import { insightLines, learnLines, lessonLines, momentLines, onboardingLines } from "../src/lib/progress/myo-voice.ts";

const DAY = 864e5;
type Lift = { id: string; sets: [number, number][]; extra?: Partial<WorkoutExercise> };

function session(state: Snapshot, week: number, workoutId: string, at: number, lifts: Lift[], checkIn?: RecoveryCheckIn): CompletedWorkoutRecord {
  const record: CompletedWorkoutRecord = {
    workoutId, week, completedAt: at, ...(checkIn ? { checkIn } : {}),
    exercises: lifts.map(l => ({ exerciseId: l.id, targetSets: l.sets.length, targetReps: 10, ...l.extra,
      sets: l.sets.map(([weight, reps]) => ({ weight, reps, completed: true })) })),
  };
  (state.mesocycles[0].completedWorkouts ??= []).push(record);
  return record;
}
const bench = (w: number, r = 10, n = 4): Lift => ({ id: "bb-flat-bench", sets: Array.from({ length: n }, () => [w, r] as [number, number]) });
const pulldown = (w: number, r = 10, n = 4): Lift => ({ id: "lat-pulldown", sets: Array.from({ length: n }, () => [w, r] as [number, number]) });

test("no history means Myo stays quiet on every surface", () => {
  const state = fixtureSnapshot();
  assert.equal(myoInsight(state, NOW, "home", []), null);
  assert.equal(myoInsight(state, NOW, "progress", []), null);
});

test("joint pain on the last session wins on Home and names the lift", () => {
  const state = fixtureSnapshot();
  session(state, 1, "workout-a", NOW - 2 * DAY, [{ ...bench(60), extra: { feedback: { jointFeel: "pain" } } }]);
  const insight = myoInsight(state, NOW, "home", []);
  assert.equal(insight?.kind, "jointPain");
  assert.equal(insight?.priority, 1);
  assert.equal(insight?.pose, "concerned");
  assert.match(insight!.line, /Barbell Bench Press/);
});

test("a seen insight never returns; the next one up takes its place, then nothing", () => {
  const state = fixtureSnapshot();
  state.mesocycles[0].durationWeeks = 4;
  session(state, 1, "workout-a", NOW - 20 * DAY, [bench(60)]);
  session(state, 1, "workout-b", NOW - 19 * DAY, [pulldown(50)]);
  session(state, 2, "workout-a", NOW - 13 * DAY, [bench(60)]);
  session(state, 2, "workout-b", NOW - 12 * DAY, [pulldown(50)]);
  session(state, 3, "workout-a", NOW - 2 * DAY, [{ ...bench(60), extra: { feedback: { jointFeel: "pain" } } }]);
  const first = myoInsight(state, NOW, "home", []);
  assert.equal(first?.kind, "jointPain");
  const second = myoInsight(state, NOW, "home", [first!.key]);
  assert.equal(second?.kind, "deload");
  assert.equal(myoInsight(state, NOW, "home", [first!.key, second!.key]), null);
});

test("deload next week shows on Home with the voice line", () => {
  const state = fixtureSnapshot();
  session(state, 1, "workout-a", NOW - 20 * DAY, [bench(60)]);
  session(state, 1, "workout-b", NOW - 19 * DAY, [pulldown(50)]);
  session(state, 2, "workout-a", NOW - 13 * DAY, [bench(60)]);
  session(state, 2, "workout-b", NOW - 12 * DAY, [pulldown(50)]);
  session(state, 3, "workout-a", NOW - 2 * DAY, [bench(60)]);
  const insight = myoInsight(state, NOW, "home", []);
  assert.equal(insight?.kind, "deload");
  assert.equal(insight?.line, insightLines.deloadNext());
  assert.equal(insight?.key, "deload:meso-a:w4");
});

test("a new personal best shows on Progress with the set", () => {
  const state = fixtureSnapshot();
  session(state, 1, "workout-a", NOW - 8 * DAY, [bench(60)]);
  session(state, 2, "workout-a", NOW - 1 * DAY, [bench(62.5)]);
  const insight = myoInsight(state, NOW, "progress", []);
  assert.equal(insight?.kind, "personalBest");
  assert.equal(insight?.pose, "proud");
  assert.match(insight!.line, /62\.5 kg for 10/);
});

test("a first session on a lift is not a personal best", () => {
  const state = fixtureSnapshot();
  session(state, 1, "workout-a", NOW - 1 * DAY, [bench(60)]);
  assert.ok(!myoInsights(state, NOW).some(i => i.kind === "personalBest"));
});

test("an old personal best is stale and stays quiet", () => {
  const state = fixtureSnapshot();
  session(state, 1, "workout-a", NOW - 30 * DAY, [bench(60)]);
  session(state, 2, "workout-a", NOW - 20 * DAY, [bench(62.5)]);
  assert.ok(!myoInsights(state, NOW).some(i => i.kind === "personalBest"));
});

test("three sessions stuck on the same top set is a stalled lift on Progress", () => {
  const state = fixtureSnapshot();
  session(state, 1, "workout-a", NOW - 15 * DAY, [bench(60)]);
  session(state, 2, "workout-a", NOW - 8 * DAY, [bench(60)]);
  session(state, 3, "workout-a", NOW - 1 * DAY, [bench(60)]);
  const insight = myoInsight(state, NOW, "progress", []);
  assert.equal(insight?.kind, "stalled");
  assert.match(insight!.line, /60 kg for 10/);
});

test("the week's lift trend reads naturally: both, never 'all 2'", () => {
  const state = fixtureSnapshot();
  session(state, 1, "workout-a", NOW - 9 * DAY, [bench(60), pulldown(50)]);
  session(state, 2, "workout-a", NOW - 1 * DAY, [bench(60, 11), pulldown(50, 11)]);
  const trend = myoInsights(state, NOW).find(i => i.kind === "liftsUp");
  assert.ok(trend);
  assert.equal(trend.line, insightLines.liftsUp(2, 2));
  assert.match(trend.line, /both lifts/);
  assert.doesNotMatch(trend.line, /all 2/);
  assert.match(insightLines.liftsUp(3, 3), /all 3 lifts/);
  assert.match(insightLines.liftsUp(1, 3), /1 of 3 lifts/);
});

test("Home and Progress never show the same kind of insight", () => {
  const state = fixtureSnapshot();
  session(state, 1, "workout-a", NOW - 8 * DAY, [bench(60)]);
  session(state, 2, "workout-a", NOW - 1 * DAY, [bench(62.5)]);
  const home = myoInsight(state, NOW, "home", []);
  const progress = myoInsight(state, NOW, "progress", []);
  assert.notEqual(home?.kind, progress?.kind);
  assert.equal(home, null, "a personal best belongs to Progress");
});

test("a muscle planned at its Limit shows on Home", () => {
  const state = fixtureSnapshot();
  state.mesocycles[0].adaptiveSets = { Chest: [8, 20, 12, 4] };
  session(state, 1, "workout-a", NOW - 8 * DAY, [bench(60)]);
  session(state, 1, "workout-b", NOW - 7 * DAY, [pulldown(50)]);
  const insight = myoInsight(state, NOW, "home", []);
  assert.equal(insight?.kind, "atLimit");
  assert.equal(insight?.line, insightLines.atLimit("Chest"));
  assert.match(insight!.line, /Chest is at its Limit/);
});

test("two sore check-ins running is a Limit insight too", () => {
  const state = fixtureSnapshot();
  session(state, 1, "workout-a", NOW - 5 * DAY, [bench(60)], { Quads: 2 });
  session(state, 1, "workout-b", NOW - 2 * DAY, [pulldown(50)], { Quads: 2 });
  const insight = myoInsight(state, NOW, "home", []);
  assert.equal(insight?.kind, "atLimit");
  assert.match(insight!.line, /Quads are still sore/);
});

test("fresh muscles that got more sets this week say so", () => {
  const state = fixtureSnapshot();
  const meso = state.mesocycles[0];
  meso.adaptiveSets = { Chest: [8, 10, 12, 4] };
  meso.volumeProgression.Chest = [8, 8, 8, 4];
  meso.decidedWeeks = [2];
  session(state, 1, "workout-a", NOW - 8 * DAY, [bench(60)], { Chest: 0 });
  session(state, 1, "workout-b", NOW - 7 * DAY, [pulldown(50)]);
  const insight = myoInsight(state, NOW, "home", []);
  assert.equal(insight?.kind, "stepUp");
  assert.match(insight!.line, /Chest felt fresh, so it gets two more sets this week/);
});

test("skipped sets that leave a muscle under Keep for the week show on Home", () => {
  const state = fixtureSnapshot();
  session(state, 1, "workout-a", NOW - 15 * DAY, [bench(60)]);
  session(state, 1, "workout-b", NOW - 14 * DAY, [pulldown(50)]);
  // Week 2: Push logged one chest set of four, and no other Workout trains chest.
  session(state, 2, "workout-a", NOW - 1 * DAY, [bench(60, 10, 1)]);
  const insight = myoInsight(state, NOW, "home", []);
  assert.equal(insight?.kind, "runningLight");
  assert.match(insight!.line, /Chest is running light this week/);
});

test("reps left well above target across lifts is drift on Progress", () => {
  const state = fixtureSnapshot();
  const loose = (l: Lift): Lift => ({ ...l, extra: { targetRIR: 2, repsInReserve: 5 } });
  session(state, 1, "workout-a", NOW - 9 * DAY, [loose(bench(60)), loose(pulldown(50))]);
  session(state, 1, "workout-b", NOW - 2 * DAY, [loose({ id: "bb-back-squat", sets: [[80, 10]] })]);
  const insight = myoInsights(state, NOW).find(i => i.kind === "repsLeftDrift");
  assert.ok(insight);
  assert.ok(insight.surfaces.includes("progress"));
});

test("day streak milestones every seven days, only on the milestone", () => {
  const state = fixtureSnapshot();
  session(state, 1, "workout-a", NOW - 3 * DAY, [bench(60)]);
  const two = myoInsights(state, NOW, { streak: 14 }).find(i => i.kind === "streak");
  assert.equal(two?.line, insightLines.streak(14));
  assert.match(two!.line, /^14 days in a row/);
  assert.equal(two?.key, "streak:14");
  assert.ok(!myoInsights(state, NOW, { streak: 13 }).some(i => i.kind === "streak"));
});

test("a session after two weeks away is a comeback", () => {
  const state = fixtureSnapshot();
  session(state, 1, "workout-a", NOW - 30 * DAY, [bench(60)]);
  session(state, 1, "workout-b", NOW - 1 * DAY, [pulldown(50)]);
  const insight = myoInsights(state, NOW).find(i => i.kind === "comeback");
  assert.ok(insight);
  assert.equal(insight.pose, "cheering");
});

test("a finished block names the lift that went up the most", () => {
  const state = fixtureSnapshot();
  for (let week = 1; week <= 4; week++) {
    session(state, week, "workout-a", NOW - (30 - week * 7) * DAY, [bench(60 + week * 2.5)]);
    session(state, week, "workout-b", NOW - (29 - week * 7) * DAY, [pulldown(50)]);
  }
  const insight = myoInsight(state, NOW, "home", []);
  assert.equal(insight?.kind, "blockWrap");
  assert.match(insight!.line, /Barbell Bench Press went up 7\.5 kg/);
});

test("ties at the same priority go to the most recent trigger", () => {
  const state = fixtureSnapshot();
  session(state, 1, "workout-a", NOW - 15 * DAY, [bench(60)]);
  session(state, 2, "workout-a", NOW - 8 * DAY, [bench(60)]);
  session(state, 3, "workout-a", NOW - 6 * DAY, [bench(60), pulldown(40)]);
  session(state, 3, "workout-b", NOW - 1 * DAY, [pulldown(45)]);
  // Bench stalled (3 sessions, latest 6 days ago); pulldown hit a best yesterday. Same priority, the newer wins.
  const insight = myoInsight(state, NOW, "progress", []);
  assert.equal(insight?.kind, "personalBest");
});

test("Myo's lines follow the voice rules", () => {
  const lines = [
    insightLines.jointPain("Barbell Bench Press"), insightLines.atLimit("Quads"), insightLines.stillSore("Back"),
    insightLines.deloadNext(), insightLines.deloadNow(), insightLines.personalBest("Squat", "100 kg for 5"),
    insightLines.stalled("Row", "60 kg for 10"), insightLines.runningLight("Chest", "Push"), insightLines.runningLight("Chest", null),
    insightLines.sweetSpot("Back"), insightLines.stepUp("Shoulders", 1), insightLines.repsLeftDrift(),
    insightLines.liftsUp(2, 3), insightLines.streak(12), insightLines.comeback(), insightLines.blockWrap("Squat", "10 kg"),
    insightLines.blockWrap(null, null), ...momentLines.sessionSaved, momentLines.streak(1),
    momentLines.streak(5), ...momentLines.badge, momentLines.levelUp, ...momentLines.restDay, momentLines.blockDone,
    ...Object.values(onboardingLines).filter((l): l is string => typeof l === "string"), onboardingLines.done("Sam"),
    onboardingLines.done(""), ...onboardingLines.next, ...Object.values(lessonLines), ...learnLines.right, ...learnLines.wrong, learnLines.retry(1), learnLines.retry(3), ...learnLines.finish, learnLines.quit,
  ];
  for (const line of lines) {
    assert.doesNotMatch(line, /—/, `no em dash: ${line}`);
    assert.doesNotMatch(line, /\b(MEV|MRV|MAV|MV|RIR)\b/, `glossary terms only: ${line}`);
    assert.match(line, /^[A-Z0-9]/, `sentence case: ${line}`);
    assert.ok(line.length <= 110, `short: ${line}`);
  }
});

test("a muscle in its Sweet spot all week that got stronger shows on Progress", () => {
  const state = fixtureSnapshot();
  session(state, 1, "workout-a", NOW - 9 * DAY, [bench(60, 10, 16)]);
  session(state, 1, "workout-b", NOW - 8 * DAY, [pulldown(50)]);
  session(state, 2, "workout-a", NOW - 3 * DAY, [bench(62.5, 10, 16)]);
  session(state, 2, "workout-b", NOW - 2 * DAY, [pulldown(50)]);
  const insight = myoInsights(state, NOW).find(i => i.kind === "sweetSpot");
  assert.equal(insight?.line, insightLines.sweetSpot("Chest"));
  assert.deepEqual(insight?.surfaces, ["progress"]);
});
