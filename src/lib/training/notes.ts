import type { Mesocycle } from "./types.ts";

/** Longest standing profile note the app, the cloud row and the AI connector accept. */
export const PROFILE_NOTES_MAX = 2000;

export interface WorkoutNote { at: number; notes: string; dayName: string; mesocycleId: string }

/**
 * Notes the lifter left on completed workouts, newest first. One source for Home, Settings and the AI context.
 * `limit` caps the list; omit it for every note.
 */
export function workoutNotes(mesocycles: readonly Mesocycle[], limit?: number): WorkoutNote[] {
  const notes: WorkoutNote[] = [];
  for (const meso of mesocycles) {
    for (const record of meso.completedWorkouts ?? []) {
      const text = record.feedback?.notes?.trim();
      if (!text) continue;
      notes.push({
        at: record.completedAt,
        notes: text,
        dayName: meso.workouts.find((w) => w.id === record.workoutId)?.name ?? "Workout",
        mesocycleId: meso.id,
      });
    }
  }
  notes.sort((a, b) => b.at - a.at);
  return limit === undefined ? notes : notes.slice(0, limit);
}

/** Trimmed and capped profile notes, or undefined when empty. */
export function cleanProfileNotes(text: string | undefined | null): string | undefined {
  const trimmed = (text ?? "").trim().slice(0, PROFILE_NOTES_MAX);
  return trimmed || undefined;
}
