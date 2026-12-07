"use client";

import { DEFAULT_WEIGHT_UNIT, landmarksWithDefaults } from "./settings-logic";
import { supabase } from "./supabase";
import { cancelPendingWorkoutSync, useAppStore } from "./store";
import { getCloudOwner, notifyCloudConflict, setCloudEpoch } from "./cloud-version";
import { activeWorkoutUpsert, comparisonFromRow, mesocycleUpsert, preferencesFields, preferencesUpsert, profileFields, profileUpsert, restCheckinUpsert } from "./cloud-rows";
import { cleanRestCheckin, mergeRestCheckins } from "./training/rest-checkin";
import { hasUnsyncedHistory } from "./training/sync-history";
import { goalsOf } from "./training/goals";
import { CloudRefreshError } from "./cloud-refresh-error";
import { addsToSeen, mergeProgressSeen, progressSeenFrom } from "./progress/seen";
import { addsToSchedule, dayScheduleFrom, mergeDaySchedule } from "./training/day-schedule";
import { flushOutboxWithin, forgetAcceptedRows, queueWrites } from "./outbox";
import { reportCloudRefreshed, reportSyncError } from "./sync-status";
import type { Mesocycle, RestCheckin, Split, Workout } from "./store";

// A stalled network request must never leave the app stuck on the hydration
// spinner. Race every cloud read against a timeout so `hydrateFromCloud`'s
// `finally` (which flips `hydrated: true`) is always eventually reached.
const HYDRATE_TIMEOUT_MS = 15000;
// How long a hydrate waits for queued local writes before reading the cloud.
const OUTBOX_FLUSH_WAIT_MS = 8000;
function withTimeout<T>(query: PromiseLike<T>, ms = HYDRATE_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    Promise.resolve(query),
    new Promise<T>((_, reject) =>
      timer = setTimeout(() => reject(new CloudRefreshError("timeout")), ms)
    ),
  ]).finally(() => clearTimeout(timer));
}

// ── Merge helpers (pure, exported for tests) ────────────────────

const countCompletedSets = (w: Workout) => (w.exercises ?? []).reduce((n, e) => n + (e.sets ?? []).filter(s => s.completed).length, 0);

/**
 * True when the merged history already holds a record of this session: same
 * workoutId (and week, when the workout knows its targetWeek) that finished at
 * or after it started. Without a startedAt the match is by workoutId and week
 * only, and with neither startedAt nor targetWeek it is unknowable, so the
 * local copy is kept rather than risk dropping live work.
 */
function wasFinishedElsewhere(local: Workout, mesocycles: Mesocycle[]): boolean {
  if (local.startedAt === undefined && local.targetWeek === undefined) return false;
  return mesocycles.some(m => (Array.isArray(m.completedWorkouts) ? m.completedWorkouts : []).some(r =>
    r.workoutId === local.id
    && (local.targetWeek === undefined || r.week === local.targetWeek)
    && (local.startedAt === undefined || r.completedAt >= local.startedAt)));
}

/**
 * Pick which in-progress workout survives a hydrate. A newer local session
 * (later startedAt) or the same session with more logged sets wins; the cloud
 * copy wins ties. A local workout is kept when the cloud has none. A finished
 * workout opened for review is not in-progress work and never beats the cloud.
 */
export function chooseActiveWorkout(local: Workout | null | undefined, cloud: Workout | null | undefined, mesocycles: Mesocycle[] = []): Workout | null {
  const cloudCopy = cloud ?? null;
  if (!local || local.completed || wasFinishedElsewhere(local, mesocycles)) return cloudCopy;
  if (!cloudCopy) return local;
  const localStart = local.startedAt ?? 0, cloudStart = cloudCopy.startedAt ?? 0;
  if (localStart !== cloudStart) return localStart > cloudStart ? local : cloudCopy;
  return countCompletedSets(local) > countCompletedSets(cloudCopy) ? local : cloudCopy;
}

const recordKey = (r: { workoutId: string; week: number; completedAt: number }) => `${r.workoutId}|${r.week}|${r.completedAt}`;

type TrainingState = Pick<Mesocycle, "adaptiveSets" | "decidedWeeks" | "recoveryWeeks" | "dismissedProposals" | "skippedWorkouts" | "goodRecoveryWeeks">;

/** Map the cloud `training_state` jsonb back onto Mesocycle fields (absent or malformed gives nothing). */
export function trainingStateFromCloud(raw: unknown): TrainingState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const t = raw as Record<string, unknown>;
  const out: TrainingState = {};
  if (t.adaptiveSets && typeof t.adaptiveSets === "object" && !Array.isArray(t.adaptiveSets)) out.adaptiveSets = t.adaptiveSets as TrainingState["adaptiveSets"];
  if (Array.isArray(t.decidedWeeks)) out.decidedWeeks = t.decidedWeeks as number[];
  if (Array.isArray(t.recoveryWeeks)) out.recoveryWeeks = t.recoveryWeeks as TrainingState["recoveryWeeks"];
  if (Array.isArray(t.dismissedProposals)) out.dismissedProposals = t.dismissedProposals as string[];
  if (Array.isArray(t.skippedWorkouts)) out.skippedWorkouts = t.skippedWorkouts as TrainingState["skippedWorkouts"];
  if (Array.isArray(t.goodRecoveryWeeks)) out.goodRecoveryWeeks = t.goodRecoveryWeeks as TrainingState["goodRecoveryWeeks"];
  return out;
}

const union = <T,>(a: T[] | undefined, b: T[] | undefined, key: (v: T) => string = v => JSON.stringify(v)): T[] | undefined => {
  if (!a && !b) return undefined;
  const seen = new Set<string>(), out: T[] = [];
  for (const v of [...(a ?? []), ...(b ?? [])]) if (!seen.has(key(v))) { seen.add(key(v)); out.push(v); }
  return out;
};

/**
 * Merge RP training state: sets are unioned by week (cloud wins a week both decided;
 * a week decided only locally is kept), the other lists are unions. `added` is true
 * when local contributed anything the cloud lacked. With `durationWeeks` (the merged
 * plan's length, whose last week is the deload week) the result is clamped so weeks
 * a resize removed cannot come back from the older copy.
 */
export function mergeTrainingState(cloud: Mesocycle, local: Mesocycle, durationWeeks?: number): { state: TrainingState; added: boolean } {
  const adaptiveSets: NonNullable<Mesocycle["adaptiveSets"]> = {};
  let added = false;
  const muscles = new Set([...Object.keys(cloud.adaptiveSets ?? {}), ...Object.keys(local.adaptiveSets ?? {})]) as Set<keyof typeof adaptiveSets>;
  for (const muscle of muscles) {
    const c = cloud.adaptiveSets?.[muscle] ?? [], l = local.adaptiveSets?.[muscle] ?? [];
    const weeks: number[] = [];
    for (let i = 0; i < Math.max(c.length, l.length); i++) {
      if (typeof c[i] === "number") weeks[i] = c[i];
      else if (typeof l[i] === "number") { weeks[i] = l[i]; added = true; }
    }
    adaptiveSets[muscle] = durationWeeks === undefined ? weeks : weeks.slice(0, durationWeeks);
  }
  const inRange = (week: number) => durationWeeks === undefined || week < durationWeeks;
  const decidedWeeks = union(cloud.decidedWeeks, local.decidedWeeks, String)?.filter(inRange);
  const recoveryWeeks = union(cloud.recoveryWeeks, local.recoveryWeeks)?.filter(r => inRange(r.week));
  const dismissedProposals = union(cloud.dismissedProposals, local.dismissedProposals, String);
  const skippedWorkouts = union(cloud.skippedWorkouts, local.skippedWorkouts, s => `${s.week}:${s.workoutId}`)?.filter(s => s.week <= (durationWeeks ?? Infinity));
  if ((skippedWorkouts?.length ?? 0) > (cloud.skippedWorkouts?.length ?? 0)) added = true;
  // Good-recovery marks are history (the lifter's Yes), so a resize keeps them.
  const goodRecoveryWeeks = union(cloud.goodRecoveryWeeks, local.goodRecoveryWeeks, r => `${r.week}:${r.muscle}`);
  if ((goodRecoveryWeeks?.length ?? 0) > (cloud.goodRecoveryWeeks?.length ?? 0)) added = true;
  if ((decidedWeeks?.length ?? 0) > (cloud.decidedWeeks?.length ?? 0) || (recoveryWeeks?.length ?? 0) > (cloud.recoveryWeeks?.length ?? 0)
    || (dismissedProposals?.length ?? 0) > (cloud.dismissedProposals?.length ?? 0)) added = true;
  const state: TrainingState = {};
  if (Object.keys(adaptiveSets).length > 0) state.adaptiveSets = adaptiveSets;
  if (decidedWeeks) state.decidedWeeks = decidedWeeks;
  if (recoveryWeeks) state.recoveryWeeks = recoveryWeeks;
  if (dismissedProposals) state.dismissedProposals = dismissedProposals;
  if (skippedWorkouts) state.skippedWorkouts = skippedWorkouts;
  if (goodRecoveryWeeks) state.goodRecoveryWeeks = goodRecoveryWeeks;
  return { state, added };
}

/**
 * Union a mesocycle's completed workouts keyed by workoutId + week + completedAt,
 * and its RP training state (see mergeTrainingState). The cloud record wins on a
 * shared key. `added` is true when local contributed records or training state the
 * cloud lacked, which means the result must be pushed back.
 */
export function mergeCompletedWorkouts(cloud: Mesocycle, local: Mesocycle, cloudOwnsPlan: boolean): { mesocycle: Mesocycle; added: boolean } {
  const cloudRecords = Array.isArray(cloud.completedWorkouts) ? cloud.completedWorkouts : [];
  const localRecords = Array.isArray(local.completedWorkouts) ? local.completedWorkouts : [];
  const seen = new Set(cloudRecords.map(recordKey));
  const extra = localRecords.filter(r => !seen.has(recordKey(r)) && seen.add(recordKey(r)));
  const base = cloudOwnsPlan ? cloud : local;
  const training = mergeTrainingState(cloud, local, base.durationWeeks);
  if (extra.length === 0 && !training.added) return { mesocycle: cloud, added: false };
  return { mesocycle: { ...base, completedWorkouts: [...cloudRecords, ...extra], ...training.state }, added: true };
}

// ── Hydrate Zustand store from Supabase cloud data ──────────────

export async function hydrateFromCloud(userId: string, options: { acceptRemote?: boolean } = {}): Promise<boolean> {
  cancelPendingWorkoutSync();
  // Land queued local work (a workout finished offline) before the cloud read.
  // Writes that fail stay queued; the merge below still protects local data.
  await flushOutboxWithin(OUTBOX_FLUSH_WAIT_MS);
  let failureReason: "connection" | "snapshot" | "local" | "storage" = "connection";
  try {
    // Supabase authenticates the JWT and applies RLS inside this read-only RPC.
    // The profile, plans, preferences and epoch share one database snapshot.
    let result = await withTimeout(supabase.rpc("app_read_state"));
    if (result.error && [0, 502, 503, 504].includes(result.status)) {
      // The SDK wraps interrupted body reads and JSON parsing as status 0,
      // even when the server returned 200. Retry this idempotent read once.
      await new Promise(resolve => setTimeout(resolve, 250));
      result = await withTimeout(supabase.rpc("app_read_state"));
    }
    if (result.error) {
      throw new CloudRefreshError([401, 403].includes(result.status) ? "auth" : "connection", { ...result.error, status: result.status });
    }
    failureReason = "snapshot";
    const snapshot = result.data;
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.mesocycles) || !Number.isSafeInteger(snapshot.epoch) || snapshot.epoch < 0) {
      throw new TypeError("Invalid app cloud snapshot");
    }
    // The server supplies its authenticated owner. Also reject a sign-out or
    // account switch that happened while the snapshot was in flight.
    if (snapshot.user_id !== userId || getCloudOwner() !== userId) throw new CloudRefreshError("account");
    // The read may carry another device's writes (they never move the epoch): forget what this device last sent.
    forgetAcceptedRows(userId);
    const snapshotEpoch: number = snapshot.epoch;
    const profile = snapshot.profile, prefs = snapshot.preferences;
    const cloudMesos: Mesocycle[] = snapshot.mesocycles.map((m: Record<string, unknown>) => ({
      id: m.id as string, name: m.name as string, split: m.split as Split,
      durationWeeks: m.duration_weeks as number, startWeek: m.start_week as number,
      workouts: (m.workouts ?? []) as Mesocycle["workouts"],
      volumeProgression: (m.volume_progression ?? {}) as Mesocycle["volumeProgression"],
      createdAt: new Date(m.created_at as string).getTime(), active: !!m.active,
      musclePriorities: (m.muscle_priorities as Mesocycle["musclePriorities"]) ?? undefined,
      report: (m.report as Mesocycle["report"]) ?? undefined,
      completedWorkouts: (m.completed_workouts ?? []) as Mesocycle["completedWorkouts"],
      weekWorkouts: (m.week_workouts ?? {}) as Mesocycle["weekWorkouts"],
      ...trainingStateFromCloud(m.training_state),
    }));
    failureReason = "local";
    const local = useAppStore.getState();
    const localIsOurs = local.ownerId === userId;
    const newAgentData = localIsOurs && snapshotEpoch !== local.cloudEpoch;
    // Explicit refresh already saved the local backup. Do not inspect or merge
    // that cache: an old history format must not block recovery from cloud data.
    const unsyncedHistory = !options.acceptRemote && hasUnsyncedHistory(local.mesocycles, cloudMesos);
    if (newAgentData && !options.acceptRemote && (unsyncedHistory || (local.activeWorkout && JSON.stringify(local.activeWorkout) !== JSON.stringify(prefs?.active_workout)))) {
      notifyCloudConflict();
      throw new Error("Save your local backup and refresh to reconcile agent changes.");
    }
    const merged = [...cloudMesos];
    const repush: Mesocycle[] = [];
    // Plan fields follow the cloud after an agent change or an explicit refresh;
    // otherwise unsynced local history keeps its own plan fields.
    const cloudOwnsPlan = !!options.acceptRemote || newAgentData;
    if (localIsOurs) {
      for (const localMeso of local.mesocycles) {
        const index = merged.findIndex(c => c.id === localMeso.id);
        if (index < 0) {
          // A plan the cloud no longer has is only re-added when it carries history
          // and the cloud was not just rewritten by the agent or accepted wholesale.
          if (!cloudOwnsPlan && (localMeso.completedWorkouts?.length ?? 0) > 0) { merged.push(localMeso); repush.push(localMeso); }
          continue;
        }
        const result = mergeCompletedWorkouts(merged[index], localMeso, cloudOwnsPlan);
        if (result.added) { merged[index] = result.mesocycle; repush.push(result.mesocycle); }
      }
    }
    const activeWorkout = localIsOurs
      ? chooseActiveWorkout(local.activeWorkout, (prefs?.active_workout ?? null) as Workout | null, merged)
      : ((prefs?.active_workout ?? null) as Workout | null);
    const keptLocalWorkout = activeWorkout !== null && activeWorkout === local.activeWorkout
      && JSON.stringify(activeWorkout) !== JSON.stringify(prefs?.active_workout ?? null);
    // Seen state merges as a union so two devices never re-celebrate or re-teach. A local addition is pushed back.
    const cloudSeen = progressSeenFrom(prefs?.progress_seen);
    const progressSeen = localIsOurs ? mergeProgressSeen(cloudSeen, local.progressSeen) : cloudSeen;
    const pushSeen = localIsOurs && addsToSeen(cloudSeen, local.progressSeen);
    // Rest day check-ins merge by day (the newer save wins); a day only this device has, or edited later, goes back.
    const cloudCheckins = (Array.isArray(snapshot.rest_checkins) ? snapshot.rest_checkins as Record<string, unknown>[] : [])
      .map((r) => cleanRestCheckin({ ...r, updatedAt: Number(r.updated_at) })).filter((c): c is RestCheckin => c !== null);
    const checkins = localIsOurs && !options.acceptRemote ? mergeRestCheckins(cloudCheckins, local.restCheckins) : mergeRestCheckins(cloudCheckins, []);
    // Days off merge per day (the later log wins), so a day logged offline is never lost. Local additions are pushed back.
    const cloudDays = dayScheduleFrom(prefs?.day_schedule);
    const daySchedule = localIsOurs && !options.acceptRemote ? mergeDaySchedule(cloudDays, local.daySchedule) : cloudDays;
    const pushDays = localIsOurs && !options.acceptRemote && addsToSchedule(cloudDays, local.daySchedule);
    const hasData = !!profile || cloudMesos.length > 0 || !!prefs;
    if (hasData || options.acceptRemote || newAgentData) {
      failureReason = "storage";
      // Data and its epoch persist together in IndexedDB, including crash/reload.
      useAppStore.setState({
        profile: profile ? { name: profile.name ?? "", trainingAge: profile.training_age ?? "intermediate", goal: profile.goal ?? "hypertrophy", goals: goalsOf({ goal: profile.goal ?? "hypertrophy", goals: profile.goals ?? undefined }), availableDays: profile.available_days ?? 4, volumeLandmarks: landmarksWithDefaults(profile.training_age ?? "intermediate", profile.volume_landmarks), dietPhase: profile.diet_phase ?? "maintenance", weightUnit: profile.weight_unit ?? DEFAULT_WEIGHT_UNIT, autoProgression: profile.auto_progression !== false, recoveryAdjusts: profile.recovery_adjusts !== false, ...(profile.notes ? { notes: String(profile.notes) } : {}), ...comparisonFromRow(profile) } : null,
        mesocycles: merged,
        favoriteExercises: prefs?.favorite_exercises ?? [], customExercises: prefs?.custom_exercises ?? [], customSplits: prefs?.custom_splits ?? [],
        onboardingComplete: prefs?.onboarding_complete ?? false,
        activeWorkout,
        progressSeen,
        restCheckins: checkins.merged,
        daySchedule,
        cloudEpoch: snapshotEpoch,
      });
    }
    setCloudEpoch(userId, snapshotEpoch);
    reportCloudRefreshed();
    // Local work is already persisted. The re-push goes through the outbox, so a
    // failed send is retried instead of dropped, and never fails the hydrate.
    if (repush.length > 0 || keptLocalWorkout || pushSeen || checkins.push.length > 0 || pushDays) {
      try {
        await queueWrites((ownerId) => ownerId !== userId ? [] : [
          ...repush.map((meso) => mesocycleUpsert(userId, meso)),
          ...(keptLocalWorkout ? [activeWorkoutUpsert(userId, activeWorkout)] : []),
          ...(pushSeen ? [preferencesUpsert(userId, preferencesFields({ progressSeen }))] : []),
          ...checkins.push.map((c) => restCheckinUpsert(userId, c)),
          ...(pushDays ? [preferencesUpsert(userId, preferencesFields({ daySchedule }))] : []),
        ]);
      } catch (err) { console.error("hydrateFromCloud: failed to queue the re-push", err); reportSyncError(err); }
    }
    return hasData;
  } catch (error) {
    if (failureReason === "local") notifyCloudConflict();
    if (error instanceof CloudRefreshError) throw error;
    throw new CloudRefreshError(failureReason, error);
  } finally {
    // A previous account must not dismiss the new account's hydration guard.
    if (getCloudOwner() === userId) useAppStore.setState({ hydrated: true });
  }
}

// ── Push all local Zustand state to Supabase ────────────────────

/**
 * Queue every piece of local state as outbox writes (profile, each plan, then
 * preferences and the in-progress workout). Nothing is sent from here: the
 * outbox sends them in order and retries, so one failed row cannot block the rest.
 */
export async function pushLocalDataToCloud(userId: string) {
  const store = useAppStore.getState();
  await queueWrites((ownerId) => {
    if (ownerId !== userId) return [];
    return [
      ...(store.profile ? [profileUpsert(userId, profileFields(store.profile))] : []),
      ...store.mesocycles.map((m) => mesocycleUpsert(userId, m)),
      preferencesUpsert(userId, preferencesFields({
        favoriteExercises: store.favoriteExercises,
        customSplits: store.customSplits,
        customExercises: store.customExercises,
        onboardingComplete: store.onboardingComplete,
        progressSeen: store.progressSeen,
        daySchedule: store.daySchedule,
      })),
      activeWorkoutUpsert(userId, store.activeWorkout),
      ...store.restCheckins.map((c) => restCheckinUpsert(userId, c)),
    ];
  });
}
