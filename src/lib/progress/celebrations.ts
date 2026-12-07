// The celebration chain shown after "Save and finish": built from a progressDelta, minus anything already claimed.
import { progressDelta, progressFor, XP_TABLE } from "./engine.ts";
import type { Snapshot } from "../agents/types.ts";
import type { CompletedWorkoutRecord } from "../training/types.ts";
import { isLoggedSet } from "../training/metrics.ts";
import { storeSnapshot, type StoreState } from "../review/snapshot.ts";
import type { Progress, ProgressDelta, WeekDot } from "./engine.ts";
import type { ProgressSeen } from "./seen.ts";
import { badgeSeenId, type BadgeId } from "./badges.ts";

export type Celebration =
  | { kind: "summary"; id: string; xp: number; sets: number; personalBests: number; /** Total XP before the Session, for the level bar. */ xpBefore: number }
  | { kind: "streak"; id: string; from: number; to: number; passesEarned: number; weekDots: WeekDot[] }
  | { kind: "badge"; id: string; badge: BadgeId; tier: number; /** When the tier was earned. */ earnedAt: number | null }
  | { kind: "level"; id: string; from: number; to: number; };

export interface ChainInput {
  /** The saved Session's history id. */
  sessionId: string;
  delta: ProgressDelta;
  /** Progress right after the Session. */
  after: Progress;
  /** Sets logged in the Session. */
  sets: number;
}

/** Summary first, then the streak if it grew, then each new badge tier, then the level if one was crossed. Claimed ids are skipped. */
export function celebrationChain({ sessionId, delta, after, sets }: ChainInput, seen: ProgressSeen): Celebration[] {
  const chain: Celebration[] = [{
    kind: "summary", id: `session:${sessionId}`, xp: delta.xp.gained, sets,
    personalBests: Math.round(delta.xp.bySource.personalBest / XP_TABLE.personalBest),
    xpBefore: Math.max(0, after.xp.total - delta.xp.gained),
  }];
  if (delta.streak.extended) {
    // Keyed by the day that grew the streak, so a later rebuild of the same count still celebrates once per day.
    const day = after.streak.lastTrained;
    chain.push({ kind: "streak", id: `streak:${day === null ? delta.streak.to : dayKey(day)}`, from: delta.streak.from, to: delta.streak.to,
      passesEarned: delta.streak.passesEarned, weekDots: after.streak.weekDots });
  }
  for (const b of delta.badges) {
    chain.push({ kind: "badge", id: badgeSeenId(b.id, b.tier), badge: b.id, tier: b.tier,
      earnedAt: after.badges.find(x => x.id === b.id)?.earnedAt ?? null });
  }
  if (delta.level) chain.push({ kind: "level", id: `level:${delta.level.to}`, from: delta.level.from, to: delta.level.to });
  return chain.filter(c => !seen.claimed.includes(c.id));
}

/**
 * Progress for the app store's current data, lesson XP included when the state carries progressSeen, and the daily
 * streak's check-in days when it carries restCheckins.
 */
export function storeProgress(state: StoreState & { progressSeen?: Pick<ProgressSeen, "learned"> }, now: number): Progress {
  return progressFor(storeSnapshot(state), now, state.progressSeen?.learned);
}

/** How long after a Session its unclaimed celebrations still show when the app opens. */
export const PENDING_WINDOW_MS = 2 * 864e5;

/**
 * Celebrations earned but never claimed, rebuilt when the app opens (the queue itself is not stored). Only the
 * latest Session counts, and only inside PENDING_WINDOW_MS, so older history never floods the lifter; claimed ids
 * are skipped as usual. Nothing shows while a Workout is in progress.
 */
export function pendingCelebrations(snapshot: Snapshot, now: number, seen: ProgressSeen): Celebration[] {
  const live = snapshot.preferences.activeWorkout;
  if (live && !live.isReview) return [];
  let latest: { mesoId: string; record: CompletedWorkoutRecord } | null = null;
  for (const meso of snapshot.mesocycles) {
    for (const record of meso.completedWorkouts ?? []) {
      if (record.completedAt <= now && (!latest || record.completedAt > latest.record.completedAt)) latest = { mesoId: meso.id, record };
    }
  }
  if (!latest || now - latest.record.completedAt > PENDING_WINDOW_MS) return [];
  const { mesoId, record } = latest;
  const before = progressFor({ ...snapshot, mesocycles: snapshot.mesocycles.map(m => (m.id === mesoId
    ? { ...m, completedWorkouts: (m.completedWorkouts ?? []).filter(r => r !== record) } : m)) }, now);
  const after = progressFor(snapshot, now);
  const sets = record.exercises.reduce((n, e) => n + e.sets.filter(isLoggedSet).length, 0);
  return celebrationChain({ sessionId: `${record.workoutId}-${record.completedAt}`, delta: progressDelta(before, after), after, sets }, seen);
}

/** A local calendar date as YYYY-MM-DD, for ids that name a day. */
export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
