// Progress engine: streak, XP and level, derived from Session history and the current time.
// Pure: no store, no clock, no network. Nothing here is stored, so the app and the AI connector always agree,
// a redone Session cannot double-award, and deleting data or restoring a backup needs nothing extra.
import type { Snapshot } from "../agents/types.ts";
import type { CompletedWorkoutRecord, Exercise, Mesocycle, MuscleGroup, WorkoutExercise, WorkoutSet } from "../training/types.ts";
import { EXERCISE_DATABASE } from "../exercises.ts";
import { plannedSetsFor } from "../training/engine/volume.ts";
import { calendarWeek } from "../home-summary.ts";
import { currentTrainingWeek, isBlockComplete, workoutsForWeek } from "../training/weeks.ts";
import { dayKey, dayScheduleFrom, REASON_EFFECTS, type DayLog, type DaySchedule } from "../training/day-schedule.ts";
import { estimate1RM, isLoggedSet } from "../training/metrics.ts";
import { isDay, midnightOfDay, possibleToday } from "../training/recovery.ts";
import { blockFinished, lessonsDueFor, weekFinished, type ConceptId } from "./curriculum.ts";
import { finishedLessons } from "./learn.ts";
import { ALL_MUSCLE_GROUPS } from "../training/types.ts";
import { levelFraction } from "./art.ts";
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
  /** A Rest day check-in, once per day. On the order of a hard set, never near a Session. */
  restCheckin: 5,
  /** XP from level 1 to level 2. */
  levelBase: 300,
  /** Each later level needs this much more than the one before. */
  levelStep: 100,
} as const;

/**
 * What one day of the streak was: `trained`, `bonus` (trained on a day the Training days leave free), `checkedIn` (a
 * rest day with a Rest day check-in), `rest` (a rest day before the daily rule, today before anything happened, or a
 * day with no streak to keep), `excused` (a logged Day off: it neither adds nor breaks), `missed` (a planned training
 * day not trained, or from DAILY_STREAK_FROM a rest day with no check-in), `passed` (missed, but a pass covered it),
 * `planned` (today or later, still to train).
 */
export type DayState = "trained" | "bonus" | "checkedIn" | "rest" | "excused" | "missed" | "passed" | "planned";

/**
 * Local midnight of the first day of the daily streak rule (spec #81, #84): Monday 7 December 2026, the release
 * of the Rest day check-in. From this day a past rest day keeps the streak only with a check-in; earlier rest days keep
 * counting as they always did, so no existing streak shrinks on upgrade. Built in local time, like every streak day.
 */
export const DAILY_STREAK_FROM = new Date(2026, 11, 7).getTime();

export interface WeekDot {
  /** Local midnight that starts the day. */
  date: number;
  /** A Session was finished that day. */
  trained: boolean;
  /** A Rest day check-in was saved for that day. */
  checkedIn: boolean;
  isToday: boolean;
  state: DayState;
}

/** What XP was earned for. */
export type XpSource = "session" | "hardSet" | "personalBest" | "perfectWeek" | "finishedDeload" | "finishedMesocycle" | "lesson" | "restCheckin";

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
    /** Local midnight of the latest missed planned training day in the last 7 days with nothing logged for it, or null. */
    toExplain: number | null;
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

/** Inputs to progressFor that are not Session history. Rest day check-ins come from snapshot.restCheckins. */
export interface ProgressOptions {
  /** First day of the daily streak rule; tests of the earlier rule pass Infinity. */
  dailyStreakFrom?: number;
}

/** Check-in days of a RestCheckin list. */
function restCheckinDays(checkins: readonly { day: string }[] | undefined): string[] {
  return (checkins ?? []).map(c => c.day);
}

/**
 * `learned` is progressSeen.learned (finished path lessons); each real lesson earns XP_TABLE.lesson once. It is not in
 * the Snapshot, so callers without it (the AI connector) simply leave lesson XP out.
 */
export function progressFor(snapshot: Snapshot, now: number, learned: readonly string[] = [], options: ProgressOptions = {}): Progress {
  const list = sessions(snapshot.mesocycles, now);
  const catalog = new Map([...EXERCISE_DATABASE, ...snapshot.preferences.customExercises].map(e => [e.id, e]));
  const availableDays = snapshot.profile?.availableDays ?? 1;
  const days = restCheckinDays(snapshot.restCheckins);
  const checkedIn = checkedInDays(days);
  const daily = { checkedIn, from: options.dailyStreakFrom ?? DAILY_STREAK_FROM, schedule: dayScheduleFrom(snapshot.preferences.daySchedule) };
  const facts = (upTo: SessionFact[], at: number) => factsFor(upTo, at, availableDays, snapshot.mesocycles, id => catalog.get(id), daily);
  const { streak, bySource, badgeValues } = facts(list, now);
  bySource.lesson = finishedLessons(learned).length * XP_TABLE.lesson;
  // Compared as calendar days, not through the clock's time zone: the AI connector's server may run in UTC while the
  // lifter's today is already tomorrow there. No lifter can have checked in past possibleToday's latest day.
  const latest = possibleToday(now).latest;
  bySource.restCheckin = new Set([...days].filter(day => isDay(day) && day <= latest)).size * XP_TABLE.restCheckin;
  const xp = { ...levelFor(sum(bySource)), bySource };
  return {
    streak: { current: streak.current, longest: streak.longest, weekDots: streak.weekDots, passes: streak.passes,
      weeks: streak.weeks, towardPass: streak.towardPass, lastTrained: list.length > 0 ? dayStart(list[list.length - 1].at) : null,
      toExplain: streak.toExplain },
    xp,
    lessonsDue: lessonsDueFor(snapshot, list),
    badges: withEarnedAt(badgesFor(badgeValues), list, facts),
    records: { heaviestLift: heaviestLift(list) },
  };
}

interface Facts { streak: StreakFacts; bySource: Record<XpSource, number>; badgeValues: Record<BadgeId, number> }

/** The daily streak rule's inputs: local midnights with a Rest day check-in, the rule's first day, Training days and Days off. */
interface DailyRule { checkedIn: ReadonlySet<number>; from: number; schedule: DaySchedule }

/** Local midnights of "YYYY-MM-DD" days; malformed days are skipped. */
function checkedInDays(days: Iterable<string>): Set<number> {
  const out = new Set<number>();
  for (const day of days) { const t = midnightOfDay(day); if (t !== undefined) out.add(t); }
  return out;
}

/** Streak, XP by source and badge values for a run of Sessions, as of `now`. */
function factsFor(list: SessionFact[], now: number, availableDays: number, mesocycles: Mesocycle[],
  lookup: (id: string) => Exercise | undefined, daily: DailyRule): Facts {
  const streak = streakFor(list, now, availableDays, mesocycles, daily);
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
  const xp: Record<XpSource, number> = { session: 0, hardSet: 0, personalBest: 0, perfectWeek: 0, finishedDeload: 0, finishedMesocycle: 0, lesson: 0, restCheckin: 0 };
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
  toExplain: number | null;
}

/** A calendar week that follows Training days: the weekdays planned (0 = Monday) and the first day they apply. */
interface WeekSchedule { planned: Set<number>; from: number }

/**
 * The Training days a calendar week follows, or null when it infers planned days from Sessions per week. The block is
 * the one trained last that week, else the active one; it follows Training days once the lifter set them
 * (`schedule.since`). A Workout moved by a Day off plans the day it moved to.
 */
function weekScheduleFor(week: number, inWeek: SessionFact[], mesocycles: Mesocycle[], schedule: DaySchedule): WeekSchedule | null {
  const last = inWeek.at(-1);
  const meso = last?.meso ?? mesocycles.find(m => m.active);
  if (!meso || !(meso.id in schedule.since)) return null;
  const from = Math.max(schedule.since[meso.id], dayStart(meso.createdAt));
  if (from >= addDays(week, 7)) return null;
  const planned = new Set<number>();
  if (last || !isBlockComplete(meso)) {
    for (const w of workoutsForWeek(meso, last?.week ?? currentTrainingWeek(meso))) planned.add(w.dayOfWeek);
  }
  const first = dayKey(week), end = dayKey(addDays(week, 6));
  for (const l of schedule.logs) {
    const moved = l.movedTo && l.movedTo >= first && l.movedTo <= end ? midnightOfDay(l.movedTo) : undefined;
    if (moved !== undefined) planned.add(dayIndex(moved, week));
  }
  return { planned, from };
}

/** A Day off whose reason excuses the day ("Just missed it" does not). */
const excuses = (log: DayLog | undefined): boolean => !!log && REASON_EFFECTS[log.reason].excuses;

/** Without Training days, each untrained day up to today with an excusing Day off asks for one Session fewer. */
function excusedTarget(target: number, week: number, firstIndex: number, today: number, perDay: ReadonlyMap<number, number>,
  logs: ReadonlyMap<string, DayLog>): number {
  let out = target;
  for (let i = firstIndex; i < 7; i++) {
    const day = addDays(week, i);
    if (day <= today && !perDay.get(day) && excuses(logs.get(dayKey(day)))) out = Math.max(0, out - 1);
  }
  return out;
}

/**
 * Day streak over calendar days. Every day is a training day or a rest day:
 * - A week that follows Training days (weekScheduleFor): the scheduled weekdays are training days, every other day is
 *   a rest day. A Session on a rest day is a bonus day and adds.
 * - Any other week infers them: plans set Sessions per week, so a day is a planned training day only once the days
 *   left in the week (Monday to Sunday) are fewer than the Sessions still to do. Each untrained day with an excusing
 *   Day off asks for one Session fewer (excusedTarget).
 *
 * - A trained day and a checked-in rest day (a Rest day check-in) keep the streak alive and add a day. A check-in
 *   never stands in for a Session: on a planned training day it changes nothing.
 * - A logged Day off (any reason but "Just missed it") is excused: it neither adds nor breaks.
 * - Daily rule (from `daily.from`): a past rest day with no check-in is missed like a planned day. Before it, every rest
 *   day kept the streak and added a day once a streak had started, so history before the switch is unchanged.
 * - A missed day spends a pass when one is held, and the saved day still adds a day; with none it holds the streak
 *   (no growth, no reset, no progress toward a pass) and shows as missed. The streak resets to 0 only after a whole
 *   calendar week (Monday to Sunday, fully past) with no Session, no Rest day check-in and no logged Day off.
 * - Every `PASS_RULE.days` streak days earn a pass, up to `PASS_RULE.max`.
 * - Today adds once trained or checked in (when it can be a rest day) and never breaks anything while it is still open.
 * - The week of the first Session only asks for as many Sessions as days were left in it (for the streak; a perfect
 *   week always needs every planned Session).
 */
function streakFor(list: SessionFact[], now: number, availableDays: number, mesocycles: Mesocycle[], daily: DailyRule): StreakFacts {
  const today = dayStart(now), thisWeek = calendarWeek(now).start;
  const perDay = new Map<number, number>();
  for (const s of list) perDay.set(dayStart(s.at), (perDay.get(dayStart(s.at)) ?? 0) + 1);
  const logs = new Map(daily.schedule.logs.map(l => [l.date, l]));
  const first = list.length > 0 ? dayStart(list[0].at) : today;
  let run = 0, longest = 0, passes = 0, towardPass = 0, perfectWeeks = 0;
  let toExplain: number | null = null;
  const weeks: StreakWeek[] = [];
  let weekDots: WeekDot[] = [];
  // A missed day spends a held pass (the saved day still adds); with none it holds the streak. Only an empty week resets it.
  const miss = (): DayState => {
    if (passes > 0) { passes--; covered = true; return "passed"; }
    broke = true;
    return "missed";
  };
  let broke = false, covered = false;
  const grow = (): boolean => {
    run++;
    if (++towardPass < PASS_RULE.days) return false;
    towardPass = 0;
    if (passes >= PASS_RULE.max) return false;
    passes++;
    return true;
  };
  for (let week = calendarWeek(first).start; week <= thisWeek; week = addDays(week, 7)) {
    const { inWeek, planned, target: fullTarget, firstIndex } = weekPlan(list, week, first, availableDays);
    const perfect = inWeek.length > 0 && inWeek.length >= planned;
    if (perfect) perfectWeeks++;
    const sched = weekScheduleFor(week, inWeek, mesocycles, daily.schedule);
    const scheduled = (i: number, day: number) => !!sched && sched.planned.has(i) && day >= sched.from;
    const target = sched ? fullTarget : excusedTarget(fullTarget, week, firstIndex, today, perDay, logs);
    let done = 0, owed = 0, earnedPass = false;
    broke = false; covered = false;
    const days: DayState[] = [];
    for (let i = 0; i < 7; i++) {
      const day = addDays(week, i);
      const trained = perDay.get(day) ?? 0, checked = daily.checkedIn.has(day);
      const excused = trained === 0 && excuses(logs.get(dayKey(day)));
      if (list.length === 0 || day < first || day > today) {
        days.push("rest");
        continue;
      }
      done += trained;
      // A training day: scheduled, or (inferred) one the week's Sessions can no longer spare.
      const deficit = sched ? 0 : overSlack(target, done, i);
      const missedSessions = sched ? (scheduled(i, day) ? 1 : 0) : deficit - owed;
      if (day === today && trained === 0) {
        // Still open: a check-in on a day that can be a rest day adds it; nothing breaks until the day is over.
        if (excused) days.push("excused");
        else if (checked && missedSessions <= 0) { earnedPass = grow() || earnedPass; days.push("checkedIn"); }
        else days.push("rest");
        longest = Math.max(longest, run);
        continue;
      }
      owed = deficit;
      let state: DayState;
      if (trained > 0) {
        earnedPass = grow() || earnedPass;
        state = sched && !sched.planned.has(i) ? "bonus" : "trained";
      } else if (excused) {
        state = "excused";
      } else if (missedSessions > 0) {
        state = "passed";
        for (let k = 0; k < missedSessions; k++) if (miss() === "missed") state = "missed";
        // A day a pass saved counts as a streak day, so a held pass is worth more than going without one.
        if (state === "passed" && run > 0) earnedPass = grow() || earnedPass;
        // Ember asks about a missed training day in the last 6 days with nothing logged (a weekday name stays unambiguous).
        if (!logs.has(dayKey(day)) && day > addDays(today, -7)) toExplain = day;
      } else if (checked) {
        earnedPass = grow() || earnedPass;
        state = "checkedIn";
      } else if (day < daily.from || run === 0) {
        if (run > 0) earnedPass = grow() || earnedPass;
        state = "rest";
      } else {
        state = miss();
        if (state === "passed") earnedPass = grow() || earnedPass;
      }
      days.push(state);
      longest = Math.max(longest, run);
    }
    if (week === thisWeek) {
      // Today and later: a logged Day off is excused; the training days still to come are planned.
      let still = Math.max(0, target - done);
      weekDots = days.map((state, i) => {
        const date = addDays(week, i);
        const trained = (perDay.get(date) ?? 0) > 0;
        if (date >= today && !trained && state !== "checkedIn") {
          if (excuses(logs.get(dayKey(date)))) state = "excused";
          else if (sched ? scheduled(i, date) : still > 0) { if (!sched) still--; state = "planned"; }
        }
        return { date, trained, checkedIn: daily.checkedIn.has(date), isToday: date === today, state };
      });
    }
    // A whole calendar week, fully past, with no Session, no Rest day check-in and no logged Day off ends the streak.
    const weekDays = Array.from({ length: 7 }, (_, i) => addDays(week, i));
    if (addDays(week, 7) <= today && inWeek.length === 0
      && !weekDays.some(d => daily.checkedIn.has(d) || excuses(logs.get(dayKey(d))))) {
      run = 0; towardPass = 0;
    }
    if (list.length === 0) break;
    const status: StreakWeek["status"] = perfect ? "perfect" : week === thisWeek ? "open" : broke ? "missed" : covered ? "passed" : "missed";
    weeks.push({ start: week, status, earnedPass });
  }
  return { current: run, longest, passes, perfectWeeks, weeks, towardPass, weekDots, toExplain };
}

/**
 * One calendar week's Session target. The first week only asks for the days left in it, so a late start never counts
 * as missed days; `planned` (every planned Session) is what a perfect week means.
 */
function weekPlan(list: SessionFact[], week: number, first: number, availableDays: number) {
  const inWeek = list.filter(s => calendarWeek(s.at).start === week);
  const firstIndex = week === calendarWeek(first).start ? dayIndex(first, week) : 0;
  const planned = weekTarget(inWeek, availableDays);
  return { inWeek, planned, target: Math.min(planned, 7 - firstIndex), firstIndex };
}

/**
 * The week's slack rule: how many of the week's Sessions can no longer fit in the days left after day `i` (0 is
 * Monday) once `done` are done. Above 0 the day is a planned training day; 0 means it can be a rest day.
 */
function overSlack(target: number, done: number, i: number): number {
  return Math.max(0, target - done - (6 - i));
}

/** Whether today can be a rest day, from the same rule the streak uses to decide a planned training day. */
export interface RestEligibility {
  /** No Session today and today is not a training day: unscheduled when Training days are set, else the Sessions still owed this week fit in the days left after today. */
  restEligible: boolean;
  trainedToday: boolean;
  /** A Day off that excuses today is already logged. */
  dayOffToday: boolean;
  /** The week follows Training days (the lifter set them for the block). */
  scheduled: boolean;
  /** Sessions still to do this calendar week (Monday to Sunday). */
  owed: number;
  /** Days left in the week after today. */
  daysLeft: number;
  /**
   * No Training days are set and a Session is still open this week, so today could go either way: Home leads with the
   * workout and offers the Rest day check-in only when the lifter says they are resting (never "how was your day off?"
   * on a day they meant to train).
   */
  flexible: boolean;
}

/**
 * Today's rest-eligibility (spec #81): the Rest day check-in shows only when this is true; on a training day only the
 * workout (and "Take the day off") shows. With Training days set, the unscheduled days are the rest days; without them,
 * rest days come from slack in the week, the same rule streakFor uses.
 */
export function restEligibility(snapshot: Snapshot, now: number): RestEligibility {
  const list = sessions(snapshot.mesocycles, now);
  const today = dayStart(now), week = calendarWeek(now).start;
  const first = list.length > 0 ? Math.min(dayStart(list[0].at), today) : today;
  const { inWeek, target: fullTarget, firstIndex } = weekPlan(list, week, first, snapshot.profile?.availableDays ?? 1);
  const schedule = dayScheduleFrom(snapshot.preferences.daySchedule);
  const logs = new Map(schedule.logs.map(l => [l.date, l]));
  const perDay = new Map<number, number>();
  for (const s of inWeek) perDay.set(dayStart(s.at), (perDay.get(dayStart(s.at)) ?? 0) + 1);
  const sched = weekScheduleFor(week, inWeek, snapshot.mesocycles, schedule);
  const i = dayIndex(today, week);
  const trainedToday = inWeek.some(s => dayStart(s.at) === today);
  const dayOffToday = !trainedToday && excuses(logs.get(dayKey(today)));
  const doneBefore = inWeek.filter(s => dayStart(s.at) < today).length;
  const done = inWeek.length;
  // Today's own Day off is left out, so logging it never turns today into a rest day.
  const target = sched ? fullTarget : excusedTarget(fullTarget, week, firstIndex, addDays(today, -1), perDay, logs);
  const trainingDay = sched ? sched.planned.has(i) && today >= sched.from : overSlack(target, doneBefore, i) > 0;
  const restEligible = !trainedToday && !trainingDay;
  const owed = Math.max(0, target - done);
  return {
    restEligible, trainedToday, dayOffToday, scheduled: !!sched, owed, daysLeft: 6 - i,
    flexible: !sched && restEligible && !dayOffToday && owed > 0,
  };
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

/**
 * The level bar before and after gaining `gained` XP on top of `before` total, for the claim animation. When a
 * level is crossed the bar starts empty in the new level, so it always fills forward.
 */
export function levelBarFill(beforeTotal: number, gained: number): {
  level: number; from: number; to: number; /** XP into the level before and after, and the level's size, for the exact readout. */ fromXp: number; toXp: number; size: number;
} {
  const before = levelFor(beforeTotal), after = levelFor(beforeTotal + Math.max(0, gained));
  const same = after.level === before.level;
  const to = levelFraction(after);
  const from = same ? levelFraction(before) : 0;
  const fromXp = same ? before.intoLevel : 0;
  return { level: after.level, from, to: Math.max(from, to), fromXp, toXp: Math.max(fromXp, after.intoLevel), size: after.intoLevel + after.toNextLevel };
}

function addDays(t: number, days: number): number {
  const d = new Date(t);
  d.setDate(d.getDate() + days);
  return d.getTime();
}
