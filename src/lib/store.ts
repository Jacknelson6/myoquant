"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { idbStorage } from "./idb-storage";
import { VOLUME_DEFAULTS } from "./volume-defaults";
import type { SplitTemplate } from "./splits";
import { currentTrainingWeek } from "./training/weeks";
import { deleteBlocker, endBlocker } from "./training/plan-menu";
import { buildSession } from "./training/engine/session";
import { completeSession, owningMesocycle, prepareSession } from "./training/lifecycle";
import { getExerciseById } from "./exercises";
import { shouldCheckNote } from "./notes/basics";
import { checkWorkoutNote } from "./notes/client";
import { getCloudOwner } from "./cloud-version";
import { queueWrites, setOutboxRowResolver } from "./outbox";
import { activeWorkoutUpsert, comparisonFields, historyUpsert, mesocycleDelete, mesocycleRow, mesocycleUpsert, preferencesFields, preferencesUpsert, profileFields, profileUpsert, restCheckinUpsert } from "./cloud-rows";
import { mergeRestCheckins, restCheckinOn, saveRestCheckin as withRestCheckin, type RestCheckinInput } from "./training/rest-checkin";
import type { Backup } from "./backup";
import { EMPTY_PROGRESS_SEEN, mergeProgressSeen, progressSeenFrom, type ProgressSeen, type SeenList } from "./progress/seen";
import { requestPersistentStorage } from "./idb-storage";
import { dayOffEffect, dayScheduleFrom, EMPTY_DAY_SCHEDULE, mergeDaySchedule, setTrainingDay, withLog, type DayLog, type DaySchedule } from "./training/day-schedule";

export * from "./training/types";
import { autoProgressionOn } from "./training/types";
import { goalsOf, migrateProfileGoals, promoteGoal, withGoals } from "./training/goals";
import { cleanProfileNotes } from "./training/notes";
import { clearLessonMemory } from "./progress/lesson-memory";
import { localDay, todaysReadiness } from "./training/recovery";
import type { RecoveryCache } from "./wearables/types";
import type { TrainingGoal, VolumeLandmarks, MuscleGroup, WeightUnit, UserProfile, Exercise, StimulusCheck, ExerciseFeedback, WorkoutFeedback, WorkoutSet, WorkoutExercise, Workout, CompletedWorkoutRecord, Mesocycle, RecoveryCheckIn, NoteFlag, RestCheckin } from "./training/types";

// Every cloud write goes through the outbox (src/lib/outbox.ts): queued durably,
// tried at once, and retried until the server accepts it. Row shapes live in
// cloud-rows.ts.

// A finished workout opened for review is not in-progress work.
const liveWorkout = (w: Workout | null) => (w && !w.completed && !w.isReview ? w : null);

export interface AppState {
  // Profile
  profile: UserProfile | null;
  setProfile: (profile: UserProfile) => void;
  updateProfile: (updates: Partial<UserProfile>) => void;
  updateDietPhase: (phase: UserProfile["dietPhase"]) => void;
  updateWeightUnit: (unit: WeightUnit) => void;
  updateAutoProgression: (on: boolean) => void;
  updateRecoveryAdjusts: (on: boolean) => void;
  /** The lifter's standing notes ("About me"). Empty clears them. */
  updateProfileNotes: (notes: string) => void;
  /** The ranked goals (1 to 4, most important first). Keeps `goal` in step (goals.ts). */
  updateGoals: (goals: TrainingGoal[]) => void;
  /** Set or clear (undefined) the optional "How you compare" fields: bodyweight, sex, birth year. */
  updateComparisonProfile: (fields: Partial<Pick<UserProfile, "bodyweight" | "sex" | "birthYear">>) => void;
  updateVolumeLandmarks: (muscle: MuscleGroup, landmarks: VolumeLandmarks) => void;
  resetToDefaults: () => void;

  // Mesocycles
  mesocycles: Mesocycle[];
  createMesocycle: (mesocycle: Mesocycle) => void;
  addMesocycle: (mesocycle: Mesocycle) => void;
  updateMesocycle: (id: string, updates: Partial<Mesocycle>) => void;
  /** Refused while a workout is in progress on this mesocycle. */
  deleteMesocycle: (id: string) => MesocycleGuardResult;
  /** Deactivates the mesocycle; refused while a workout is in progress on it. */
  endMesocycle: (id: string) => MesocycleGuardResult;
  /** Replace local data with a validated backup and queue every row for the cloud (see backup.ts). */
  restoreBackup: (backup: Backup) => void;
  getActiveMesocycle: () => Mesocycle | undefined;

  // Workouts
  activeWorkout: Workout | null;
  /** `ignoreReadiness` is the Check-in's "Ignore recovery data today": the reading is kept on the Session but not applied. */
  startWorkout: (workout: Workout, checkIn?: RecoveryCheckIn, opts?: { ignoreReadiness?: boolean }) => void;
  pendingStart: Workout | null;
  requestStart: (workout: Workout) => void;
  clearPendingStart: () => void;
  viewCompletedWorkout: (workout: Workout, weekNum: number) => void;
  /** Saves the workout as a Session and returns its history id (undefined when nothing was in progress). */
  completeWorkout: (weekOverride?: number) => string | undefined;
  /** Attaches pain flags from a note check to the saved record identified by workoutId, week and completedAt. */
  setRecordNoteFlags: (workoutId: string, week: number, completedAt: number, flags: NoteFlag[]) => void;
  updateWorkoutExercise: (
    exerciseIdx: number,
    updates: Partial<WorkoutExercise>
  ) => void;
  updateWorkoutSet: (
    exerciseIdx: number,
    setIdx: number,
    data: Partial<WorkoutSet>
  ) => void;
  /** Patches several sets of one exercise in a single write (a carried weight, a log and its coaching, an undo). */
  updateWorkoutSets: (exerciseIdx: number, patches: { setIdx: number; patch: Partial<WorkoutSet> }[]) => void;
  /** Reps the lifter had left after an exercise's last set. Saved with the workout and history. */
  setRepsInReserve: (exerciseIdx: number, reps: number) => void;
  /** Week 1 stimulus check (how hard, pump) for an exercise's primary muscle. */
  setStimulus: (exerciseIdx: number, check: StimulusCheck) => void;
  cancelWorkout: () => void;
  addSetToActiveExercise: (exerciseIdx: number) => void;
  removeSetFromActiveExercise: (exerciseIdx: number) => void;
  skipActiveExercise: (exerciseIdx: number) => void;
  removeActiveExercise: (exerciseIdx: number) => void;
  reorderActiveExercise: (exerciseIdx: number, direction: "up" | "down") => void;

  // Feedback
  updateExerciseFeedback: (exerciseIdx: number, feedback: ExerciseFeedback) => void;
  updateWorkoutFeedback: (feedback: WorkoutFeedback) => void;

  // Exercises
  exercises: Exercise[];
  setExercises: (exercises: Exercise[]) => void;
  customExercises: Exercise[];
  addCustomExercise: (exercise: Exercise) => void;

  // Custom splits
  customSplits: SplitTemplate[];
  deleteCustomSplit: (name: string) => void;

  // Favorite exercises
  favoriteExercises: string[];
  toggleFavoriteExercise: (exerciseId: string) => void;

  // Progress seen: celebrations claimed, lessons shown, "New" tags opened, trainer tips (see progress/seen.ts)
  progressSeen: ProgressSeen;
  /** Records ids as seen. Queues one preferences write, or none when every id was already seen. */
  markProgressSeen: (list: SeenList, ids: string[]) => void;
  setTrainerTips: (on: boolean) => void;

  // Rest day check-ins (spec #81): one per local day, oldest first. Synced through the outbox (restCheckin.upsert).
  restCheckins: RestCheckin[];
  /** Saves (or edits) a day's Rest day check-in and queues it. Unchanged answers queue nothing. */
  saveRestCheckin: (input: RestCheckinInput) => void;
  // Training days and days off (see training/day-schedule.ts)
  daySchedule: DaySchedule;
  /** Logs (or replaces) the day's Day off. One preferences write. */
  logDay: (log: Omit<DayLog, "at">) => void;
  /** Moves a Workout to a weekday (0 = Monday). The block follows its Training days from today on. */
  setWorkoutDay: (mesoId: string, workoutId: string, weekday: number) => void;

  // UI state
  hydrated: boolean;
  onboardingComplete: boolean;
  setOnboardingComplete: (val: boolean) => void;

  // Local-cache ownership: which auth user the persisted (IndexedDB) data belongs to.
  // null = anonymous (e.g. onboarding before sign-up).
  ownerId: string | null;
  cloudEpoch: number;
  /** Server-written wearable data, cached read-only for the Check-in and Settings (ADR 0004). */
  recovery: RecoveryCache | null;
  setRecovery: (recovery: RecoveryCache | null) => void;
  setOwner: (id: string | null) => void;
  clearUserData: () => void;
}

// Debounce timer for active workout sync
let activeWorkoutSyncTimer: ReturnType<typeof setTimeout> | null = null;
// The save that timer will send, so a page hide can send it early.
let pendingWorkoutSync: (() => void) | null = null;

export function cancelPendingWorkoutSync() {
  if (activeWorkoutSyncTimer) clearTimeout(activeWorkoutSyncTimer);
  activeWorkoutSyncTimer = null;
  pendingWorkoutSync = null;
}

// The in-progress workout is saved often, so a save waits 500ms for the next
// set before it is queued. Queued saves collapse to the latest one in the
// outbox (kind "activeWorkout.upsert"), and the replay sends the live workout.
const ACTIVE_WORKOUT_DEBOUNCE_MS = 500;

export type MesocycleGuardResult = { ok: true } | { ok: false; reason: string };

/** The plan menu's End and Delete rules (shared with the AI connector), as a store result. */
function planGuard(
  state: { activeWorkout: Workout | null; mesocycles: Mesocycle[] },
  id: string,
  blocker: typeof endBlocker,
): MesocycleGuardResult | null {
  const meso = state.mesocycles.find((m) => m.id === id);
  const refused = meso && blocker(meso, state);
  return refused ? { ok: false, reason: refused.reason } : null;
}

const debouncedSyncActiveWorkout = (activeWorkout: Workout | null) => {
  cancelPendingWorkoutSync();
  const expectedOwner = getCloudOwner();
  const send = () => {
    cancelPendingWorkoutSync();
    // A sign-out or account switch since the save must not carry it to another account.
    void queueWrites((userId) => expectedOwner !== getCloudOwner() || (expectedOwner && userId !== expectedOwner)
      ? [] : [activeWorkoutUpsert(userId, activeWorkout)]);
  };
  pendingWorkoutSync = send;
  activeWorkoutSyncTimer = setTimeout(send, ACTIVE_WORKOUT_DEBOUNCE_MS);
};

/** Queue a waiting in-progress save now, for when the app is hidden or closed before the debounce ends. */
export function flushPendingWorkoutSync() {
  pendingWorkoutSync?.();
}

// Clear used when a workout ends. Cancels any pending debounced write so a stale
// in-progress snapshot can't land after the clear. Queued in the outbox (not
// best effort) so a workout finished offline does not come back as "active" on
// the next launch; the replay sends whatever is in progress at send time.
const clearActiveWorkoutInCloud = () => {
  cancelPendingWorkoutSync();
  void queueWrites((userId) => [activeWorkoutUpsert(userId, null)]);
};

const userDataResets = new Set<() => void>();

/**
 * Runs `reset` whenever the user's data is cleared (sign-out, account switch, delete my data), for caches that live
 * outside the store, such as the celebration queue. Returns a function that stops it.
 */
export function onUserDataCleared(reset: () => void): () => void {
  userDataResets.add(reset);
  return () => userDataResets.delete(reset);
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      // Profile
      profile: null,
      setProfile: (input) => {
        // Onboarding picks one goal; it seeds the ranked list.
        const profile = { ...input, goals: goalsOf(input) };
        set({ profile });
        void queueWrites((userId) => [profileUpsert(userId, profileFields(profile))]);
      },
      updateProfile: (updates) => {
        set((state) => {
          if (!state.profile) return { profile: null };
          // A single-goal change (older callers) moves that goal to the top of the ranked list.
          const goals = updates.goals ? withGoals(updates.goals, updates.goal ?? state.profile.goal)
            : updates.goal && updates.goal !== state.profile.goal ? { goal: updates.goal, goals: promoteGoal(goalsOf(state.profile), updates.goal) } : {};
          return { profile: { ...state.profile, ...updates, ...goals } };
        });
        const profile = get().profile;
        if (profile) void queueWrites((userId) => [profileUpsert(userId, profileFields(profile))]);
      },
      updateDietPhase: (phase) => {
        set((state) => ({
          profile: state.profile
            ? { ...state.profile, dietPhase: phase }
            : null,
        }));
        void queueWrites((userId) => [profileUpsert(userId, { diet_phase: phase })]);
      },
      updateWeightUnit: (unit) => {
        set((state) => ({
          profile: state.profile
            ? { ...state.profile, weightUnit: unit }
            : null,
        }));
        void queueWrites((userId) => [profileUpsert(userId, { weight_unit: unit })]);
      },
      updateAutoProgression: (on) => {
        if (!get().profile) return;
        set((state) => ({ profile: state.profile ? { ...state.profile, autoProgression: on } : null }));
        void queueWrites((userId) => [profileUpsert(userId, { auto_progression: on })]);
      },
      updateRecoveryAdjusts: (on) => {
        if (!get().profile) return;
        set((state) => ({ profile: state.profile ? { ...state.profile, recoveryAdjusts: on } : null }));
        void queueWrites((userId) => [profileUpsert(userId, { recovery_adjusts: on })]);
      },
      updateProfileNotes: (text) => {
        if (!get().profile) return;
        const notes = cleanProfileNotes(text);
        set((state) => ({ profile: state.profile ? { ...state.profile, notes } : null }));
        void queueWrites((userId) => [profileUpsert(userId, { notes: notes ?? null })]);
      },
      updateGoals: (list) => {
        if (!get().profile) return;
        const next = withGoals(list, get().profile!.goal);
        set((state) => ({ profile: state.profile ? { ...state.profile, ...next } : null }));
        // Always sends the list, so dropping back to one goal clears a longer list in the cloud.
        void queueWrites((userId) => [profileUpsert(userId, { goal: next.goal, goals: next.goals })]);
      },
      updateComparisonProfile: (fields) => {
        const current = get().profile;
        if (!current) return;
        const profile = { ...current, ...fields };
        for (const key of ["bodyweight", "sex", "birthYear"] as const) if (profile[key] === undefined) delete profile[key];
        set({ profile });
        const row = comparisonFields(profile);
        const changed = Object.fromEntries(Object.entries(row).filter(([k]) =>
          (k === "birth_year" ? "birthYear" : k) in fields));
        void queueWrites((userId) => [profileUpsert(userId, changed)]);
      },
      updateVolumeLandmarks: (muscle, landmarks) => {
        set((state) => ({
          profile: state.profile
            ? {
                ...state.profile,
                volumeLandmarks: {
                  ...state.profile.volumeLandmarks,
                  [muscle]: landmarks,
                },
              }
            : null,
        }));
        const profile = get().profile;
        if (profile) void queueWrites((userId) => [profileUpsert(userId, { volume_landmarks: profile.volumeLandmarks })]);
      },
      // Back to automatic: experience defaults (stored as such, so they follow experience) plus the learned Limit.
      resetToDefaults: () => {
        set((state) => {
          const trainingAge = state.profile?.trainingAge ?? "intermediate";
          return {
            profile: state.profile
              ? {
                  ...state.profile,
                  volumeLandmarks: VOLUME_DEFAULTS[trainingAge],
                }
              : null,
          };
        });
        const profile = get().profile;
        if (profile) void queueWrites((userId) => [profileUpsert(userId, { volume_landmarks: profile.volumeLandmarks })]);
      },

      // Mesocycles
      mesocycles: [],
      createMesocycle: (mesocycle) => {
        const before = get().mesocycles;
        set((state) => ({
          mesocycles: [
            ...state.mesocycles.map((m) => ({ ...m, active: false })),
            { ...mesocycle, active: true },
          ],
        }));
        // The new plan plus every plan this one deactivated, as full rows.
        const created = get().mesocycles;
        void queueWrites((userId) => created
          .filter((m) => m.id === mesocycle.id || before.find((b) => b.id === m.id)?.active)
          .map((m) => mesocycleUpsert(userId, m)));
        // The plan the lifter picked is the truest answer to "days a week you can train".
        const days = mesocycle.workouts.length, profile = get().profile;
        if (profile && days >= 1 && days <= 7 && days !== profile.availableDays) get().updateProfile({ availableDays: days });
      },
      addMesocycle: (mesocycle) =>
        set((state) => ({ mesocycles: [...state.mesocycles, mesocycle] })),
      updateMesocycle: (id, updates) => {
        set((state) => ({
          mesocycles: state.mesocycles.map((m) =>
            m.id === id ? { ...m, ...updates } : m
          ),
        }));
        const updated = get().mesocycles.find((m) => m.id === id);
        if (updated) void queueWrites((userId) => [mesocycleUpsert(userId, updated)]);
      },
      deleteMesocycle: (id) => {
        const refused = planGuard(get(), id, deleteBlocker);
        if (refused) return refused;
        set((state) => ({
          mesocycles: state.mesocycles.filter((m) => m.id !== id),
        }));
        void queueWrites(() => [mesocycleDelete(id)]);
        return { ok: true };
      },
      endMesocycle: (id) => {
        const refused = planGuard(get(), id, endBlocker);
        if (refused) return refused;
        get().updateMesocycle(id, { active: false });
        return { ok: true };
      },
      restoreBackup: (backup) => {
        const before = get();
        // Seen state merges instead of replacing, so a restore never re-celebrates what was already claimed.
        const progressSeen = backup.progressSeen ? mergeProgressSeen(before.progressSeen, backup.progressSeen) : undefined;
        // Check-ins merge by day (the newer copy wins), so a restore never loses a day saved since the backup.
        const checkins = backup.restCheckins ? mergeRestCheckins(before.restCheckins, backup.restCheckins) : undefined;
        const daySchedule = backup.daySchedule ? mergeDaySchedule(before.daySchedule, backup.daySchedule) : undefined;
        const staleIds = backup.mesocycles ? before.mesocycles.filter((m) => !backup.mesocycles!.some((b) => b.id === m.id)).map((m) => m.id) : [];
        // One state change, one ordered batch. Deletes are queued before the
        // upserts so a late delete can never wipe a restored row.
        set({
          ...(backup.profile ? { profile: backup.profile } : {}),
          ...(backup.mesocycles ? { mesocycles: backup.mesocycles } : {}),
          ...(backup.customExercises ? { customExercises: backup.customExercises } : {}),
          ...(backup.customSplits ? { customSplits: backup.customSplits } : {}),
          ...(backup.favoriteExercises ? { favoriteExercises: backup.favoriteExercises } : {}),
          ...(backup.onboardingComplete !== undefined ? { onboardingComplete: backup.onboardingComplete } : {}),
          ...(backup.activeWorkout ? { activeWorkout: backup.activeWorkout } : {}),
          ...(progressSeen ? { progressSeen } : {}),
          ...(checkins ? { restCheckins: checkins.merged } : {}),
          ...(daySchedule ? { daySchedule } : {}),
        });
        const prefs = preferencesFields({
          favoriteExercises: backup.favoriteExercises, customSplits: backup.customSplits,
          customExercises: backup.customExercises, onboardingComplete: backup.onboardingComplete, progressSeen, daySchedule,
        });
        void queueWrites((userId) => [
          ...staleIds.map(mesocycleDelete),
          ...(backup.mesocycles ?? []).map((m) => mesocycleUpsert(userId, m)),
          ...(backup.profile ? [profileUpsert(userId, profileFields(backup.profile))] : []),
          ...(Object.keys(prefs).length > 0 ? [preferencesUpsert(userId, prefs)] : []),
          ...(backup.activeWorkout ? [activeWorkoutUpsert(userId, backup.activeWorkout)] : []),
          ...(checkins?.push ?? []).map((c) => restCheckinUpsert(userId, c)),
        ]);
      },
      getActiveMesocycle: () => get().mesocycles.find((m) => m.active),

      // Workouts
      activeWorkout: null,
      pendingStart: null,
      // With automatic progression off there is no soreness check-in to ask, so the workout starts straight away.
      requestStart: (workout) => {
        if (autoProgressionOn(get().profile)) set({ pendingStart: workout });
        else get().startWorkout(workout);
      },
      clearPendingStart: () => set({ pendingStart: null }),
      startWorkout: (workout, checkIn, opts) => {
        const state = get();
        // Today's Recovery level: Oura's reading when it has one, else today's Rest day check-in (sleep and energy).
        // Missing, stale or unhealthy data with no check-in means no snapshot and no adjustment.
        const reading = todaysReadiness({ days: state.recovery?.days, connected: state.recovery?.connection?.status === "connected",
          checkins: state.restCheckins }, localDay());
        const readiness = reading && opts?.ignoreReadiness ? { ...reading, ignored: true } : reading;
        // The block that owns the workout (normally the active one) decides the week and builds the session.
        const meso = owningMesocycle(state.mesocycles.filter((m) => m.active || m.id === workout.mesocycleId), workout);
        const weightUnit = state.profile?.weightUnit ?? "kg";
        const unbuilt = () => ({ ...workout, completed: false, completedAt: undefined, feedback: undefined,
          exercises: workout.exercises.map((ex) => ({ ...ex, feedback: undefined,
            sets: Array.from({ length: ex.targetSets }, () => ({ weight: ex.suggestedWeight ?? 0, reps: ex.targetReps, completed: false })) })) });
        let fresh: Workout;
        if (meso) {
          // Days off since the last Session hold load or sets (REASON_EFFECTS in training/day-schedule.ts).
          const dayOff = dayOffEffect({ schedule: state.daySchedule, mesocycles: state.mesocycles, now: Date.now(), lookup: getExerciseById });
          const session = { workoutId: workout.id, week: workout.targetWeek ?? currentTrainingWeek(meso), checkIn, readiness,
            profile: state.profile, lookup: getExerciseById, weightUnit, mesocycles: state.mesocycles, restCheckins: state.restCheckins, dayOff };
          try {
            const prepared = prepareSession({ ...session, meso });
            if (prepared.meso !== meso) {
              // Saved through the normal path so the outbox syncs it; this week's sets then use it.
              get().updateMesocycle(meso.id, { adaptiveSets: prepared.meso.adaptiveSets, decidedWeeks: prepared.meso.decidedWeeks });
            }
            fresh = prepared.workout;
          } catch (err) {
            console.error("Starting from the engine failed; using the planned sets", err);
            try {
              fresh = buildSession({ ...session, meso, profile: state.profile ?? undefined });
            } catch (buildErr) {
              console.error("buildSession failed; starting the stored workout instead", buildErr);
              fresh = unbuilt();
            }
          }
        } else {
          fresh = unbuilt();
        }
        set({ pendingStart: null, activeWorkout: { ...fresh, startedAt: Date.now() } });
        // Make the freshly-started workout cloud-visible right away.
        debouncedSyncActiveWorkout(get().activeWorkout);
      },
      viewCompletedWorkout: (workout, weekNum) => {
        const state = get();
        const activeMeso = state.mesocycles.find((m) => m.active);
        const record = (activeMeso?.completedWorkouts ?? []).find(
          (cw) => cw.workoutId === workout.id && cw.week === weekNum
        );
        if (!record) {
          // Fallback: start as normal if no record found
          get().startWorkout(workout);
          return;
        }
        set({
          activeWorkout: {
            ...workout,
            completed: true,
            completedAt: record.completedAt,
            feedback: record.feedback,
            exercises: record.exercises,
            isReview: true,
          },
        });
      },
      completeWorkout: (weekOverride) => {
        const aw = get().activeWorkout;
        if (!aw) return undefined;
        const completedAt = Date.now();
        const historyId = `${aw.id}-${completedAt}`;
        // Same lifecycle as the MCP: the week is the workout's own target week (the override only covers
        // sessions saved before weeks were stamped), and history belongs to the block that owns the workout.
        const owner = owningMesocycle(get().mesocycles, aw);
        const done = owner ? completeSession({ meso: owner, workout: aw, now: completedAt, fallbackWeek: weekOverride }) : null;
        set((state) => ({
          activeWorkout: null,
          mesocycles: done ? state.mesocycles.map((m) => (m.id === done.meso.id ? done.meso : m)) : state.mesocycles,
        }));

        // One ordered, durable batch: the plan row that gained the record, then
        // the history row that references the plan, then the in-progress clear
        // (otherwise the finished workout resurrects as "active" on the next
        // launch or device and can be saved twice). Each replays as an upsert on
        // its primary key, so a retry never duplicates the session.
        cancelPendingWorkoutSync();
        const savedMeso = done ? get().mesocycles.find((m) => m.id === done.meso.id) : undefined;
        void queueWrites((userId) => [
          ...(savedMeso ? [mesocycleUpsert(userId, savedMeso)] : []),
          historyUpsert(userId, { id: historyId, mesocycleId: done?.meso.id ?? null, workout: aw, completedAt }),
          activeWorkoutUpsert(userId, null),
        ]);
        void requestPersistentStorage();

        // Fire and forget: a pain note can only make the next session more conservative, and a failure here changes nothing.
        const note = aw.feedback?.notes;
        if (shouldCheckNote(note)) {
          const muscles = [...new Set(aw.exercises.flatMap((ex) => {
            const muscle = getExerciseById(ex.exerciseId)?.primaryMuscle;
            return muscle ? [muscle] : [];
          }))];
          const saved = get().mesocycles.flatMap((m) => m.completedWorkouts ?? [])
            .find((r) => r.workoutId === aw.id && r.completedAt === completedAt);
          if (muscles.length > 0 && saved) {
            void checkWorkoutNote(note as string, muscles).then((flags) => {
              if (flags.length > 0) get().setRecordNoteFlags(saved.workoutId, saved.week, saved.completedAt, flags);
            }).catch(() => {});
          }
        }
        return historyId;
      },
      setRecordNoteFlags: (workoutId, week, completedAt, flags) => {
        const matches = (r: CompletedWorkoutRecord) => r.workoutId === workoutId && r.week === week && r.completedAt === completedAt;
        const owner = get().mesocycles.find((m) => (m.completedWorkouts ?? []).some(matches));
        if (!owner || flags.length === 0) return;
        set((state) => ({
          mesocycles: state.mesocycles.map((m) => m.id !== owner.id ? m : {
            ...m,
            completedWorkouts: (m.completedWorkouts ?? []).map((r) => matches(r) ? { ...r, noteFlags: flags } : r),
          }),
        }));
        // Queued behind the completion write for the same plan, and collapsed into
        // it when that write has not been sent yet, so neither overwrites the other.
        const updated = get().mesocycles.find((m) => m.id === owner.id);
        if (updated) void queueWrites((userId) => [mesocycleUpsert(userId, updated)]);
      },
      updateWorkoutExercise: (exerciseIdx, updates) =>
        set((state) => {
          if (!state.activeWorkout) return state;
          const exercises = [...state.activeWorkout.exercises];
          exercises[exerciseIdx] = { ...exercises[exerciseIdx], ...updates };
          return {
            activeWorkout: { ...state.activeWorkout, exercises },
          };
        }),
      updateWorkoutSet: (exerciseIdx, setIdx, data) => {
        set((state) => {
          if (!state.activeWorkout) return state;
          const exercises = [...state.activeWorkout.exercises];
          const sets = [...exercises[exerciseIdx].sets];
          sets[setIdx] = { ...sets[setIdx], ...data };
          exercises[exerciseIdx] = { ...exercises[exerciseIdx], sets };
          return {
            activeWorkout: { ...state.activeWorkout, exercises },
          };
        });
        const updated = get().activeWorkout;
        debouncedSyncActiveWorkout(updated);
      },
      updateWorkoutSets: (exerciseIdx, patches) => {
        if (patches.length === 0) return;
        set((state) => {
          if (!state.activeWorkout || !state.activeWorkout.exercises[exerciseIdx]) return state;
          const exercises = [...state.activeWorkout.exercises];
          const sets = [...exercises[exerciseIdx].sets];
          for (const { setIdx, patch } of patches) if (sets[setIdx]) sets[setIdx] = { ...sets[setIdx], ...patch };
          exercises[exerciseIdx] = { ...exercises[exerciseIdx], sets };
          return { activeWorkout: { ...state.activeWorkout, exercises } };
        });
        debouncedSyncActiveWorkout(get().activeWorkout);
      },
      setRepsInReserve: (exerciseIdx, reps) => {
        set((state) => {
          if (!state.activeWorkout || !state.activeWorkout.exercises[exerciseIdx]) return state;
          const exercises = [...state.activeWorkout.exercises];
          exercises[exerciseIdx] = { ...exercises[exerciseIdx], repsInReserve: Math.min(4, Math.max(0, Math.round(reps))) };
          return { activeWorkout: { ...state.activeWorkout, exercises } };
        });
        debouncedSyncActiveWorkout(get().activeWorkout);
      },
      setStimulus: (exerciseIdx, check) => {
        set((state) => {
          if (!state.activeWorkout || !state.activeWorkout.exercises[exerciseIdx]) return state;
          const exercises = [...state.activeWorkout.exercises];
          exercises[exerciseIdx] = { ...exercises[exerciseIdx], stimulus: { challenge: check.challenge, pump: check.pump } };
          return { activeWorkout: { ...state.activeWorkout, exercises } };
        });
        debouncedSyncActiveWorkout(get().activeWorkout);
      },
      cancelWorkout: () => {
        set({ activeWorkout: null });
        clearActiveWorkoutInCloud();
      },

      addSetToActiveExercise: (exerciseIdx) =>
        set((state) => {
          if (!state.activeWorkout) return state;
          const exercises = [...state.activeWorkout.exercises];
          const ex = exercises[exerciseIdx];
          const last = ex.sets[ex.sets.length - 1];
          const newSet: WorkoutSet = {
            weight: last?.weight ?? 0,
            reps: ex.targetReps,
            completed: false,
            ...(last?.bodyweight ? { bodyweight: true } : {}),
          };
          exercises[exerciseIdx] = {
            ...ex,
            sets: [...ex.sets, newSet],
            targetSets: ex.targetSets + 1,
          };
          return { activeWorkout: { ...state.activeWorkout, exercises } };
        }),

      removeSetFromActiveExercise: (exerciseIdx) =>
        set((state) => {
          if (!state.activeWorkout) return state;
          const exercises = [...state.activeWorkout.exercises];
          const ex = exercises[exerciseIdx];
          if (ex.sets.length <= 1) return state;
          exercises[exerciseIdx] = {
            ...ex,
            sets: ex.sets.slice(0, -1),
            targetSets: Math.max(1, ex.targetSets - 1),
          };
          return { activeWorkout: { ...state.activeWorkout, exercises } };
        }),

      skipActiveExercise: (exerciseIdx) =>
        set((state) => {
          if (!state.activeWorkout) return state;
          const exercises = [...state.activeWorkout.exercises];
          const ex = exercises[exerciseIdx];
          exercises[exerciseIdx] = {
            ...ex,
            sets: ex.sets.map((s) => ({ ...s, completed: true, reps: 0, weight: 0 })),
          };
          return { activeWorkout: { ...state.activeWorkout, exercises } };
        }),

      removeActiveExercise: (exerciseIdx) =>
        set((state) => {
          if (!state.activeWorkout) return state;
          const exercises = state.activeWorkout.exercises.filter((_, i) => i !== exerciseIdx);
          // Also remove from the mesocycle template
          const activeMeso = state.mesocycles.find((m) => m.active);
          let mesocycles = state.mesocycles;
          if (activeMeso) {
            mesocycles = state.mesocycles.map((m) =>
              m.id === activeMeso.id
                ? {
                    ...m,
                    workouts: m.workouts.map((w) =>
                      w.id === state.activeWorkout!.id
                        ? { ...w, exercises: w.exercises.filter((_, i) => i !== exerciseIdx) }
                        : w
                    ),
                  }
                : m
            );
          }
          return {
            activeWorkout: { ...state.activeWorkout, exercises },
            mesocycles,
          };
        }),

      reorderActiveExercise: (exerciseIdx, direction) =>
        set((state) => {
          if (!state.activeWorkout) return state;
          const exercises = [...state.activeWorkout.exercises];
          const targetIdx = direction === "up" ? exerciseIdx - 1 : exerciseIdx + 1;
          if (targetIdx < 0 || targetIdx >= exercises.length) return state;

          // Swap
          [exercises[exerciseIdx], exercises[targetIdx]] = [exercises[targetIdx], exercises[exerciseIdx]];

          // Also reorder in the mesocycle template for all future workouts
          const activeMeso = state.mesocycles.find((m) => m.active);
          let mesocycles = state.mesocycles;
          if (activeMeso) {
            mesocycles = state.mesocycles.map((m) =>
              m.id === activeMeso.id
                ? {
                    ...m,
                    workouts: m.workouts.map((w) => {
                      if (w.id !== state.activeWorkout!.id) return w;
                      const mesoExercises = [...w.exercises];
                      if (targetIdx < 0 || targetIdx >= mesoExercises.length) return w;
                      [mesoExercises[exerciseIdx], mesoExercises[targetIdx]] = [mesoExercises[targetIdx], mesoExercises[exerciseIdx]];
                      return { ...w, exercises: mesoExercises };
                    }),
                  }
                : m
            );
          }
          return {
            activeWorkout: { ...state.activeWorkout, exercises },
            mesocycles,
          };
        }),

      // Feedback
      updateExerciseFeedback: (exerciseIdx, feedback) =>
        set((state) => {
          if (!state.activeWorkout) return state;
          const exercises = [...state.activeWorkout.exercises];
          exercises[exerciseIdx] = { ...exercises[exerciseIdx], feedback };
          return { activeWorkout: { ...state.activeWorkout, exercises } };
        }),
      updateWorkoutFeedback: (feedback) =>
        set((state) => {
          if (!state.activeWorkout) return state;
          return { activeWorkout: { ...state.activeWorkout, feedback } };
        }),

      // Custom splits
      customSplits: [],
      deleteCustomSplit: (name) => {
        set((state) => ({
          customSplits: state.customSplits.filter((s) => s.name !== name),
        }));
        const customSplits = get().customSplits;
        void queueWrites((userId) => [preferencesUpsert(userId, { custom_splits: customSplits })]);
      },

      // Exercises
      exercises: [],
      setExercises: (exercises) => set({ exercises }),
      customExercises: [],
      addCustomExercise: (exercise) => {
        set((state) => ({
          customExercises: [...state.customExercises.filter((e) => e.id !== exercise.id), exercise],
        }));
        const customExercises = get().customExercises;
        void queueWrites((userId) => [preferencesUpsert(userId, { custom_exercises: customExercises })]);
      },
      // Favorite exercises
      favoriteExercises: [],
      toggleFavoriteExercise: (exerciseId) => {
        set((state) => ({
          favoriteExercises: state.favoriteExercises.includes(exerciseId)
            ? state.favoriteExercises.filter((id) => id !== exerciseId)
            : [...state.favoriteExercises, exerciseId],
        }));
        const favorites = get().favoriteExercises;
        void queueWrites((userId) => [preferencesUpsert(userId, { favorite_exercises: favorites })]);
      },

      // Progress seen
      progressSeen: EMPTY_PROGRESS_SEEN,
      markProgressSeen: (list, ids) => {
        const current = get().progressSeen;
        const fresh = [...new Set(ids)].filter((id) => !current[list].includes(id));
        if (fresh.length === 0) return;
        const progressSeen = { ...current, [list]: [...current[list], ...fresh] };
        set({ progressSeen });
        void queueWrites((userId) => [preferencesUpsert(userId, preferencesFields({ progressSeen }))]);
      },
      setTrainerTips: (on) => {
        const current = get().progressSeen;
        const progressSeen = { ...current, tips: { on, at: Math.max(Date.now(), current.tips.at + 1) } };
        set({ progressSeen });
        void queueWrites((userId) => [preferencesUpsert(userId, preferencesFields({ progressSeen }))]);
      },

      // Rest day check-ins
      restCheckins: [],
      saveRestCheckin: (input) => {
        const before = get().restCheckins;
        const restCheckins = withRestCheckin(before, input, Date.now());
        if (restCheckins === before) return;
        const saved = restCheckinOn(restCheckins, input.day);
        set({ restCheckins });
        if (saved) void queueWrites((userId) => [restCheckinUpsert(userId, saved)]);
      },
      // Training days and days off
      daySchedule: EMPTY_DAY_SCHEDULE,
      logDay: (log) => {
        const daySchedule = withLog(get().daySchedule, { ...log, at: Date.now() });
        set({ daySchedule });
        void queueWrites((userId) => [preferencesUpsert(userId, preferencesFields({ daySchedule }))]);
      },
      setWorkoutDay: (mesoId, workoutId, weekday) => {
        const meso = get().mesocycles.find((m) => m.id === mesoId);
        if (!meso) return;
        const moved = setTrainingDay(meso, workoutId, weekday);
        get().updateMesocycle(mesoId, { workouts: moved.workouts, weekWorkouts: moved.weekWorkouts });
        const current = get().daySchedule;
        if (mesoId in current.since) return;
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const daySchedule = { ...current, since: { ...current.since, [mesoId]: today.getTime() } };
        set({ daySchedule });
        void queueWrites((userId) => [preferencesUpsert(userId, preferencesFields({ daySchedule }))]);
      },

      // UI
      hydrated: false,
      onboardingComplete: false,
      setOnboardingComplete: (val) => {
        set({ onboardingComplete: val });
        void queueWrites((userId) => [preferencesUpsert(userId, { onboarding_complete: val })]);
      },

      // Local-cache ownership
      cloudEpoch: 0,
      ownerId: null,
      setOwner: (id) => set({ ownerId: id }),
      recovery: null,
      setRecovery: (recovery) => set({ recovery }),
      clearUserData: () => {
        // Cancel any armed active-workout sync so a debounced write from the
        // previous session can't fire ~500ms later (and, on a shared device,
        // land against a newly signed-in user).
        if (activeWorkoutSyncTimer) {
          clearTimeout(activeWorkoutSyncTimer);
          activeWorkoutSyncTimer = null;
        }
        set({
          profile: null,
          mesocycles: [],
          activeWorkout: null,
          favoriteExercises: [],
          customSplits: [],
          customExercises: [],
          onboardingComplete: false,
          progressSeen: EMPTY_PROGRESS_SEEN,
          restCheckins: [],
          daySchedule: EMPTY_DAY_SCHEDULE,
          cloudEpoch: 0,
          ownerId: null,
          recovery: null,
        });
        clearLessonMemory();
        for (const reset of userDataResets) reset();
      },
    }),
    {
      name: "myoquant-store",
      version: 2,
      // v2: ranked goals. A saved profile without them reads as [goal]. Any other version passes through unchanged so
      // a bump never discards saved workouts ("couldn't be migrated").
      migrate: (persisted) => migrateProfileGoals(persisted) as AppState,
      // Saved progressSeen may predate a field or carry a retired one: read it through the same parser as the cloud.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppState>;
        return { ...current, ...p, progressSeen: p.progressSeen ? progressSeenFrom(p.progressSeen) : current.progressSeen,
          daySchedule: p.daySchedule ? dayScheduleFrom(p.daySchedule) : current.daySchedule };
      },
      storage: createJSONStorage(() => idbStorage),
      // Only persist user data: never functions, the static exercise catalog, or the
      // transient `hydrated` flag.
      partialize: (s) => ({
        profile: s.profile,
        mesocycles: s.mesocycles,
        activeWorkout: s.activeWorkout,
        favoriteExercises: s.favoriteExercises,
        customSplits: s.customSplits,
        customExercises: s.customExercises,
        onboardingComplete: s.onboardingComplete,
        progressSeen: s.progressSeen,
        restCheckins: s.restCheckins,
        daySchedule: s.daySchedule,
        ownerId: s.ownerId,
        cloudEpoch: s.cloudEpoch,
        recovery: s.recovery,
      }),
    }
  )
);

// Mesocycles and the in-progress workout replay their latest local value, so a
// send after a conflict refresh carries the merged data, not a stale snapshot.
setOutboxRowResolver((op) => {
  const state = useAppStore.getState();
  // Fail closed: replay live local state only when it provably belongs to the
  // op's user. Otherwise the queued payload is sent as captured.
  if (!state.ownerId || state.ownerId !== op.userId) return undefined;
  if (op.kind === "mesocycle.upsert") {
    const m = state.mesocycles.find((x) => x.id === op.key);
    return m ? mesocycleRow(op.userId, m) : undefined;
  }
  if (op.kind === "activeWorkout.upsert") return { user_id: op.userId, active_workout: liveWorkout(state.activeWorkout) };
  return undefined;
});

/** Store selector for one day's Rest day check-in (undefined until the lifter checks in that day). */
export const selectRestCheckin = (day: string) => (s: Pick<AppState, "restCheckins">): RestCheckin | undefined => restCheckinOn(s.restCheckins, day);
