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
import { finishedLessons } from "./learn.ts";
import { ALL_MUSCLE_GROUPS } from "../training/types.ts";
import { BADGES, badgesFor, COMEBACK_DAYS, type BadgeId, type BadgeProgress } from "./badges.ts";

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
  /** A finished learning-path lesson (learn.ts), once per lesson. Small, so reading never outpaces training. */
  lesson: 20,
  /** XP from level 1 to level 2. */
  levelBase: 300,
  /** Each later level needs this much more than the one before. */
  levelStep: 100,
} as const;

/**
 * What one day of the streak was: `trained`, `rest` (nothing planned for it, or before the streak), `missed` (a
 * planned training day that was not trained and broke the streak), `passed` (missed, but a pass covered it),
 * `planned` (today or later, still needed to finish the week's Sessions).
 */
export type DayState = "trained" | "rest" | "missed" | "passed" | "planned";

export interface WeekDot {
  /** Local midnight that starts the day. */
  date: number;
  /** A Session was finished that day. */
  trained: boolean;
  isToday: boolean;
  state: DayState;
}

/** What XP was earned for. */
export type XpSource = "session" | "hardSet" | "personalBest" | "perfectWeek" | "finishedDeload" | "finishedMesocycle" | "lesson";

export interface Level { total: number; level: number; intoLevel: number; toNextLevel: number }

/**
 * How one calendar week went: `perfect` (planned Sessions done), `passed` (short, a pass covered the missed days),
 * `missed` (short, the streak broke), `open` (this week, not done yet). `earnedPass` marks a week in which the streak
 * earned a pass (none at the cap).
 */
export interface StreakWeek { start: number; status: "perfect" | "passed" | "missed" | "open"; earnedPass: boolean }

export interface Progress {
  streak: {
    /** Days in the current streak, today included once trained. `longest` is the best ever, in days. */
    current: number; longest: number; weekDots: WeekDot[]; passes: number;
    /** Every calendar week from the first Session to this one, oldest first. Empty before any Session. */
    weeks: StreakWeek[];
    /** Streak days since the last pass was earned, out of `PASS_RULE.days`. */
    towardPass: number;
    /** Local midnight of the latest day trained, or null before any Session. */
    lastTrained: number | null;
  };
  /** `bySource` splits `total`, so a delta can say what one Session earned. */
  xp: Level & { bySource: Record<XpSource, number> };
  /** Trainer Lessons whose trigger happened and whose stage is reached, in teaching order, seen or not. */
  lessonsDue: ConceptId[];
  /** Every Badge in catalog order, locked ones included. */
  badges: BadgeProgress[];
  /** Personal records tiles. Longest streak and total XP live in `streak` and `xp`. */
  records: { heaviestLift: { exerciseId: string; weight: number; reps: number } | null };
}

/**
 * `learned` is progressSeen.learned (finished path lessons); each real lesson earns XP_TABLE.lesson once. It is not in
 * the Snapshot, so callers without it (the AI connector) simply leave lesson XP out.
 */
export function progressFor(snapshot: Snapshot, now: number, learned: readonly string[] = []): Progress {
  const list = sessions(snapshot.mesocycles, now);
  const catalog = new Map([...EXERCISE_DATABASE, ...snapshot.preferences.customExercises].map(e => [e.id, e]));
  const availableDays = snapshot.profile?.availableDays ?? 1;
  const facts = (upTo: SessionFact[], at: number) => factsFor(upTo, at, availableDays, snapshot.mesocycles, id => catalog.get(id));
  const { streak, bySource, badgeValues } = facts(list, now);
  bySource.lesson = finishedLessons(learned).length * XP_TABLE.lesson;
  const xp = { ...levelFor(sum(bySource)), bySource };
  return {
    streak: { current: streak.current, longest: streak.longest, weekDots: streak.weekDots, passes: streak.passes,
      weeks: streak.weeks, towardPass: streak.towardPass, lastTrained: list.length > 0 ? dayStart(list[list.length - 1].at) : null },
    xp,
    lessonsDue: lessonsDueFor(snapshot, list),
    badges: withEarnedAt(badgesFor(badgeValues), list, facts),
    records: { heaviestLift: heaviestLift(list) },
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
  const xp: Record<XpSource, number> = { session: 0, hardSet: 0, personalBest: 0, perfectWeek: 0, finishedDeload: 0, finishedMesocycle: 0, lesson: 0 };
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

/** Streak days that earn one pass, and the most passes a lifter can hold. */
export const PASS_RULE = { days: 7, max: 2 } as const;

interface StreakFacts {
  current: number; longest: number; passes: number; perfectWeeks: number; weeks: StreakWeek[]; towardPass: number; weekDots: WeekDot[];
}

/**
 * Day streak over calendar days. Plans set Sessions per week, not weekdays, so a day is a planned training day only
 * when it is needed: once the days left in the week (Monday to Sunday) are fewer than the Sessions still to do, each
 * day that passes untrained is a missed planned day. Every other untrained day is a rest day.
 *
 * - A trained day and a rest day both keep the streak alive and add a day; rest days never start a streak.
 * - A missed planned day spends a pass when one is held (the streak holds but does not grow), else breaks it.
 * - Every `PASS_RULE.days` streak days earn a pass, up to `PASS_RULE.max`.
 * - Today adds once trained and never breaks anything while it is still open.
 * - The week of the first Session only asks for as many Sessions as days were left in it (for the streak; a perfect
 *   week always needs every planned Session).
 */
function streakFor(list: SessionFact[], now: number, availableDays: number): StreakFacts {
  const today = dayStart(now), thisWeek = calendarWeek(now).start;
  const perDay = new Map<number, number>();
  for (const s of list) perDay.set(dayStart(s.at), (perDay.get(dayStart(s.at)) ?? 0) + 1);
  const first = list.length > 0 ? dayStart(list[0].at) : today;
  let run = 0, longest = 0, passes = 0, towardPass = 0, perfectWeeks = 0;
  const weeks: StreakWeek[] = [];
  let weekDots: WeekDot[] = [];
  const grow = (): boolean => {
    run++;
    if (++towardPass < PASS_RULE.days) return false;
    towardPass = 0;
    if (passes >= PASS_RULE.max) return false;
    passes++;
    return true;
  };
  for (let week = calendarWeek(first).start; week <= thisWeek; week = addDays(week, 7)) {
    const inWeek = list.filter(s => calendarWeek(s.at).start === week);
    const firstIndex = week === calendarWeek(first).start ? dayIndex(first, week) : 0;
    const planned = weekTarget(inWeek, availableDays);
    // The first week only asks for the days left in it, so a late start never counts as missed days; a perfect week
    // still means every planned Session.
    const target = Math.min(planned, 7 - firstIndex);
    const perfect = inWeek.length > 0 && inWeek.length >= planned;
    if (perfect) perfectWeeks++;
    let done = 0, owed = 0, broke = false, covered = false, earnedPass = false;
    const days: DayState[] = [];
    for (let i = 0; i < 7; i++) {
      const day = addDays(week, i);
      const trained = perDay.get(day) ?? 0;
      if (list.length === 0 || day < first || day > today || (day === today && trained === 0)) {
        days.push("rest");
        continue;
      }
      done += trained;
      // Sessions this week can no longer fit in the days left after this one.
      const deficit = Math.max(0, target - done - (6 - i));
      const missed = deficit - owed;
      owed = deficit;
      if (trained > 0) { earnedPass = grow() || earnedPass; days.push("trained"); }
      else if (missed > 0) {
        let state: DayState = "passed";
        for (let k = 0; k < missed; k++) {
          if (passes > 0) { passes--; covered = true; }
          else { run = 0; towardPass = 0; broke = true; state = "missed"; }
        }
        days.push(state);
      } else {
        if (run > 0) earnedPass = grow() || earnedPass;
        days.push("rest");
      }
      longest = Math.max(longest, run);
    }
    if (week === thisWeek) {
      // Today and later: the next untrained days still needed for this week's Sessions are planned.
      let still = Math.max(0, target - done);
      weekDots = days.map((state, i) => {
        const date = addDays(week, i);
        const trained = (perDay.get(date) ?? 0) > 0;
        if (date >= today && !trained && still > 0) { still--; state = "planned"; }
        return { date, trained, isToday: date === today, state };
      });
    }
    if (list.length === 0) break;
    const status: StreakWeek["status"] = perfect ? "perfect" : week === thisWeek ? "open" : broke ? "missed" : covered ? "passed" : "missed";
    weeks.push({ start: week, status, earnedPass });
  }
  return { current: run, longest, passes, perfectWeeks, weeks, towardPass, weekDots };
}

/** Local midnight that starts the day of `t`. */
function dayStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Days from the week's Monday to `day`, 0 to 6 (counted by date, so clock changes never skew it). */
function dayIndex(day: number, week: number): number {
  let i = 0;
  while (i < 6 && addDays(week, i + 1) <= day) i++;
  return i;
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
