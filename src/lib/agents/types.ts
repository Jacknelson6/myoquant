import type { Exercise, Mesocycle, RestCheckin, UserProfile, Workout, WorkoutFeedback } from "../training/types.ts";
import type { SplitTemplate } from "../splits.ts";
import type { Scope } from "./schema.ts";
import type { PlanSnapshot } from "../plan-export.ts";
import type { ReadRequest, ReadResult } from "./reads.ts";
import type { ReviewProposal } from "../review/types.ts";
import type { MuscleOver } from "../training/over-limit.ts";
import type { DaySchedule } from "../training/day-schedule.ts";

export interface Preferences {
  favoriteExercises: string[];
  customExercises: Exercise[];
  customSplits: SplitTemplate[];
  onboardingComplete: boolean;
  activeWorkout: Workout | null;
  /** Training days set per block and Days off (src/lib/training/day-schedule.ts). Absent reads as none. */
  daySchedule?: DaySchedule;
}
export interface HistoryWorkout extends Omit<Workout, "mesocycleId"> { mesocycleId: string | null }
/** One of the lifter's plan share links (plan_shares), without its snapshot. Times are epoch milliseconds. */
export interface ShareLink { slug: string; mesocycleId: string | null; createdAt: number; revokedAt: number | null }
/** One stored weekly review (weekly_reviews). decisions are keyed by proposal index. createdAt is epoch milliseconds. */
export interface StoredWeeklyReview {
  id: string; mesocycleId: string; week: number; summary: string; proposals: ReviewProposal[];
  decisions: Record<string, "applied" | "dismissed">; createdAt: number;
}
/** The lifter's wearable link (wearable_connections), never its readings: recovery data never reaches an AI (ADR 0004). */
export interface WearableLink { provider: string; status: "connected" | "needs_reconnect" | "not_sharing" }
export interface Snapshot {
  revision: number;
  epoch: number;
  profile: UserProfile | null;
  preferences: Preferences;
  mesocycles: Mesocycle[];
  history: HistoryWorkout[];
  /** The caller's own share links, newest first (agent_read_state). */
  shares?: ShareLink[];
  /**
   * progressSeen and wearable are read-only parts only agent_read carries (#73); agent_read_state leaves them out.
   * progressSeen: user_preferences.progress_seen as stored (src/lib/progress/seen.ts reads it).
   * weeklyReviews: newest first; both reads carry them (decide_review_suggestion writes their decisions).
   * wearable: null when no wearable is connected.
   */
  progressSeen?: Record<string, unknown>;
  weeklyReviews?: StoredWeeklyReview[];
  wearable?: WearableLink | null;
  /** The lifter's own Rest day check-ins (rest_checkins), newest day first. Both reads carry them; not wearable data. */
  restCheckins?: RestCheckin[];
}
export interface Patch {
  profile?: UserProfile | null;
  preferences?: Preferences;
  mesocycles?: Mesocycle[];
  deleteMesocycleIds?: string[];
  history?: HistoryWorkout[];
  /** Feedback (notes) replaced on existing history rows; the rest of a finished workout stays immutable. */
  historyFeedback?: { id: string; feedback: WorkoutFeedback | null }[];
  /** Share links made live (plan_shares upsert by slug, like the app's planShare.upsert). */
  shares?: { slug: string; mesocycleId: string; snapshot: PlanSnapshot }[];
  /** Slugs of the caller's live share links to revoke. */
  revokeShares?: string[];
  /** Slugs of the caller's revoked share links to make live again (the undo of revoke_share_link). */
  restoreShares?: string[];
  /** Each review's whole decisions map, replaced (weekly_reviews.decisions, like the app's weeklyReview.decisions). */
  reviewDecisions?: { id: string; decisions: Record<string, "applied" | "dismissed"> }[];
  /**
   * Rest day check-ins saved whole (rest_checkins upsert by day, like the app's restCheckin.upsert). In SQL,
   * agent_apply does not call agent_apply_rest_checkins itself: agent_apply_review_decisions does, with the whole patch
   * (migration 20261218200000_agent_rest_checkins.sql), so agent_apply stays untouched. A later migration that redefines
   * agent_apply_review_decisions must keep that call.
   */
  restCheckins?: RestCheckin[];
  /** Days whose check-in is removed (the undo of a check-in the connector created). */
  deleteRestCheckinDays?: string[];
}
export interface PreparedChange {
  action: string;
  scope: Scope;
  patch: Patch;
  inverse: Patch;
  summary: string;
  warnings: string[];
  diff: { path: string; before: unknown; after: unknown }[];
  undoable: boolean;
  /**
   * Set when the change puts a muscle over its Limit and no answer was given (src/lib/training/over-limit.ts): patch
   * is the change as proposed with good-recovery marks (Yes), trimmed is the change cut back to the Limit (No).
   * agent_apply refuses such a preview without an answer (recovering_well_required).
   */
  recoveringWell?: { question: string; over: MuscleOver[]; note: string; trimmed: Pick<PreparedChange, "patch" | "inverse" | "summary" | "warnings" | "diff"> };
}
export interface Identity {
  userId: string; credentialId: string; scopes: Scope[];
  /** Changes whenever the lifter's data does (agent_authorize); keys cached analytics and progress. */
  stateKey?: string;
}
export interface Preview extends PreparedChange { id: string; revision: number; expiresAt: string }
export interface AgentRepository {
  authenticate(): Promise<Identity>;
  snapshot(): Promise<Snapshot>;
  /** Only the parts a tool needs (agent_read). Without it, reads come from the full snapshot. */
  read?(request: ReadRequest): Promise<ReadResult>;
  preview(revision: number, change: PreparedChange): Promise<Preview>;
  /** recoveringWell: the lifter's answer to an over-limit preview's "Recovering well?" (agent_apply). */
  apply(previewId: string, idempotencyKey: string, recoveringWell?: boolean): Promise<unknown>;
  audit(limit: number): Promise<unknown>;
  undoPreview(auditId: string): Promise<Preview>;
}

export class AgentError extends Error {
  /** Seconds until a refused call may be retried (rate limits). */
  retryAfter?: number;
  constructor(public code: string, message: string) { super(message); }
}
