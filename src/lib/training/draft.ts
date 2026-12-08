import { ALL_MUSCLE_GROUPS } from "./types.ts";
import type { Mesocycle, MuscleGroup, MusclePriority, Split, VolumeLandmarks } from "./types.ts";
import { DEFAULT_WEEKDAYS, generateDaySplit, generateSplit, newMesocycle, workoutsFromDays, MAX_BLOCK_WEEKS, MIN_BLOCK_WEEKS } from "./plan.ts";
import { getExerciseById, getTopExercisesForMuscle } from "../exercises.ts";
import { calculateAllVolumeProgressions, getVolumeZoneLabel } from "../volume-calc.ts";
import { SPLIT_TEMPLATES, type SplitTemplate } from "../split-templates.ts";
import { WEEKDAY_LONG } from "./day-schedule.ts";
import { MAX_SETS_PER_SESSION, maxSetsPerExercise, sessionCapacity, splitAcross, splitFrom } from "./engine/caps.ts";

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
  /** Its Training day, 0 = Monday to 6 = Sunday, once picked. Unset days take a spread-out default (`dayWeekdays`). */
  weekday?: number;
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

export const DEFAULT_DRAFT_NAME = "Hypertrophy plan";
export const DEFAULT_DURATION_WEEKS = 5;
export const DEFAULT_SETS = 3;
export const MIN_TRAINING_DAYS = 1;
export const MAX_TRAINING_DAYS = 7;
export const MIN_SETS = 1;
export const MAX_SETS = 10;
/** A Workout above this many sets gets flagged as long in the summary (the builder's warning). */
export const HEAVY_DAY_SETS = 25;
/** Rough session length: about 3 minutes per working set, rest included. */
export const MINUTES_PER_SET = 3;

const defaultId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)));

export const allMuscles = (priority: MusclePriority): Record<MuscleGroup, MusclePriority> =>
  Object.fromEntries(ALL_MUSCLE_GROUPS.map((m) => [m, priority])) as Record<MuscleGroup, MusclePriority>;

function exerciseDrafts(
  exercises: { exerciseId: string; muscle: MuscleGroup }[],
  newId: (prefix: string) => string,
): ExerciseDraft[] {
  // 3 sets each, but a muscle never plans more than one session holds (10): six back exercises get 2,2,2,2,1,1.
  const sets = new Map<number, number>();
  for (const muscle of new Set(exercises.map((e) => e.muscle))) {
    const idxs = exercises.map((e, i) => (e.muscle === muscle ? i : -1)).filter((i) => i >= 0);
    const total = Math.min(idxs.length * DEFAULT_SETS, sessionCapacity(muscle, idxs.length));
    splitAcross(total, idxs.map(() => maxSetsPerExercise(muscle))).forEach((n, k) => sets.set(idxs[k], Math.max(1, n)));
  }
  return exercises.map((ex, order) => ({ key: newId("ex"), exerciseId: ex.exerciseId, muscle: ex.muscle, sets: sets.get(order) ?? DEFAULT_SETS, order }));
}

/**
 * The most sets one exercise can plan: its per-exercise cap (4, or 5 for small muscles), and what is left of its
 * muscle's 10 sets for the session after the day's other exercises for that muscle. The engine runs no more.
 */
export function setsRoom(day: Pick<DayDraft, "exercises">, exerciseKey: string): number {
  const ex = day.exercises.find((e) => e.key === exerciseKey);
  if (!ex) return MIN_SETS;
  const others = day.exercises.filter((e) => e.key !== exerciseKey && e.muscle === ex.muscle).reduce((sum, e) => sum + e.sets, 0);
  return Math.max(MIN_SETS, Math.min(MAX_SETS, maxSetsPerExercise(ex.muscle), MAX_SETS_PER_SESSION - others));
}

/**
 * Holds a muscle to one session's 10 sets on a day: while it plans more, takes a set off its biggest other exercise
 * (never below 1), then off `keepKey`. So an add or a swap into a full session shares the 10 sets instead of
 * planning sets the engine would drop.
 */
function fitSession(exercises: ExerciseDraft[], muscle: MuscleGroup, keepKey?: string): ExerciseDraft[] {
  const out = exercises.map((e) => ({ ...e }));
  const own = () => out.filter((e) => e.muscle === muscle);
  const cap = sessionCapacity(muscle, own().length);
  let total = own().reduce((sum, e) => sum + e.sets, 0);
  while (total > cap) {
    const others = own().filter((e) => e.key !== keepKey && e.sets > MIN_SETS).sort((a, b) => b.sets - a.sets);
    const take = others[0] ?? own().find((e) => e.key === keepKey && e.sets > MIN_SETS);
    if (!take) break;
    take.sets--; total--;
  }
  return out.every((e, i) => e.sets === exercises[i].sets) ? exercises : out;
}

/** Sets for an exercise newly added for `muscle` to a day: 3, or what the session has left (at least 1). */
function newSets(day: Pick<DayDraft, "exercises">, muscle: MuscleGroup, preferred = DEFAULT_SETS): number {
  const used = day.exercises.filter((e) => e.muscle === muscle).reduce((sum, e) => sum + e.sets, 0);
  return Math.max(MIN_SETS, Math.min(preferred, maxSetsPerExercise(muscle), MAX_SETS_PER_SESSION - used));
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
  // A muscle the template has no exercise for is not trained (it would show sets with nowhere to go).
  const covered = new Set(template.days.flatMap((d) => d.exercises.map((e) => e.muscle)));
  for (const m of ALL_MUSCLE_GROUPS) musclePriorities[m] = covered.has(m) ? template.suggestedPriorities[m] ?? "normal" : "none";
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

/** Each day's Training day, in day order: a picked one stays, the rest fill the default spread, never two on one day. */
export function dayWeekdays(days: Pick<DayDraft, "weekday">[]): number[] {
  const taken = new Set(days.flatMap((d) => (d.weekday === undefined ? [] : [d.weekday])));
  const spread = (DEFAULT_WEEKDAYS[days.length] ?? DEFAULT_WEEKDAYS[7]).filter((w) => !taken.has(w));
  const free = [0, 1, 2, 3, 4, 5, 6].filter((w) => !taken.has(w) && !spread.includes(w));
  const pool = [...spread, ...free];
  return days.map((d) => d.weekday ?? pool.shift() ?? 0);
}

/**
 * Puts a day on a weekday. A day already there trades places with it, so no two workouts share a day; the days then
 * sort Monday first, since workouts run in day order.
 */
export function setDayWeekday(draft: MesocycleDraft, dayId: string, weekday: number): MesocycleDraft {
  const at = draft.days.findIndex((d) => d.id === dayId);
  if (at < 0 || weekday < 0 || weekday > 6) return draft;
  const current = dayWeekdays(draft.days);
  if (current[at] === weekday) return draft;
  const days = draft.days.map((d, i) => ({
    ...d,
    weekday: i === at ? weekday : current[i] === weekday ? current[at] : current[i],
    ...(i === at ? { edited: true } : {}),
  }));
  return withDays(draft, [...days].sort((a, b) => a.weekday - b.weekday));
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
      ? [...day.exercises, { key: newId("ex"), exerciseId: top.id, muscle, sets: newSets(day, muscle), order: day.exercises.length }]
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
    exercises: fitSession([...day.exercises, { key: newId("ex"), exerciseId, muscle: m, sets: newSets(day, m), order: day.exercises.length }], m),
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
    const next = muscle ?? exercises[idx].muscle;
    // Keeps the sets, within the new muscle's per-exercise cap.
    exercises[idx] = { ...exercises[idx], exerciseId: newExerciseId, muscle: next, sets: Math.min(exercises[idx].sets, maxSetsPerExercise(next)) };
    return { ...day, exercises: fitSession(exercises, next, exerciseKey) };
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

/** Sets an exercise's planned sets (week 1), kept between 1 and the engine's per-exercise cap. */
export function setExerciseSets(draft: MesocycleDraft, dayId: string, exerciseKey: string, sets: number): MesocycleDraft {
  return editDay(draft, dayId, (day) => {
    const idx = day.exercises.findIndex((e) => e.key === exerciseKey);
    if (idx < 0) return null;
    // Never past what the engine runs: the per-exercise cap and the muscle's 10 sets for the session.
    const value = clamp(sets, MIN_SETS, setsRoom(day, exerciseKey));
    if (day.exercises[idx].sets === value) return null;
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
  /** True when its exercises cannot hold the sets its priority calls for: it needs another exercise. */
  capped: boolean;
}

export interface DayPreview {
  id: string;
  name: string;
  exerciseCount: number;
  sets: number;
  /** More than 25 sets in one Workout. */
  long: boolean;
  /** Its sets in the plan's hardest training week, split the way the engine splits them (equals `sets` without landmarks). */
  peakSets: number;
}

export type DraftIssueCode = "no-name" | "no-days" | "no-muscle" | "empty-day";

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

/** The least weekly sets worth programming: maintenance volume for a maintained muscle, else minimum effective volume. */
function volumeFloor(priority: MusclePriority, lm: VolumeLandmarks): number {
  return priority === "maintenance" ? lm.mv : lm.mev;
}

/** How much a week of exercises should be able to hold, so the plan has room to grow: the middle of the growth
 * range (minimum effective to maximum adaptive), the top of it for Emphasize and Grow, maintenance volume to maintain. */
function volumeRoom(priority: MusclePriority, lm: VolumeLandmarks): number {
  if (priority === "maintenance") return lm.mv;
  if (priority === "top" || priority === "high") return lm.mav;
  return Math.round((lm.mev + lm.mav) / 2);
}

/** A day's planned sets past this are not topped up further (about 66 minutes). */
const TOP_UP_DAY_LIMIT = 22;

/**
 * Ember's top-up after laying out days: a trained muscle whose exercises cannot hold room to grow (`volumeRoom`)
 * gets another exercise. It goes first to the lightest day that does not train the
 * muscle yet (more frequency), then as a second exercise on the lightest day that does. Days stay under about
 * 22 sets. Added exercises start at 2 sets. Days are not marked edited (this is Ember's work, not the lifter's).
 */
export function topUpToFloor(
  draft: MesocycleDraft,
  landmarks: Partial<Record<MuscleGroup, VolumeLandmarks>>,
  newId: (prefix: string) => string = defaultId,
): MesocycleDraft {
  const priorities = effectivePriorities(draft);
  let days = draft.days;
  const daySets = (d: DayDraft) => d.exercises.reduce((sum, e) => sum + e.sets, 0);
  // Round-robin: at most one exercise per muscle per pass, so no muscle is starved by the ones before it.
  for (let pass = 0; pass < 6; pass++) {
    let added = false;
    for (const muscle of ALL_MUSCLE_GROUPS) {
      const lm = landmarks[muscle];
      if (!lm || priorities[muscle] === "none") continue;
      const { planned, capacity } = plannedFor({ ...draft, days }, muscle);
      if (planned === 0 || capacity >= volumeRoom(priorities[muscle], lm)) continue;
      const sessionUsed = (d: DayDraft) => d.exercises.filter((e) => e.muscle === muscle).reduce((sum, e) => sum + e.sets, 0);
      const open = days.filter((d) => daySets(d) + 2 <= TOP_UP_DAY_LIMIT && sessionUsed(d) + 2 <= MAX_SETS_PER_SESSION);
      const byLight = (a: DayDraft, b: DayDraft) => daySets(a) - daySets(b);
      const fresh = open.filter((d) => !d.exercises.some((e) => e.muscle === muscle)).sort(byLight);
      const again = open.filter((d) => d.exercises.some((e) => e.muscle === muscle)).sort(byLight);
      const day = fresh[0] ?? again[0];
      if (!day) continue;
      const used = new Set(day.exercises.map((e) => e.exerciseId));
      const pick = getTopExercisesForMuscle(muscle, 10).find((e) => !used.has(e.id));
      if (!pick) continue;
      days = days.map((d) => d.id !== day.id ? d : {
        ...d,
        muscles: d.muscles.includes(muscle) ? d.muscles : [...d.muscles, muscle],
        exercises: [...d.exercises, { key: newId("ex"), exerciseId: pick.id, muscle, sets: newSets(d, muscle, 2), order: d.exercises.length }],
      });
      added = true;
    }
    if (!added) break;
  }
  return days === draft.days ? draft : { ...draft, days };
}

/** A day grows to at most this many sets in Ember's ramp (about 90 minutes); week 1 is never cut. */
export const DAY_PEAK_SETS = 30;

/**
 * One week's sets per day: every muscle's weekly sets split over its exercises from their planned sets, within the
 * per-exercise and per-session caps (the engine's split, engine/session.ts). Also each day's sets per muscle.
 */
function weekDaySplit(draft: MesocycleDraft, weeklyOf: (muscle: MuscleGroup) => number | undefined) {
  const totals = draft.days.map(() => 0);
  const byMuscle = new Map<MuscleGroup, number[]>();
  for (const muscle of ALL_MUSCLE_GROUPS) {
    const slots = draft.days.flatMap((d, k) => d.exercises.filter((e) => e.muscle === muscle).map((e) => ({ k, planned: e.sets })));
    if (slots.length === 0) continue;
    const weekly = weeklyOf(muscle) ?? slots.reduce((sum, x) => sum + x.planned, 0);
    const dayIdx = [...new Set(slots.map((x) => x.k))];
    const shares = splitFrom(weekly, slots.map((x) => x.planned), slots.map(() => maxSetsPerExercise(muscle)),
      { of: slots.map((x) => dayIdx.indexOf(x.k)), caps: dayIdx.map((k) => sessionCapacity(muscle, slots.filter((x) => x.k === k).length)) });
    const perDay = draft.days.map(() => 0);
    shares.forEach((n, j) => { perDay[slots[j].k] += Math.max(1, n); });
    perDay.forEach((n, k) => { totals[k] += n; });
    byMuscle.set(muscle, perDay);
  }
  return { totals, byMuscle };
}

/** Each day's sets in its hardest training week. */
function dayPeakSets(draft: MesocycleDraft, progression: Record<MuscleGroup, number[]>): number[] {
  const best = draft.days.map(() => 0);
  for (let w = 0; w < Math.max(0, draft.durationWeeks - 1); w++) {
    weekDaySplit(draft, (m) => progression[m]?.[w]).totals.forEach((t, k) => { best[k] = Math.max(best[k], t); });
  }
  return best;
}

/**
 * Holds every training week's days to `DAY_PEAK_SETS`: while a day is over, a muscle on that day (still above its
 * week-1 sets) gives up one weekly set: the one furthest above its floor, then the one taking most of the day. Then each week is held at or below the next, so the
 * ramp never dips. Week 1 is what the lifter built and is never cut.
 */
function holdDayLength(
  draft: MesocycleDraft,
  out: Record<MuscleGroup, number[]>,
  landmarks: Record<MuscleGroup, VolumeLandmarks>,
  priorities: Record<MuscleGroup, MusclePriority>,
): void {
  // Trim muscles still above their floor first, so every muscle keeps its minimum if it can. Among those, trim the one
  // that has kept the most of its planned ramp (weighted by priority), so the cut is shared instead of falling on one.
  const above = (m: MuscleGroup, w: number) => (out[m]?.[w] ?? 0) - (landmarks[m] ? volumeFloor(priorities[m], landmarks[m]) : 0);
  const planned = Object.fromEntries((Object.keys(out) as MuscleGroup[]).map((m) => [m, [...out[m]]])) as Record<MuscleGroup, number[]>;
  const weight: Record<MusclePriority, number> = { top: 2, high: 1.5, normal: 1, maintenance: 0.75, none: 0.75 };
  const kept = (m: MuscleGroup, w: number) => {
    const start = out[m]?.[0] ?? 0;
    return ((out[m][w] - start) / Math.max(1, planned[m][w] - start)) / (weight[priorities[m]] ?? 1);
  };
  const rank = (m: MuscleGroup, w: number): [number, number, number] => [above(m, w) > 0 ? 1 : 0, kept(m, w), above(m, w)];
  const beats = (a: [number, number, number], b: [number, number, number]) =>
    a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] > b[2];
  const weeks = Math.max(0, draft.durationWeeks - 1);
  // A day already past the limit in week 1 (the lifter built it so) may stay at its week-1 length.
  const limit = weekDaySplit(draft, (m) => out[m]?.[0]).totals.map((t) => Math.max(DAY_PEAK_SETS, t));
  let share: number | null = null;
  for (let w = 1; w < weeks; w++) {
    const trimmed = new Set<MuscleGroup>();
    for (let guard = 0; guard < 200; guard++) {
      const { totals, byMuscle } = weekDaySplit(draft, (m) => out[m]?.[w]);
      const over = totals.findIndex((t, k) => t > limit[k]);
      if (over < 0) break;
      let pick: MuscleGroup | null = null;
      for (const [m, perDay] of byMuscle) {
        if ((out[m]?.[w] ?? 0) <= (out[m]?.[0] ?? 0)) continue;
        if (perDay[over] === 0) continue;
        if (!pick || beats(rank(m, w), rank(pick, w))) pick = m;
      }
      if (!pick || (byMuscle.get(pick)![over] ?? 0) === 0) break;
      out[pick][w]--;
      trimmed.add(pick);
    }
    // A cut on a long day would otherwise fall only on that day's muscles while the rest keep their full ramp.
    // Hold every muscle to the share of its ramp the cut muscles kept (weighted by priority), never below its floor.
    const cut = [...trimmed].filter((m) => planned[m][w] > (out[m]?.[0] ?? 0));
    // A later week with no cut keeps the earlier share, so nothing jumps back up once the long day has room.
    if (cut.length > 0) share = cut.reduce((sum, m) => sum + kept(m, w), 0) / cut.length;
    if (share === null) continue;
    for (const m of Object.keys(out) as MuscleGroup[]) {
      if (!landmarks[m]) continue;
      const start = out[m][0];
      if (planned[m][w] <= start) continue;
      const hold = start + Math.round(share! * (weight[priorities[m]] ?? 1) * (planned[m][w] - start));
      const floor = Math.min(planned[m][w], volumeFloor(priorities[m], landmarks[m]));
      out[m][w] = Math.min(out[m][w], Math.max(hold, floor));
    }
  }
  for (const m of Object.keys(out) as MuscleGroup[]) {
    for (let w = weeks - 2; w >= 1; w--) out[m][w] = Math.min(out[m][w], out[m][w + 1]);
  }
}

/** Planned week-1 sets for a muscle (its exercises' sets across every day) and the most a week of these days can hold. */
function plannedFor(draft: MesocycleDraft, muscle: MuscleGroup): { planned: number; capacity: number } {
  let planned = 0;
  let capacity = 0;
  for (const d of draft.days) {
    const own = d.exercises.filter((e) => e.muscle === muscle);
    if (own.length === 0) continue;
    capacity += sessionCapacity(muscle, own.length);
    planned += Math.min(sessionCapacity(muscle, own.length), own.reduce((sum, e) => sum + Math.min(e.sets, maxSetsPerExercise(muscle)), 0));
  }
  return { planned, capacity };
}

/**
 * The weekly sets the plan will program per muscle, anchored on what the lifter built: week 1 is the planned sets,
 * then it ramps by the landmark progression's steps toward its peak (never below week 1), never past what the
 * muscle's exercises can hold. The deload keeps the progression's ratio. A trained muscle with no exercises keeps
 * the landmark progression (it has nowhere to go until one is added). This is the plan's `volumeProgression`.
 */
export function plannedProgression(
  draft: MesocycleDraft,
  landmarks: Record<MuscleGroup, VolumeLandmarks>,
  priorities: Record<MuscleGroup, MusclePriority> = effectivePriorities(draft),
): Record<MuscleGroup, number[]> {
  const base = calculateAllVolumeProgressions(landmarks, draft.durationWeeks, priorities);
  const out = {} as Record<MuscleGroup, number[]>;
  for (const muscle of Object.keys(base) as MuscleGroup[]) {
    const prog = base[muscle];
    const { planned, capacity } = plannedFor(draft, muscle);
    if (planned === 0 || prog.length < 2) { out[muscle] = prog; continue; }
    const training = prog.slice(0, -1);
    const peak = Math.max(...training, planned);
    const offset = planned - training[0];
    const weeks = training.map((v) => Math.min(capacity, Math.max(planned, Math.min(peak, v + offset))));
    const ratio = training[0] > 0 ? prog[prog.length - 1] / training[0] : 0.5;
    out[muscle] = [...weeks, Math.max(1, Math.round(weeks[0] * ratio))];
  }
  holdDayLength(draft, out, landmarks, priorities);
  return out;
}

function volumeLine(priority: MusclePriority, weeklySets: number[]): string {
  if (priority === "none") return "Not trained";
  const deload = weeklySets[weeklySets.length - 1] ?? 0;
  const training = weeklySets.slice(0, -1);
  const peak = Math.max(...training, 0);
  const start = training[0] ?? 0;
  const setsWord = (n: number) => `${n} ${n === 1 ? "set" : "sets"}`;
  return training.every((v) => v === start) || peak === start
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
    ? plannedProgression(draft, landmarks as Record<MuscleGroup, VolumeLandmarks>, priorities)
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
      capped: !!lm && priorities[muscle] !== "none" && (() => {
        const { planned, capacity } = plannedFor(draft, muscle);
        return planned > 0 && capacity < volumeFloor(priorities[muscle], lm);
      })(),
    });
  }

  const peaks = progression ? dayPeakSets(draft, progression) : null;
  const days: DayPreview[] = draft.days.map((d, i) => {
    const sets = d.exercises.reduce((sum, e) => sum + e.sets, 0);
    return { id: d.id, name: d.name, exerciseCount: d.exercises.length, sets, long: sets > HEAVY_DAY_SETS, peakSets: Math.max(sets, peaks?.[i] ?? sets) };
  });

  const issues: DraftIssue[] = [];
  if (!draftName(draft).trim()) issues.push({ code: "no-name", message: "Give your plan a name." });
  if (draft.days.length === 0) issues.push({ code: "no-days", message: "Add at least one training day." });
  if (!ALL_MUSCLE_GROUPS.some((m) => priorities[m] !== "none")) {
    issues.push({ code: "no-muscle", message: "Pick at least one muscle to train." });
  }
  const labels = dayLabels(draft.days);
  draft.days.forEach((d, i) => {
    const label = labels[i];
    if (d.exercises.length === 0) issues.push({ code: "empty-day", dayId: d.id, message: `Add at least one exercise to ${label}.` });
  });

  const template = draft.templateId ? SPLIT_TEMPLATES.find((t) => t.id === draft.templateId) : undefined;
  const splitLabel = draft.source === "manual" ? "Custom"
    : draft.source === "template" && template ? template.name
      : draftSplit(draft);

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

/** Each day's display name: as typed, or its weekday ("Monday") when left blank. A blank name never blocks Create. */
export function dayLabels(days: Pick<DayDraft, "name" | "weekday">[]): string[] {
  const weekdays = dayWeekdays(days);
  return days.map((d, i) => d.name.trim() || WEEKDAY_LONG[weekdays[i]]);
}

export type VolumeStatus = "missing" | "capped" | "low" | "good" | "high" | "over";

export interface MuscleVolumeRow {
  muscle: MuscleGroup;
  /** Weekly sets Ember programs in week 1, and at the hardest week. The engine splits them across the muscle's exercises. */
  startSets: number;
  peakSets: number;
  /** How many days a week it is trained. 0 means a trained muscle with no exercises yet: its sets have nowhere to go. */
  days: number;
  status?: VolumeStatus;
}

const rank = (r: MuscleVolumeRow) => (r.status === "missing" ? 2 : r.status === "capped" ? 1 : 0);

const ZONE_STATUS: Record<string, VolumeStatus> = {
  "Too little": "low", Maintain: "good", Growing: "good", "Pushing it": "high", "Too much": "over",
};

/**
 * What the plan will actually program per trained muscle (from `draftSummary(...).volume`), for the builder's live
 * strip and the review. Muscles with nowhere to train come first, then the rest by weekly sets.
 */
export function muscleVolumeRows(volume: MuscleVolumePreview[]): MuscleVolumeRow[] {
  return volume
    .filter((v) => v.priority !== "none")
    .map((v): MuscleVolumeRow => {
      const status = v.daysPerWeek === 0 ? "missing" : v.capped ? "capped" : v.peakZone ? ZONE_STATUS[v.peakZone] : undefined;
      return { muscle: v.muscle, startSets: v.startSets, peakSets: v.peakSets, days: v.daysPerWeek, ...(status ? { status } : {}) };
    })
    .sort((a, b) => rank(b) - rank(a) || b.startSets - a.startSets);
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
  // Named from the days Ember laid out ("Full Body A".."D" is full body, whatever the day count).
  const described = describeSplit(draft.days, draft.trainingDays);
  const byLabel: Record<string, Split> = { "Full body": "Full Body", "Upper, lower": "Upper/Lower", "Push, pull, legs": "PPL" };
  return byLabel[described] ?? splitForDays(draft.trainingDays);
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
  const weekdays = dayWeekdays(draft.days);
  const labels = dayLabels(draft.days);
  const named = draft.days.map((d, i) => (d.name.trim() ? d : { ...d, name: labels[i] }));
  const workouts = workoutsFromDays(named, ids.newWorkoutId).map((w, d) => ({
    ...w,
    dayOfWeek: weekdays[d],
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
    volumeProgression: plannedProgression(draft, landmarks, priorities),
    musclePriorities: priorities,
  });
}
