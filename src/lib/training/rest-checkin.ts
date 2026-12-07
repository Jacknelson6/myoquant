// Rest day check-in (spec #81): the record's rules, shared by the store, sync, backup and the AI connector (log_rest_checkin).
// Pure: no store, no clock, no network.
import { isLoggedSet } from "./metrics.ts";
import type { EnergyRating, Exercise, Mesocycle, MuscleGroup, RecoveryCheckIn, RestCheckin, SleepRating, Soreness } from "./types.ts";
import { ALL_MUSCLE_GROUPS } from "./types.ts";

/** Soreness is asked for muscles trained this many calendar days back (today included). */
export const REST_CHECKIN_LOOKBACK_DAYS = 3;

export const SLEEP_RATINGS: readonly SleepRating[] = ["good", "ok", "poor"];
export const ENERGY_RATINGS: readonly EnergyRating[] = ["fresh", "okay", "run_down"];
const SORENESS: readonly Soreness[] = [0, 1, 2];

/** The answers as the card shows them (sentence case); the AI connector's summary uses them lowercased. */
export const SORENESS_LABELS: Record<Soreness, string> = { 0: "Fresh", 1: "Okay", 2: "Sore" };
export const SLEEP_LABELS: Record<SleepRating, string> = { good: "Good", ok: "OK", poor: "Poor" };
export const ENERGY_LABELS: Record<EnergyRating, string> = { fresh: "Fresh", okay: "Okay", run_down: "Run down" };

/** What a save supplies; `updatedAt` is stamped by saveRestCheckin. */
export type RestCheckinInput = Omit<RestCheckin, "updatedAt">;

const midnight = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d; };

/**
 * Muscles worked (primary muscle of an exercise with a logged set) in Sessions finished from local midnight
 * REST_CHECKIN_LOOKBACK_DAYS days before `now` up to `now`, in body order. Empty means the card asks only sleep and energy.
 */
export function musclesForRestCheckin(mesocycles: Mesocycle[], now: number, lookup: (id: string) => Exercise | undefined): MuscleGroup[] {
  const from = midnight(now);
  from.setDate(from.getDate() - REST_CHECKIN_LOOKBACK_DAYS);
  return musclesWorked(mesocycles, from.getTime(), now, lookup);
}

/**
 * musclesForRestCheckin for a lifter's local `day` (YYYY-MM-DD) when the code does not run in the lifter's time zone
 * (the AI connector's server may run in UTC). The window covers that day's lookback in every time zone (UTC+14 to
 * UTC-12), so it never refuses a muscle the app would ask about; at worst it also accepts one trained up to a day
 * earlier. It never reaches past `now`.
 */
export function musclesForRestCheckinDay(mesocycles: Mesocycle[], day: string, now: number, lookup: (id: string) => Exercise | undefined): MuscleGroup[] {
  const HOUR = 3_600_000, dayUtc = Date.parse(`${day}T00:00:00Z`);
  const from = dayUtc - REST_CHECKIN_LOOKBACK_DAYS * 24 * HOUR - 14 * HOUR, to = dayUtc + 24 * HOUR + 12 * HOUR;
  return musclesWorked(mesocycles, from, Math.min(now, to), lookup);
}

function musclesWorked(mesocycles: Mesocycle[], from: number, to: number, lookup: (id: string) => Exercise | undefined): MuscleGroup[] {
  const worked = new Set<MuscleGroup>();
  for (const meso of mesocycles) {
    for (const record of meso.completedWorkouts ?? []) {
      if (record.completedAt < from || record.completedAt > to) continue;
      for (const ex of record.exercises) {
        const muscle = lookup(ex.exerciseId)?.primaryMuscle;
        if (muscle && ex.sets.some(isLoggedSet)) worked.add(muscle);
      }
    }
  }
  return ALL_MUSCLE_GROUPS.filter(m => worked.has(m));
}

/** A clean record from untrusted input (a cloud row, a backup, a connector call), or null when the day is unusable. */
export function cleanRestCheckin(raw: unknown): RestCheckin | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.day)) return null;
  const soreness: RecoveryCheckIn = {};
  if (r.soreness && typeof r.soreness === "object" && !Array.isArray(r.soreness)) {
    for (const [m, v] of Object.entries(r.soreness as Record<string, unknown>)) {
      if ((ALL_MUSCLE_GROUPS as readonly string[]).includes(m) && SORENESS.includes(v as Soreness)) soreness[m as MuscleGroup] = v as Soreness;
    }
  }
  const out: RestCheckin = { day: r.day, soreness, updatedAt: typeof r.updatedAt === "number" && Number.isFinite(r.updatedAt) ? r.updatedAt : 0 };
  if (SLEEP_RATINGS.includes(r.sleep as SleepRating)) out.sleep = r.sleep as SleepRating;
  if (ENERGY_RATINGS.includes(r.energy as EnergyRating)) out.energy = r.energy as EnergyRating;
  return out;
}

const byDay = (a: RestCheckin, b: RestCheckin) => a.day.localeCompare(b.day);

/** Saves a day's answers, replacing any earlier record for that day. Invalid answers are dropped. Sorted by day. */
export function saveRestCheckin(list: RestCheckin[], input: RestCheckinInput, now: number): RestCheckin[] {
  const record = cleanRestCheckin({ ...input, updatedAt: now });
  if (!record) return list;
  // The same answers again change nothing (the same list comes back), so nothing is re-sent.
  const before = restCheckinOn(list, record.day);
  if (before && sameAnswers(before, record)) return list;
  return [...list.filter(c => c.day !== record.day), record].sort(byDay);
}

const sameAnswers = (a: RestCheckin, b: RestCheckin) => a.sleep === b.sleep && a.energy === b.energy
  && JSON.stringify(Object.entries(a.soreness).sort()) === JSON.stringify(Object.entries(b.soreness).sort());

/** The record for one day, if the lifter checked in. */
export function restCheckinOn(list: readonly RestCheckin[], day: string): RestCheckin | undefined {
  return list.find(c => c.day === day);
}

/**
 * Two devices' records, merged by day: the newer `updatedAt` wins (the cloud wins a tie). `push` lists the local
 * records the cloud lacks or holds an older copy of, which must be written back.
 */
export function mergeRestCheckins(cloud: RestCheckin[], local: RestCheckin[]): { merged: RestCheckin[]; push: RestCheckin[] } {
  const merged = new Map(cloud.map(c => [c.day, c]));
  const push: RestCheckin[] = [];
  for (const l of local) {
    const c = merged.get(l.day);
    if (!c || l.updatedAt > c.updatedAt) { merged.set(l.day, l); push.push(l); }
  }
  return { merged: [...merged.values()].sort(byDay), push: push.sort(byDay) };
}
