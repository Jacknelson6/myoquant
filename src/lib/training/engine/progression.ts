/**
 * Per-set progression: per session, per exercise, per set.
 * Pure functions: no store, no clock. buildSession (session.ts) wires them to a mesocycle.
 *
 * Heuristics, kept deliberately light:
 * - Reps at a new weight use the Epley relation (reps to failure = 30 * (e1rm / weight - 1), floored).
 *   One small step costs roughly 1-2 reps (60 kg x 11 -> 62.5 kg x 9), which matches SoHT p. 94.
 * - Effort: logged reps plus reps left gives reps to failure, so this week's target at the same weight is
 *   last reps + (last reps left - this week's reps left), at least +1 unless the lifter went harder than planned.
 * - Big jumps: when one step would land below the range floor, or the step is more than 10% of the weight on
 *   dumbbell or isolation work (then the jump must land 2 reps above the floor), reps keep climbing past the top
 *   until the jump lands, capped at half a range past the top (SoHT pp. 95, 273).
 */
import type { Exercise, MuscleGroup, RepBand, SetTarget, UserProfile, WeightUnit, WorkoutExercise } from "../types.ts";
import type { ExerciseHistoryEntry } from "./history.ts";

export interface RepRange { min: number; max: number }

/** RP loading bands (SoHT pp. 248-250). */
export const REP_BANDS: Record<RepBand, RepRange> = {
  heavy: { min: 5, max: 10 },
  moderate: { min: 10, max: 20 },
  light: { min: 20, max: 30 },
};

type ExerciseInfo = Partial<Pick<Exercise, "id" | "name" | "equipment" | "recommendedRepRange">>;

const HINGE = /deadlift|rdl|good[- ]morning/i;
const RAISE_OR_FLY = /lateral|fly|flye|front[- ]raise|lu[- ]raise|y[- ]raise/i;
const ISOLATION = /curl|extension|raise|fly|flye|kickback|pushdown|pullover|shrug|crunch|abduct|adduct/i;
const PLATE_LOADED = /leg[- ]press|hack|smith|t[- ]bar|landmine|plate/i;
const label = (ex?: ExerciseInfo) => `${ex?.id ?? ""} ${ex?.name ?? ""}`;

/** Single-joint work, where a fixed step is a big share of the load. */
export const isIsolation = (ex?: ExerciseInfo) => ISOLATION.test(label(ex));

/**
 * Band from the library range's top: up to 10 is heavy, up to 20 moderate, above that light (8-12 is moderate,
 * RP's default best range). Hinges never go light; lateral raises and flyes never go heavy (SoHT p. 250).
 */
export function repBandFor(exercise?: ExerciseInfo): RepBand {
  const max = exercise?.recommendedRepRange?.max;
  let band: RepBand = max === undefined ? "moderate" : max <= 10 ? "heavy" : max <= 20 ? "moderate" : "light";
  if (band === "light" && HINGE.test(label(exercise))) band = "moderate";
  if (band === "heavy" && RAISE_OR_FLY.test(label(exercise))) band = "moderate";
  return band;
}

/** The block's rep range: the per-block override, else the exercise's band. */
export function repRangeFor(workoutExercise: Pick<WorkoutExercise, "repRange"> | undefined, exercise?: ExerciseInfo): RepRange {
  const o = workoutExercise?.repRange;
  if (o && o.min >= 1 && o.max >= o.min) return { min: o.min, max: o.max };
  return { ...REP_BANDS[repBandFor(exercise)] };
}

/** Smallest real load jump in the user's unit. Already the small end (VL p. 79), so it does not change when cutting. */
export function loadStepFor(exercise: ExerciseInfo | undefined, unit: WeightUnit, _dietPhase?: UserProfile["dietPhase"], override?: number): number {
  if (override !== undefined && override > 0) return override;
  const eq = (exercise?.equipment ?? "").toLowerCase();
  if (eq === "bodyweight") return 0;
  const kg = unit === "kg";
  let step: number;
  if (eq === "dumbbell") step = kg ? 2 : 5;
  else if (eq === "machine" || eq === "cable") step = PLATE_LOADED.test(label(exercise)) ? (kg ? 2.5 : 5) : (kg ? 5 : 10);
  else step = kg ? 2.5 : 5;
  return step;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "62.5 kg", "135 lb". */
export function formatWeight(weight: number, unit: WeightUnit): string {
  return `${round2(weight)} ${unit === "kg" ? "kg" : "lb"}`;
}

/** Reps to the same effort at a different weight (Epley). Same or zero weight returns the reps unchanged. */
export function repsAtWeight(weight: number, reps: number, newWeight: number): number {
  if (weight <= 0 || newWeight <= 0 || round2(weight) === round2(newWeight)) return reps;
  return Math.max(0, Math.floor(30 * ((weight * (1 + reps / 30)) / newWeight - 1) + 1e-9));
}

export interface PastSet { weight: number; reps: number }
/** One logged session of this exercise. */
export interface PastSession {
  week: number;
  sets: PastSet[];
  /** Reps left after the last set, when the lifter answered. */
  repsInReserve?: number;
  /** The reps-left target that session was planned at. */
  targetRIR?: number;
}

/** Completed sets with reps, oldest session first. Sessions with nothing logged are dropped. */
export function toPastSessions(entries: ExerciseHistoryEntry[], rirForWeek: (week: number) => number): PastSession[] {
  return entries.map(e => ({
    week: e.week,
    targetRIR: e.exercise.targetRIR ?? rirForWeek(e.week),
    repsInReserve: e.exercise.repsInReserve,
    sets: e.exercise.sets.filter(s => s.completed && s.reps > 0).map(s => ({ weight: s.weight, reps: s.reps })),
  })).filter(s => s.sets.length > 0);
}

export interface ProgressionInput {
  /** This exercise's sessions, oldest first. */
  history: PastSession[];
  range: RepRange;
  /** This week's reps-left target. */
  weekRIR: number;
  /** Fallback reps-left target for a logged session that did not store one. */
  previousWeekRIR?: number;
  unit: WeightUnit;
  step: number;
  sets: number;
  isolation?: boolean;
  dumbbell?: boolean;
  bodyweight?: boolean;
  /** Real joint pain: repeat last time exactly. */
  freeze?: boolean;
  /** A Day off (sick or too tired) since the last Session: repeat last time exactly, no progression. */
  hold?: boolean;
  /** Mild joint discomfort, a pain note or low recovery today: reps may rise, load may not. */
  holdLoad?: "mild" | "note" | "readiness";
  /** Recovery session: last time's weights at half the reps. */
  recovery?: boolean;
  /** Reps a lift may climb past the top of its range before load goes up (cutting favours holding load; phase.ts). */
  loadRepBuffer?: number;
  muscle?: MuscleGroup;
  suggestedWeight?: number;
}

export type ProgressionKind = "first" | "reps" | "moreInTank" | "load" | "bigJump" | "repeat" | "bodyweight" | "bodyweightTop"
  | "holdMild" | "holdNote" | "holdReadiness" | "holdDayOff" | "pain" | "recovery" | "cutReps";

export interface Progression { targets: SetTarget[]; kind: ProgressionKind; reason: string; firstExposure: boolean }

/**
 * Rep drop-off from one set to the next at the same weight. Fatigue bites hardest early: about 1-2 reps per set
 * for the first 3 sets (RP example 17, 13, 10; SoHT pp. 71-72), then it flattens to 0-1 per set (1 every other set).
 * Returns total reps lost by set index `i` (0 = first set).
 */
function dropByIndex(range: RepRange, i: number): number {
  const early = range.max - range.min >= 8 ? 2 : 1;
  const steps = Math.min(i, 2);
  const late = Math.floor(Math.max(0, i - 2) / 2);
  return early * steps + late;
}

/**
 * Same weight for every set with the expected drop-off from the first. Used for first exposures (and after set 1
 * is logged). No target falls below the range minimum: a set that would becomes a down set at the nearest lighter
 * step that puts its reps back in range (needs `step` > 0; otherwise it is held at the minimum).
 */
export function dropOffTargets(first: SetTarget, count: number, range: RepRange, step = 0): SetTarget[] {
  const out: SetTarget[] = [];
  let weight = first.weight;
  for (let i = 0; i < Math.max(1, count); i++) {
    const projected = Math.max(1, first.reps - dropByIndex(range, i));
    if (i === 0) { out.push({ weight, reps: first.reps }); continue; }
    const est = repsAtWeight(first.weight, projected, weight);
    if (est >= range.min) { out.push({ weight, reps: Math.min(est, range.max), ...(weight < first.weight ? { downSet: true } : {}) }); continue; }
    const down = step > 0 && first.weight > 0 ? lighter({ weight: first.weight, reps: projected }, projected, weight, step, range.min) : undefined;
    if (down) {
      weight = down.weight;
      out.push({ weight, reps: Math.min(down.reps, range.max), downSet: true });
    } else out.push({ weight, reps: range.min });
  }
  return out;
}

/**
 * Re-project the sets still to do from the set just logged (in-session retargeting).
 * `loggedIdx` is the set's position; `remaining` maps each later set index to its current planned weight.
 * Reps follow the same drop-off as the plan, measured from where the lifter actually is, and are converted to
 * each set's weight. A set that would fall below the range minimum goes to the nearest lighter step that puts
 * its reps back in range (`downSet`), unless `weightFixed` says the lifter chose that set's weight themselves.
 * Bodyweight or no-step work keeps its weight and is held at the minimum.
 */
export function retargetRemaining(input: {
  logged: PastSet;
  loggedIdx: number;
  remaining: { idx: number; weight: number; weightFixed: boolean }[];
  range: RepRange;
  step: number;
}): { idx: number; target: SetTarget }[] {
  const { logged, loggedIdx, remaining, range, step } = input;
  if (logged.reps <= 0) return [];
  const base = dropByIndex(range, loggedIdx);
  return remaining.map(({ idx, weight, weightFixed }) => {
    // Reps the lifter could expect at the logged weight on this set, given the usual drop-off from here.
    const projected = Math.max(1, logged.reps - (dropByIndex(range, idx) - base));
    const sameLoad = logged.weight <= 0 || weight <= 0 || weight === logged.weight;
    const est = sameLoad ? projected : repsAtWeight(logged.weight, projected, weight);
    if (est >= range.min || weightFixed || step <= 0 || logged.weight <= 0) {
      const reps = Math.max(weightFixed ? 1 : range.min, Math.min(est, range.max));
      return { idx, target: { weight, reps, ...(weight > 0 && weight < logged.weight ? { downSet: true } : {}) } };
    }
    const down = lighter({ weight: logged.weight, reps: projected }, projected, Math.min(weight, logged.weight), step, range.min);
    return down
      ? { idx, target: { weight: down.weight, reps: Math.min(down.reps, range.max), downSet: true } }
      : { idx, target: { weight, reps: range.min } };
  });
}

/** Last time's sets, one per planned set; sets beyond last time extend its drop-off. */
function anchorsFor(sets: PastSet[], count: number): PastSet[] {
  const n = sets.length;
  // Past last time's sets the drop-off has flattened: 0-1 rep per extra set.
  return Array.from({ length: Math.max(1, count) }, (_, i) => i < n ? sets[i]
    : { weight: sets[n - 1].weight, reps: Math.max(1, sets[n - 1].reps - Math.ceil((i - n + 1) / 2)) });
}

/** Lightest drop from `weight`, in whole steps, that brings a set back to at least `min` reps. */
function lighter(anchor: PastSet, reps: number, weight: number, step: number, min: number): { weight: number; reps: number } | undefined {
  for (let w = round2(weight - step); w > 0; w = round2(w - step)) {
    const est = repsAtWeight(anchor.weight, reps, w);
    if (est >= min) return { weight: w, reps: est };
  }
  return undefined;
}

/**
 * Next session's targets for one exercise, anchored set by set to last time (SoHT pp. 71-72, 90-95, 272-274).
 */
export function nextSetTargets(input: ProgressionInput): Progression {
  const { range, unit, step } = input;
  const t = input.weekRIR;
  const count = Math.max(1, input.sets);
  const usable = input.history.filter(s => s.sets.some(x => x.reps > 0));
  const last = usable.at(-1);
  const done = (kind: ProgressionKind, targets: SetTarget[], ctx: Partial<ReasonContext> = {}): Progression =>
    ({ targets, kind, firstExposure: kind === "first", reason: reasonFor(kind, { unit, range, muscle: input.muscle, targets, ...ctx }) });

  if (!last) {
    const weight = input.bodyweight ? 0 : input.suggestedWeight ?? 0;
    const first = { weight, reps: Math.floor((range.min + range.max) / 2) };
    const targets = dropOffTargets(first, count, range, input.step);
    return input.recovery ? done("first", targets.map(x => ({ ...x, reps: Math.max(1, Math.ceil(x.reps / 2)) })), { targetRIR: t }) : done("first", targets, { targetRIR: t });
  }

  const anchors = anchorsFor(last.sets.filter(s => s.reps > 0), count);
  if (input.recovery) return done("recovery", anchors.map(a => ({ weight: a.weight, reps: Math.max(1, Math.ceil(a.reps / 2)) })));
  if (input.freeze) return done("pain", anchors.map(a => ({ weight: a.weight, reps: a.reps })));
  if (input.hold) return done("holdDayOff", anchors.map(a => ({ weight: a.weight, reps: a.reps })));

  const prev = usable.at(-2);
  const sessionTarget = last.targetRIR ?? input.previousWeekRIR ?? t;
  const logged = last.repsInReserve;
  const q = logged ?? sessionTarget;
  const rose = logged !== undefined && ((prev?.repsInReserve !== undefined && logged > prev.repsInReserve) || logged > sessionTarget);
  const tooHard = logged !== undefined && logged < sessionTarget && t > 0;
  if (tooHard && !rose && (!input.holdLoad || input.holdLoad === "readiness")) return done("repeat", anchors.map(a => ({ weight: a.weight, reps: a.reps })));

  const gain = q < t ? 0 : Math.max(1, q - t);
  const projected = anchors.map(a => a.reps + gain);
  const added = gain;

  if (input.bodyweight || step <= 0 || anchors[0].weight <= 0) {
    const targets = anchors.map((a, i) => ({ weight: a.weight, reps: projected[i] }));
    return done(projected[0] > range.max ? "bodyweightTop" : input.holdLoad === "note" ? "holdNote" : "bodyweight", targets, { added });
  }

  if (input.holdLoad) {
    const targets = anchors.map((a, i) => ({ weight: a.weight, reps: Math.min(projected[i], Math.max(range.max, a.reps)) }));
    return done(input.holdLoad === "mild" ? "holdMild" : input.holdLoad === "readiness" ? "holdReadiness" : "holdNote", targets);
  }

  const a0 = anchors[0], p0 = projected[0];
  const buffer = input.loadRepBuffer ?? 0;
  if (buffer > 0 && p0 > range.max && p0 <= range.max + buffer) {
    // Cutting: recovery is tighter, so the same weight for a rep or two more before the load goes up.
    return done("cutReps", anchors.map((a, i) => ({ weight: a.weight, reps: Math.min(projected[i], range.max + buffer) })), { added });
  }
  let working = a0.weight;
  let kind: ProgressionKind = rose ? "moreInTank" : "reps";
  if (p0 > range.max) {
    const ratioBig = (!!input.isolation || !!input.dumbbell) && step > 0.1 * working;
    const floor = ratioBig ? Math.min(range.max, range.min + 2) : range.min;
    const cap = range.max + Math.ceil((range.max - range.min) / 2);
    let k = 1, est = repsAtWeight(working, p0, working + step);
    while (est > range.max && k < 5) { k++; est = repsAtWeight(working, p0, working + k * step); }
    if (est >= floor || p0 >= cap) { working = round2(working + k * step); kind = "load"; }
    else kind = "bigJump";
  } else if (p0 < range.min) {
    // The first set must land in range: come down until it does.
    const down = lighter(a0, p0, working, step, range.min);
    if (down) working = down.weight;
  }

  const targets: SetTarget[] = anchors.map((a, i) => {
    let reps = repsAtWeight(a.weight, projected[i], working);
    if (kind === "bigJump") return { weight: working, reps };
    if (i === 0) return { weight: working, reps: Math.max(1, reps) };
    reps = Math.min(reps, range.max);
    if (reps >= range.min) return { weight: working, reps };
    const down = lighter(a, projected[i], working, step, range.min);
    return down ? { weight: down.weight, reps: Math.min(down.reps, range.max), downSet: true } : { weight: working, reps: Math.max(range.min, reps) };
  });
  return done(kind, targets, { added, previousWeight: a0.weight });
}

export interface ReasonContext {
  unit: WeightUnit;
  range?: RepRange;
  targets?: SetTarget[];
  /** Reps added at the same weight. */
  added?: number;
  previousWeight?: number;
  muscle?: MuscleGroup;
  /** This week's reps-left target (first exposure prompt). */
  targetRIR?: number;
}

const moreReps = (n: number) => (n === 1 ? "one more rep" : `${n} more reps`);
const repSpan = (targets: SetTarget[]) => {
  const reps = targets.filter(x => !x.downSet).map(x => x.reps);
  const lo = Math.min(...reps), hi = Math.max(...reps);
  return lo === hi ? `${lo}` : `${lo} to ${hi}`;
};

/** Coach line for a load held by low recovery data. src/lib/wearables/privacy.ts keeps it out of AI responses. */
export const READINESS_HOLD_REASON = "Recovery is low today, so the weight stays where it was.";

/** First-exposure prompt, shared by the engine reason and the live workout note. */
export function firstExposurePrompt(range: RepRange, targetRIR: number): string {
  const mid = Math.round((range.min + range.max) / 2);
  return `New exercise. Pick a weight you could lift about ${mid} times, and stop when you could do about ${targetRIR} more.`;
}

/** One plain-English line for the lifter: no jargon, the user's unit, clean weights. */
export function reasonFor(kind: ProgressionKind, ctx: ReasonContext): string {
  const targets = ctx.targets ?? [];
  const weight = targets.find(x => !x.downSet)?.weight ?? 0;
  const w = formatWeight(weight, ctx.unit);
  const downs = targets.some(x => x.downSet) ? " The last sets go lighter to stay in range." : "";
  switch (kind) {
    case "first": {
      const r = ctx.range ?? REP_BANDS.moderate;
      return firstExposurePrompt(r, ctx.targetRIR ?? 4);
    }
    case "reps": return `Same weight, ${moreReps(ctx.added ?? 1)} than last time on each set.${downs}`;
    case "moreInTank": return `You had more left in the tank last time, so aim for ${repSpan(targets)} reps at ${w}.${downs}`;
    case "load": return `You hit the top of the range last time. Try ${w} for ${repSpan(targets)} reps.${downs}`;
    case "cutReps": return `You are cutting, so stay at ${w} and add reps before adding weight.`;
    case "bigJump": return `The next weight up is a big jump, so stay at ${w} and add reps first.`;
    case "repeat": return "You went harder than planned last time, so repeat the same weight and reps.";
    case "bodyweight": return `${ctx.added === undefined || ctx.added === 1 ? "One more rep" : `${ctx.added} more reps`} than last time on each set.`;
    case "bodyweightTop": return "Past the top of the range, so add some weight or try a harder version.";
    case "holdMild": return "Your joints felt a bit off last time, so same weight and keep every rep slow and controlled.";
    case "holdNote": return "Your last note mentioned pain here, so the weight stays the same.";
    case "holdReadiness": return READINESS_HOLD_REASON;
    case "holdDayOff": return "You took a day off to recover, so same weights and reps as last time.";
    case "pain": return "This hurt last time, so the weight stays put; try swapping to a different exercise.";
    case "recovery": return `Recovery session: half the sets and reps so your ${(ctx.muscle ?? "muscles").toLowerCase()} can bounce back.`;
  }
}

/**
 * In-session nudge (SoHT p. 94): when a logged set was 2 or more reps easier than its target, suggest a heavier
 * next set. Effort counts both reps and reps left; a different weight is converted with the Epley relation.
 * Returns undefined when no nudge is due.
 */
export function nudgeNextSet(target: SetTarget, logged: PastSet, loggedRIR: number | undefined, step: number,
  opts: { targetRIR?: number; next?: SetTarget } = {}): SetTarget | undefined {
  const targetRIR = opts.targetRIR ?? loggedRIR ?? 0;
  const capacity = repsAtWeight(logged.weight, logged.reps + (loggedRIR ?? targetRIR), target.weight);
  const surplus = capacity - (target.reps + targetRIR);
  if (surplus < 2) return undefined;
  const next = opts.next ?? target;
  if (step > 0 && next.weight > 0) return { weight: round2(next.weight + step), reps: next.reps };
  return { weight: next.weight, reps: next.reps + surplus - 1 };
}
