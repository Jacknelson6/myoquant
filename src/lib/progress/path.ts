// The Mesocycle as a path of Session nodes, grouped by week. Pure: derived from the block's completed Sessions and
// the live Workout, so the path view stays a thin renderer.
import type { Mesocycle, Workout } from "../training/types.ts";
import { isDeloadWeek } from "../rir.ts";
import { isSlotClosed, isSlotSkipped, workoutsForWeek } from "../training/weeks.ts";
import { startTarget } from "../home-summary.ts";
import { weekdayOf } from "../training/day-schedule.ts";
import { XP_TABLE } from "./engine.ts";
import { STAGE_GATE, type ConceptId, type Stage } from "./curriculum.ts";

/** done: logged. skipped: closed with "Skip this week". current: the next step. open: this week, not next. locked: a week still ahead. */
export type PathNodeState = "done" | "skipped" | "current" | "open" | "locked";

export interface PathNode {
  workoutId: string; name: string; week: number; deload: boolean; state: PathNodeState;
  /** 0 = Monday to 6 = Sunday: the day it was logged when done, else its planned day. */
  day: number;
  /** When it was logged, for a done node. */
  doneAt?: number;
}

export interface PathWeek {
  week: number;
  deload: boolean;
  state: "done" | "current" | "future";
  /** How far into the block this week is, by the curriculum's stages. */
  stage: Stage;
  /** The Guidebook entry its header opens. */
  guide: ConceptId;
  nodes: PathNode[];
  /** The calendar days the week covered (done) or covers (the current week), local midnights. Null for weeks ahead. */
  dates: { from: number; to: number } | null;
}

export interface MesocyclePath {
  weeks: PathWeek[];
  /** The highlighted node; `resume` when it is the Workout already in progress. Null for a finished or inactive block. */
  current: { week: number; workoutId: string; resume: boolean } | null;
  /** XP a finished Session earns, shown on the current node. */
  xp: number;
}

/** One Guidebook entry per stage: what that part of the block is about. */
export const STAGE_GUIDE: Record<Stage, ConceptId> = { basics: "stimulus", progress: "overload", landmarks: "sweet-spot", block: "deload" };

const STAGES = (Object.keys(STAGE_GATE) as Stage[]).sort((a, b) => STAGE_GATE[a] - STAGE_GATE[b]);

/**
 * The stage a week belongs to: weeks before it stand in for finished Sessions against STAGE_GATE. The Deload week
 * is the block stage; training weeks stop at landmarks.
 */
export function stageForWeek(week: number, durationWeeks: number): Stage {
  if (isDeloadWeek(week, durationWeeks)) return "block";
  const reached = STAGES.filter(s => s !== "block" && STAGE_GATE[s] <= week - 1);
  return reached.at(-1) ?? "basics";
}

export function mesocyclePath(meso: Mesocycle, activeWorkout: Workout | null, now = Date.now()): MesocyclePath {
  const completed = meso.completedWorkouts ?? [];
  const doneRecord = (week: number, id: string) => completed.find(c => c.week === week && c.workoutId === id);
  const liveHere = activeWorkout && !activeWorkout.isReview && activeWorkout.mesocycleId === meso.id && activeWorkout.targetWeek
    ? activeWorkout : null;

  let current: MesocyclePath["current"] = null;
  if (liveHere) current = { week: liveHere.targetWeek!, workoutId: liveHere.id, resume: true };
  else if (meso.active) {
    const target = startTarget(meso);
    if (target.kind === "workout") current = { week: target.week, workoutId: target.workout.id, resume: false };
  }

  const weekCount = meso.durationWeeks;
  const firstOpen = Array.from({ length: weekCount }, (_, i) => i + 1)
    .find(week => workoutsForWeek(meso, week).some(w => !isSlotClosed(meso, week, w.id))) ?? weekCount + 1;
  const frontier = current?.week ?? firstOpen;

  const weeks: PathWeek[] = Array.from({ length: weekCount }, (_, i) => {
    const week = i + 1;
    const deload = isDeloadWeek(week, weekCount);
    const nodes: PathNode[] = workoutsForWeek(meso, week).map(w => {
      const done = doneRecord(week, w.id);
      return {
      workoutId: w.id, name: w.name, week, deload,
      day: done ? weekdayOf(done.completedAt) : w.dayOfWeek, ...(done ? { doneAt: done.completedAt } : {}),
      state: done ? "done"
        : isSlotSkipped(meso, week, w.id) ? "skipped"
        : current?.week === week && current.workoutId === w.id ? "current"
        : week > frontier ? "locked" : "open",
      } satisfies PathNode;
    });
    const stage = stageForWeek(week, weekCount);
    const state = nodes.length > 0 && nodes.every(n => n.state === "done" || n.state === "skipped") ? "done" : week > frontier ? "future" : "current";
    return { week, deload, state, stage, guide: STAGE_GUIDE[stage], nodes, dates: weekDates(state, nodes, now) };
  });

  return { weeks, current, xp: XP_TABLE.session };
}

const midnight = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

/**
 * A done week spans the days its Sessions were logged; the current week is this calendar week, Monday to Sunday, so
 * each row's day reads as a real date. Weeks ahead have no dates yet: the block moves at the lifter's pace.
 */
function weekDates(state: PathWeek["state"], nodes: PathNode[], now: number): PathWeek["dates"] {
  const logged = nodes.flatMap(n => (n.doneAt ? [n.doneAt] : []));
  if (state === "done") return logged.length ? { from: midnight(Math.min(...logged)), to: midnight(Math.max(...logged)) } : null;
  if (state !== "current") return null;
  const monday = new Date(midnight(now));
  monday.setDate(monday.getDate() - weekdayOf(now));
  const sunday = new Date(monday);
  sunday.setDate(sunday.getDate() + 6);
  return { from: monday.getTime(), to: sunday.getTime() };
}
