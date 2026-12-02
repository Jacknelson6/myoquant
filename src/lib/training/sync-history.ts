import type { Mesocycle } from "./types.ts";

const normalized = (value: unknown): unknown => Array.isArray(value) ? value.map(normalized)
  : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, normalized(v)])) : value;
const equal = (a: unknown, b: unknown) => JSON.stringify(normalized(a)) === JSON.stringify(normalized(b));

/** Count equality does not imply the same slots or logged data are synced. */
export function hasUnsyncedHistory(local: Mesocycle[], cloud: Mesocycle[]): boolean {
  return local.some(m => {
    const remote = cloud.find(c => c.id === m.id);
    return (m.completedWorkouts ?? []).some(record => !(remote?.completedWorkouts ?? []).some(c =>
      c.workoutId === record.workoutId && c.week === record.week && c.completedAt === record.completedAt && equal(c.exercises, record.exercises) && equal(c.feedback, record.feedback)));
  });
}
