import type { Mesocycle, Workout } from "./training/types.ts";
import { currentTrainingWeek, isBlockComplete, isSlotClosed, plannedWorkout, workoutsForWeek } from "./training/weeks.ts";
import { getRIRForWeek, isDeloadWeek } from "./rir.ts";
import { isLoggedSet } from "./training/metrics.ts";

/** "1 set", "2 sets". One helper so counts never read "1 sets". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The streak page's count of perfect weeks, gentle when there are none yet. */
export function perfectWeeksLine(n: number): string {
  return n === 0 ? "No perfect weeks yet." : `${plural(n, "perfect week")} so far.`;
}

/** Monday 00:00 to Sunday 23:59 (local time) of the week containing `now`. */
export function calendarWeek(now: number = Date.now()): { start: number; end: number } {
  const d = new Date(now);
  const day = d.getDay();
  const monday = new Date(d);
  monday.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  monday.setHours(0, 0, 0, 0);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);
  return { start: monday.getTime(), end: sunday.getTime() };
}

/**
 * When the lifter last finished a Session, in words: "today", "yesterday", a weekday inside the last week, else
 * "N days ago". Null before the first Session. Lets Home show at a glance that a day passed without training.
 */
export function lastTrainedLabel(mesocycles: readonly Mesocycle[], now: number): string | null {
  let last = 0;
  for (const m of mesocycles) for (const r of m.completedWorkouts ?? []) if (r.completedAt > last && r.completedAt <= now) last = r.completedAt;
  if (!last) return null;
  const day = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const days = Math.round((day(now) - day(last)) / 864e5);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return new Date(last).toLocaleDateString("en-US", { weekday: "long" });
  return `${days} days ago`;
}

export type HeroStatus = "next" | "rest" | "blockComplete";

/**
 * The one source of truth for "which week is it" on Home. `currentWeek` is always
 * the first week with an unlogged slot (the week Start workout trains). `rest` means
 * the previous training week was finished during this calendar week and nothing of
 * the current week is logged yet, so the lifter is between weeks.
 */
export interface WeekState {
  status: HeroStatus;
  currentWeek: number;
  totalWeeks: number;
  isDeload: boolean;
  rir: number;
  /** Week just finished when status is "rest", otherwise null. */
  finishedWeek: number | null;
  weeksToGo: number;
}

export function weekState(meso: Mesocycle, now: number = Date.now()): WeekState {
  const totalWeeks = meso.durationWeeks;
  const history = meso.completedWorkouts ?? [];
  if (isBlockComplete(meso)) {
    return { status: "blockComplete", currentWeek: totalWeeks, totalWeeks, isDeload: true,
      rir: getRIRForWeek(totalWeeks, totalWeeks), finishedWeek: totalWeeks, weeksToGo: 0 };
  }
  const currentWeek = currentTrainingWeek(meso);
  const base = {
    currentWeek, totalWeeks, isDeload: isDeloadWeek(currentWeek, totalWeeks),
    rir: getRIRForWeek(currentWeek, totalWeeks), weeksToGo: totalWeeks - currentWeek + 1,
  };
  const startedCurrent = history.some((r) => r.week === currentWeek);
  const prev = currentWeek - 1;
  if (!startedCurrent && prev >= 1) {
    const lastAt = Math.max(0, ...history.filter((r) => r.week === prev).map((r) => r.completedAt ?? 0));
    const { start, end } = calendarWeek(now);
    if (lastAt >= start && lastAt <= end) return { ...base, status: "rest", finishedWeek: prev };
  }
  return { ...base, status: "next", finishedWeek: null };
}

/** Plain-English effort target for a week of the block. */
export function effortInWords(week: number, totalWeeks: number): string {
  if (isDeloadWeek(week, totalWeeks)) return "Deload week: lighter weights and half the sets";
  const rir = getRIRForWeek(week, totalWeeks);
  if (rir === 0) return "Push every set close to failure";
  return `Stop each set about ${plural(rir, "rep")} short of failure`;
}

/** Planned vs logged sets and sessions for one week of the block (deload-aware). */
export function weekProgress(meso: Mesocycle, week: number): {
  plannedSets: number; doneSets: number; plannedWorkouts: number; doneWorkouts: number;
} {
  const slots = workoutsForWeek(meso, week);
  let plannedSets = 0;
  for (const w of slots) {
    try { plannedSets += plannedWorkout(meso, w.id, week).exercises.reduce((s, e) => s + e.targetSets, 0); }
    catch { /* slot no longer in the plan */ }
  }
  const records = (meso.completedWorkouts ?? []).filter((r) => r.week === week);
  const doneSets = records.reduce((s, r) => s + r.exercises.reduce((t, e) => t + e.sets.filter(isLoggedSet).length, 0), 0);
  const doneWorkouts = slots.filter((w) => records.some((r) => r.workoutId === w.id)).length;
  return { plannedSets, doneSets, plannedWorkouts: slots.length, doneWorkouts };
}

export type VerdictTone = "good" | "ok" | "warn";
export interface Verdict { tone: VerdictTone; label: string; sentence: string }

/**
 * What Start workout launches: the first slot of the current week with no completion record,
 * or "allDone" when there is nothing left to start (every week of the block is logged).
 */
export type StartTarget = { kind: "workout"; workout: Workout; week: number } | { kind: "allDone" };

export function startTarget(meso: Mesocycle): StartTarget {
  if (isBlockComplete(meso)) return { kind: "allDone" };
  const week = currentTrainingWeek(meso);
  const next = workoutsForWeek(meso, week).find((w) => !isSlotClosed(meso, week, w.id));
  return next ? { kind: "workout", workout: next, week } : { kind: "allDone" };
}
