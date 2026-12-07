// Training days and days off. Shared by the app and the AI connector (docs/adr/0002): pure, no store, no clock.
//
// A Workout's `dayOfWeek` is its Training day, 0 = Monday to 6 = Sunday, the same Monday-first week the streak uses.
// A Mesocycle follows its Training days only from the day the lifter set them (`since`); before that, and for blocks
// whose days were never set, the streak keeps inferring planned days from Sessions per week (progress/engine.ts).
//
// A Day off is one logged record per calendar day: why the lifter skipped (or "missed" for "Just missed it"), and
// where today's Workout moved to, if anywhere. It lives in user_preferences.day_schedule (jsonb) and travels through
// the preferences outbox kind (docs/adr/0001).
import type { Exercise, Mesocycle, MuscleGroup, Workout } from "./types.ts";
import { workoutsForWeek } from "./weeks.ts";

export type DayOffReason = "sore" | "sick" | "tired" | "busy" | "other" | "missed";

/** The reasons offered in the Day off sheet, in order. "missed" is only offered when asking about a past day. */
export const DAY_OFF_REASONS = ["sore", "sick", "tired", "busy", "other"] as const satisfies readonly DayOffReason[];

export const REASON_LABEL: Record<DayOffReason, string> = {
  sore: "Sore", sick: "Sick", tired: "Too tired", busy: "Busy or travel", other: "Other", missed: "Just missed it",
};

/**
 * What each reason does, the one table for it. Nothing here is new training science: each effect reuses a rule the
 * coach already has.
 * - `excuses`: the day neither breaks the Streak nor adds to it.
 * - `soreCheckIn`: the next Check-in starts the skipped Workout's muscles at Sore (the lifter can change it), so the
 *   existing soreness rules decide their sets.
 * - `holdLoad`: the next Session repeats last time's weights and reps (the existing "repeat" rule) instead of progressing.
 * - `holdSets`: the next Session keeps each Exercise at last time's set count instead of adding sets.
 * - `lighterWeek`: counts toward `SICK_DAYS_FOR_LIGHTER_WEEK`, which offers the existing early Deload Proposal.
 */
export const REASON_EFFECTS: Record<DayOffReason, { excuses: boolean; soreCheckIn: boolean; holdLoad: boolean; holdSets: boolean; lighterWeek: boolean }> = {
  sore: { excuses: true, soreCheckIn: true, holdLoad: false, holdSets: false, lighterWeek: false },
  sick: { excuses: true, soreCheckIn: false, holdLoad: true, holdSets: true, lighterWeek: true },
  tired: { excuses: true, soreCheckIn: false, holdLoad: true, holdSets: false, lighterWeek: false },
  busy: { excuses: true, soreCheckIn: false, holdLoad: false, holdSets: false, lighterWeek: false },
  other: { excuses: true, soreCheckIn: false, holdLoad: false, holdSets: false, lighterWeek: false },
  missed: { excuses: false, soreCheckIn: false, holdLoad: false, holdSets: false, lighterWeek: false },
};

/** Sick days in one calendar week that offer a lighter week (the early Deload Proposal). */
export const SICK_DAYS_FOR_LIGHTER_WEEK = 2;

export interface DayLog {
  /** Local calendar day, YYYY-MM-DD. One log per day. */
  date: string;
  reason: DayOffReason;
  /** The day the skipped Workout moved to (same week), when the lifter moved it instead of skipping it. */
  movedTo?: string;
  mesocycleId?: string;
  /** The Workout planned that day, so a Sore day knows which muscles. */
  workoutId?: string;
  /** When it was logged; the later log for a day wins across devices. */
  at: number;
}

export interface DaySchedule {
  logs: DayLog[];
  /** Mesocycle id to local midnight of the day its Training days were set. Absent: the block infers planned days. */
  since: Record<string, number>;
}

export const EMPTY_DAY_SCHEDULE: DaySchedule = { logs: [], since: {} };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const REASONS = new Set<string>(Object.keys(REASON_EFFECTS));

/** Read a stored, cloud or backup value. Anything malformed is dropped. */
export function dayScheduleFrom(raw: unknown): DaySchedule {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { logs: [], since: {} };
  const r = raw as Record<string, unknown>;
  const byDate = new Map<string, DayLog>();
  for (const v of Array.isArray(r.logs) ? r.logs : []) {
    if (!v || typeof v !== "object") continue;
    const l = v as Record<string, unknown>;
    if (typeof l.date !== "string" || !DATE.test(l.date) || typeof l.reason !== "string" || !REASONS.has(l.reason)) continue;
    const log: DayLog = { date: l.date, reason: l.reason as DayOffReason, at: typeof l.at === "number" && Number.isFinite(l.at) ? l.at : 0 };
    if (typeof l.movedTo === "string" && DATE.test(l.movedTo)) log.movedTo = l.movedTo;
    if (typeof l.mesocycleId === "string") log.mesocycleId = l.mesocycleId;
    if (typeof l.workoutId === "string") log.workoutId = l.workoutId;
    const seen = byDate.get(log.date);
    if (!seen || log.at >= seen.at) byDate.set(log.date, log);
  }
  const since: Record<string, number> = {};
  if (r.since && typeof r.since === "object" && !Array.isArray(r.since)) {
    for (const [id, t] of Object.entries(r.since as Record<string, unknown>)) if (typeof t === "number" && Number.isFinite(t)) since[id] = t;
  }
  return { logs: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)), since };
}

/** Two copies merged: per day the later log wins; a block's Training days count from the earlier start. */
export function mergeDaySchedule(a: DaySchedule, b: DaySchedule): DaySchedule {
  const since = { ...a.since };
  for (const [id, t] of Object.entries(b.since)) since[id] = id in since ? Math.min(since[id], t) : t;
  return dayScheduleFrom({ logs: [...a.logs, ...b.logs], since });
}

/** True when `b` holds a log or a start that `a` lacks or has older. */
export function addsToSchedule(a: DaySchedule, b: DaySchedule): boolean {
  const merged = mergeDaySchedule(a, b);
  return JSON.stringify(merged) !== JSON.stringify(dayScheduleFrom(a));
}

/** Adds or replaces the log for its day. */
export function withLog(schedule: DaySchedule, log: DayLog): DaySchedule {
  return { ...schedule, logs: [...schedule.logs.filter(l => l.date !== log.date), log].sort((a, b) => a.date.localeCompare(b.date)) };
}

// ---- Calendar days ------------------------------------------------------------------------------------------------

/** The local calendar day of a timestamp, YYYY-MM-DD. */
export function dayKey(t: number): string {
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local midnight of a YYYY-MM-DD day. */
export function dayFromKey(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}

/** 0 = Monday to 6 = Sunday for a timestamp. */
export function weekdayOf(t: number): number {
  return (new Date(t).getDay() + 6) % 7;
}

export const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const WEEKDAY_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// ---- Training days ------------------------------------------------------------------------------------------------

/** True when the block follows its Training days (the lifter set them). */
export const followsTrainingDays = (schedule: DaySchedule, mesoId: string): boolean => mesoId in schedule.since;

/** Workouts of a block week on a weekday. */
export function workoutsOn(meso: Mesocycle, week: number, weekday: number): Workout[] {
  return workoutsForWeek(meso, week).filter(w => w.dayOfWeek === weekday);
}

/** Another Workout of the block already on that weekday, if any. Two on one day are allowed only after the lifter agrees. */
export function dayTakenBy(meso: Mesocycle, workoutId: string, weekday: number): Workout | undefined {
  return meso.workouts.find(w => w.id !== workoutId && w.dayOfWeek === weekday);
}

/** Moves a Workout to a weekday in the template and in every week override, so every week agrees. */
export function setTrainingDay(meso: Mesocycle, workoutId: string, weekday: number): Mesocycle {
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) throw new Error("invalid_weekday");
  if (!meso.workouts.some(w => w.id === workoutId)) throw new Error("Workout does not belong to this plan.");
  const move = (ws: Workout[]) => ws.map(w => (w.id === workoutId ? { ...w, dayOfWeek: weekday } : w));
  const weekWorkouts = meso.weekWorkouts
    ? Object.fromEntries(Object.entries(meso.weekWorkouts).map(([k, ws]) => [k, move(ws)])) : meso.weekWorkouts;
  return { ...meso, workouts: move(meso.workouts), ...(weekWorkouts ? { weekWorkouts } : {}) };
}

/**
 * The first day after `today` and up to Sunday that is free for a moved Workout: nothing planned, nothing trained,
 * no other Workout moved there and not itself a logged day. Undefined when the week has no room.
 */
export function nextFreeDay(input: { meso: Mesocycle; week: number; schedule: DaySchedule; today: number; trained: Set<string> }): string | undefined {
  const { meso, week, schedule, today, trained } = input;
  const taken = new Set(schedule.logs.flatMap(l => [l.date, ...(l.movedTo ? [l.movedTo] : [])]));
  for (let wd = weekdayOf(today) + 1; wd <= 6; wd++) {
    const t = new Date(today); t.setDate(t.getDate() + (wd - weekdayOf(today)));
    const key = dayKey(t.getTime());
    if (workoutsOn(meso, week, wd).length === 0 && !trained.has(key) && !taken.has(key)) return key;
  }
  return undefined;
}

// ---- What a Day off means for the next Session --------------------------------------------------------------------

export interface DayOffEffect {
  /** Repeat last time's weights and reps (no progression). */
  holdLoad: boolean;
  /** Keep each Exercise at last time's set count. */
  holdSets: boolean;
  /** Muscles the next Check-in starts at Sore. */
  soreMuscles: MuscleGroup[];
}

export const NO_DAY_OFF_EFFECT: DayOffEffect = { holdLoad: false, holdSets: false, soreMuscles: [] };

/**
 * Days off logged after the last Session (and up to today) shape the next one, through `REASON_EFFECTS`.
 * A Session started after the days off uses them up, so they apply exactly once.
 */
export function dayOffEffect(input: { schedule: DaySchedule; mesocycles: Mesocycle[]; now: number; lookup: (id: string) => Exercise | undefined }): DayOffEffect {
  const { schedule, mesocycles, now, lookup } = input;
  const last = Math.max(0, ...mesocycles.flatMap(m => (m.completedWorkouts ?? []).map(r => r.completedAt)).filter(t => t <= now));
  const after = last > 0 ? dayKey(last) : "";
  const today = dayKey(now);
  const pending = schedule.logs.filter(l => l.date > after && l.date <= today);
  const effect: DayOffEffect = { holdLoad: false, holdSets: false, soreMuscles: [] };
  const sore = new Set<MuscleGroup>();
  for (const log of pending) {
    const e = REASON_EFFECTS[log.reason];
    effect.holdLoad ||= e.holdLoad;
    effect.holdSets ||= e.holdSets;
    if (!e.soreCheckIn || !log.workoutId) continue;
    const meso = mesocycles.find(m => m.id === log.mesocycleId) ?? mesocycles.find(m => m.workouts.some(w => w.id === log.workoutId));
    const workout = meso?.workouts.find(w => w.id === log.workoutId);
    for (const ex of workout?.exercises ?? []) {
      const muscle = lookup(ex.exerciseId)?.primaryMuscle;
      if (muscle) sore.add(muscle);
    }
  }
  effect.soreMuscles = [...sore];
  return effect;
}

/** Sick days logged in the calendar week (Monday to Sunday) that contains `now`. */
export function sickDaysThisWeek(schedule: DaySchedule, now: number): number {
  const monday = new Date(now); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - weekdayOf(now));
  const sunday = new Date(monday); sunday.setDate(sunday.getDate() + 6);
  const from = dayKey(monday.getTime()), to = dayKey(sunday.getTime());
  return schedule.logs.filter(l => REASON_EFFECTS[l.reason].lighterWeek && l.date >= from && l.date <= to).length;
}
