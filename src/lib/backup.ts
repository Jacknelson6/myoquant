import { z } from "zod";
import { customExercise, muscle } from "./agents/schema";
import { useAppStore } from "./store";
import type { Mesocycle, UserProfile, Workout, Exercise } from "./training/types";
import type { SplitTemplate } from "./splits";
import { progressSeenFrom, type ProgressSeen } from "./progress/seen";
import { goalsOf } from "./training/goals";
import { cleanRestCheckin } from "./training/rest-checkin";
import type { RestCheckin } from "./training/types";
import { dayScheduleFrom, type DaySchedule } from "./training/day-schedule";

/**
 * Backup import. A backup file is untrusted input: it is parsed and validated
 * here, then applied through the store's `restoreBackup` action so every row
 * reaches the cloud through the outbox (docs/adr/0001). Shapes mirror
 * src/lib/agents/schema.ts where the two overlap. Unknown keys are kept, not
 * rejected, because older backups and cloud rows carry fields the app no
 * longer writes.
 */

const MAX_BACKUP_BYTES = 5 * 1024 * 1024;

const landmark = z.object({ mv: z.number(), mev: z.number(), mav: z.number(), mrv: z.number() }).passthrough();
const profile = z.object({
  name: z.string().max(100),
  trainingAge: z.enum(["beginner", "intermediate", "advanced"]),
  goal: z.enum(["hypertrophy", "strength", "maintenance"]),
  goals: z.array(z.enum(["hypertrophy", "strength", "fat-loss", "maintenance"])).min(1).max(4).optional(),
  availableDays: z.number().int().min(1).max(7),
  volumeLandmarks: z.record(muscle, landmark),
  dietPhase: z.enum(["hypercaloric", "hypocaloric", "maintenance"]),
  weightUnit: z.enum(["kg", "lbs"]),
  autoProgression: z.boolean().optional(),
  recoveryAdjusts: z.boolean().optional(),
  notes: z.string().max(2000).optional(),
  bodyweight: z.number().positive().max(1000).optional(),
  sex: z.enum(["male", "female", "unspecified"]).optional(),
  birthYear: z.number().int().min(1900).max(2100).optional(),
}).passthrough();

const workoutSet = z.object({ weight: z.number(), reps: z.number(), completed: z.boolean() }).passthrough();
const workoutExercise = z.object({
  exerciseId: z.string().min(1), sets: z.array(workoutSet), targetSets: z.number(), targetReps: z.number(),
}).passthrough();
const workout = z.object({
  id: z.string().min(1), name: z.string(), dayOfWeek: z.number().int().min(0).max(6),
  exercises: z.array(workoutExercise), completed: z.boolean(),
}).passthrough();
const completedRecord = z.object({
  workoutId: z.string().min(1), week: z.number(), completedAt: z.number(), exercises: z.array(workoutExercise),
}).passthrough();
const mesocycle = z.object({
  id: z.string().min(1), name: z.string(), split: z.string(),
  durationWeeks: z.number().int().min(1).max(52), startWeek: z.number(),
  workouts: z.array(workout), volumeProgression: z.record(z.string(), z.array(z.number())),
  createdAt: z.number(), active: z.boolean(),
  completedWorkouts: z.array(completedRecord).optional(),
  weekWorkouts: z.record(z.string(), z.array(workout)).optional(),
}).passthrough();
const split = z.object({
  id: z.string().min(1), name: z.string().min(1), daysPerWeek: z.number(),
  dayLabels: z.array(z.string()), muscleGroupsPerDay: z.array(z.array(muscle)),
}).passthrough();

const seenIds = z.array(z.string());
const progressSeen = z.object({
  claimed: seenIds.optional(), lessons: seenIds.optional(), opened: seenIds.optional(), insights: seenIds.optional(),
  tips: z.object({ on: z.boolean(), at: z.number() }).optional(),
  // Older backups may carry a `look` choice; passthrough accepts it and progressSeenFrom ignores it.
}).passthrough();

// Days off are read through dayScheduleFrom, which drops anything malformed, so only the outer shape is checked here.
const daySchedule = z.object({ logs: z.array(z.unknown()).optional(), since: z.record(z.number()).optional() }).passthrough();

const backupSchema = z.object({
  version: z.string(),
  profile: profile.nullable().optional(),
  mesocycles: z.array(mesocycle).optional(),
  customExercises: z.array(customExercise.passthrough()).optional(),
  customSplits: z.array(split).optional(),
  favoriteExercises: z.array(z.string()).optional(),
  onboardingComplete: z.boolean().optional(),
  activeWorkout: workout.nullable().optional(),
  progressSeen: progressSeen.optional(),
  restCheckins: z.array(z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).passthrough()).optional(),
  daySchedule: daySchedule.optional(),
}).passthrough();

/** The parts of a backup the app restores. Missing keys are left as they are. */
export interface Backup {
  profile?: UserProfile;
  mesocycles?: Mesocycle[];
  customExercises?: Exercise[];
  customSplits?: SplitTemplate[];
  favoriteExercises?: string[];
  onboardingComplete?: boolean;
  activeWorkout?: Workout;
  progressSeen?: ProgressSeen;
  restCheckins?: RestCheckin[];
  daySchedule?: DaySchedule;
}

/** The store fields a backup file holds. */
interface BackupSource {
  profile: UserProfile | null; mesocycles: Mesocycle[]; customExercises: Exercise[]; customSplits: SplitTemplate[];
  favoriteExercises: string[]; onboardingComplete: boolean; progressSeen: ProgressSeen; restCheckins: RestCheckin[]; daySchedule: DaySchedule;
}

/** The backup file's content, read back by `importBackup`. */
export function backupData(s: BackupSource) {
  return {
    profile: s.profile, mesocycles: s.mesocycles, customExercises: s.customExercises, customSplits: s.customSplits,
    favoriteExercises: s.favoriteExercises, onboardingComplete: s.onboardingComplete, progressSeen: s.progressSeen,
    restCheckins: s.restCheckins, daySchedule: s.daySchedule, exportedAt: new Date().toISOString(), version: "0.2.0",
  };
}

export type BackupResult = { ok: true; summary: string } | { ok: false; error: string };

const NOT_A_BACKUP = "This file isn't a Myoquant backup.";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Say where the first problem is in words a lifter understands. */
function describe(issue: z.ZodIssue): string {
  const [head, index, ...rest] = issue.path;
  const list = (one: string, many: string) => (typeof index === "number" ? `${one} ${index + 1}` : many);
  const where = head === "profile" ? "your profile"
    : head === "mesocycles" ? list("plan", "your plans")
    : head === "customExercises" ? list("custom exercise", "your custom exercises")
    : head === "customSplits" ? list("custom split", "your custom splits")
    : head === "favoriteExercises" ? "your favorite exercises"
    : head === "activeWorkout" ? "the workout in progress"
    : head === "progressSeen" ? "your celebrations and lessons"
    : head === "restCheckins" ? list("rest day check-in", "your rest day check-ins")
    : head === "daySchedule" ? "your training days and days off"
    : "the file";
  const field = rest.length > 0 ? String(rest[rest.length - 1]) : typeof index === "string" ? index : "";
  if (!field && issue.code === "invalid_type" && issue.expected === "array") return `${where} should be a list`;
  if (!field) return `${where} isn't in the expected form`;
  return issue.code === "invalid_type" && issue.received === "undefined"
    ? `${where} is missing "${field}"` : `${where} has a "${field}" value that doesn't look right`;
}

/**
 * Check a backup file's text and, unless `dryRun` is set, apply it. Errors are
 * plain English and nothing changes when the file is refused.
 */
export function importBackup(json: string, options: { dryRun?: boolean } = {}): BackupResult {
  if (json.length > MAX_BACKUP_BYTES) return { ok: false, error: "That file is too large to be a backup." };
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { return { ok: false, error: NOT_A_BACKUP }; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: NOT_A_BACKUP };
  const keys = raw as Record<string, unknown>;
  if (typeof keys.version !== "string" || !["profile", "mesocycles", "exercises"].some((k) => k in keys)) {
    return { ok: false, error: NOT_A_BACKUP };
  }
  const parsed = backupSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: `Couldn't read this backup: ${describe(parsed.error.issues[0])}. Nothing was changed.` };
  }
  const data = parsed.data;
  const ids = (data.mesocycles ?? []).map((m) => m.id);
  if (new Set(ids).size !== ids.length) {
    return { ok: false, error: "Couldn't read this backup: two plans share the same id. Nothing was changed." };
  }
  // The legacy `exercises` catalog is ignored: it is not saved data.
  const backup: Backup = {
    // Backups from before ranked goals read as [goal].
    ...(data.profile ? { profile: { ...data.profile, goals: goalsOf(data.profile) } as unknown as UserProfile } : {}),
    ...(data.mesocycles ? { mesocycles: data.mesocycles as unknown as Mesocycle[] } : {}),
    ...(data.customExercises ? { customExercises: data.customExercises as unknown as Exercise[] } : {}),
    ...(data.customSplits ? { customSplits: data.customSplits as unknown as SplitTemplate[] } : {}),
    ...(data.favoriteExercises ? { favoriteExercises: data.favoriteExercises } : {}),
    ...(data.onboardingComplete !== undefined ? { onboardingComplete: data.onboardingComplete } : {}),
    ...(data.activeWorkout ? { activeWorkout: data.activeWorkout as unknown as Workout } : {}),
    ...(data.progressSeen ? { progressSeen: progressSeenFrom(data.progressSeen) } : {}),
    ...(data.restCheckins ? { restCheckins: data.restCheckins.map(cleanRestCheckin).filter((c): c is RestCheckin => c !== null) } : {}),
    ...(data.daySchedule ? { daySchedule: dayScheduleFrom(data.daySchedule) } : {}),
  };
  if (Object.keys(backup).length === 0) return { ok: false, error: "This backup has nothing to restore." };
  if (!options.dryRun) useAppStore.getState().restoreBackup(backup);
  const plans = backup.mesocycles?.length;
  return { ok: true, summary: plans !== undefined ? `Restored ${plural(plans, "plan")}.` : "Backup restored." };
}
