import { ALL_MUSCLE_GROUPS } from "./types.ts";
import type { Mesocycle, MuscleGroup, MusclePriority, Split, VolumeLandmarks } from "./types.ts";
import { generateDaySplit, generateSplit, newMesocycle, workoutsFromDays, MAX_BLOCK_WEEKS, MIN_BLOCK_WEEKS } from "./plan.ts";
import { getExerciseById, getTopExercisesForMuscle } from "../exercises.ts";
import { calculateAllVolumeProgressions, getVolumeZoneLabel } from "../volume-calc.ts";
import { SPLIT_TEMPLATES, type SplitTemplate } from "../split-templates.ts";

/**
 * A Mesocycle being created, before it exists: one model for every creation path.
 * - "auto": the coach builds the Workouts from Muscle priorities (the builder's smart flow)
 * - "manual": the lifter builds every Workout by hand (the builder's custom flow)
 * - "template": a ready-made split (the wizard)
 * Pure: no React, no store. Every reducer returns a new draft and never mutates its input;
 * a reducer that has nothing to do returns the same draft object.
 */

// ── Types ─────────────────────────────────────────────────────────────────────

export type DraftSource = "auto" | "manual" | "template";

export interface ExerciseDraft {
  /** Stable key for lists and reducers; survives swaps and moves. */
  key: string;
  exerciseId: string;
  /** The muscle this exercise was picked for. Drives the weekly volume preview. */
  muscle: MuscleGroup;
  /** Planned sets per Session. */
  sets: number;
  /** Rep range override for the whole Mesocycle; leave out to use the exercise's recommended range. */
  repRange?: { min: number; max: number };
  /** Position inside its Workout, always 0..n-1 and equal to the array index. */
  order: number;
}

export interface DayDraft {
  id: string;
  name: string;
  /** The muscles the day is built around (chips in the UI). Can hold a muscle with no exercises yet. */
  muscles: MuscleGroup[];
  exercises: ExerciseDraft[];
  /** True once the lifter changed this day by hand. A re-split keeps edited days (see `setTrainingDays`). */
  edited: boolean;
}

export interface MesocycleDraft {
  source: DraftSource;
  name: string;
  days: DayDraft[];
  musclePriorities: Record<MuscleGroup, MusclePriority>;
  durationWeeks: number;
  trainingDays: number;
  templateId?: string;
}

export interface DraftOptions {
  name?: string;
  durationWeeks?: number;
  favoriteExerciseIds?: string[];
  /** Auto only. False gives the day split (muscles per day) with no exercises yet; fill it with `fillEmptyDays`. */
  withExercises?: boolean;
  newId?: (prefix: string) => string;
}

// ── Constants ─────────────────────────────────────────────────────────────────

export const DEFAULT_DRAFT_NAME = "Hypertrophy Block";
export const DEFAULT_DURATION_WEEKS = 5;
export const DEFAULT_SETS = 3;
export const MIN_TRAINING_DAYS = 1;
export const MAX_TRAINING_DAYS = 7;
export const MIN_SETS = 1;
export const MAX_SETS = 10;
/** A Workout above this many sets gets flagged as long in the summary (the builder's warning). */
export const HEAVY_DAY_SETS = 25;

const defaultId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)));

export const allMuscles = (priority: MusclePriority): Record<MuscleGroup, MusclePriority> =>
  Object.fromEntries(ALL_MUSCLE_GROUPS.map((m) => [m, priority])) as Record<MuscleGroup, MusclePriority>;

function exerciseDrafts(
  exercises: { exerciseId: string; muscle: MuscleGroup }[],
  newId: (prefix: string) => string,
): ExerciseDraft[] {
  return exercises.map((ex, order) => ({ key: newId("ex"), exerciseId: ex.exerciseId, muscle: ex.muscle, sets: DEFAULT_SETS, order }));
}

function dayDrafts(
  days: { name: string; muscles: MuscleGroup[]; exercises: { exerciseId: string; muscle: MuscleGroup }[] }[],
  newId: (prefix: string) => string,
): DayDraft[] {
  return days.map((d) => ({ id: newId("day"), name: d.name, muscles: [...d.muscles], exercises: exerciseDrafts(d.exercises, newId), edited: false }));
}

const blankDay = (index: number, newId: (prefix: string) => string): DayDraft =>
  ({ id: newId("day"), name: `Day ${index + 1}`, muscles: [], exercises: [], edited: false });

// ── Constructors ──────────────────────────────────────────────────────────────

/** The auto path: the coach places muscles on days by priority and picks the exercises (generateSplit). */
export function draftFromPriorities(
  priorities: Record<MuscleGroup, MusclePriority>,
  trainingDays: number,
  durationWeeks: number = DEFAULT_DURATION_WEEKS,
  options: DraftOptions = {},
): MesocycleDraft {
  const newId = options.newId ?? defaultId;
  const count = clamp(trainingDays, MIN_TRAINING_DAYS, MAX_TRAINING_DAYS);
  const generated = options.withExercises === false
    ? generateDaySplit(priorities, count)
    : generateSplit(priorities, count, options.favoriteExerciseIds ?? []);
  return {
    source: "auto",
    name: options.name ?? DEFAULT_DRAFT_NAME,
    days: dayDrafts(generated, newId),
    musclePriorities: { ...priorities },
    durationWeeks: clamp(durationWeeks, MIN_BLOCK_WEEKS, MAX_BLOCK_WEEKS),
    trainingDays: count,
  };
}

/** The manual path: empty days named "Day 1".."Day N", every muscle skipped until the lifter adds exercises. */
export function emptyDraft(trainingDays: number, options: DraftOptions = {}): MesocycleDraft {
  const newId = options.newId ?? defaultId;
  const count = clamp(trainingDays, MIN_TRAINING_DAYS, MAX_TRAINING_DAYS);
  return {
    source: "manual",
    name: options.name ?? DEFAULT_DRAFT_NAME,
    days: Array.from({ length: count }, (_, i) => blankDay(i, newId)),
    musclePriorities: allMuscles("none"),
    durationWeeks: clamp(options.durationWeeks ?? DEFAULT_DURATION_WEEKS, MIN_BLOCK_WEEKS, MAX_BLOCK_WEEKS),
    trainingDays: count,
  };
}

/** The wizard path: the template's days, its suggested priorities, and Train for every other muscle. */
export function draftFromTemplate(template: SplitTemplate, options: DraftOptions = {}): MesocycleDraft {
  const newId = options.newId ?? defaultId;
  const musclePriorities = allMuscles("normal");
  for (const m of ALL_MUSCLE_GROUPS) musclePriorities[m] = template.suggestedPriorities[m] ?? "normal";
  return {
    source: "template",
    name: options.name ?? template.name,
    days: dayDrafts(template.days, newId),
    musclePriorities,
    durationWeeks: clamp(options.durationWeeks ?? DEFAULT_DURATION_WEEKS, MIN_BLOCK_WEEKS, MAX_BLOCK_WEEKS),
    trainingDays: template.days.length,
    templateId: template.id,
  };
}

// ── Reducers: days ────────────────────────────────────────────────────────────

function withDays(draft: MesocycleDraft, days: DayDraft[]): MesocycleDraft {
  return { ...draft, days, trainingDays: days.length };
}

/** Applies `fn` to one day and marks it edited. Unknown day ids leave the draft untouched. */
function editDay(draft: MesocycleDraft, dayId: string, fn: (day: DayDraft) => DayDraft | null): MesocycleDraft {
  const idx = draft.days.findIndex((d) => d.id === dayId);
  if (idx < 0) return draft;
  const next = fn(draft.days[idx]);
  if (!next) return draft;
  const days = [...draft.days];
  days[idx] = { ...next, edited: true };
  return { ...draft, days };
}

const reorder = (exercises: ExerciseDraft[]): ExerciseDraft[] =>
  exercises.map((ex, order) => (ex.order === order ? ex : { ...ex, order }));

function move<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Adds an empty day at the end, up to seven. It counts as a lifter edit. */
export function addDay(draft: MesocycleDraft, name?: string, newId: (prefix: string) => string = defaultId): MesocycleDraft {
  if (draft.days.length >= MAX_TRAINING_DAYS) return draft;
  const day = { ...blankDay(draft.days.length, newId), name: name?.trim() || `Day ${draft.days.length + 1}`, edited: true };
  return withDays(draft, [...draft.days, day]);
}

/** Removes a day. The last remaining day cannot be removed. */
export function removeDay(draft: MesocycleDraft, dayId: string): MesocycleDraft {
  if (draft.days.length <= MIN_TRAINING_DAYS || !draft.days.some((d) => d.id === dayId)) return draft;
  return withDays(draft, draft.days.filter((d) => d.id !== dayId));
}

/** Renames a day. The name is kept as typed (the UI edits it live); `draftSummary` flags a blank one. */
export function renameDay(draft: MesocycleDraft, dayId: string, name: string): MesocycleDraft {
  return editDay(draft, dayId, (day) => (day.name === name ? null : { ...day, name }));
}

/** Moves a day to a new position, clamped to the list. Workouts run in day order. */
export function moveDay(draft: MesocycleDraft, dayId: string, toIndex: number): MesocycleDraft {
  const from = draft.days.findIndex((d) => d.id === dayId);
  if (from < 0) return draft;
  const to = clamp(toIndex, 0, draft.days.length - 1);
  if (from === to) return draft;
  return { ...draft, days: move(draft.days, from, to) };
}

/**
 * Turns a muscle on or off for a day (the manual flow's muscle chips). Turning it on adds the muscle's best
 * exercise; turning it off removes the muscle and all of its exercises from that day.
 */
export function toggleDayMuscle(draft: MesocycleDraft, dayId: string, muscle: MuscleGroup, newId: (prefix: string) => string = defaultId): MesocycleDraft {
  return editDay(draft, dayId, (day) => {
    if (day.muscles.includes(muscle)) {
      return { ...day, muscles: day.muscles.filter((m) => m !== muscle), exercises: reorder(day.exercises.filter((e) => e.muscle !== muscle)) };
    }
    const top = getTopExercisesForMuscle(muscle, 1)[0];
    const exercises = top
      ? [...day.exercises, { key: newId("ex"), exerciseId: top.id, muscle, sets: DEFAULT_SETS, order: day.exercises.length }]
      : day.exercises;
    return { ...day, muscles: [...day.muscles, muscle], exercises };
  });
}

// ── Reducers: exercises ───────────────────────────────────────────────────────

/** Adds an exercise at the end of a day with the default 3 sets. Its muscle joins the day's muscles. */
export function addExercise(
  draft: MesocycleDraft, dayId: string, exerciseId: string, muscle?: MuscleGroup,
  newId: (prefix: string) => string = defaultId,
): MesocycleDraft {
  const m = muscle ?? getExerciseById(exerciseId)?.primaryMuscle;
  if (!m) return draft;
  return editDay(draft, dayId, (day) => ({
    ...day,
    muscles: day.muscles.includes(m) ? day.muscles : [...day.muscles, m],
    exercises: [...day.exercises, { key: newId("ex"), exerciseId, muscle: m, sets: DEFAULT_SETS, order: day.exercises.length }],
  }));
}

/** Removes one exercise. Removing a day's last exercise leaves an empty day, which `draftSummary` flags; the day's muscles stay. */
export function removeExercise(draft: MesocycleDraft, dayId: string, exerciseKey: string): MesocycleDraft {
  return editDay(draft, dayId, (day) => {
    if (!day.exercises.some((e) => e.key === exerciseKey)) return null;
    return { ...day, exercises: reorder(day.exercises.filter((e) => e.key !== exerciseKey)) };
  });
}

/** Swaps an exercise for another, keeping its key, position, sets and rep range. The muscle changes only when given. */
export function swapExercise(draft: MesocycleDraft, dayId: string, exerciseKey: string, newExerciseId: string, muscle?: MuscleGroup): MesocycleDraft {
  return editDay(draft, dayId, (day) => {
    const idx = day.exercises.findIndex((e) => e.key === exerciseKey);
    if (idx < 0) return null;
    const exercises = [...day.exercises];
    exercises[idx] = { ...exercises[idx], exerciseId: newExerciseId, ...(muscle ? { muscle } : {}) };
    return { ...day, exercises };
  });
}

/** Moves an exercise inside its day (up, down or drag), clamped to the list. */
export function moveExercise(draft: MesocycleDraft, dayId: string, exerciseKey: string, toIndex: number): MesocycleDraft {
  return editDay(draft, dayId, (day) => {
    const from = day.exercises.findIndex((e) => e.key === exerciseKey);
    if (from < 0) return null;
    const to = clamp(toIndex, 0, day.exercises.length - 1);
    if (from === to) return null;
    return { ...day, exercises: reorder(move(day.exercises, from, to)) };
  });
}

/** Sets an exercise's planned sets, kept between 1 and 10. */
export function setExerciseSets(draft: MesocycleDraft, dayId: string, exerciseKey: string, sets: number): MesocycleDraft {
  const value = clamp(sets, MIN_SETS, MAX_SETS);
  return editDay(draft, dayId, (day) => {
    const idx = day.exercises.findIndex((e) => e.key === exerciseKey);
    if (idx < 0 || day.exercises[idx].sets === value) return null;
    const exercises = [...day.exercises];
    exercises[idx] = { ...exercises[idx], sets: value };
    return { ...day, exercises };
  });
}

// ── Reducers: the whole draft ─────────────────────────────────────────────────

/** Sets one muscle's priority. It never re-splits; call `resplit` to rebuild an auto draft's days from the new priorities. */
export function setPriority(draft: MesocycleDraft, muscle: MuscleGroup, priority: MusclePriority): MesocycleDraft {
  if (draft.musclePriorities[muscle] === priority) return draft;
  return { ...draft, musclePriorities: { ...draft.musclePriorities, [muscle]: priority } };
}

/** Sets the length in weeks (the last week is the deload), kept between 2 and 9. */
export function setDuration(draft: MesocycleDraft, weeks: number): MesocycleDraft {
  const value = clamp(weeks, MIN_BLOCK_WEEKS, MAX_BLOCK_WEEKS);
  return value === draft.durationWeeks ? draft : { ...draft, durationWeeks: value };
}

/** Sets the Mesocycle name as typed; `draftSummary` flags a blank one (a blank template name falls back to the template's). */
export function setName(draft: MesocycleDraft, name: string): MesocycleDraft {
  return name === draft.name ? draft : { ...draft, name };
}

/**
 * Rebuilds an auto draft's days from its priorities, at `count` days (defaults to the current count).
 * The re-split rule: a fresh split is generated for the new count with `generateSplit`. Day i keeps the lifter's
 * version when the old day i was edited by hand, otherwise it takes the freshly generated day i. Edited days
 * past the new count are dropped. Manual and template drafts have no priorities to split from, so this
 * returns them unchanged.
 */
export function resplit(draft: MesocycleDraft, favoriteExerciseIds: string[] = [], count: number = draft.days.length, newId: (prefix: string) => string = defaultId): MesocycleDraft {
  if (draft.source !== "auto") return draft;
  const n = clamp(count, MIN_TRAINING_DAYS, MAX_TRAINING_DAYS);
  const fresh = dayDrafts(generateSplit(draft.musclePriorities, n, favoriteExerciseIds), newId);
  const days = fresh.map((day, i) => (draft.days[i]?.edited ? draft.days[i] : day));
  return withDays(draft, days);
}

/**
 * Changes how many days a week the lifter trains (1 to 7).
 * - auto: re-split with `resplit` (fresh days for the new count, the lifter's edited days kept in place)
 * - manual and template: growing adds empty days at the end, shrinking drops days from the end
 */
export function setTrainingDays(draft: MesocycleDraft, count: number, favoriteExerciseIds: string[] = [], newId: (prefix: string) => string = defaultId): MesocycleDraft {
  const n = clamp(count, MIN_TRAINING_DAYS, MAX_TRAINING_DAYS);
  if (n === draft.days.length) return draft.trainingDays === n ? draft : { ...draft, trainingDays: n };
  if (draft.source === "auto") return resplit(draft, favoriteExerciseIds, n, newId);
  if (n < draft.days.length) return withDays(draft, draft.days.slice(0, n));
  const added = Array.from({ length: n - draft.days.length }, (_, i) => blankDay(draft.days.length + i, newId));
  return withDays(draft, [...draft.days, ...added]);
}

/**
 * Fills every day that has no exercises with the coach's picks for that day (the builder's "fill" button).
 * Days that already have exercises are left alone, so hand-picked days survive.
 */
export function fillEmptyDays(draft: MesocycleDraft, favoriteExerciseIds: string[] = [], newId: (prefix: string) => string = defaultId): MesocycleDraft {
  if (!draft.days.some((d) => d.exercises.length === 0)) return draft;
  const generated = generateSplit(draft.musclePriorities, draft.days.length, favoriteExerciseIds);
  let changed = false;
  const days = draft.days.map((day, i) => {
    if (day.exercises.length > 0 || !generated[i] || generated[i].exercises.length === 0) return day;
    changed = true;
    return { ...day, exercises: exerciseDrafts(generated[i].exercises, newId) };
  });
  return changed ? { ...draft, days } : draft;
}

// ── Summary ───────────────────────────────────────────────────────────────────

/** The split type stored for days-per-week, as the builder has always stored it. */
export function splitForDays(totalDays: number): Split {
  if (totalDays <= 3) return "Full Body";
  if (totalDays === 4) return "Upper/Lower";
  return "PPL";
}

/** What a set of days actually is, for display. Moved from meso-builder. */
export function describeSplit(days: { name: string }[], fallbackDays: number): string {
  const names = days.map((d) => d.name.toLowerCase());
  if (names.length === 0) return splitForDays(fallbackDays);
  const has = (w: string) => names.some((n) => n.includes(w));
  if (names.every((n) => n.includes("full"))) return "Full body";
  if (has("upper") || has("lower")) return has("full") || has("push") || has("pull") ? "Hybrid" : "Upper, lower";
  if (has("push") || has("pull") || has("legs")) return "Push, pull, legs";
  return "Custom";
}

/**
 * The priorities a Mesocycle is created with. A skipped muscle that still has exercises in the draft is
 * trained at Train, so nothing the lifter picked goes untracked (the builder's rule for both flows).
 */
export function effectivePriorities(draft: MesocycleDraft): Record<MuscleGroup, MusclePriority> {
  const result = { ...draft.musclePriorities };
  for (const m of ALL_MUSCLE_GROUPS) {
    if ((result[m] ?? "none") === "none") {
      result[m] = draft.days.some((d) => d.exercises.some((e) => e.muscle === m)) ? "normal" : "none";
    }
  }
  return result;
}

export interface MuscleVolumePreview {
  muscle: MuscleGroup;
  priority: MusclePriority;
  /** Planned sets per week, one per week; the last is the deload. */
  weeklySets: number[];
  startSets: number;
  peakSets: number;
  deloadSets: number;
  /** Plain-English zone for the peak week, from the lifter's landmarks ("Growing", "Pushing it"...), when known. */
  peakZone?: string;
  /** How many days a week this muscle is trained in the draft. */
  daysPerWeek: number;
  /** One plain-English line, e.g. "10 to 16 sets, deload 6". */
  line: string;
}

export interface DayPreview {
  id: string;
  name: string;
  exerciseCount: number;
  sets: number;
  /** More than 25 sets in one Workout. */
  long: boolean;
}

export type DraftIssueCode = "no-name" | "no-days" | "no-muscle" | "empty-day" | "unnamed-day";

export interface DraftIssue {
  code: DraftIssueCode;
  message: string;
  dayId?: string;
}

export interface DraftSummary {
  splitLabel: string;
  daysPerWeek: number;
  totalWorkouts: number;
  totalExercises: number;
  volume: MuscleVolumePreview[];
  days: DayPreview[];
  issues: DraftIssue[];
  canCreate: boolean;
}

function volumeLine(priority: MusclePriority, weeklySets: number[]): string {
  if (priority === "none") return "Not trained";
  const deload = weeklySets[weeklySets.length - 1] ?? 0;
  const training = weeklySets.slice(0, -1);
  const peak = Math.max(...training, 0);
  const start = training[0] ?? 0;
  const setsWord = (n: number) => `${n} ${n === 1 ? "set" : "sets"}`;
  return training.every((v) => v === start)
    ? `Holds at ${setsWord(start)}, deload ${deload}`
    : `${start} to ${peak} sets, deload ${deload}`;
}

/**
 * Everything the creation UI shows about a draft, and the only place the creation rules live:
 * - the Mesocycle needs a name
 * - at least one day
 * - at least one muscle trained (a priority other than Skip, or exercises picked for it)
 * - every day has a name and at least one exercise
 */
export function draftSummary(draft: MesocycleDraft, landmarks?: Partial<Record<MuscleGroup, VolumeLandmarks>>): DraftSummary {
  const priorities = effectivePriorities(draft);
  const progression = landmarks && Object.keys(landmarks).length > 0
    ? calculateAllVolumeProgressions(landmarks as Record<MuscleGroup, VolumeLandmarks>, draft.durationWeeks, priorities)
    : null;

  const volume: MuscleVolumePreview[] = [];
  for (const muscle of ALL_MUSCLE_GROUPS) {
    const weeklySets = progression?.[muscle];
    if (!weeklySets || weeklySets.length === 0) continue;
    const training = weeklySets.slice(0, -1);
    const peakSets = Math.max(...training, 0);
    const lm = landmarks?.[muscle];
    volume.push({
      muscle,
      priority: priorities[muscle],
      weeklySets,
      startSets: training[0] ?? 0,
      peakSets,
      deloadSets: weeklySets[weeklySets.length - 1] ?? 0,
      ...(lm && priorities[muscle] !== "none" ? { peakZone: getVolumeZoneLabel(peakSets, lm) } : {}),
      daysPerWeek: draft.days.filter((d) => d.exercises.some((e) => e.muscle === muscle)).length,
      line: volumeLine(priorities[muscle], weeklySets),
    });
  }

  const days: DayPreview[] = draft.days.map((d) => {
    const sets = d.exercises.reduce((sum, e) => sum + e.sets, 0);
    return { id: d.id, name: d.name, exerciseCount: d.exercises.length, sets, long: sets > HEAVY_DAY_SETS };
  });

  const issues: DraftIssue[] = [];
  if (!draftName(draft).trim()) issues.push({ code: "no-name", message: "Give your mesocycle a name." });
  if (draft.days.length === 0) issues.push({ code: "no-days", message: "Add at least one training day." });
  if (!ALL_MUSCLE_GROUPS.some((m) => priorities[m] !== "none")) {
    issues.push({ code: "no-muscle", message: "Pick at least one muscle to train." });
  }
  draft.days.forEach((d, i) => {
    const label = d.name.trim() || `Day ${i + 1}`;
    if (!d.name.trim()) issues.push({ code: "unnamed-day", dayId: d.id, message: `Give day ${i + 1} a name.` });
    if (d.exercises.length === 0) issues.push({ code: "empty-day", dayId: d.id, message: `Add at least one exercise to ${label}.` });
  });

  const template = draft.templateId ? SPLIT_TEMPLATES.find((t) => t.id === draft.templateId) : undefined;
  const splitLabel = draft.source === "manual" ? "Custom"
    : draft.source === "template" && template ? template.name
      : describeSplit(draft.days, draft.trainingDays);

  return {
    splitLabel,
    daysPerWeek: draft.days.length,
    totalWorkouts: draft.days.length * draft.durationWeeks,
    totalExercises: draft.days.reduce((sum, d) => sum + d.exercises.length, 0),
    volume,
    days,
    issues,
    canCreate: issues.length === 0,
  };
}

// ── Creating the Mesocycle ────────────────────────────────────────────────────

/** The name the Mesocycle gets: as typed, or the template's name when a template draft's name is left blank (the wizard's rule). */
export function draftName(draft: MesocycleDraft): string {
  if (draft.name.trim() || draft.source !== "template") return draft.name;
  return SPLIT_TEMPLATES.find((t) => t.id === draft.templateId)?.name ?? draft.name;
}

/** The `split` stored on the Mesocycle: the template's name, "Custom" for manual, or the days-per-week type for auto. */
export function draftSplit(draft: MesocycleDraft): Split {
  if (draft.source === "manual") return "Custom";
  if (draft.source === "template") {
    return SPLIT_TEMPLATES.find((t) => t.id === draft.templateId)?.name ?? "Custom";
  }
  return splitForDays(draft.trainingDays);
}

/**
 * The final Mesocycle, through `newMesocycle`, so every creation path yields one shape. Throws an Error with
 * the first plain-English issue when the draft cannot be created yet (check `draftSummary(...).canCreate` first).
 */
export function draftToMesocycle(
  draft: MesocycleDraft,
  landmarks: Record<MuscleGroup, VolumeLandmarks>,
  now: number,
  ids: { id?: string; newWorkoutId?: () => string } = {},
): Mesocycle {
  const { issues } = draftSummary(draft, landmarks);
  if (issues.length > 0) throw new Error(issues[0].message);

  const priorities = effectivePriorities(draft);
  const workouts = workoutsFromDays(draft.days, ids.newWorkoutId).map((w, d) => ({
    ...w,
    exercises: w.exercises.map((ex, e) => {
      const planned = draft.days[d].exercises[e];
      const repRange = planned.repRange;
      return {
        ...ex,
        targetSets: planned.sets,
        ...(repRange ? { repRange: { ...repRange }, targetReps: Math.round((repRange.min + repRange.max) / 2) } : {}),
      };
    }),
  }));

  return newMesocycle({
    id: ids.id,
    createdAt: now,
    name: draftName(draft),
    split: draftSplit(draft),
    durationWeeks: draft.durationWeeks,
    workouts,
    volumeProgression: calculateAllVolumeProgressions(landmarks, draft.durationWeeks, priorities),
    musclePriorities: priorities,
  });
}
