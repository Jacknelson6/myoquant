// Turns stored wearable recovery days into a recovery level for today (spec #52). Pure and provider-agnostic:
// it reads only the normalized fields below. Recovery data can only ever make training easier, never harder.
import { autoProgressionOn, type ReadinessSnapshot, type RecoveryLevel, type RestCheckin, type UserProfile } from "./types.ts";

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

/** HRV this far under the lifter's own baseline marks an otherwise normal day low (Oura's score lags a sharp HRV dip). */
export const HRV_DIP_RATIO = 0.75;
/** Readings needed before the HRV baseline counts, and how far back it looks. */
export const HRV_BASELINE_MIN = 5;
export const HRV_BASELINE_DAYS = 14;

/** Mean HRV over the days before `day` (up to HRV_BASELINE_DAYS back), or undefined with too few readings. */
export function hrvBaseline(days: readonly RecoveryDay[], day: string): number | undefined {
  const from = dayBefore(day, HRV_BASELINE_DAYS);
  const vals = days.filter(d => d.day < day && d.day >= from && typeof d.hrvMs === "number" && d.hrvMs > 0).map(d => d.hrvMs as number);
  return vals.length >= HRV_BASELINE_MIN ? vals.reduce((a, b) => a + b, 0) / vals.length : undefined;
}

/**
 * The level for one day's reading. A day with no score and no sleep figure is "none". With an HRV `baseline`, a night
 * well under it caps the day at low; that only ever eases training, so a missing baseline simply skips the rule.
 */
export function levelFor(d: RecoveryDay | undefined, baseline?: number): RecoveryLevel {
  if (!d) return "none";
  const score = typeof d.readinessScore === "number" ? d.readinessScore : undefined;
  const sleep = typeof d.sleepMinutes === "number" ? d.sleepMinutes : undefined;
  const rhr = d.contributors?.resting_heart_rate;
  const fever = typeof d.tempDeviationC === "number" && d.tempDeviationC >= FEVER_DEVIATION_C && typeof rhr === "number" && rhr < WEAK_RHR_CONTRIBUTOR;
  if ((score !== undefined && score < VERY_LOW_SCORE) || fever) return "very_low";
  if ((score !== undefined && score < LOW_SCORE) || (sleep !== undefined && sleep < SHORT_SLEEP_MINUTES)) return "low";
  if (score === undefined) return "none";
  if (baseline !== undefined && typeof d.hrvMs === "number" && d.hrvMs > 0 && d.hrvMs < baseline * HRV_DIP_RATIO) return "low";
  return score >= GOOD_SCORE ? "good" : "normal";
}

const isLow = (l: RecoveryLevel) => l === "low" || l === "very_low";

/** YYYY-MM-DD for `days` before the given YYYY-MM-DD (calendar arithmetic in UTC, so no DST drift). */
export function dayBefore(day: string, days: number): string {
  const t = Date.parse(`${day}T00:00:00Z`) - days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** Whole calendar days from one YYYY-MM-DD to a later one (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** True for a real YYYY-MM-DD calendar day ("2027-02-30" is not). */
export function isDay(day: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && dayBefore(day, 0) === day;
}

/** Local midnight (epoch ms) of a YYYY-MM-DD day, or undefined when it is not a real day. */
export function midnightOfDay(day: string): number | undefined {
  if (!isDay(day)) return undefined;
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}

/**
 * The days that can be some lifter's today at `now`, whatever time zone the code runs in: the UTC day, plus one day
 * either side. The AI connector runs on a server that may be in UTC, so it checks a lifter's local day against this.
 */
export function possibleToday(now: number): { earliest: string; latest: string } {
  const utc = new Date(now).toISOString().slice(0, 10);
  return { earliest: dayBefore(utc, 1), latest: dayBefore(utc, -1) };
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
  const level = levelFor(todays, hrvBaseline(days, today));
  if (!todays || level === "none") return undefined;
  const lowIn = (n: number) => Array.from({ length: n }, (_, i) => byDay.get(dayBefore(today, i))).filter(d => d && isLow(levelFor(d, hrvBaseline(days, d.day)))).length;
  const num = (v: number | null | undefined) => (typeof v === "number" ? v : undefined);
  return {
    day: today, source: todays.provider, level,
    score: num(todays.readinessScore), sleepMinutes: num(todays.sleepMinutes), hrvMs: num(todays.hrvMs), restingHr: num(todays.restingHr),
    lowDays3: lowIn(3), lowDays7: lowIn(7),
  };
}

/**
 * The manual Recovery level from a Rest day check-in (spec #81): poor sleep and run down is very low, either is low,
 * good sleep and fresh is good, any other answer is normal. No sleep and no energy answer is "none".
 */
export function checkinLevel(c: Pick<RestCheckin, "sleep" | "energy"> | undefined): RecoveryLevel {
  if (!c || (!c.sleep && !c.energy)) return "none";
  const poor = c.sleep === "poor", runDown = c.energy === "run_down";
  if (poor && runDown) return "very_low";
  if (poor || runDown) return "low";
  return c.sleep === "good" && c.energy === "fresh" ? "good" : "normal";
}

/** Today's manual snapshot from the lifter's own check-ins, or undefined when today has no sleep or energy answer. */
function checkinSnapshot(checkins: RestCheckin[], today: string): ReadinessSnapshot | undefined {
  const byDay = new Map(checkins.map(c => [c.day, c]));
  const todays = byDay.get(today);
  const level = checkinLevel(todays);
  if (!todays || level === "none") return undefined;
  const lowIn = (n: number) => Array.from({ length: n }, (_, i) => byDay.get(dayBefore(today, i))).filter(c => isLow(checkinLevel(c))).length;
  return { day: today, source: "checkin", level, ...(todays.sleep ? { sleep: todays.sleep } : {}), ...(todays.energy ? { energy: todays.energy } : {}),
    lowDays3: lowIn(3), lowDays7: lowIn(7) };
}

/**
 * Today's Recovery level for the go-easier rule: Oura wins when it has a reading for today (and the connection is
 * healthy); otherwise today's Rest day check-in fills in. Undefined when neither has one.
 */
export function todaysReadiness(input: { days?: RecoveryDay[]; connected?: boolean; checkins?: RestCheckin[] }, today: string): ReadinessSnapshot | undefined {
  return (input.days ? readinessSnapshot(input.days, today, input.connected === true) : undefined)
    ?? checkinSnapshot(input.checkins ?? [], today);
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
