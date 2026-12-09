import type { LocalDate, WakeSettings } from "./types.ts";

export const WINDOW_LEAD_MINUTES = 30;

export function localDateIn(tz: string, ms: number): LocalDate {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

function parts(d: LocalDate): [number, number, number] {
  const [y, m, day] = d.split("-").map(Number);
  return [y, m, day];
}

export function addDays(d: LocalDate, n: number): LocalDate {
  const [y, m, day] = parts(d);
  return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10);
}

export function weekdayOf(d: LocalDate): number {
  const [y, m, day] = parts(d);
  return new Date(Date.UTC(y, m - 1, day)).getUTCDay();
}

/** Offset of `tz` from UTC at the instant `utcMs`, in ms (positive east of UTC). */
function offsetMs(tz: string, utcMs: number): number {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const p = Object.fromEntries(fmt.formatToParts(new Date(utcMs)).map(x => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** The UTC instant of wall-clock `hhmm` on local date `d` in `tz`. */
export function zonedToUtc(d: LocalDate, hhmm: string, tz: string): number {
  const [y, m, day] = parts(d);
  const [h, min] = hhmm.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, day, h, min);
  const first = offsetMs(tz, guess);
  const second = offsetMs(tz, guess - first);
  return guess - (first === second ? first : second);
}

export function deadlineFor(s: WakeSettings, d: LocalDate): number | null {
  if (!s.enabled || !s.activeFrom || d < s.activeFrom || s.offDates.includes(d)) return null;
  const time = s.schedule[weekdayOf(d)];
  if (!time) return null;
  return zonedToUtc(d, time, s.timezone) + s.graceMinutes * 60_000;
}

export function windowOpensAt(s: WakeSettings, d: LocalDate): number | null {
  const deadline = deadlineFor(s, d);
  return deadline === null ? null : deadline - (s.graceMinutes + WINDOW_LEAD_MINUTES) * 60_000;
}

/** The first scheduled wake check after local date `d`, within `maxDays`, or null when none is set. */
export function nextWindowAfter(s: WakeSettings, d: LocalDate, maxDays = 14): { date: LocalDate; opensAt: number } | null {
  for (let i = 1; i <= maxDays; i++) {
    const date = addDays(d, i);
    const opensAt = windowOpensAt(s, date);
    if (opensAt !== null) return { date, opensAt };
  }
  return null;
}
