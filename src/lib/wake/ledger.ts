import { addDays, deadlineFor, localDateIn } from "./schedule.ts";
import type { LocalDate, WakeDay, WakeSettings } from "./types.ts";

export const SETTLE_LOOKBACK_DAYS = 60;
/** A day settles only this long after its deadline, so a check accepted just before the deadline can finish its model call. */
export const SETTLE_GRACE_MS = 60_000;

/** A day that settles: missed (owes its stake) or off (a model fault excused it, no stake). */
export interface Settled { date: LocalDate; status: "missed" | "off" }

/**
 * Days to settle, oldest first. The past is judged by the rules in force at the time:
 * - a pending row with a fixed deadline settles once that deadline passes, whatever the settings say now;
 * - a date with no row settles only from rulesFrom (or activeFrom) on, under the current settings;
 * - a pending row with no fixed deadline (older rows) settles under the current settings.
 * A pending row whose model check faulted (faultedAt) settles off instead of missed: an outage never costs the stake.
 */
export function settleMisses(s: WakeSettings, days: WakeDay[], now: number): Settled[] {
  const today = localDateIn(s.timezone, now);
  const floor = addDays(today, -SETTLE_LOOKBACK_DAYS);
  const byDate = new Map(days.map(d => [d.localDate, d]));
  const out = new Set<LocalDate>();
  for (const row of days) {
    if (row.status === "pending" && row.deadlineAt !== null && row.deadlineAt + SETTLE_GRACE_MS < now && row.localDate >= floor && row.localDate <= today) out.add(row.localDate);
  }
  if (s.enabled && s.activeFrom) {
    const rulesFrom = s.rulesFrom ?? s.activeFrom;
    for (let d = s.activeFrom > floor ? s.activeFrom : floor; d <= today; d = addDays(d, 1)) {
      const deadline = deadlineFor(s, d);
      if (deadline === null || deadline + SETTLE_GRACE_MS >= now) continue;
      const row = byDate.get(d);
      if (row ? row.status === "pending" && row.deadlineAt === null : d >= rulesFrom) out.add(d);
    }
  }
  return [...out].sort().map(date => ({ date, status: byDate.get(date)?.faultedAt ? "off" : "missed" }));
}

export function owedCents(days: WakeDay[], paidCents: number): number {
  const missed = days.reduce((sum, d) => sum + (d.status === "missed" ? d.stakeCents : 0), 0);
  return Math.max(0, missed - paidCents);
}

export function streak(s: WakeSettings, days: WakeDay[], now: number): number {
  const byDate = new Map(days.map(d => [d.localDate, d]));
  let d = localDateIn(s.timezone, now);
  let count = 0;
  for (let i = 0; i < SETTLE_LOOKBACK_DAYS; i++, d = addDays(d, -1)) {
    const deadline = deadlineFor(s, d);
    if (deadline === null) continue;
    const status = byDate.get(d)?.status;
    if (status === "approved") { count++; continue; }
    if (status === "off") continue; // a model fault excused it
    if (i === 0 && deadline > now) continue; // today is still open
    break;
  }
  return count;
}
