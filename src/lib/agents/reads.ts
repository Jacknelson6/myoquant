// Scoped connector reads (#69). Each tool asks for only the parts of the lifter's data it needs instead of the full
// snapshot. readFromSnapshot is the reference meaning of a ReadRequest: the database's agent_read must return exactly
// what readFromSnapshot returns for agent_read_state's snapshot (tests/agent-reads.test.ts holds them together).
import type { HistoryWorkout, Snapshot } from "./types.ts";

export interface HistoryRead {
  /** Only rows of this plan. */
  mesocycleId?: string;
  /** Epoch milliseconds, inclusive, on completedAt. */
  from?: number;
  to?: number;
  /** Only rows with a non-blank workout note. */
  withNotes?: boolean;
  /**
   * raw: the workout_history rows as stored (export). Otherwise rows already present as a plan's completed slot
   * (same plan and completedAt) are left out, so a page counts each session once (analytics.trainingHistory).
   */
  raw?: boolean;
  offset?: number;
  limit?: number;
}
export interface ReadRequest {
  profile?: boolean;
  preferences?: boolean;
  /** true: every plan; ids: only those plans. Newest first either way. */
  plans?: true | { ids: string[] };
  history?: HistoryRead;
  shares?: boolean;
  /** user_preferences.progress_seen as stored ({} when there is no row). */
  progressSeen?: boolean;
  /** Weekly reviews, newest first, optionally of one plan or only the review with this id. */
  reviews?: { mesocycleId?: string; id?: string; offset?: number; limit?: number };
  /** The wearable link (provider and status, never readings), or null when none is connected. */
  wearable?: boolean;
  /** The lifter's Rest day check-ins, newest day first. */
  restCheckins?: boolean;
}
/**
 * The requested parts only. historyTotal and reviewsTotal count the matching rows before offset and limit.
 */
export interface ReadResult extends Partial<Omit<Snapshot, "revision" | "epoch">> {
  revision: number;
  epoch: number;
  historyTotal?: number;
  reviewsTotal?: number;
}

const DEFAULT_PREFERENCES: Snapshot["preferences"] = { favoriteExercises: [], customExercises: [], customSplits: [], onboardingComplete: false, activeWorkout: null };

/** History rows matching a request, newest first, before offset and limit. */
function matchingHistory(state: Snapshot, request: HistoryRead): HistoryWorkout[] {
  const slots = new Set(state.mesocycles.flatMap(m => (m.completedWorkouts ?? []).map(c => `${m.id}:${c.completedAt}`)));
  return state.history.filter(h => (request.raw || !slots.has(`${h.mesocycleId}:${h.completedAt}`))
    && (request.mesocycleId === undefined || h.mesocycleId === request.mesocycleId)
    && (request.from === undefined || (h.completedAt ?? 0) >= request.from)
    && (request.to === undefined || (h.completedAt ?? 0) <= request.to)
    && (!request.withNotes || !!h.feedback?.notes?.trim()));
}

/** offset (default 0) and an optional limit, as agent_read pages history and reviews. */
const pageOf = <T>(rows: T[], offset = 0, limit?: number) => rows.slice(offset, limit === undefined ? undefined : offset + limit);

export function readFromSnapshot(state: Snapshot, request: ReadRequest): ReadResult {
  const result: ReadResult = { revision: state.revision, epoch: state.epoch };
  if (request.profile) result.profile = state.profile;
  if (request.preferences) result.preferences = state.preferences;
  if (request.plans) {
    const ids = request.plans === true ? null : new Set(request.plans.ids);
    result.mesocycles = state.mesocycles.filter(m => !ids || ids.has(m.id));
  }
  if (request.history) {
    const rows = matchingHistory(state, request.history);
    result.history = pageOf(rows, request.history.offset, request.history.limit);
    result.historyTotal = rows.length;
  }
  if (request.shares) result.shares = state.shares ?? [];
  if (request.progressSeen) result.progressSeen = state.progressSeen ?? {};
  if (request.reviews) {
    const { mesocycleId, id, offset, limit } = request.reviews;
    const rows = (state.weeklyReviews ?? []).filter(r => (mesocycleId === undefined || r.mesocycleId === mesocycleId) && (id === undefined || r.id === id));
    result.weeklyReviews = pageOf(rows, offset, limit);
    result.reviewsTotal = rows.length;
  }
  if (request.wearable) result.wearable = state.wearable ?? null;
  if (request.restCheckins) result.restCheckins = state.restCheckins ?? [];
  return result;
}

/** A read as a Snapshot for the shared engines; parts that were not read are empty. */
export function asSnapshot(read: ReadResult): Snapshot {
  return { revision: read.revision, epoch: read.epoch, profile: read.profile ?? null, preferences: read.preferences ?? DEFAULT_PREFERENCES,
    mesocycles: read.mesocycles ?? [], history: read.history ?? [], shares: read.shares ?? [],
    ...(read.progressSeen !== undefined ? { progressSeen: read.progressSeen } : {}),
    ...(read.weeklyReviews !== undefined ? { weeklyReviews: read.weeklyReviews } : {}),
    ...(read.wearable !== undefined ? { wearable: read.wearable } : {}),
    ...(read.restCheckins !== undefined ? { restCheckins: read.restCheckins } : {}) };
}
