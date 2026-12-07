import { EXERCISE_DATABASE } from "../exercises.ts";
import { VOLUME_DEFAULTS } from "../volume-defaults.ts";
import { calculateAllVolumeProgressions } from "../volume-calc.ts";
import { ALL_MUSCLE_GROUPS, autoProgressionOn, type Mesocycle, type MuscleGroup, type VolumeLandmarks, type WorkoutExercise, type WorkoutFeedback } from "../training/types.ts";
import { effectiveLandmarks } from "../training/landmarks.ts";
import { completeSession, owningMesocycle, prepareSession, sessionWeek } from "../training/lifecycle.ts";
import { currentTrainingWeek, isBlockComplete, workoutsForWeek } from "../training/weeks.ts";
import { newMesocycle } from "../training/plan.ts";
import { cleanProfileNotes } from "../training/notes.ts";
import { goalsOf, promoteGoal, withGoals } from "../training/goals.ts";
import { deleteBlocker, duplicatePlan, endBlocker, skipThisWeek, type PlanRefusal } from "../training/plan-menu.ts";
import { newShareSlug, planSnapshot } from "../plan-export.ts";
import { decideSuggestion } from "../review/decide.ts";
import { checkOverLimit, RECOVERING_WELL, weekVolume, withGoodRecovery, type MuscleOver } from "../training/over-limit.ts";
import { actionScopes, actionUndoable, canonicalOperation, operationSchema, type Operation } from "./schema.ts";
import type { ReadRequest } from "./reads.ts";
import { logRestCheckin } from "./rest-checkin.ts";
import { dayOffEffect, dayScheduleFrom } from "../training/day-schedule.ts";
import { AgentError, type Patch, type PreparedChange, type Snapshot } from "./types.ts";
import { REFUSALS } from "./errors.ts";

function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw new AgentError("invalid_change", message);
}
/** The editable plan fields of an exercise, as get_routine returns them and edit_week accepts them. */
export const planTarget = (e: WorkoutExercise) => ({ exerciseId: e.exerciseId, targetSets: e.targetSets, targetReps: e.targetReps,
  ...(e.suggestedWeight !== undefined ? { suggestedWeight: e.suggestedWeight } : {}), ...(e.repRange ? { repRange: e.repRange } : {}),
  ...(e.loadStep !== undefined ? { loadStep: e.loadStep } : {}), ...(e.targetRIR !== undefined ? { targetRIR: e.targetRIR } : {}) });
export function exerciseCatalog(state: Snapshot) { return [...EXERCISE_DATABASE, ...state.preferences.customExercises]; }
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)])) : value;
const same = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
export function diffValues(before: unknown, after: unknown, path = ""): PreparedChange["diff"] {
  if (same(before, after)) return [];
  if (before && after && typeof before === "object" && typeof after === "object" && !Array.isArray(before) && !Array.isArray(after)) {
    const a = before as Record<string, unknown>, b = after as Record<string, unknown>;
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => diffValues(a[k], b[k], path ? `${path}.${k}` : k));
  }
  return [{ path, before: before ?? null, after: after ?? null }];
}
/** Everything the engines need about the lifter (profile, library, in-progress workout, every plan), without history. */
const ENGINE_READ = { profile: true, preferences: true, plans: true, restCheckins: true } as const;
/**
 * The rows prepareChange needs for one change (#66: validating a change reads only the rows it touches). A preview
 * from this read equals the preview from the full snapshot (tests/preview-reads.test.ts holds them together); an action
 * that starts reading more of the state must widen its read here.
 */
export function changeReads(operation: Operation): ReadRequest {
  const op = canonicalOperation(operation);
  const plan = (id: string) => ({ ids: [id] });
  switch (op.action) {
    case "create_routine": case "edit_week": case "start_workout": case "finish_workout": return { ...ENGINE_READ };
    case "rename_plan": case "duplicate_plan": return { plans: plan(op.mesocycleId) };
    // The plan menu finds the in-progress workout's plan among all plans; delete also counts the plan's history rows.
    case "skip_week": case "end_plan": case "set_routine_active": return { preferences: true, plans: true };
    case "delete_plan": return { preferences: true, plans: true, history: { mesocycleId: op.mesocycleId, raw: true } };
    case "create_share_link": return { preferences: true, plans: plan(op.mesocycleId), shares: true };
    case "revoke_share_link": return { plans: true, shares: true };
    // An Apply edits next week with the engine's rules (landmarks, every plan, the in-progress workout).
    case "decide_review_suggestion": return { ...ENGINE_READ, reviews: { id: op.reviewId } };
    case "update_settings": return op.settings.weightUnit ? { profile: true, preferences: true, plans: true, history: { raw: true, limit: 1 } } : { profile: true };
    case "remove_custom_exercise": return { preferences: true, plans: true, history: { raw: true } };
    case "edit_active_workout": return { preferences: true, plans: true };
    // The muscles trained in the last three days (plans, custom exercises) and the day's earlier check-in.
    case "log_rest_checkin": return { preferences: true, plans: true, restCheckins: true };
    case "set_workout_note": return { plans: plan(op.mesocycleId), history: { mesocycleId: op.mesocycleId, from: op.completedAt, to: op.completedAt, raw: true } };
    case "set_favorite": case "save_custom_exercise": case "save_custom_split": case "remove_custom_split":
    case "log_set": case "set_workout_feedback": case "set_exercise_feedback": case "cancel_workout": return { preferences: true };
  }
}
/** The public page for a share link, as the app's Share plan builds it (`${origin}/p?s=${slug}`). */
export const shareUrl = (slug: string, origin = "https://myoquant.com") => `${origin}/p?s=${slug}`;
type ChangeOptions = { recoveringWell?: boolean; shareOrigin?: string };
/**
 * Validates a change and builds its patch. A change that puts a muscle over its Limit is never refused (#82): without
 * an answer the result carries `recoveringWell`, the question with the trimmed alternative, and its patch is the
 * change as proposed with good-recovery marks (the Yes). recoveringWell true gives the Yes, false the trimmed change.
 * shareOrigin: the app origin that serves /p for share links.
 */
export function prepareChange(state: Snapshot, input: unknown, now = Date.now(), newId = () => crypto.randomUUID(), opts: ChangeOptions = {}): PreparedChange {
  const { overLimit, ...proposed } = prepareOnce(state, input, now, newId, opts);
  if (!overLimit || opts.recoveringWell !== undefined) return proposed;
  let trimmed: NonNullable<PreparedChange["recoveringWell"]>["trimmed"];
  try {
    const { patch, inverse, summary, warnings, diff } = prepareOnce(state, input, now, newId, { ...opts, recoveringWell: false });
    trimmed = { patch, inverse, summary, warnings, diff };
  } catch (e) {
    // Trimming can land exactly on the plan as it is: No then changes nothing.
    if (!(e instanceof AgentError && e.code === "invalid_change")) throw e;
    trimmed = { patch: {}, inverse: {}, summary: overLimit.note, warnings: [overLimit.note], diff: [] };
  }
  const muscles = overLimit.over.map(o => o.muscle).join(", ");
  return { ...proposed, warnings: [...proposed.warnings, `${muscles} would go over the Limit, so ask the lifter "${RECOVERING_WELL}" and pass the answer as recoveringWell to apply_change: true keeps this change, false trims it to the Limit.`],
    recoveringWell: { question: RECOVERING_WELL, over: overLimit.over, note: overLimit.note, trimmed } };
}

/**
 * The change an apply_change makes from a stored preview and the lifter's "Recovering well?" answer, as agent_apply
 * does in the database (20261218100000_recovering_well.sql): an over-limit preview needs an answer
 * (recovering_well_required); true applies it as previewed, false applies the trimmed change. Other previews ignore it.
 */
export function answeredChange<T extends PreparedChange>(change: T, recoveringWell?: boolean): T {
  const question = change.recoveringWell;
  if (!question) return change;
  if (recoveringWell === undefined) throw new AgentError("recovering_well_required", REFUSALS.recovering_well_required);
  const rest = { ...change };
  delete rest.recoveringWell;
  return recoveringWell ? rest : { ...rest, ...question.trimmed };
}

function prepareOnce(state: Snapshot, input: unknown, now: number, newId: () => string, opts: ChangeOptions): PreparedChange & { overLimit?: { over: MuscleOver[]; note: string } } {
  let overLimit: { over: MuscleOver[]; note: string } | undefined;
  const requested = operationSchema.parse(input);
  const op = canonicalOperation(requested);
  const next = structuredClone(state);
  const warnings: string[] = [];
  const catalog = exerciseCatalog(state);
  const findExercise = (id: string) => catalog.find(e => e.id === id);
  const requireMeso = (id: string) => {
    const meso = next.mesocycles.find(m => m.id === id);
    requireThat(meso, "Plan not found in your account.");
    return meso;
  };
  const active = () => {
    const workout = next.preferences.activeWorkout;
    requireThat(workout && !workout.isReview && !workout.completed, "No in-progress workout. Start a workout first.");
    return workout;
  };
  const targets = (exercises: Omit<WorkoutExercise, "sets">[]): WorkoutExercise[] => {
    requireThat(new Set(exercises.map(e => e.exerciseId)).size === exercises.length, "An exercise may appear only once per workout.");
    for (const ex of exercises) requireThat(findExercise(ex.exerciseId), `Unknown exercise: ${ex.exerciseId}. Search the exercise catalog first.`);
    return exercises.map(e => ({ ...e, sets: [] }));
  };
  // The plan menu's rules see the plans as they were before this change.
  const menu = { activeWorkout: state.preferences.activeWorkout, mesocycles: state.mesocycles, history: state.history };
  const refuse: (r: PlanRefusal) => never = r => { throw new AgentError(r.code, r.reason); };
  const noActive = () => requireThat(!state.preferences.activeWorkout, "Finish or cancel the in-progress workout before changing a routine.");
  let summary: string = op.action.replaceAll("_", " ");
  let checkin: ReturnType<typeof logRestCheckin> | undefined;
  const rowChange: Pick<Patch, "shares" | "revokeShares" | "reviewDecisions"> = {}, rowInverse: Pick<Patch, "revokeShares" | "restoreShares" | "reviewDecisions"> = {};

  switch (op.action) {
    case "create_routine": {
      requireThat(state.profile, "Set up your training profile before creating a routine.");
      requireThat(new Set(op.workouts.map(w => w.dayOfWeek)).size === op.workouts.length, "Use a different training day for each workout.");
      // Same effective landmarks as the app: experience, learned Limit, overrides, eating phase.
      const landmarks = effectiveLandmarks({ profile: state.profile, mesocycles: state.mesocycles, lookup: findExercise, restCheckins: state.restCheckins });
      const priorities = Object.fromEntries(ALL_MUSCLE_GROUPS.map(m => [m, op.musclePriorities?.[m] ?? "normal"])) as NonNullable<Mesocycle["musclePriorities"]>;
      const meso = newMesocycle({ id: `meso-${newId()}`, name: op.name, split: op.split, durationWeeks: op.durationWeeks, active: false, createdAt: now, musclePriorities: priorities,
        workouts: op.workouts.map(w => ({ ...w, id: `workout-${newId()}`, completed: false, exercises: targets(w.exercises) })),
        volumeProgression: calculateAllVolumeProgressions(landmarks, op.durationWeeks, priorities),
      });
      next.mesocycles.push(meso);
      warnings.push("Created inactive. Activate this routine separately when ready to start the block.");
      summary = `Create ${op.name}: ${op.workouts.length} days, ${op.durationWeeks - 1} training weeks and one deload week.`;
      break;
    }
    case "edit_week": {
      const meso = requireMeso(op.mesocycleId);
      noActive();
      requireThat(!isBlockComplete(meso), "This plan is complete. Create a new plan instead.");
      requireThat(op.week >= currentTrainingWeek(meso) && op.week <= meso.durationWeeks, "Only the current or a future week in this plan can be edited.");
      const before = workoutsForWeek(meso, op.week);
      requireThat(op.workouts.length === before.length && new Set(op.workouts.map(w => w.id)).size === before.length && op.workouts.every(w => before.some(b => b.id === w.id)), "Keep the same workout IDs and number of training days during a mesocycle.");
      const updated = before.map(old => {
        const replacement = op.workouts.find(w => w.id === old.id)!;
        requireThat(replacement.dayOfWeek === old.dayOfWeek, "Keep scheduled days stable during the block. Start a new routine to change the split.");
        const exercises = targets(replacement.exercises);
        const completed = (meso.completedWorkouts ?? []).some(c => c.week === op.week && c.workoutId === old.id);
        if (completed) {
          requireThat(same(replacement, { id: old.id, name: old.name, dayOfWeek: old.dayOfWeek, exercises: old.exercises.map(planTarget) }), "A completed workout slot cannot be changed. Keep its targets unchanged.");
          return old;
        }
        if (op.week === meso.durationWeeks) {
          requireThat(exercises.reduce((n, e) => n + e.targetSets, 0) <= old.exercises.reduce((n, e) => n + e.targetSets, 0), "The deload week cannot gain sets.");
          for (const e of exercises) {
            const prev = old.exercises.find(b => b.exerciseId === e.exerciseId);
            requireThat(prev && e.targetSets <= prev.targetSets && e.targetReps <= prev.targetReps && (e.suggestedWeight ?? 0) <= (prev.suggestedWeight ?? 0), "Deload edits may reduce existing work, but cannot add exercises, load, reps, or sets.");
            if (e.suggestedWeight === undefined && prev.suggestedWeight !== undefined) e.suggestedWeight = prev.suggestedWeight;
          }
        }
        return { id: old.id, name: replacement.name, dayOfWeek: old.dayOfWeek, completed: false, exercises };
      });
      const limits = effectiveLandmarks({ profile: state.profile ?? { trainingAge: "intermediate", dietPhase: "maintenance" }, mesocycles: state.mesocycles, lookup: findExercise, restCheckins: state.restCheckins });
      // The one over-limit rule (over-limit.ts): ask "Recovering well?", never refuse. Completed slots are never trimmed.
      const check = checkOverLimit(updated, limits, findExercise, { before, fixed: id => (meso.completedWorkouts ?? []).some(c => c.week === op.week && c.workoutId === id) });
      let week = updated;
      if (check && opts.recoveringWell === false) { week = check.trimmed; warnings.push(check.note); }
      else if (check) {
        meso.goodRecoveryWeeks = withGoodRecovery(meso, check.over.map(o => o.muscle), op.week);
        overLimit = { over: check.over, note: check.note };
      }
      const volume = weekVolume(week, findExercise);
      for (const muscle of ALL_MUSCLE_GROUPS) {
        const limit = limits[muscle];
        if (volume[muscle] > limit.mrv) warnings.push(`${muscle} is above its Limit: ${volume[muscle]} weighted sets (Limit ${limit.mrv}).`);
        else if (volume[muscle] > limit.mav) warnings.push(`${muscle} is above its Sweet spot: ${volume[muscle]} weighted sets.`);
      }
      meso.weekWorkouts = { ...meso.weekWorkouts, [String(op.week)]: week };
      summary = `Update week ${op.week} of ${meso.name}. Other weeks, volume landmarks, block duration, and completed history stay intact.`;
      warnings.push(autoProgressionOn(state.profile)
        ? "Weekly workout targets become that week's baseline. The app still adapts each session from them using the lifter's check-in. The volume progression chart remains the block's reference ramp."
        : "Weekly workout targets become that week's sets. Automatic progression is off, so sessions repeat the last logged weight and reps.");
      break;
    }
    case "rename_plan": {
      const meso = requireMeso(op.mesocycleId), from = meso.name;
      meso.name = op.name; summary = `Rename ${from} to ${op.name}.`; break;
    }
    case "skip_week": {
      const meso = requireMeso(op.mesocycleId);
      const skipped = skipThisWeek(meso, menu, op.workoutIds, now);
      if (!skipped.ok) refuse(skipped.refusal);
      Object.assign(meso, skipped.fields);
      summary = `Skip ${skipped.skipped.map(w => w.name).join(", ")} in week ${skipped.week} of ${meso.name}. Skipped workouts close without a record or XP.`;
      break;
    }
    case "duplicate_plan": {
      const source = requireMeso(op.mesocycleId);
      const copy = duplicatePlan(source, op.name, { id: `meso-${newId()}`, createdAt: now });
      next.mesocycles.push(copy);
      summary = `Duplicate ${source.name} as ${copy.name}: an inactive copy with no logged sessions.`;
      break;
    }
    case "end_plan": {
      const meso = requireMeso(op.mesocycleId);
      const blocked = endBlocker(meso, menu); if (blocked) refuse(blocked);
      meso.active = false; summary = `End ${meso.name}. Its logged sessions and history are kept.`; break;
    }
    case "set_routine_active": {
      noActive(); const meso = requireMeso(op.mesocycleId);
      if (op.active) {
        requireThat(!isBlockComplete(meso), "A completed plan cannot be restarted. Create a new routine.");
        requireThat(!next.mesocycles.some(m => m.active && m.id !== meso.id), "End the active routine before activating another. This preserves the current block.");
      }
      meso.active = op.active; summary = `${op.active ? "Activate" : "End"} ${meso.name}. Completed workouts are retained.`; break;
    }
    case "delete_plan": {
      const meso = requireMeso(op.mesocycleId);
      const blocked = deleteBlocker(meso, menu); if (blocked) refuse(blocked);
      // The old name keeps its old contract, so an agent written against it can never delete the active plan.
      if (requested.action === "delete_unused_routine" && meso.active) throw new AgentError("plan_is_active", "This plan is active, so end it first or use delete_plan.");
      next.mesocycles = next.mesocycles.filter(m => m.id !== meso.id); summary = `Delete ${meso.name}. It has no logged sessions.`; break;
    }
    case "create_share_link": {
      // The same frozen snapshot the app's Share plan stores; later plan edits never change it.
      const meso = requireMeso(op.mesocycleId), slug = newShareSlug();
      rowChange.shares = [{ slug, mesocycleId: meso.id, snapshot: planSnapshot(meso, findExercise) }];
      rowInverse.revokeShares = [slug];
      const live = (state.shares ?? []).filter(s => s.mesocycleId === meso.id && s.revokedAt === null).length;
      if (live) warnings.push(`${meso.name} already has ${live} live link${live === 1 ? "" : "s"} (list_share_links). This makes another one.`);
      summary = `Share ${meso.name} at ${shareUrl(slug, opts.shareOrigin)}: anyone with the link sees a read-only copy of the plan as it is now.`;
      break;
    }
    case "revoke_share_link": {
      const link = (state.shares ?? []).find(s => s.slug === op.slug);
      if (!link) throw new AgentError("share_not_found", "No share link with that slug in your account. Read list_share_links first.");
      if (link.revokedAt !== null) throw new AgentError("share_revoked", "That share link is already revoked.");
      rowChange.revokeShares = [link.slug];
      rowInverse.restoreShares = [link.slug];
      summary = `Revoke the share link ${link.slug}${link.mesocycleId ? ` for ${state.mesocycles.find(m => m.id === link.mesocycleId)?.name ?? "a deleted plan"}` : ""}. Its page shows the link is gone.`;
      warnings.push("Undo (preview_undo) brings the same link back while nothing newer has changed.");
      break;
    }
    case "decide_review_suggestion": {
      // The review card's rules and plan change (src/lib/review/decide.ts); the card runs this same case (decideOnCard).
      const review = (state.weeklyReviews ?? []).find(r => r.id === op.reviewId);
      if (!review) throw new AgentError("review_not_found", "No weekly review with that ID in your account. Read get_weekly_reviews first.");
      const meso = state.mesocycles.find(m => m.id === review.mesocycleId);
      const decided = decideSuggestion(meso, review, op.suggestionId, op.decision, { workoutInProgress: !!state.preferences.activeWorkout, lookup: findExercise });
      // Over a Limit, the same "Recovering well?" as any week edit; the answer decides the edit.
      const edited = decided.edit ? prepareOnce(state, decided.edit, now, newId, { recoveringWell: opts.recoveringWell }) : undefined;
      if (edited) { warnings.push(...edited.warnings); overLimit = edited.overLimit; }
      const updated = decided.deloaded ?? edited?.patch.mesocycles?.find(m => m.id === review.mesocycleId);
      if (updated) next.mesocycles = next.mesocycles.map(m => m.id === updated.id ? updated : m);
      rowChange.reviewDecisions = [{ id: review.id, decisions: decided.decisions }];
      rowInverse.reviewDecisions = [{ id: review.id, decisions: review.decisions }];
      const title = `"${decided.proposal.title}" from Ember's week ${review.week} review of ${meso!.name}`;
      summary = op.decision === "apply" ? `Apply ${title}: ${decided.deloaded ? `the deload moves up to week ${review.week + 1}` : `week ${review.week + 1} changes`}, and the suggestion shows as applied.`
        : `Dismiss ${title}. The plan stays as it is.`;
      break;
    }
    case "update_settings": {
      requireThat(Object.keys(op.settings).length, "Provide at least one setting.");
      const defaults = { name: "Lifter", trainingAge: "intermediate" as const, goal: "hypertrophy" as const, availableDays: 4, dietPhase: "maintenance" as const, weightUnit: "kg" as const, autoProgression: true, volumeLandmarks: VOLUME_DEFAULTS.intermediate };
      const before = state.profile ?? defaults;
      if (op.settings.weightUnit && op.settings.weightUnit !== before.weightUnit) {
        requireThat(!state.preferences.activeWorkout && !state.history.length && !state.mesocycles.some(m => m.completedWorkouts?.length || [...m.workouts, ...Object.values(m.weekWorkouts ?? {}).flat()].some(w => w.completed || w.exercises.some(e => e.suggestedWeight || e.sets.some(s => s.weight)))), "Units cannot change through an agent after loads are stored. Existing records do not reliably record their original unit.");
      }
      const { volumeLandmarks: landmarkChanges, ...fields } = op.settings;
      next.profile = { ...before, ...fields, volumeLandmarks: { ...before.volumeLandmarks } };
      // "automatic" stores the experience defaults, as the app's reset does, so the muscle follows experience and the learned limit again.
      for (const [m, value] of Object.entries(landmarkChanges ?? {}) as [MuscleGroup, VolumeLandmarks | "automatic"][]) {
        next.profile.volumeLandmarks[m] = value === "automatic" ? { ...VOLUME_DEFAULTS[next.profile.trainingAge][m] } : value;
      }
      // Ranked goals keep `goal` in step: a new list sets it, a lone goal moves to the top of the list.
      if (op.settings.goals) Object.assign(next.profile, withGoals(op.settings.goals, before.goal));
      else if (op.settings.goal && op.settings.goal !== before.goal) next.profile.goals = promoteGoal(goalsOf(before), op.settings.goal);
      if (op.settings.notes !== undefined) {
        const notes = cleanProfileNotes(op.settings.notes);
        if (notes) next.profile.notes = notes; else delete next.profile.notes;
      }
      summary = `Update settings: ${Object.keys(op.settings).join(", ")}.`; break;
    }
    case "set_favorite": {
      requireThat(findExercise(op.exerciseId), "Exercise not found.");
      next.preferences.favoriteExercises = [...new Set([...next.preferences.favoriteExercises.filter(id => id !== op.exerciseId), ...(op.favorite ? [op.exerciseId] : [])])]; break;
    }
    case "save_custom_exercise": {
      requireThat(!EXERCISE_DATABASE.some(e => e.id === op.exercise.id), "Built-in exercises cannot be overwritten.");
      requireThat(op.exercise.recommendedRepRange.min <= op.exercise.recommendedRepRange.max, "Minimum reps must not exceed maximum reps.");
      requireThat(!op.exercise.secondaryMuscles.includes(op.exercise.primaryMuscle) && new Set(op.exercise.secondaryMuscles).size === op.exercise.secondaryMuscles.length, "Secondary muscles must be unique and exclude the primary muscle.");
      const old = state.preferences.customExercises.find(e => e.id === op.exercise.id);
      if (old) requireThat(old.primaryMuscle === op.exercise.primaryMuscle && same(old.secondaryMuscles, op.exercise.secondaryMuscles), "Muscle assignments on an existing exercise are immutable to preserve analytics. Create a new exercise ID.");
      next.preferences.customExercises = [...next.preferences.customExercises.filter(e => e.id !== op.exercise.id), op.exercise]; break;
    }
    case "remove_custom_exercise": {
      const referenced = state.mesocycles.some(m => [...m.workouts, ...Object.values(m.weekWorkouts ?? {}).flat(), ...(m.completedWorkouts ?? []).map(c => ({ exercises: c.exercises }))].some(w => w.exercises.some(e => e.exerciseId === op.exerciseId))) || state.history.some(w => w.exercises.some(e => e.exerciseId === op.exerciseId)) || state.preferences.activeWorkout?.exercises.some(e => e.exerciseId === op.exerciseId);
      requireThat(!referenced, "This exercise is referenced by training data and cannot be removed.");
      requireThat(state.preferences.customExercises.some(e => e.id === op.exerciseId), "Custom exercise not found.");
      next.preferences.customExercises = next.preferences.customExercises.filter(e => e.id !== op.exerciseId);
      next.preferences.favoriteExercises = next.preferences.favoriteExercises.filter(id => id !== op.exerciseId); break;
    }
    case "save_custom_split":
      requireThat(op.split.dayLabels.length === op.split.daysPerWeek && op.split.muscleGroupsPerDay.length === op.split.daysPerWeek, "Split day labels and muscle groups must match daysPerWeek.");
      next.preferences.customSplits = [...next.preferences.customSplits.filter(s => s.id !== op.split.id), op.split]; break;
    case "remove_custom_split": next.preferences.customSplits = next.preferences.customSplits.filter(s => s.id !== op.splitId); break;
    case "start_workout": {
      noActive(); const meso = requireMeso(op.mesocycleId);
      requireThat(meso.active && !isBlockComplete(meso), "Choose an active, unfinished plan.");
      requireThat(op.week === currentTrainingWeek(meso), "Finish the current training week before starting a later week.");
      requireThat(!(meso.completedWorkouts ?? []).some(c => c.week === op.week && c.workoutId === op.workoutId), "This workout slot is already complete.");
      // Same lifecycle as the app: the week's sets are decided once (on its first start), then the session is built.
      // Days off logged since the last Session hold load or sets, the same as in the app.
      const dayOff = dayOffEffect({ schedule: dayScheduleFrom(state.preferences.daySchedule), mesocycles: state.mesocycles, now,
        lookup: (eid: string) => findExercise(eid) });
      const prepared = prepareSession({ meso, workoutId: op.workoutId, week: op.week, checkIn: op.checkIn, profile: state.profile,
        lookup: (eid: string) => findExercise(eid), weightUnit: state.profile?.weightUnit ?? "kg", mesocycles: state.mesocycles, restCheckins: state.restCheckins, dayOff });
      if (prepared.meso !== meso) next.mesocycles = next.mesocycles.map(m => m.id === meso.id ? prepared.meso : m);
      next.preferences.activeWorkout = { ...prepared.workout, startedAt: now }; break;
    }
    case "log_set": {
      const workout = active(); const exercise = workout.exercises[op.exerciseIndex]; const set = exercise?.sets[op.setIndex];
      requireThat(set, "Set index does not exist. Edit the active workout to add sets first.");
      Object.assign(set, { weight: op.weight, reps: op.reps, completed: op.completed, feedback: op.feedback, timestamp: now });
      if (op.repsInReserve !== undefined) exercise.repsInReserve = op.repsInReserve;
      break;
    }
    case "edit_active_workout": {
      const workout = active(); const updated = targets(op.exercises);
      const meso = next.mesocycles.find(m => m.id === workout.mesocycleId) ?? next.mesocycles.find(m => m.active && m.workouts.some(w => w.id === workout.id));
      if (meso && (workout.targetWeek ?? currentTrainingWeek(meso)) === meso.durationWeeks) {
        for (const ex of updated) {
          const old = workout.exercises.find(e => e.exerciseId === ex.exerciseId);
          requireThat(old && ex.targetSets <= old.targetSets && ex.targetReps <= old.targetReps && (ex.suggestedWeight ?? 0) <= (old.suggestedWeight ?? 0), "Deload edits may only reduce existing exercise targets.");
        }
      }
      for (const ex of workout.exercises) requireThat(!ex.sets.some(s => s.completed) || updated.some(e => e.exerciseId === ex.exerciseId && e.targetSets >= ex.sets.findLastIndex(s => s.completed) + 1), "Keep all logged sets when editing an active workout.");
      workout.exercises = updated.map(ex => {
        const old = workout.exercises.find(e => e.exerciseId === ex.exerciseId);
        // Engine fields (targets, reasons, reps left, stimulus) stay with an exercise that is kept.
        return { ...old, ...ex, feedback: old?.feedback, sets: Array.from({ length: ex.targetSets }, (_, i) => old?.sets[i] ?? { weight: ex.suggestedWeight ?? 0, reps: ex.targetReps, completed: false }) };
      }); break;
    }
    case "set_workout_feedback": active().feedback = op.feedback; break;
    case "set_exercise_feedback": {
      const ex = active().exercises[op.exerciseIndex]; requireThat(ex, "Exercise index does not exist.");
      requireThat(op.feedback || op.repsInReserve !== undefined || op.stimulus, "Provide at least one of feedback, repsInReserve or stimulus.");
      if (op.feedback) ex.feedback = op.feedback;
      if (op.repsInReserve !== undefined) ex.repsInReserve = op.repsInReserve;
      if (op.stimulus) ex.stimulus = op.stimulus;
      break;
    }
    case "set_workout_note": {
      // A finished workout lives on its plan's record and in a history row; both carry its feedback.
      const meso = next.mesocycles.find(m => m.id === op.mesocycleId);
      const record = meso?.completedWorkouts?.find(r => r.completedAt === op.completedAt);
      const rows = next.history.filter(h => h.mesocycleId === op.mesocycleId && h.completedAt === op.completedAt);
      if (!record && !rows.length) throw new AgentError("workout_not_finished", "No finished workout matches. Notes for the workout in progress go through set_workout_feedback.");
      const text = op.notes.trim();
      const withNote = (feedback: WorkoutFeedback | undefined): WorkoutFeedback | undefined => {
        const rest: WorkoutFeedback = { ...(feedback ?? { jointIssues: "none" }) };
        delete rest.notes;
        return text ? { ...rest, notes: text } : feedback ? rest : undefined;
      };
      if (record) record.feedback = withNote(record.feedback);
      for (const w of meso?.workouts ?? []) if (w.completed && w.completedAt === op.completedAt) w.feedback = withNote(w.feedback);
      for (const h of rows) h.feedback = withNote(h.feedback);
      summary = text ? `Set the note on ${rows[0]?.name ?? meso?.workouts.find(w => w.id === record?.workoutId)?.name ?? "the workout"} finished ${new Date(op.completedAt).toISOString().slice(0, 10)}.` : "Clear the note on a finished workout.";
      break;
    }
    case "finish_workout": {
      const workout = active();
      const meso = owningMesocycle(next.mesocycles, workout);
      requireThat(meso, "The in-progress workout no longer belongs to an active plan.");
      const week = sessionWeek(meso, workout);
      requireThat(week >= 1 && week <= meso.durationWeeks && !(meso.completedWorkouts ?? []).some(c => c.week === week && c.workoutId === workout.id), "This workout slot is invalid or already completed.");
      requireThat(workout.exercises.some(e => e.sets.some(s => s.completed)), "Log at least one set before completing a workout.");
      // Same lifecycle as the app: one record on the owning block, one history row.
      const done = completeSession({ meso, workout, now });
      next.mesocycles = next.mesocycles.map(m => m.id === meso.id ? done.meso : m);
      next.history.push(done.history);
      next.preferences.activeWorkout = null; summary = `Complete ${workout.name}, week ${week}. Saved history is immutable.`; break;
    }
    case "log_rest_checkin": checkin = logRestCheckin(state, op, now, findExercise); summary = checkin.summary || summary; break;
    case "cancel_workout": active(); next.preferences.activeWorkout = null; warnings.push("This discards the in-progress session. It does not remove completed history."); break;
  }

  const patch: Patch = {}, inverse: Patch = {};
  if (!same(state.profile, next.profile)) { patch.profile = next.profile; inverse.profile = state.profile; }
  if (!same(state.preferences, next.preferences)) { patch.preferences = next.preferences; inverse.preferences = state.preferences; }
  for (const meso of next.mesocycles) {
    const old = state.mesocycles.find(m => m.id === meso.id);
    if (same(old, meso)) continue;
    (patch.mesocycles ??= []).push(meso);
    if (old) (inverse.mesocycles ??= []).push(old); else (inverse.deleteMesocycleIds ??= []).push(meso.id);
  }
  for (const old of state.mesocycles) if (!next.mesocycles.some(m => m.id === old.id)) { (patch.deleteMesocycleIds ??= []).push(old.id); (inverse.mesocycles ??= []).push(old); }
  const history = next.history.filter(w => !state.history.some(h => h.id === w.id));
  if (history.length) patch.history = history;
  for (const row of next.history) {
    const old = state.history.find(h => h.id === row.id);
    if (!old || same(old.feedback, row.feedback)) continue;
    (patch.historyFeedback ??= []).push({ id: row.id, feedback: row.feedback ?? null });
    (inverse.historyFeedback ??= []).push({ id: row.id, feedback: old.feedback ?? null });
  }
  Object.assign(patch, rowChange); Object.assign(inverse, rowInverse);
  if (checkin) { Object.assign(patch, checkin.patch); Object.assign(inverse, checkin.inverse); }
  requireThat(Object.keys(patch).length, "The requested change is already applied or makes no change.");
  return { action: op.action, scope: actionScopes[op.action], patch, inverse, summary, warnings, diff: diffValues(inverse, patch), undoable: actionUndoable[op.action], ...(overLimit ? { overLimit } : {}) };
}
