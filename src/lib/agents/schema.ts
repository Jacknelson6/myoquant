import { z } from "zod";

export const scopes = ["data:read", "plans:write", "workouts:write", "settings:write", "library:write", "data:export"] as const;
export type Scope = typeof scopes[number];
export const muscle = z.enum(["Chest", "Back", "Shoulders", "Quads", "Hamstrings", "Glutes", "Biceps", "Triceps", "Calves", "Abs"]);
const id = z.string().min(1).max(120);
const name = z.string().trim().min(1).max(100);
const intensity = z.enum(["high", "medium", "low"]);
/** Weekly sets, bounded and ordered as the app's Volume landmarks editor (Settings > Advanced) keeps them. */
const landmarkSets = z.number().int().min(0).max(40);
const landmark = z.object({ mv: landmarkSets, mev: landmarkSets, mav: landmarkSets, mrv: landmarkSets }).strict()
  .refine(v => v.mv <= v.mev && v.mev <= v.mav && v.mav <= v.mrv, "Landmarks must satisfy MV <= MEV <= MAV <= MRV.");
/** Reps left in the tank (0-4), as the app asks it. */
const repsLeft = z.number().int().min(0).max(4);
const score = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
/** Week 1 stimulus check for the exercise's primary muscle (SoHT Table 2.2): each 0-3. */
const stimulus = z.object({ challenge: score, pump: score }).strict();
export const exerciseTarget = z.object({
  exerciseId: id, targetSets: z.number().int().min(1).max(10), targetReps: z.number().int().min(1).max(100),
  suggestedWeight: z.number().min(0).max(2000).optional(),
  /** Per-block rep range; overrides the exercise's band. */
  repRange: z.object({ min: z.number().int().min(1).max(100), max: z.number().int().min(1).max(100) }).strict()
    .refine(r => r.min <= r.max, "Minimum reps must not exceed maximum reps.").optional(),
  /** Weight increment in the user's unit (odd machines, small dumbbell jumps). */
  loadStep: z.number().positive().max(100).optional(),
  targetRIR: repsLeft.optional(),
}).strict();
const routineWorkout = z.object({ name, dayOfWeek: z.number().int().min(0).max(6), exercises: z.array(exerciseTarget).min(1).max(20) }).strict();
const feedback = z.object({ fatigue: z.enum(["low", "moderate", "high", "crushed"]).optional(), jointIssues: z.enum(["none", "mild", "severe"]), recovery: z.enum(["fully_recovered", "mostly_recovered", "still_sore"]).optional(), notes: z.string().max(2000).optional() }).strict();
const setFeedback = z.object({ performance: z.enum(["easy", "right", "hard"]), estimatedRIR: z.number().min(0).max(10) }).strict();
const exerciseFeedback = z.object({ pump: z.number().int().min(1).max(3).optional(), jointFeel: z.enum(["good", "mild", "pain"]) }).strict();
export const customExercise = z.object({ id, name, primaryMuscle: muscle, secondaryMuscles: z.array(muscle).max(9), equipment: name, difficulty: name, cues: z.array(z.string().max(500)).max(10), tier: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]), mechanicalTension: intensity, stretchPosition: z.boolean(), stabilityDemand: intensity, fatigueRatio: intensity, recommendedRepRange: z.object({ min: z.number().int().min(1).max(100), max: z.number().int().min(1).max(100) }).strict(), recommendedRIR: z.number().int().min(0).max(8), notes: z.string().max(2000) }).strict();
const split = z.object({ id, name, daysPerWeek: z.number().int().min(1).max(7), dayLabels: z.array(name).min(1).max(7), muscleGroupsPerDay: z.array(z.array(muscle).min(1).max(10)).min(1).max(7) }).strict();
export const settings = z.object({ name: name.optional(), trainingAge: z.enum(["beginner", "intermediate", "advanced"]).optional(), goal: z.enum(["hypertrophy", "strength", "maintenance"]).optional(), goals: z.array(z.enum(["hypertrophy", "strength", "fat-loss", "maintenance"])).min(1).max(4).refine(g => new Set(g).size === g.length, "Each goal can appear once.").describe("Ranked goals, most important first (1 to 4). goal follows the first one the engine knows (fat-loss alone means maintenance).").optional(), availableDays: z.number().int().min(1).max(7).optional(), dietPhase: z.enum(["hypercaloric", "hypocaloric", "maintenance"]).optional(), weightUnit: z.enum(["kg", "lbs"]).optional(), autoProgression: z.boolean().describe("false turns automatic progression off: fixed numbers, no soreness check-in, no weekly set changes or proposals").optional(), notes: z.string().max(2000).describe("The lifter's standing notes (injuries, preferences, equipment, schedule). Replaces the whole text; an empty string clears it. Only write what the lifter asked for.").optional(), volumeLandmarks: z.record(muscle, z.union([landmark, z.literal("automatic")])).describe("Per-muscle overrides of Keep (mv), Grow (mev), Sweet spot (mav) and Limit (mrv), weekly sets before the eating phase, 0 to 40 in order. \"automatic\" removes the override: experience defaults plus the limit learned from training.").optional() }).strict();

const createShape = { name, split: name, durationWeeks: z.number().int().min(3).max(12), workouts: z.array(routineWorkout).min(1).max(7), musclePriorities: z.record(muscle, z.enum(["normal", "high", "top", "maintenance", "none"])).optional() };
const setActiveShape = { mesocycleId: id, active: z.boolean() };

export const operationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create_mesocycle"), ...createShape }).strict(),
  z.object({ action: z.literal("set_mesocycle_active"), ...setActiveShape }).strict(),
  z.object({ action: z.literal("create_routine"), ...createShape }).strict(),
  z.object({ action: z.literal("edit_week"), mesocycleId: id, week: z.number().int().min(1).max(12), workouts: z.array(routineWorkout.extend({ id })).min(1).max(7) }).strict(),
  z.object({ action: z.literal("rename_routine"), mesocycleId: id, name }).strict(),
  z.object({ action: z.literal("set_routine_active"), ...setActiveShape }).strict(),
  z.object({ action: z.literal("delete_unused_routine"), mesocycleId: id }).strict(),
  z.object({ action: z.literal("skip_week"), mesocycleId: id,
    workoutIds: z.array(id).min(1).max(7).optional().describe("Open workouts of the current week to skip; default all of them.") }).strict(),
  z.object({ action: z.literal("duplicate_plan"), mesocycleId: id, name }).strict(),
  z.object({ action: z.literal("end_plan"), mesocycleId: id }).strict(),
  z.object({ action: z.literal("rename_plan"), mesocycleId: id, name }).strict(),
  z.object({ action: z.literal("delete_plan"), mesocycleId: id }).strict(),
  z.object({ action: z.literal("create_share_link"), mesocycleId: id }).strict(),
  z.object({ action: z.literal("revoke_share_link"), slug: z.string().regex(/^[A-Za-z0-9]{10,32}$/).describe("The link's slug, as list_share_links returns it.") }).strict(),
  z.object({ action: z.literal("decide_review_suggestion"), reviewId: z.string().uuid().describe("The review's id, as get_weekly_reviews returns it."),
    suggestionId: z.number().int().min(0).max(9).describe("The suggestion's index in that review, as get_weekly_reviews returns it."),
    decision: z.enum(["apply", "dismiss"]).describe("apply makes the suggested change to next week of the plan and records it; dismiss records only the decision.") }).strict(),
  z.object({ action: z.literal("update_settings"), settings }).strict(),
  z.object({ action: z.literal("set_favorite"), exerciseId: id, favorite: z.boolean() }).strict(),
  z.object({ action: z.literal("save_custom_exercise"), exercise: customExercise }).strict(),
  z.object({ action: z.literal("remove_custom_exercise"), exerciseId: id }).strict(),
  z.object({ action: z.literal("save_custom_split"), split }).strict(),
  z.object({ action: z.literal("remove_custom_split"), splitId: id }).strict(),
  z.object({ action: z.literal("start_workout"), mesocycleId: id, workoutId: id, week: z.number().int().min(1).max(12),
    checkIn: z.record(muscle, z.union([z.literal(0), z.literal(1), z.literal(2)])).optional() }).strict(),
  z.object({ action: z.literal("log_set"), exerciseIndex: z.number().int().min(0).max(19), setIndex: z.number().int().min(0).max(9), weight: z.number().min(0).max(2000), reps: z.number().int().min(1).max(100), completed: z.boolean(), feedback: setFeedback.optional(),
    repsInReserve: repsLeft.optional().describe("Reps left in the tank after this exercise's last set (0-4).") }).strict(),
  z.object({ action: z.literal("edit_active_workout"), exercises: z.array(exerciseTarget).min(1).max(20) }).strict(),
  z.object({ action: z.literal("set_workout_feedback"), feedback }).strict(),
  z.object({ action: z.literal("set_exercise_feedback"), exerciseIndex: z.number().int().min(0).max(19), feedback: exerciseFeedback.optional(),
    repsInReserve: repsLeft.optional().describe("Reps left in the tank after the exercise's last set (0-4)."),
    stimulus: stimulus.optional().describe("Week 1 only: how hard (challenge) and pump for the exercise's primary muscle, each 0-3.") }).strict(),
  z.object({ action: z.literal("set_workout_note"), mesocycleId: id.describe("The finished workout's plan (get_workout_history mesocycleId)."),
    completedAt: z.number().int().positive().describe("The finished workout's completedAt in epoch milliseconds, as get_workout_history returns it."),
    notes: z.string().max(2000).describe("The lifter's note for that workout. Replaces the note; an empty string clears it. Only write what the lifter asked for.") }).strict(),
  z.object({ action: z.literal("log_rest_checkin"),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Required: the lifter's own local calendar day today (YYYY-MM-DD), from the lifter's time zone, not the server's. Only today can be logged."),
    soreness: z.record(muscle, z.union([z.literal(0), z.literal(1), z.literal(2)])).optional()
      .describe("Per muscle: 0 = fresh, 1 = okay, 2 = still sore. Only muscles trained in the 3 days up to that day."),
    sleep: z.enum(["good", "ok", "poor"]).optional(), energy: z.enum(["fresh", "okay", "run_down"]).optional() }).strict(),
  z.object({ action: z.literal("finish_workout") }).strict(),
  z.object({ action: z.literal("cancel_workout") }).strict(),
]);
export type Operation = z.infer<typeof operationSchema>;
/** Older action names and the action each one runs: "mesocycle" names, and the routine names of the plan menu actions. */
export const actionAliases = { create_mesocycle: "create_routine", set_mesocycle_active: "set_routine_active",
  rename_routine: "rename_plan", delete_unused_routine: "delete_plan" } as const;
export type CanonicalOperation = Exclude<Operation, { action: keyof typeof actionAliases }>;
export const canonicalOperation = (op: Operation): CanonicalOperation =>
  (op.action in actionAliases ? { ...op, action: actionAliases[op.action as keyof typeof actionAliases] } : op) as CanonicalOperation;
export const actionScopes: Record<Operation["action"], Scope> = {
  create_mesocycle: "plans:write", set_mesocycle_active: "plans:write", create_routine: "plans:write", edit_week: "plans:write", rename_routine: "plans:write", set_routine_active: "plans:write", delete_unused_routine: "plans:write",
  skip_week: "plans:write", duplicate_plan: "plans:write", end_plan: "plans:write", rename_plan: "plans:write", delete_plan: "plans:write",
  create_share_link: "plans:write", revoke_share_link: "plans:write", decide_review_suggestion: "plans:write",
  update_settings: "settings:write", set_favorite: "library:write", save_custom_exercise: "library:write", remove_custom_exercise: "library:write", save_custom_split: "library:write", remove_custom_split: "library:write",
  start_workout: "workouts:write", log_set: "workouts:write", edit_active_workout: "workouts:write", set_workout_feedback: "workouts:write", set_exercise_feedback: "workouts:write", set_workout_note: "workouts:write", log_rest_checkin: "workouts:write", finish_workout: "workouts:write", cancel_workout: "workouts:write",
};
/** Whether preview_undo can reverse an applied action. Finished workout history is locked; everything else has an inverse. */
export const actionUndoable: Record<Operation["action"], boolean> = {
  create_mesocycle: true, set_mesocycle_active: true, create_routine: true, edit_week: true, rename_routine: true, set_routine_active: true, delete_unused_routine: true,
  skip_week: true, duplicate_plan: true, end_plan: true, rename_plan: true, delete_plan: true,
  create_share_link: true, revoke_share_link: true, decide_review_suggestion: true,
  update_settings: true, set_favorite: true, save_custom_exercise: true, remove_custom_exercise: true, save_custom_split: true, remove_custom_split: true,
  start_workout: true, log_set: true, edit_active_workout: true, set_workout_feedback: true, set_exercise_feedback: true, set_workout_note: true, log_rest_checkin: true, finish_workout: false, cancel_workout: true,
};
