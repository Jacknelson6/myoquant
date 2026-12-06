// Progress engine: streak, XP and level, derived from Session history and the current time.
// Pure: no store, no clock, no network. Nothing here is stored, so the app and the AI connector always agree,
// a redone Session cannot double-award, and deleting data or restoring a backup needs nothing extra.
import type { Snapshot } from "../agents/types.ts";
import type { CompletedWorkoutRecord, Exercise, Mesocycle, MuscleGroup, WorkoutExercise, WorkoutSet } from "../training/types.ts";
import { EXERCISE_DATABASE } from "../exercises.ts";
import { plannedSetsFor } from "../training/engine/volume.ts";
import { calendarWeek } from "../home-summary.ts";
import { workoutsForWeek } from "../training/weeks.ts";
import { estimate1RM, isLoggedSet } from "../training/metrics.ts";
import { blockFinished, lessonsDueFor, weekFinished, type ConceptId } from "./curriculum.ts";
import { ALL_MUSCLE_GROUPS } from "../training/types.ts";
import { BADGES, badgesFor, COMEBACK_DAYS, type BadgeId, type BadgeProgress } from "./badges.ts";
import { unlocksFor, type UnlockProgress } from "./unlocks.ts";

/** Every XP number and the level curve. Change progress tuning here and nowhere else. */
export const XP_TABLE = {
  /** A finished Session with at least one logged set. */
  session: 50,
  /** A logged set with reps left at or under the week's target, up to the muscle's planned sets for that week. */
  hardSet: 5,
  /** Beating an Exercise's best estimated max from an earlier Session. */
  personalBest: 25,
  /** A training week where every planned Session was done. */
  perfectWeek: 100,
  /** Every Session of a Mesocycle's Deload week done. */
  finishedDeload: 100,
  /** Every Session of a Mesocycle done. */
  finishedMesocycle: 250,
  /** XP from level 1 to level 2. */
  levelBase: 300,
  /** Each later level needs this much more than the one before. */
  levelStep: 100,
} as const;

export interface WeekDot {
  /** Local midnight that starts the day. */
  date: number;
  /** A Session was finished that day. */
  trained: boolean;
  isToday: boolean;
}

/** What XP was earned for. */
export type XpSource = "session" | "hardSet" | "personalBest" | "perfectWeek" | "finishedDeload" | "finishedMesocycle";

export interface Level { total: number; level: number; intoLevel: number; toNextLevel: number }

/**
 * How one calendar week went: `perfect` (planned Sessions done), `passed` (missed, a pass covered it), `missed`
 * (no pass, the streak restarted), `open` (this week, not counting yet). `earnedPass` marks the week whose
 * completion granted a pass (none at the cap).
 */
export interface StreakWeek { start: number; status: "perfect" | "passed" | "missed" | "open"; earnedPass: boolean }

export interface Progress {
  streak: {
    current: number; longest: number; weekDots: WeekDot[]; passes: number;
    /** Every calendar week from the first Session to this one, oldest first. Empty before any Session. */
    weeks: StreakWeek[];
    /** Perfect weeks since the last pass was earned, out of `PASS_RULE.perfectWeeks`. */
    towardPass: number;
  };
  /** `bySource` splits `total`, so a delta can say what one Session earned. */
  xp: Level & { bySource: Record<XpSource, number> };
  /** Trainer Lessons whose trigger happened and whose stage is reached, in teaching order, seen or not. */
  lessonsDue: ConceptId[];
  /** Every Badge in catalog order, locked ones included. */
  badges: BadgeProgress[];
  /** Personal records tiles. Longest streak and total XP live in `streak` and `xp`. */
  records: { heaviestLift: { exerciseId: string; weight: number; reps: number } | null };
  /** Cosmetic unlocks opened by the level, and the next one with progress toward it. */
  unlocks: UnlockProgress;
}

export function progressFor(snapshot: Snapshot, now: number): Progress {
  const list = sessions(snapshot.mesocycles, now);
  const catalog = new Map([...EXERCISE_DATABASE, ...snapshot.preferences.customExercises].map(e => [e.id, e]));
  const availableDays = snapshot.profile?.availableDays ?? 1;
  const facts = (upTo: SessionFact[], at: number) => factsFor(upTo, at, availableDays, snapshot.mesocycles, id => catalog.get(id));
  const { streak, bySource, badgeValues } = facts(list, now);
  const xp = { ...levelFor(sum(bySource)), bySource };
  return {
    streak: { current: streak.current, longest: streak.longest, weekDots: weekDots(now, list.map(s => s.at)), passes: streak.passes,
      weeks: streak.weeks, towardPass: streak.towardPass },
    xp,
    lessonsDue: lessonsDueFor(snapshot, list),
    badges: withEarnedAt(badgesFor(badgeValues), list, facts),
    records: { heaviestLift: heaviestLift(list) },
    unlocks: unlocksFor(xp),
  };
}

interface Facts { streak: StreakFacts; bySource: Record<XpSource, number>; badgeValues: Record<BadgeId, number> }

/** Streak, XP by source and badge values for a run of Sessions, as of `now`. */
function factsFor(list: SessionFact[], now: number, availableDays: number, mesocycles: Mesocycle[],
  lookup: (id: string) => Exercise | undefined): Facts {
  const streak = streakFor(list, now, availableDays);
  const bySource = xpFor(list, lookup);
  bySource.perfectWeek = streak.perfectWeeks * XP_TABLE.perfectWeek;
  let finishedBlocks = 0, deloads = 0;
  for (const meso of mesocycles) {
    if (meso.workouts.length === 0) continue;
    if (weekFinished(meso, meso.durationWeeks, list)) { bySource.finishedDeload += XP_TABLE.finishedDeload; deloads++; }
    if (blockFinished(meso, list)) { bySource.finishedMesocycle += XP_TABLE.finishedMesocycle; finishedBlocks++; }
  }
  const logged = list.filter(s => s.record.exercises.some(e => e.sets.some(isLoggedSet)));
  const badgeValues: Record<BadgeId, number> = {
    "first-session": Math.min(1, logged.length), sessions: logged.length, "perfect-weeks": streak.perfectWeeks,
    streak: streak.longest, "personal-bests": bySource.personalBest / XP_TABLE.personalBest, mesocycles: finishedBlocks, deloads,
    "every-muscle": everyMuscleWeeks(logged, lookup), comeback: comebacks(logged),
  };
  return { streak, bySource, badgeValues };
}

/**
 * Dates each earned Badge: the first Session after which its value reached the current tier. Badge values only
 * grow as Sessions are added, so a binary search over the run of Sessions finds it; readings are shared.
 */
function withEarnedAt(badges: Omit<BadgeProgress, "earnedAt">[], list: SessionFact[], facts: (upTo: SessionFact[], at: number) => Facts): BadgeProgress[] {
  const readings = new Map<number, Record<BadgeId, number>>();
  const valuesAfter = (k: number) => {
    let v = readings.get(k);
    if (!v) { v = facts(list.slice(0, k), list[k - 1].at).badgeValues; readings.set(k, v); }
    return v;
  };
  return badges.map(b => {
    if (b.tier === 0) return { ...b, earnedAt: null };
    const needed = BADGES.find(d => d.id === b.id)!.thresholds[b.tier - 1];
    let lo = 1, hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (valuesAfter(mid)[b.id] >= needed) hi = mid; else lo = mid + 1;
    }
    return { ...b, earnedAt: list[lo - 1]?.at ?? null };
  });
}

/** Calendar weeks in which every muscle group was the main muscle of a logged Exercise. */
function everyMuscleWeeks(list: SessionFact[], lookup: (id: string) => Exercise | undefined): number {
  const byWeek = new Map<number, Set<MuscleGroup>>();
  for (const s of list) {
    const week = calendarWeek(s.at).start;
    const muscles = byWeek.get(week) ?? new Set<MuscleGroup>();
    for (const e of s.record.exercises) {
      const muscle = lookup(e.exerciseId)?.primaryMuscle;
      if (muscle && e.sets.some(isLoggedSet)) muscles.add(muscle);
    }
    byWeek.set(week, muscles);
  }
  return [...byWeek.values()].filter(m => ALL_MUSCLE_GROUPS.every(g => m.has(g))).length;
}

/** Sessions that came after a break of at least COMEBACK_DAYS since the one before. */
function comebacks(list: SessionFact[]): number {
  return list.filter((s, i) => i > 0 && s.at - list[i - 1].at >= COMEBACK_DAYS * 864e5).length;
}

/** The heaviest weight in any logged set, with the Exercise and reps it was lifted for. */
function heaviestLift(list: SessionFact[]): Progress["records"]["heaviestLift"] {
  let best: Progress["records"]["heaviestLift"] = null;
  for (const s of list) for (const e of s.record.exercises) for (const set of e.sets) {
    if (isLoggedSet(set) && (!best || set.weight > best.weight)) best = { exerciseId: e.exerciseId, weight: set.weight, reps: set.reps };
  }
  return best;
}

/** What changed between two progress readings, typically just before and just after a Session. */
export interface ProgressDelta {
  xp: { gained: number; bySource: Record<XpSource, number> };
  /** Levels crossed, or null when the level did not change. */
  level: { from: number; to: number } | null;
  streak: { from: number; to: number; extended: boolean; passesEarned: number };
  /** Badges that reached a new tier, in catalog order, each at its highest new tier. */
  badges: { id: BadgeId; tier: number }[];
  /** Unlock ids the change opened, in level order. */
  unlocks: string[];
}

export function progressDelta(before: Progress, after: Progress): ProgressDelta {
  const bySource = Object.fromEntries((Object.keys(after.xp.bySource) as XpSource[])
    .map(k => [k, after.xp.bySource[k] - before.xp.bySource[k]])) as Record<XpSource, number>;
  return {
    xp: { gained: after.xp.total - before.xp.total, bySource },
    level: after.xp.level > before.xp.level ? { from: before.xp.level, to: after.xp.level } : null,
    streak: { from: before.streak.current, to: after.streak.current, extended: after.streak.current > before.streak.current,
      passesEarned: Math.max(0, after.streak.passes - before.streak.passes) },
    badges: after.badges.filter(b => b.tier > (before.badges.find(x => x.id === b.id)?.tier ?? 0)).map(b => ({ id: b.id, tier: b.tier })),
    unlocks: after.unlocks.earned.filter(id => !before.unlocks.earned.includes(id)),
  };
}

const sum = (xp: Record<XpSource, number>) => Object.values(xp).reduce((a, b) => a + b, 0);

/** A logged set with reps left at or under the week's target. The set's own report wins over the Exercise's. */
function isHardSet(set: WorkoutSet, exercise: WorkoutExercise): boolean {
  const repsLeft = set.feedback?.estimatedRIR ?? exercise.repsInReserve;
  return isLoggedSet(set) && repsLeft !== undefined && exercise.targetRIR !== undefined && repsLeft <= exercise.targetRIR;
}

/** A muscle's planned sets for a block week: the coach's weekly sets, else the sets its Workouts list. */
function plannedSets(meso: Mesocycle, week: number, muscle: MuscleGroup, lookup: (id: string) => Exercise | undefined): number {
  return plannedSetsFor(meso, muscle, week) || workoutsForWeek(meso, week)
    .flatMap(w => w.exercises).filter(e => lookup(e.exerciseId)?.primaryMuscle === muscle).reduce((n, e) => n + e.targetSets, 0);
}

function xpFor(list: SessionFact[], lookup: (id: string) => Exercise | undefined): Record<XpSource, number> {
  const xp: Record<XpSource, number> = { session: 0, hardSet: 0, personalBest: 0, perfectWeek: 0, finishedDeload: 0, finishedMesocycle: 0 };
  const hardSets = new Map<string, number>(); // per block week and muscle
  const best = new Map<string, number>(); // best estimated max per Exercise so far
  for (const s of list) {
    if (s.record.exercises.some(e => e.sets.some(isLoggedSet))) xp.session += XP_TABLE.session;
    for (const exercise of s.record.exercises) {
      const top = Math.max(0, ...exercise.sets.filter(isLoggedSet).map(set => estimate1RM(set.weight, set.reps)));
      const before = best.get(exercise.exerciseId);
      if (before !== undefined && top > before) xp.personalBest += XP_TABLE.personalBest;
      if (top > 0) best.set(exercise.exerciseId, Math.max(top, before ?? 0));
      const muscle = lookup(exercise.exerciseId)?.primaryMuscle;
      if (!muscle) continue;
      const key = JSON.stringify([s.meso.id, s.week, muscle]);
      const cap = plannedSets(s.meso, s.week, muscle, lookup);
      for (const set of exercise.sets) {
        const done = hardSets.get(key) ?? 0;
        if (done >= cap || !isHardSet(set, exercise)) continue;
        hardSets.set(key, done + 1);
        xp.hardSet += XP_TABLE.hardSet;
      }
    }
  }
  return xp;
}

/** One Session: the slot of a Mesocycle week it filled, when it was first finished, and what was logged. */
interface SessionFact {
  meso: Mesocycle;
  week: number;
  at: number;
  record: CompletedWorkoutRecord;
}

/**
 * Every finished Session up to `now`, oldest first, one per slot. A redo replaces the slot's record (the latest
 * wins) but keeps the time it was first finished, so redoing never adds a Session or moves it to another week.
 */
function sessions(mesocycles: Mesocycle[], now: number): SessionFact[] {
  const bySlot = new Map<string, SessionFact>();
  for (const meso of mesocycles) {
    for (const record of meso.completedWorkouts ?? []) {
      if (record.completedAt > now) continue;
      const key = JSON.stringify([meso.id, record.workoutId, record.week]);
      const seen = bySlot.get(key);
      if (!seen) bySlot.set(key, { meso, week: record.week, at: record.completedAt, record });
      else bySlot.set(key, {
        ...seen, at: Math.min(seen.at, record.completedAt),
        record: record.completedAt >= seen.record.completedAt ? record : seen.record,
      });
    }
  }
  return [...bySlot.values()].sort((a, b) => a.at - b.at);
}

/** Sessions a calendar week needs to count: the planned Workouts of the block week trained last in it. */
function weekTarget(inWeek: SessionFact[], fallback: number): number {
  const last = inWeek.at(-1);
  return (last ? workoutsForWeek(last.meso, last.week).length : 0) || Math.max(1, fallback);
}

/** Perfect weeks that earn one pass, and the most passes a lifter can hold. */
export const PASS_RULE = { perfectWeeks: 4, max: 2 } as const;

interface StreakFacts { current: number; longest: number; passes: number; perfectWeeks: number; weeks: StreakWeek[]; towardPass: number }

/**
 * Weekly streak over calendar weeks (Monday to Sunday). A finished week counts when its planned Sessions were
 * done. A missed week spends a pass when one is held (the streak holds but does not grow), else resets it.
 * The in-progress week adds once it counts and never breaks the streak while it is still open.
 */
function streakFor(list: SessionFact[], now: number, availableDays: number): StreakFacts {
  if (list.length === 0) return { current: 0, longest: 0, passes: 0, perfectWeeks: 0, weeks: [], towardPass: 0 };
  const thisWeek = calendarWeek(now).start;
  let run = 0, longest = 0, passes = 0, towardPass = 0, perfectWeeks = 0;
  const weeks: StreakWeek[] = [];
  const counts = (start: number) => {
    const inWeek = list.filter(s => calendarWeek(s.at).start === start);
    return inWeek.length > 0 && inWeek.length >= weekTarget(inWeek, availableDays);
  };
  for (let week = calendarWeek(list[0].at).start; week < thisWeek; week = addDays(week, 7)) {
    if (counts(week)) {
      run++; perfectWeeks++;
      // Every PASS_RULE.perfectWeeks perfect weeks grant a pass, unless the lifter already holds the most.
      let earnedPass = false;
      if (++towardPass === PASS_RULE.perfectWeeks) {
        towardPass = 0;
        if (passes < PASS_RULE.max) { passes++; earnedPass = true; }
      }
      weeks.push({ start: week, status: "perfect", earnedPass });
    } else if (passes > 0) {
      passes--;
      weeks.push({ start: week, status: "passed", earnedPass: false });
    } else {
      run = 0; towardPass = 0;
      weeks.push({ start: week, status: "missed", earnedPass: false });
    }
    longest = Math.max(longest, run);
  }
  const thisCounts = counts(thisWeek);
  if (thisCounts) { run++; perfectWeeks++; }
  weeks.push({ start: thisWeek, status: thisCounts ? "perfect" : "open", earnedPass: false });
  return { current: run, longest: Math.max(longest, run), passes, perfectWeeks, weeks, towardPass };
}

/** XP needed to go from `level` to `level + 1`. */
export function levelSize(level: number): number {
  return XP_TABLE.levelBase + XP_TABLE.levelStep * (level - 1);
}

/** XP total where `level` begins. */
export function levelStart(level: number): number {
  let total = 0;
  for (let l = 1; l < level; l++) total += levelSize(l);
  return total;
}

/** Level, XP earned inside it and XP still to go, for a total. */
export function levelFor(total: number): Level {
  let level = 1, floor = 0;
  while (total >= floor + levelSize(level)) { floor += levelSize(level); level++; }
  return { total, level, intoLevel: total - floor, toNextLevel: floor + levelSize(level) - total };
}

function addDays(t: number, days: number): number {
  const d = new Date(t);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

function weekDots(now: number, trainedAt: number[]): WeekDot[] {
  const { start } = calendarWeek(now);
  const today = new Date(now).toDateString();
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i), next = addDays(start, i + 1);
    return { date, trained: trainedAt.some(t => t >= date && t < next), isToday: new Date(date).toDateString() === today };
  });
}
