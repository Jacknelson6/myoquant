// Turns stored wearable recovery days into a recovery level for today (spec #52). Pure and provider-agnostic:
// it reads only the normalized fields below. Recovery data can only ever make training easier, never harder.
import { autoProgressionOn, type ReadinessSnapshot, type RecoveryLevel, type UserProfile } from "./types.ts";

/** One normalized day from a wearable, as stored in `recovery_days`. */
export interface RecoveryDay {
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
  provider: "oura";
  readinessScore?: number | null;
  sleepMinutes?: number | null;
  hrvMs?: number | null;
  restingHr?: number | null;
  tempDeviationC?: number | null;
  /** Provider contributor scores (0 to 100) the rules use, for example `resting_heart_rate`. */
  contributors?: Record<string, number | null> | null;
}

/** Below this readiness score the day is very low. Oura calls below 60 "pay attention"; we act only on clearly poor nights. */
export const VERY_LOW_SCORE = 55;
/** Below this readiness score (and at or above VERY_LOW_SCORE) the day is low. */
export const LOW_SCORE = 65;
/** At or above this the day is good. Good and normal change nothing. */
export const GOOD_SCORE = 85;
/** Under this much sleep the day is at least low, whatever the score. */
export const SHORT_SLEEP_MINUTES = 5 * 60;
/** Likely illness: a temperature rise this large together with a weak resting heart rate contributor. */
export const FEVER_DEVIATION_C = 1.0;
export const WEAK_RHR_CONTRIBUTOR = 50;

/** The level for one day's reading. A day with no score and no sleep figure is "none". */
export function levelFor(d: RecoveryDay | undefined): RecoveryLevel {
  if (!d) return "none";
  const score = typeof d.readinessScore === "number" ? d.readinessScore : undefined;
  const sleep = typeof d.sleepMinutes === "number" ? d.sleepMinutes : undefined;
  const rhr = d.contributors?.resting_heart_rate;
  const fever = typeof d.tempDeviationC === "number" && d.tempDeviationC >= FEVER_DEVIATION_C && typeof rhr === "number" && rhr < WEAK_RHR_CONTRIBUTOR;
  if ((score !== undefined && score < VERY_LOW_SCORE) || fever) return "very_low";
  if ((score !== undefined && score < LOW_SCORE) || (sleep !== undefined && sleep < SHORT_SLEEP_MINUTES)) return "low";
  if (score === undefined) return "none";
  return score >= GOOD_SCORE ? "good" : "normal";
}

const isLow = (l: RecoveryLevel) => l === "low" || l === "very_low";

/** YYYY-MM-DD for `days` before the given YYYY-MM-DD (calendar arithmetic in UTC, so no DST drift). */
export function dayBefore(day: string, days: number): string {
  const t = Date.parse(`${day}T00:00:00Z`) - days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** The lifter's local calendar day for a timestamp. */
export function localDay(now: number | Date = Date.now()): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Today's readiness snapshot, or undefined when there is no reading for today (missing or stale data means no
 * adjustment, never a guess). `healthy` is false when the connection needs reconnecting or is not sharing.
 */
export function readinessSnapshot(days: RecoveryDay[], today: string, healthy = true): ReadinessSnapshot | undefined {
  if (!healthy) return undefined;
  const byDay = new Map(days.map(d => [d.day, d]));
  const todays = byDay.get(today);
  const level = levelFor(todays);
  if (!todays || level === "none") return undefined;
  const lowIn = (n: number) => Array.from({ length: n }, (_, i) => byDay.get(dayBefore(today, i))).filter(d => d && isLow(levelFor(d))).length;
  const num = (v: number | null | undefined) => (typeof v === "number" ? v : undefined);
  return {
    day: today, source: todays.provider, level,
    score: num(todays.readinessScore), sleepMinutes: num(todays.sleepMinutes), hrvMs: num(todays.hrvMs), restingHr: num(todays.restingHr),
    lowDays3: lowIn(3), lowDays7: lowIn(7),
  };
}

/**
 * True when today's reading should hold load: a low or very low reading the lifter did not ignore, with automatic
 * progression on and the "Adjust my training" switch (Settings, Recovery data) on. Deload weeks and First exposure
 * exercises are left alone by the session builder itself.
 */
export function readinessHoldsLoad(readiness: ReadinessSnapshot | undefined,
  profile?: Pick<UserProfile, "autoProgression" | "recoveryAdjusts"> | null): boolean {
  if (!readiness || readiness.ignored || !isLow(readiness.level)) return false;
  return autoProgressionOn(profile) && profile?.recoveryAdjusts !== false;
}

/** Plain words for a level, for the Check-in and Settings. */
export const LEVEL_WORDS: Record<RecoveryLevel, string> = { good: "Good", normal: "Normal", low: "Low", very_low: "Very low", none: "No data" };
