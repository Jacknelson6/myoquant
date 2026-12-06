// Pure rules for typing weight and reps into a set row: how a typed string
// commits, where a weight carries, and how a log is undone. No React, no store.
import type { WorkoutSet } from "../../lib/training/types.ts";
import { isSkippedSet, type SetPatch } from "./flow.ts";

/** A committed weight: 0 with bodyweight means "no added weight", 0 without it is a blank field. */
export interface WeightValue {
  weight: number;
  bodyweight: boolean;
}

const DECIMAL = /^\d*(\.\d*)?$/;

/** Reads a typed weight. A comma is a decimal mark. Blank is no weight; anything unreadable commits nothing (null). */
export function parseWeightInput(raw: string): WeightValue | null {
  const text = raw.trim().replace(",", ".");
  if (text === "") return { weight: 0, bodyweight: false };
  if (!DECIMAL.test(text) || text === ".") return null;
  const weight = parseFloat(text);
  if (!Number.isFinite(weight)) return null;
  return { weight, bodyweight: weight === 0 };
}

/** Reads typed reps. Blank is 0; only whole numbers commit. */
export function parseRepsInput(raw: string): number | null {
  const text = raw.trim();
  if (text === "") return 0;
  if (!/^\d+$/.test(text)) return null;
  return parseInt(text, 10);
}

/**
 * The store patches for committing a weight on one set. The weight carries to
 * later sets still to do, unless the lifter typed that set's weight or it is a
 * lighter down set (a down set's own weight carries on to later sets). An
 * emptied weight carries too. Correcting a logged set changes only that set.
 */
export function weightCommitPatches(opts: {
  sets: WorkoutSet[];
  setIdx: number;
  value: WeightValue;
  /** Whether the lifter typed this set's weight. */
  isTyped: (setIdx: number) => boolean;
}): SetPatch[] {
  const { sets, setIdx, value, isTyped } = opts;
  const edited = sets[setIdx];
  if (!edited) return [];
  const patch = { weight: value.weight, bodyweight: value.bodyweight };
  const patches: SetPatch[] = [{ setIdx, patch }];
  if (edited.completed) return patches;
  for (let i = setIdx + 1; i < sets.length; i++) {
    const s = sets[i];
    if (s.completed || isTyped(i)) continue;
    if (s.target?.downSet && !edited.target?.downSet) continue;
    patches.push({ setIdx: i, patch: { ...patch } });
  }
  return patches;
}

/** A second tap on the log button inside this window is the same tap. */
export const DOUBLE_TAP_MS = 400;

/** Whether a log-button tap counts, given when the last counted tap was. */
export function acceptsTap(lastTapAt: number | undefined, now: number, windowMs = DOUBLE_TAP_MS): boolean {
  return lastTapAt === undefined || now - lastTapAt >= windowMs;
}

/**
 * The patches that undo a log: every field the log changed goes back to its
 * value before the log, unless the lifter has changed it since.
 */
export function undoLogPatches(opts: { before: WorkoutSet[]; applied: SetPatch[]; now: WorkoutSet[] }): SetPatch[] {
  const { before, applied, now } = opts;
  const merged = new Map<number, Partial<WorkoutSet>>();
  for (const { setIdx, patch } of applied) merged.set(setIdx, { ...merged.get(setIdx), ...patch });
  const out: SetPatch[] = [];
  for (const [setIdx, patch] of merged) {
    const prev = before[setIdx];
    const cur = now[setIdx];
    if (!prev || !cur) continue;
    const revert: Record<string, unknown> = {};
    for (const field of Object.keys(patch) as (keyof WorkoutSet)[]) {
      if (cur[field] === patch[field]) revert[field] = prev[field];
    }
    if (Object.keys(revert).length > 0) out.push({ setIdx, patch: revert as Partial<WorkoutSet> });
  }
  return out;
}

/**
 * The patches that un-log a set (a tap on its tick): the set goes back to
 * editable and keeps its numbers. A skipped set or a set still to do has
 * nothing to un-log. Undo is `undoLogPatches` with these as the applied patches.
 */
export function unlogPatches(sets: WorkoutSet[], setIdx: number): SetPatch[] {
  const set = sets[setIdx];
  if (!set || !set.completed || isSkippedSet(set)) return [];
  return [{ setIdx, patch: { completed: false, timestamp: undefined } }];
}
