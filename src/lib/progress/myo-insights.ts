// Myo's insights: the one thing worth saying on Home or Progress, from data the app already has. Pure: no store,
// no clock, no network. Every trigger that fires becomes a candidate; a surface shows at most one, the highest
// priority not seen before (ties go to the most recent trigger), and nothing at all when no trigger fired.
// What has been shown is stored by key in progressSeen.insights, so an insight never returns.
import type { Snapshot } from "../agents/types.ts";
import type { CompletedWorkoutRecord, Exercise, Mesocycle, MuscleGroup, WorkoutExercise } from "../training/types.ts";
import { ALL_MUSCLE_GROUPS, autoProgressionOn } from "../training/types.ts";
import { getExerciseById } from "../exercises.ts";
import { estimate1RM, isLoggedSet } from "../training/metrics.ts";
import { landmarksFor, plannedSetsFor } from "../training/engine/volume.ts";
import { currentTrainingWeek, isBlockComplete, workoutsForWeek } from "../training/weeks.ts";
import { isDeloadWeek } from "../rir.ts";
import { calendarWeek } from "../home-summary.ts";
import { liftTrend } from "../progress-summary.ts";
import { COMEBACK_DAYS } from "./badges.ts";
import { insightLines, setText, weightText, type MyoPose } from "./myo-voice.ts";

export type MyoSurface = "home" | "progress";

export type MyoInsightKind =
  | "jointPain" | "atLimit" | "deload" | "personalBest" | "stalled" | "runningLight" | "sweetSpot" | "stepUp"
  | "repsLeftDrift" | "liftsUp" | "streak" | "comeback" | "blockWrap";

export interface MyoInsight {
  kind: MyoInsightKind;
  /** Seen key: kind plus subject plus scope, e.g. "pb:bb-flat-bench:<completedAt>". Stored once shown. */
  key: string;
  /** 1 wins. */
  priority: 1 | 2 | 3 | 4;
  line: string;
  pose: MyoPose;
  surfaces: MyoSurface[];
  /** When the trigger happened, for tie breaks. */
  at: number;
}

/**
 * Home carries the plan, the body and the habit; Progress carries the lifts. Disjoint, so the two cards never say
 * the same thing.
 */
const SURFACE: Record<MyoInsightKind, MyoSurface> = {
  jointPain: "home", atLimit: "home", deload: "home", runningLight: "home", stepUp: "home", streak: "home",
  comeback: "home", blockWrap: "home",
  personalBest: "progress", stalled: "progress", sweetSpot: "progress", repsLeftDrift: "progress", liftsUp: "progress",
};

const DAY = 864e5;
/** A session older than this is old news for "last session" insights. */
const FRESH_MS = 7 * DAY;
const STALL_SESSIONS = 3;
const DRIFT_OVER_TARGET = 3;
const DRIFT_LIFTS = 3;
const STREAK_EVERY = 7;

export interface MyoOptions {
  /** Current streak in days (from progressFor). Streak milestones need it. */
  streak?: number;
  lookup?: (id: string) => Exercise | undefined;
}

interface Ctx {
  meso: Mesocycle;
  /** The active block's sessions, oldest first. */
  records: CompletedWorkoutRecord[];
  /** Every session in every block, oldest first. */
  all: CompletedWorkoutRecord[];
  now: number;
  unit: string;
  lookup: (id: string) => Exercise | undefined;
  snapshot: Snapshot;
}

/** Every insight that fires right now, best first. */
export function myoInsights(snapshot: Snapshot, now: number, options: MyoOptions = {}): MyoInsight[] {
  const meso = snapshot.mesocycles.find(m => m.active) ?? null;
  if (!meso) return [];
  const byTime = (a: CompletedWorkoutRecord, b: CompletedWorkoutRecord) => a.completedAt - b.completedAt;
  const records = (meso.completedWorkouts ?? []).filter(r => r.completedAt <= now).sort(byTime);
  if (records.length === 0) return [];
  const ctx: Ctx = {
    meso, records, now, snapshot,
    all: snapshot.mesocycles.flatMap(m => m.completedWorkouts ?? []).filter(r => r.completedAt <= now).sort(byTime),
    unit: snapshot.profile?.weightUnit ?? "kg",
    lookup: options.lookup ?? getExerciseById,
  };
  const out: (MyoInsight | null)[] = [
    jointPain(ctx), ...atLimit(ctx), deload(ctx), personalBest(ctx), stalled(ctx), runningLight(ctx), sweetSpot(ctx),
    stepUp(ctx), repsLeftDrift(ctx), liftsUp(ctx), streak(ctx, options.streak), comeback(ctx), blockWrap(ctx),
  ];
  return out.filter((i): i is MyoInsight => i !== null).sort((a, b) => a.priority - b.priority || b.at - a.at);
}

/** The one insight a surface shows: the best one not seen yet, or null (and the card hides). */
export function myoInsight(snapshot: Snapshot, now: number, surface: MyoSurface, seen: readonly string[], options?: MyoOptions): MyoInsight | null {
  return myoInsights(snapshot, now, options).find(i => i.surfaces.includes(surface) && !seen.includes(i.key)) ?? null;
}

function make(kind: MyoInsightKind, key: string, priority: MyoInsight["priority"], pose: MyoPose, at: number, line: string): MyoInsight {
  return { kind, key, priority, pose, at, line, surfaces: [SURFACE[kind]] };
}

// ---- Helpers --------------------------------------------------------------------------------------------------------

const nameOf = (ctx: Ctx, id: string) => ctx.lookup(id)?.name ?? "That lift";
const muscleOf = (ctx: Ctx, id: string) => ctx.lookup(id)?.primaryMuscle;

/** The heaviest set by estimated max (reps when no load), or null with nothing logged. */
function topSet(ex: WorkoutExercise): { weight: number; reps: number; score: number } | null {
  let best: { weight: number; reps: number; score: number } | null = null;
  for (const s of ex.sets) {
    if (!isLoggedSet(s)) continue;
    const e = estimate1RM(s.weight, s.reps);
    const score = e > 0 ? e : s.reps / 1000; // any load beats bodyweight reps
    if (!best || score > best.score) best = { weight: s.weight, reps: s.reps, score };
  }
  return best;
}

function landmarks(ctx: Ctx, muscle: MuscleGroup) {
  const base = ctx.snapshot.profile?.volumeLandmarks?.[muscle];
  return base ? landmarksFor(base, ctx.snapshot.profile?.dietPhase ?? "maintenance") : null;
}

const loggedSets = (records: CompletedWorkoutRecord[], muscle: MuscleGroup, ctx: Ctx) => records
  .flatMap(r => r.exercises).filter(e => muscleOf(ctx, e.exerciseId) === muscle)
  .reduce((n, e) => n + e.sets.filter(isLoggedSet).length, 0);

const last = (ctx: Ctx) => ctx.records[ctx.records.length - 1];
const fresh = (ctx: Ctx, at: number) => ctx.now - at <= FRESH_MS;

// ---- Triggers -------------------------------------------------------------------------------------------------------

/** 1. The last session flagged joint pain on a lift. */
function jointPain(ctx: Ctx): MyoInsight | null {
  const r = last(ctx);
  if (!fresh(ctx, r.completedAt)) return null;
  const ex = r.exercises.find(e => e.feedback?.jointFeel === "pain");
  if (!ex) return null;
  return make("jointPain", `joint:${ex.exerciseId}:${r.completedAt}`, 1, "concerned", r.completedAt, insightLines.jointPain(nameOf(ctx, ex.exerciseId)));
}

/** 2. A muscle planned at its Limit this week, or still sore at its last two check-ins. */
function atLimit(ctx: Ctx): MyoInsight[] {
  const week = currentTrainingWeek(ctx.meso);
  const out: MyoInsight[] = [];
  for (const muscle of ALL_MUSCLE_GROUPS) {
    const lm = landmarks(ctx, muscle);
    const planned = plannedSetsFor(ctx.meso, muscle, week);
    if (lm && planned > 0 && planned >= lm.mrv && !isDeloadWeek(week, ctx.meso.durationWeeks)) {
      out.push(make("atLimit", `limit:${muscle}:${ctx.meso.id}:w${week}`, 1, "concerned", last(ctx).completedAt, insightLines.atLimit(muscle)));
      continue;
    }
    const checks = ctx.records.filter(r => r.checkIn?.[muscle] !== undefined).slice(-2);
    if (checks.length === 2 && checks.every(r => r.checkIn![muscle] === 2) && fresh(ctx, checks[1].completedAt)) {
      out.push(make("atLimit", `sore:${muscle}:${checks[1].completedAt}`, 1, "concerned", checks[1].completedAt, insightLines.stillSore(muscle)));
    }
  }
  return out;
}

/** 3. The Deload is next week, or it is this week and nothing is logged yet. */
function deload(ctx: Ctx): MyoInsight | null {
  if (isBlockComplete(ctx.meso)) return null;
  const week = currentTrainingWeek(ctx.meso), total = ctx.meso.durationWeeks;
  if (isDeloadWeek(week + 1, total) && !isDeloadWeek(week, total)) {
    return make("deload", `deload:${ctx.meso.id}:w${week + 1}`, 2, "sleepy", last(ctx).completedAt, insightLines.deloadNext());
  }
  if (isDeloadWeek(week, total) && !ctx.records.some(r => r.week === week)) {
    return make("deload", `deload:${ctx.meso.id}:w${week}`, 2, "sleepy", last(ctx).completedAt, insightLines.deloadNow());
  }
  return null;
}

/** 4. The last session beat every earlier session of a lift (any block). */
function personalBest(ctx: Ctx): MyoInsight | null {
  const r = last(ctx);
  if (!fresh(ctx, r.completedAt)) return null;
  const earlier = ctx.all.filter(x => x.completedAt < r.completedAt);
  let best: { ex: WorkoutExercise; top: NonNullable<ReturnType<typeof topSet>>; gain: number } | null = null;
  for (const ex of r.exercises) {
    const top = topSet(ex);
    if (!top) continue;
    const before = earlier.flatMap(x => x.exercises).filter(e => e.exerciseId === ex.exerciseId).map(topSet)
      .reduce((m, t) => Math.max(m, t?.score ?? 0), 0);
    if (before <= 0 || top.score <= before) continue;
    const gain = top.score / before;
    if (!best || gain > best.gain) best = { ex, top, gain };
  }
  if (!best) return null;
  return make("personalBest", `pb:${best.ex.exerciseId}:${r.completedAt}`, 2, "proud", r.completedAt,
    insightLines.personalBest(nameOf(ctx, best.ex.exerciseId), setText(best.top.weight, best.top.reps, ctx.unit)));
}

/** 5. A lift's last three sessions in this block: neither later one beat the first. Deload sessions do not count. */
function stalled(ctx: Ctx): MyoInsight | null {
  const r = last(ctx);
  if (!fresh(ctx, r.completedAt)) return null;
  let found: MyoInsight | null = null;
  const work = ctx.records.filter(x => !isDeloadWeek(x.week, ctx.meso.durationWeeks));
  for (const id of new Set(work.flatMap(x => x.exercises.map(e => e.exerciseId)))) {
    const tops = work.flatMap(x => x.exercises.filter(e => e.exerciseId === id).map(e => ({ at: x.completedAt, week: x.week, top: topSet(e) })))
      .filter((t): t is { at: number; week: number; top: NonNullable<ReturnType<typeof topSet>> } => t.top !== null).slice(-STALL_SESSIONS);
    if (tops.length < STALL_SESSIONS || !fresh(ctx, tops[2].at)) continue;
    if (tops[1].top.score > tops[0].top.score || tops[2].top.score > tops[0].top.score) continue;
    const latest = tops[2];
    if (!found || latest.at > found.at) {
      found = make("stalled", `stall:${id}:${ctx.meso.id}:w${latest.week}`, 2, "thinking", latest.at,
        insightLines.stalled(nameOf(ctx, id), setText(latest.top.weight, latest.top.reps, ctx.unit)));
    }
  }
  return found;
}

/**
 * 6. Skipped sets this week leave a muscle under Keep even if the rest of the week goes to plan. Only after a
 * session this week, and only for muscles the week's Workouts train to at least Keep.
 */
function runningLight(ctx: Ctx): MyoInsight | null {
  if (isBlockComplete(ctx.meso)) return null;
  const week = currentTrainingWeek(ctx.meso);
  if (isDeloadWeek(week, ctx.meso.durationWeeks)) return null;
  const done = ctx.records.filter(r => r.week === week);
  if (done.length === 0) return null;
  const slots = workoutsForWeek(ctx.meso, week);
  const remaining = slots.filter(w => !done.some(r => r.workoutId === w.id));
  const setsIn = (exercises: WorkoutExercise[], muscle: MuscleGroup) =>
    exercises.filter(e => muscleOf(ctx, e.exerciseId) === muscle).reduce((n, e) => n + e.targetSets, 0);
  for (const muscle of ALL_MUSCLE_GROUPS) {
    const keep = landmarks(ctx, muscle)?.mv ?? 0;
    const planned = setsIn(slots.flatMap(w => w.exercises), muscle);
    if (keep <= 0 || planned < keep) continue;
    const toCome = setsIn(remaining.flatMap(w => w.exercises), muscle);
    if (loggedSets(done, muscle, ctx) + toCome >= keep) continue;
    const next = remaining.find(w => setsIn(w.exercises, muscle) > 0)?.name ?? null;
    const at = done[done.length - 1].completedAt;
    return make("runningLight", `light:${muscle}:${ctx.meso.id}:w${week}`, 2, "thinking", at, insightLines.runningLight(muscle, next));
  }
  return null;
}

/** 7. In the last finished week a muscle sat in its Sweet spot (up to its Limit) and one of its lifts got stronger. */
function sweetSpot(ctx: Ctx): MyoInsight | null {
  const week = Math.max(0, ...ctx.records.filter(r => ctx.meso.workouts.every(w => ctx.records.some(x => x.week === r.week && x.workoutId === w.id))).map(r => r.week));
  if (week < 2 || isDeloadWeek(week, ctx.meso.durationWeeks)) return null;
  const inWeek = ctx.records.filter(r => r.week === week), before = ctx.records.filter(r => r.week < week);
  const at = Math.max(...inWeek.map(r => r.completedAt));
  if (!fresh(ctx, at)) return null;
  for (const muscle of ALL_MUSCLE_GROUPS) {
    const lm = landmarks(ctx, muscle);
    const sets = loggedSets(inWeek, muscle, ctx);
    if (!lm || sets < lm.mav || sets >= lm.mrv) continue;
    const stronger = inWeek.flatMap(r => r.exercises).filter(e => muscleOf(ctx, e.exerciseId) === muscle).some(e => {
      const now = topSet(e)?.score ?? 0;
      const prev = before.flatMap(r => r.exercises).filter(x => x.exerciseId === e.exerciseId).reduce((m, x) => Math.max(m, topSet(x)?.score ?? 0), 0);
      return prev > 0 && now > prev;
    });
    if (stronger) return make("sweetSpot", `sweet:${muscle}:${ctx.meso.id}:w${week}`, 3, "proud", at, insightLines.sweetSpot(muscle));
  }
  return null;
}

/** 8. The weekly set decision added sets this week for a muscle whose last check-in was Fresh. */
function stepUp(ctx: Ctx): MyoInsight | null {
  if (!autoProgressionOn(ctx.snapshot.profile)) return null;
  const week = currentTrainingWeek(ctx.meso);
  if (week < 2 || !ctx.meso.decidedWeeks?.includes(week)) return null;
  for (const muscle of ALL_MUSCLE_GROUPS) {
    const added = plannedSetsFor(ctx.meso, muscle, week) - plannedSetsFor(ctx.meso, muscle, week - 1);
    const check = [...ctx.records].reverse().find(r => r.checkIn?.[muscle] !== undefined);
    if (added > 0 && check?.checkIn?.[muscle] === 0) {
      return make("stepUp", `step:${muscle}:${ctx.meso.id}:w${week}`, 3, "cheering", check.completedAt, insightLines.stepUp(muscle, added));
    }
  }
  return null;
}

/** 9. Across the last two weeks, several lifts ended well above their Reps left target. */
function repsLeftDrift(ctx: Ctx): MyoInsight | null {
  const recent = ctx.records.filter(r => ctx.now - r.completedAt <= 2 * FRESH_MS && !isDeloadWeek(r.week, ctx.meso.durationWeeks));
  const loose = recent.flatMap(r => r.exercises).filter(e => e.repsInReserve !== undefined && e.targetRIR !== undefined
    && e.repsInReserve - e.targetRIR >= DRIFT_OVER_TARGET);
  if (loose.length < DRIFT_LIFTS) return null;
  const r = recent[recent.length - 1];
  return make("repsLeftDrift", `drift:${ctx.meso.id}:w${r.week}`, 3, "thinking", r.completedAt, insightLines.repsLeftDrift());
}

/** The calendar week's lift trend, only when something went up. */
function liftsUp(ctx: Ctx): MyoInsight | null {
  const { start, end } = calendarWeek(ctx.now);
  const t = liftTrend(ctx.all, start, end);
  if (t.up === 0 || t.compared === 0) return null;
  return make("liftsUp", `lifts:${start}:${t.up}`, 3, "cheering", last(ctx).completedAt, insightLines.liftsUp(t.up, t.compared));
}

/** 10. Streak milestones: every 7 days. */
function streak(ctx: Ctx, days: number | undefined): MyoInsight | null {
  if (!days || days % STREAK_EVERY !== 0) return null;
  return make("streak", `streak:${days}`, 4, "proud", last(ctx).completedAt, insightLines.streak(days));
}

/** 11. The last session came after a long gap. */
function comeback(ctx: Ctx): MyoInsight | null {
  const all = ctx.all, r = all[all.length - 1], prev = all[all.length - 2];
  if (!prev || !fresh(ctx, r.completedAt) || r.completedAt - prev.completedAt < COMEBACK_DAYS * DAY) return null;
  return make("comeback", `comeback:${r.completedAt}`, 4, "cheering", r.completedAt, insightLines.comeback());
}

/** 12. Every session of the block is logged: name the lift whose top weight went up the most. */
function blockWrap(ctx: Ctx): MyoInsight | null {
  if (!isBlockComplete(ctx.meso)) return null;
  let best: { id: string; gain: number } | null = null;
  for (const id of new Set(ctx.records.flatMap(r => r.exercises.map(e => e.exerciseId)))) {
    const weights = ctx.records.flatMap(r => r.exercises.filter(e => e.exerciseId === id)).map(e => topSet(e)?.weight ?? 0).filter(w => w > 0);
    if (weights.length < 2) continue;
    const gain = Math.max(...weights) - weights[0];
    if (gain > 0 && (!best || gain > best.gain)) best = { id, gain };
  }
  return make("blockWrap", `wrap:${ctx.meso.id}`, 4, "proud", last(ctx).completedAt,
    insightLines.blockWrap(best ? nameOf(ctx, best.id) : null, best ? weightText(best.gain, ctx.unit) : null));
}
