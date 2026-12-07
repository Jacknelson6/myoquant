import type { OutboxInput } from "./outbox";
import type { Mesocycle, RestCheckin, UserProfile, Workout } from "./training/types";
import type { ProgressSeen } from "./progress/seen";
import type { DaySchedule } from "./training/day-schedule";

/**
 * The one place that turns app state into cloud rows. Each builder returns an
 * outbox input (see src/lib/outbox.ts and docs/adr/0001): nothing here talks to
 * Supabase. Store actions, hydrate re-pushes and backup restore all share these
 * so a row never has two shapes.
 */

/** RP engine state that lives in one jsonb column; undefined fields are left out. */
export const trainingStateOf = (m: Mesocycle) => Object.fromEntries(Object.entries({
  adaptiveSets: m.adaptiveSets, decidedWeeks: m.decidedWeeks, recoveryWeeks: m.recoveryWeeks, dismissedProposals: m.dismissedProposals,
  skippedWorkouts: m.skippedWorkouts, goodRecoveryWeeks: m.goodRecoveryWeeks,
}).filter(([, v]) => v !== undefined));

export const mesocycleRow = (userId: string, m: Mesocycle) => ({
  id: m.id,
  user_id: userId,
  name: m.name,
  split: m.split,
  duration_weeks: m.durationWeeks,
  start_week: m.startWeek,
  workouts: m.workouts,
  week_workouts: m.weekWorkouts ?? {},
  volume_progression: m.volumeProgression,
  muscle_priorities: m.musclePriorities ?? null,
  active: m.active,
  report: m.report ?? null,
  completed_workouts: m.completedWorkouts ?? [],
  training_state: trainingStateOf(m),
  created_at: new Date(m.createdAt).toISOString(),
});

export const profileFields = (profile: UserProfile) => ({
  name: profile.name,
  training_age: profile.trainingAge,
  goal: profile.goal,
  available_days: profile.availableDays,
  volume_landmarks: profile.volumeLandmarks,
  diet_phase: profile.dietPhase,
  weight_unit: profile.weightUnit,
  auto_progression: profile.autoProgression !== false,
  recovery_adjusts: profile.recoveryAdjusts !== false,
  // Sent only when set, so a profile without notes never depends on the notes column.
  ...(profile.notes ? { notes: profile.notes } : {}),
  // Ranked goals ride along only when they say more than `goal`, so a single-goal profile never depends on the column.
  ...(profile.goals && (profile.goals.length > 1 || profile.goals[0] !== profile.goal) ? { goals: profile.goals } : {}),
  // Sent only when set, so a profile without them never depends on the comparison columns (20261218300000).
  ...presentComparisonFields(profile),
});

/** The optional "How you compare" fields, null when not given so clearing one also clears it in the cloud. */
export const comparisonFields = (profile: Pick<UserProfile, "bodyweight" | "sex" | "birthYear">) => ({
  bodyweight: profile.bodyweight ?? null,
  sex: profile.sex ?? null,
  birth_year: profile.birthYear ?? null,
});

/** Only the comparison fields the lifter has given, for whole-profile writes. */
const presentComparisonFields = (profile: Pick<UserProfile, "bodyweight" | "sex" | "birthYear">): Partial<ReturnType<typeof comparisonFields>> =>
  Object.fromEntries(Object.entries(comparisonFields(profile)).filter(([, v]) => v !== null));

/** The inverse of `comparisonFields` for a profiles row: only valid, present values come back. */
export function comparisonFromRow(row: { bodyweight?: unknown; sex?: unknown; birth_year?: unknown }): Pick<UserProfile, "bodyweight" | "sex" | "birthYear"> {
  const bodyweight = Number(row.bodyweight);
  const birthYear = Number(row.birth_year);
  return {
    ...(row.bodyweight != null && bodyweight > 0 ? { bodyweight } : {}),
    ...(row.sex === "male" || row.sex === "female" || row.sex === "unspecified" ? { sex: row.sex } : {}),
    ...(row.birth_year != null && Number.isInteger(birthYear) ? { birthYear } : {}),
  };
}

/** Everything in the preferences row except the in-progress workout. */
export interface PreferenceFields {
  favoriteExercises?: string[];
  customSplits?: unknown[];
  customExercises?: unknown[];
  onboardingComplete?: boolean;
  progressSeen?: ProgressSeen;
  daySchedule?: DaySchedule;
}

export const preferencesFields = (prefs: PreferenceFields): Record<string, unknown> => ({
  ...(prefs.favoriteExercises !== undefined ? { favorite_exercises: prefs.favoriteExercises } : {}),
  ...(prefs.customSplits !== undefined ? { custom_splits: prefs.customSplits } : {}),
  ...(prefs.customExercises !== undefined ? { custom_exercises: prefs.customExercises } : {}),
  ...(prefs.onboardingComplete !== undefined ? { onboarding_complete: prefs.onboardingComplete } : {}),
  ...(prefs.progressSeen !== undefined ? { progress_seen: prefs.progressSeen } : {}),
  ...(prefs.daySchedule !== undefined ? { day_schedule: prefs.daySchedule } : {}),
});

export interface HistoryInput {
  id: string;
  mesocycleId: string | null;
  workout: Workout;
  completedAt: number;
}

export const historyRow = (userId: string, h: HistoryInput) => ({
  id: h.id,
  user_id: userId,
  mesocycle_id: h.mesocycleId,
  name: h.workout.name,
  day_of_week: h.workout.dayOfWeek,
  exercises: h.workout.exercises,
  started_at: h.workout.startedAt ? new Date(h.workout.startedAt).toISOString() : null,
  completed_at: new Date(h.completedAt).toISOString(),
  feedback: h.workout.feedback ?? null,
});

export const activeWorkoutRow = (userId: string, workout: Workout | null) => ({ user_id: userId, active_workout: workout ?? null });

// ── Outbox inputs ───────────────────────────────────────────────

export const mesocycleUpsert = (userId: string, m: Mesocycle): OutboxInput =>
  ({ kind: "mesocycle.upsert", key: m.id, payload: mesocycleRow(userId, m) });

export const mesocycleDelete = (id: string): OutboxInput =>
  ({ kind: "mesocycle.delete", key: id, payload: { id } });

export const profileUpsert = (userId: string, fields: Record<string, unknown>): OutboxInput =>
  ({ kind: "profile.upsert", key: userId, payload: { id: userId, ...fields } });

export const preferencesUpsert = (userId: string, fields: Record<string, unknown>): OutboxInput =>
  ({ kind: "preferences.upsert", key: userId, payload: { user_id: userId, ...fields } });

export const historyUpsert = (userId: string, h: HistoryInput): OutboxInput =>
  ({ kind: "history.upsert", key: h.id, payload: historyRow(userId, h) });

/** Latest value wins: queued saves collapse and the row resolver sends the live workout at send time. */
export const activeWorkoutUpsert = (userId: string, workout: Workout | null): OutboxInput =>
  ({ kind: "activeWorkout.upsert", key: userId, payload: activeWorkoutRow(userId, workout) });

/** Publish a plan snapshot at a share slug. Replays are idempotent: the slug is the row key. */
export const planShareUpsert = (userId: string, share: { slug: string; mesocycleId: string; snapshot: unknown }): OutboxInput =>
  ({ kind: "planShare.upsert", key: share.slug, payload: { slug: share.slug, user_id: userId, mesocycle_id: share.mesocycleId, snapshot: share.snapshot } });

/** The lifter's apply/dismiss choices for one weekly review. Latest map wins: queued saves for the same review collapse. */
export const weeklyReviewDecisions = (reviewId: string, decisions: Record<string, "applied" | "dismissed">): OutboxInput =>
  ({ kind: "weeklyReview.decisions", key: reviewId, payload: { decisions } });

/** The rest_checkins row for a day. Every column is sent (null clears an answer), so a later edit replaces the day. */
export const restCheckinRow = (userId: string, c: RestCheckin) =>
  ({ user_id: userId, day: c.day, soreness: c.soreness, sleep: c.sleep ?? null, energy: c.energy ?? null, updated_at: c.updatedAt });

/** One Rest day check-in. Saves of the same day collapse to the latest; the replay is an upsert on (user_id, day). */
export const restCheckinUpsert = (userId: string, c: RestCheckin): OutboxInput =>
  ({ kind: "restCheckin.upsert", key: c.day, payload: restCheckinRow(userId, c) });
