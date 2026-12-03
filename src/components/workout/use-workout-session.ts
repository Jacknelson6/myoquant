"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  useAppStore,
  type WorkoutSet,
  type WorkoutExercise,
  type ExerciseFeedback,
  type WorkoutFeedback,
  type Workout,
  type Exercise,
  type StimulusCheck,
} from "@/lib/store";
import { getExerciseById } from "@/lib/exercises";
import { currentTrainingWeek, workoutsForWeek } from "@/lib/training/weeks";
import { loadStepFor, repRangeFor } from "@/lib/training/engine/progression";
import { getRIRForWeek } from "@/lib/rir";
import { autoProgressionOn } from "@/lib/training/types";
import { useToast } from "@/components/toast";
import { defaultRestSeconds, type RestState } from "./rest-timer";
import { afterSetLogged, nextSetLabel, sessionJoint, skipped, stimulusHosts } from "./flow";
import { applyExerciseOverride, constrainRepRange, retargetForRange, type ExerciseOverride } from "./exercise-settings";

// The week a session is intended for is stamped onto the workout object when it
// starts, so it survives reloads (activeWorkout is persisted; viewingWeek is not).
export type WorkoutWithTargetWeek = Workout & { targetWeek?: number };

/** The one sheet or screen layered over the workout, if any. */
export type Overlay =
  | { kind: "calendar" }
  | { kind: "preview"; dayIdx: number; weekNum: number }
  | { kind: "switch"; dayIdx: number; weekNum: number }
  | { kind: "finishEarly" }
  | { kind: "discard" }
  | { kind: "endConfirm" }
  | { kind: "history"; exerciseId: string; name: string }
  | { kind: "menu"; exerciseIdx: number }
  | { kind: "settings"; exerciseIdx: number }
  | { kind: "swap"; exerciseIdx: number }
  | { kind: "delete"; exerciseIdx: number }
  | { kind: "exerciseFeedback"; exerciseIdx: number; name: string; fromEndFlow?: boolean }
  | { kind: "workoutFeedback" }
  | { kind: "summary" };

type Progression = { prevReps: number[]; prevWeight: number[]; suggestedReps: number[]; prevWeek: number; prevRIR: number };

/** Everything the live workout screen reads and does: the session, its coaching state, and every handler. */
export function useWorkoutSession() {
  const activeWorkout = useAppStore((s) => s.activeWorkout);
  const updateWorkoutSet = useAppStore((s) => s.updateWorkoutSet);
  const updateWorkoutExercise = useAppStore((s) => s.updateWorkoutExercise);
  const completeWorkout = useAppStore((s) => s.completeWorkout);
  const cancelWorkout = useAppStore((s) => s.cancelWorkout);
  const requestStart = useAppStore((s) => s.requestStart);
  const viewCompletedWorkout = useAppStore((s) => s.viewCompletedWorkout);
  const updateExerciseFeedback = useAppStore((s) => s.updateExerciseFeedback);
  const updateWorkoutFeedbackStore = useAppStore((s) => s.updateWorkoutFeedback);
  const setRepsInReserve = useAppStore((s) => s.setRepsInReserve);
  const setStimulus = useAppStore((s) => s.setStimulus);
  const weightUnit = useAppStore((s) => s.profile?.weightUnit ?? "kg");
  const autoProgression = useAppStore((s) => autoProgressionOn(s.profile));
  const updateMesocycle = useAppStore((s) => s.updateMesocycle);
  // Subscribe to the data, not the getter, otherwise week add/remove (and any
  // other mesocycle edit) never re-renders this component or the calendar grid.
  const activeMesocycle = useAppStore((s) => s.mesocycles.find((m) => m.active));
  const { showToast } = useToast();

  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [viewingWeek, setViewingWeek] = useState<number | null>(null);
  // Weight/reps required shake keys
  const [shakeWeightKey, setShakeWeightKey] = useState<string | null>(null);
  const [shakeRepsKey, setShakeRepsKey] = useState<string | null>(null);
  // Rest countdown, scoped to the session it started in (not persisted across reloads).
  const [rest, setRest] = useState<(RestState & { session: string; exerciseIdx: number }) | null>(null);
  // A rest length the user picked from the timer; wins over the per-exercise default this session.
  const [restPreset, setRestPreset] = useState<number | null>(null);
  // Inputs the user has typed into, so untouched suggested targets keep their muted look.
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  // "That looked easy" hints (set key -> suggested weight), shown once per set.
  const [nudges, setNudges] = useState<Record<string, number>>({});
  const nudgedRef = useRef<Set<string>>(new Set());
  // Reps-left questions the lifter skipped or wants to change; week 1 stimulus answers waiting for their second tap.
  const [skippedLeft, setSkippedLeft] = useState<Set<string>>(() => new Set());
  const [reopenedLeft, setReopenedLeft] = useState<Set<string>>(() => new Set());
  const [stimDraft, setStimDraft] = useState<Record<string, Partial<StimulusCheck>>>({});
  // Keyed by exerciseId (indexes shift on delete/reorder) and reset whenever a
  // different session starts (day switch / redo replace activeWorkout in place).
  const shownExerciseFeedbackRef = useRef<Set<string>>(new Set());
  const exerciseRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const exercises = useMemo(() => activeWorkout?.exercises ?? [], [activeWorkout?.exercises]);
  const totalExercises = exercises.length;
  const sessionKey = `${activeWorkout?.id ?? ""}-${activeWorkout?.startedAt ?? ""}`;
  const isReview = !!activeWorkout?.isReview;

  const computedWeek = useMemo(() => (activeMesocycle ? currentTrainingWeek(activeMesocycle) : 1), [activeMesocycle]);
  // Prefer the transient selection (instant header updates while browsing), then
  // the week stamped on the persisted workout (survives reloads), then the count.
  const targetWeek = (activeWorkout as WorkoutWithTargetWeek | null)?.targetWeek;
  const currentWeek = viewingWeek ?? targetWeek ?? computedWeek;
  const weekRIR = activeMesocycle ? getRIRForWeek(currentWeek, activeMesocycle.durationWeeks) : undefined;

  const dayNumber = useMemo(() => {
    if (!activeMesocycle || !activeWorkout) return 1;
    const idx = activeMesocycle.workouts.findIndex((w) => w.id === activeWorkout.id);
    return idx >= 0 ? idx + 1 : 1;
  }, [activeMesocycle, activeWorkout]);

  // Check if this workout was already completed this week
  const isAlreadyCompleted = useMemo(() => {
    if (!activeMesocycle || !activeWorkout) return false;
    return (activeMesocycle.completedWorkouts ?? []).some((cw) => cw.workoutId === activeWorkout.id && cw.week === currentWeek);
  }, [activeMesocycle, activeWorkout, currentWeek]);

  // Per-exercise progression suggestions from the previous week's data
  const exerciseProgression = useMemo(() => {
    const result = new Map<string, Progression>();
    if (!activeMesocycle || !activeWorkout) return result;
    const history = activeMesocycle.completedWorkouts ?? [];
    const prevWeekNum = currentWeek - 1;
    const currentRIR = weekRIR ?? 3;
    for (const ex of activeWorkout.exercises) {
      const prevRecord = [...history].reverse().find((cw) => cw.workoutId === activeWorkout.id && cw.week === prevWeekNum);
      if (!prevRecord) continue;
      const prevExercise = prevRecord.exercises.find((e) => e.exerciseId === ex.exerciseId);
      if (!prevExercise) continue;
      const completedSets = prevExercise.sets.filter((s) => s.completed && s.reps > 0);
      if (completedSets.length === 0) continue;
      const prevRIR = getRIRForWeek(prevWeekNum, activeMesocycle.durationWeeks);
      const rirDrop = prevRIR - currentRIR;
      const prevReps = completedSets.map((s) => s.reps);
      const prevWeight = completedSets.map((s) => s.weight);
      result.set(ex.exerciseId, { prevReps, prevWeight, suggestedReps: prevReps.map((r) => r + rirDrop), prevWeek: prevWeekNum, prevRIR });
    }
    return result;
  }, [activeMesocycle, activeWorkout, currentWeek, weekRIR]);

  useEffect(() => {
    shownExerciseFeedbackRef.current.clear();
  }, [activeWorkout?.id, activeWorkout?.startedAt]);

  // Exercises that arrive without sets get them from last week's numbers.
  useEffect(() => {
    if (!activeWorkout) return;
    activeWorkout.exercises.forEach((ex, idx) => {
      if (ex.sets.length === 0 && ex.targetSets > 0) {
        const prog = exerciseProgression.get(ex.exerciseId);
        const newSets: WorkoutSet[] = Array.from({ length: ex.targetSets }, (_, setIdx) => ({
          weight: prog?.prevWeight[setIdx] ?? 0,
          reps: prog?.suggestedReps[setIdx] ?? 0,
          completed: false,
          ...(prog && prog.prevWeight[setIdx] === 0 ? { bodyweight: true } : {}),
        }));
        updateWorkoutExercise(idx, { sets: newSets });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWorkout?.exercises.length]);

  const scrollToExercise = useCallback((exerciseIdx: number) => {
    const el = exerciseRefs.current.get(exerciseIdx);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const allCompletedSets = exercises.reduce((sum, ex) => sum + ex.sets.filter((s) => s.completed).length, 0);
  const allTotalSets = exercises.reduce((sum, ex) => sum + ex.sets.length, 0);
  // Header shows sets actually lifted; skipped sets (completed with 0 reps) don't count.
  const allLoggedSets = exercises.reduce((sum, ex) => sum + ex.sets.filter((s) => s.completed && s.reps > 0).length, 0);
  const remainingSets = allTotalSets - allCompletedSets;

  const exerciseKey = (exerciseId: string) => `${sessionKey}|${exerciseId}`;

  const markTouched = (key: string) =>
    setTouched((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });

  function startRest(exerciseIdx: number) {
    const now = Date.now();
    const seconds = restPreset ?? defaultRestSeconds(getExerciseById(exercises[exerciseIdx]?.exerciseId ?? ""));
    setRest({ startedAt: now, endsAt: now + seconds * 1000, session: sessionKey, exerciseIdx });
  }

  function clearNudge(exerciseIdx: number, setIdx: number) {
    const key = `${sessionKey}|${exercises[exerciseIdx].exerciseId}-${setIdx}`;
    setNudges((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function handleCompleteSet(exerciseIdx: number, setIdx: number) {
    const ex = exercises[exerciseIdx];
    const set = ex.sets[setIdx];
    const key = `${exerciseIdx}-${setIdx}`;
    // A weight must be entered before logging. 0 is allowed (bodyweight or a
    // machine with no added load) once typed in, so a blank field never logs.
    if (!set || (set.weight <= 0 && !set.bodyweight)) {
      setShakeWeightKey(key);
      setTimeout(() => setShakeWeightKey((k) => (k === key ? null : k)), 2500);
      return;
    }
    if (set.reps <= 0) {
      setShakeRepsKey(key);
      setTimeout(() => setShakeRepsKey((k) => (k === key ? null : k)), 2500);
      return;
    }

    updateWorkoutSet(exerciseIdx, setIdx, { completed: true, timestamp: Date.now() });
    clearNudge(exerciseIdx, setIdx);

    // Coach the sets still to do: fill them after a first set, or offer heavier after an easy one.
    const examData = getExerciseById(ex.exerciseId);
    const after = afterSetLogged({
      exercise: { ...ex, sets: ex.sets.map((s, i) => (i === setIdx ? { ...s, completed: true } : s)) },
      setIdx,
      range: repRangeFor(ex, examData),
      step: loadStepFor(examData, weightUnit, undefined, ex.loadStep),
      weekRIR,
      autoProgression,
      isTyped: (i, field) => touched.has(`${ex.exerciseId}-${i}-${field}`),
    });
    after.patches.forEach((p) => updateWorkoutSet(exerciseIdx, p.setIdx, p.patch));
    if (after.nudge) {
      const nudgeKey = `${sessionKey}|${ex.exerciseId}-${after.nudge.setIdx}`;
      if (!nudgedRef.current.has(nudgeKey)) {
        nudgedRef.current.add(nudgeKey);
        setNudges((prev) => ({ ...prev, [nudgeKey]: after.nudge!.weight }));
      }
    }

    // Rest before the next set, unless that was the last set of the session.
    if (remainingSets - 1 > 0) startRest(exerciseIdx);
    else setRest(null);

    const allSetsComplete = ex.sets.map((s, i) => (i === setIdx ? { ...s, completed: true } : s)).every((s) => s.completed);
    if (allSetsComplete) {
      if (!ex.feedback && !shownExerciseFeedbackRef.current.has(ex.exerciseId)) {
        shownExerciseFeedbackRef.current.add(ex.exerciseId);
        setOverlay({ kind: "exerciseFeedback", exerciseIdx, name: getExerciseById(ex.exerciseId)?.name ?? "Exercise" });
      }
      if (exerciseIdx < totalExercises - 1) setTimeout(() => scrollToExercise(exerciseIdx + 1), 400);
    }
  }

  /** Tapping a logged set's tick undoes it: the set goes back to editable, and its rest timer stops. */
  function handleUncompleteSet(exerciseIdx: number, setIdx: number) {
    updateWorkoutSet(exerciseIdx, setIdx, { completed: false, timestamp: undefined });
    setRest((r) => (r && r.exerciseIdx === exerciseIdx ? null : r));
  }

  function handleWeightInput(exerciseIdx: number, setIdx: number, value: string) {
    markTouched(`${exercises[exerciseIdx].exerciseId}-${setIdx}-w`);
    clearNudge(exerciseIdx, setIdx);
    if (value === "") {
      updateWorkoutSet(exerciseIdx, setIdx, { weight: 0, bodyweight: false });
      return;
    }
    const num = parseFloat(value);
    if (isNaN(num) || num < 0) return;
    // Typing 0 means "no added weight" and counts as a real entry.
    const patch = { weight: num, bodyweight: num === 0 };
    updateWorkoutSet(exerciseIdx, setIdx, patch);
    // Carry the weight to the sets still to do. Lighter sets keep their own lighter weight.
    // Correcting a set that is already logged changes only that set.
    const edited = exercises[exerciseIdx].sets[setIdx];
    if (edited?.completed) return;
    exercises[exerciseIdx].sets.forEach((s, i) => {
      if (i === setIdx || s.completed) return;
      if (s.target?.downSet && !edited?.target?.downSet) return;
      updateWorkoutSet(exerciseIdx, i, patch);
    });
  }

  function handleRepInput(exerciseIdx: number, setIdx: number, value: string) {
    markTouched(`${exercises[exerciseIdx].exerciseId}-${setIdx}-r`);
    const num = parseInt(value, 10);
    if (!isNaN(num) && num >= 0) updateWorkoutSet(exerciseIdx, setIdx, { reps: num });
    else if (value === "") updateWorkoutSet(exerciseIdx, setIdx, { reps: 0 });
  }

  // --- Reps left and stimulus questions (per exercise, after its last set) ---
  function pickRepsLeft(exerciseIdx: number, exerciseId: string, reps: number) {
    setRepsInReserve(exerciseIdx, reps);
    setReopenedLeft((prev) => {
      const next = new Set(prev);
      next.delete(exerciseKey(exerciseId));
      return next;
    });
  }
  const reopenRepsLeft = (exerciseId: string) => setReopenedLeft((prev) => new Set(prev).add(exerciseKey(exerciseId)));
  const dismissRepsLeft = (exerciseId: string) => setSkippedLeft((prev) => new Set(prev).add(exerciseKey(exerciseId)));
  function changeStimulus(exerciseIdx: number, exerciseId: string, next: Partial<StimulusCheck>) {
    if (next.challenge !== undefined && next.pump !== undefined) {
      setStimulus(exerciseIdx, { challenge: next.challenge, pump: next.pump });
    } else {
      setStimDraft((prev) => ({ ...prev, [exerciseKey(exerciseId)]: next }));
    }
  }

  // --- Finishing ---
  function handleEndWorkout() {
    for (let i = 0; i < exercises.length; i++) {
      const ex = exercises[i];
      const allComplete = ex.sets.length > 0 && ex.sets.every((s) => s.completed);
      // Skipped exercises have every set zeroed (0 weight × 0 reps), and real sets can't
      // be logged at 0 reps, so don't ask for pump/joint feedback on them.
      if (allComplete && !skipped(ex) && !ex.feedback && !shownExerciseFeedbackRef.current.has(ex.exerciseId)) {
        shownExerciseFeedbackRef.current.add(ex.exerciseId);
        setOverlay({ kind: "exerciseFeedback", exerciseIdx: i, name: getExerciseById(ex.exerciseId)?.name ?? "Exercise", fromEndFlow: true });
        return;
      }
    }
    if (remainingSets > 0) {
      setOverlay({ kind: "endConfirm" });
    } else {
      setRest(null);
      setOverlay({ kind: "workoutFeedback" });
    }
  }

  function confirmEndWorkout() {
    setRest(null);
    setOverlay({ kind: "workoutFeedback" });
  }

  /** "Finish now" from the early-finish sheet: skip what is left and go straight to the workout feedback. */
  function finishNow() {
    setRest(null);
    exercises.forEach((ex, exIdx) => {
      ex.sets.forEach((s, sIdx) => {
        if (!s.completed) updateWorkoutSet(exIdx, sIdx, { completed: true, reps: 0, weight: 0 });
      });
    });
    // Go straight to the workout feedback sheet. handleEndWorkout closes over
    // pre-update state (stale remainingSets > 0) and would show a spurious
    // "0 sets remaining" end confirmation.
    setOverlay({ kind: "workoutFeedback" });
  }

  function discardWorkout() {
    setOverlay(null);
    setRest(null);
    cancelWorkout();
  }

  function handleExerciseFeedbackSubmit(feedback: ExerciseFeedback) {
    if (overlay?.kind !== "exerciseFeedback") return;
    const { exerciseIdx, fromEndFlow } = overlay;
    updateExerciseFeedback(exerciseIdx, feedback);
    setOverlay(null);
    // Resume the end-workout flow so the next missing-feedback sheet (or the
    // workout feedback sheet) opens without another "Finish" tap. Safe with
    // the stale render closure: the just-answered exercise is already in
    // shownExerciseFeedbackRef, so the loop advances past it.
    if (fromEndFlow) handleEndWorkout();
  }

  function handleExerciseFeedbackDismiss() {
    if (overlay?.kind !== "exerciseFeedback") return;
    const { fromEndFlow } = overlay;
    setOverlay(null);
    if (fromEndFlow) handleEndWorkout();
  }

  function handleWorkoutFeedbackSubmit(feedback: WorkoutFeedback) {
    updateWorkoutFeedbackStore(feedback);
    setOverlay({ kind: "summary" });
  }

  function handleSaveAndFinish() {
    // Replace (not duplicate) an existing record for this workout+week, e.g.
    // redoing a completed day. Duplicates corrupt the count-based week math.
    if (activeWorkout && activeMesocycle) {
      const history = activeMesocycle.completedWorkouts ?? [];
      if (history.some((cw) => cw.workoutId === activeWorkout.id && cw.week === currentWeek)) {
        updateMesocycle(activeMesocycle.id, {
          completedWorkouts: history.filter((cw) => !(cw.workoutId === activeWorkout.id && cw.week === currentWeek)),
        });
      }
    }
    completeWorkout(currentWeek);
    setOverlay(null);
    // You land back on your week view; the next workout waits until you press Start.
    showToast("Workout saved", "success");
  }

  /** Review mode: start the viewed workout again on the same week, so it replaces that week's record. */
  function redoWorkout() {
    if (!activeWorkout) return;
    const workout = activeMesocycle ? workoutsForWeek(activeMesocycle, currentWeek).find((w) => w.id === activeWorkout.id) : undefined;
    if (workout) requestStart({ ...workout, targetWeek: currentWeek } as WorkoutWithTargetWeek);
  }

  // --- Calendar day switches ---
  // Perform a calendar day/week switch (after any needed confirmation).
  function performSwitchDay(dayIdx: number, weekNum: number) {
    if (!activeMesocycle) return;
    const workout = workoutsForWeek(activeMesocycle, weekNum)[dayIdx];
    if (!workout) return;
    setViewingWeek(weekNum);
    setRest(null);
    // Stamp the intended week so it survives reloads (activeWorkout is persisted).
    const stamped: WorkoutWithTargetWeek = { ...workout, targetWeek: weekNum };
    const completed = (activeMesocycle.completedWorkouts ?? []).find((cw) => cw.workoutId === workout.id && cw.week === weekNum);
    if (completed) viewCompletedWorkout(stamped, weekNum);
    else requestStart(stamped);
  }

  function handleSwitchDay(dayIdx: number, weekNum: number) {
    if (!activeWorkout || !activeMesocycle) return;
    const workout = workoutsForWeek(activeMesocycle, weekNum)[dayIdx];
    if (!workout) return;
    // Tapping the current in-progress day is a no-op, not a restart.
    if (!activeWorkout.isReview && workout.id === activeWorkout.id && weekNum === currentWeek) return;
    // During a live workout, tapping another day only previews it. Your logged
    // sets stay put; switching for real is a separate, confirmed choice.
    if (!activeWorkout.isReview) {
      setOverlay({ kind: "preview", dayIdx, weekNum });
      return;
    }
    performSwitchDay(dayIdx, weekNum);
  }

  // --- Exercise changes ---
  // Swap an exercise for this session only. Set count and logged sets stay; the
  // weights still to do are cleared because they belonged to the old lift.
  function handleSwap(exerciseIdx: number, next: Exercise) {
    const ex = exercises[exerciseIdx];
    if (!ex || next.id === ex.exerciseId) return;
    updateWorkoutExercise(exerciseIdx, {
      exerciseId: next.id,
      sets: ex.sets.map((s) => (s.completed ? s : { ...s, weight: 0, bodyweight: false, target: undefined })),
      engineNote: undefined,
      targetReason: undefined,
      // A new lift has no history here, so it starts like any first time: pick a weight.
      firstExposure: true,
      painHold: undefined,
      repsInReserve: undefined,
      stimulus: undefined,
      swapSuggested: false,
      suggestedWeight: undefined,
      feedback: undefined,
    });
    showToast(`Swapped to ${next.name} for this session`, "success");
  }

  /** Save a rep range / weight step: the plan (template and week overrides) for future sessions, and this session's exercise. */
  function saveExerciseSettings(exerciseIdx: number, override: ExerciseOverride) {
    const ex = exercises[exerciseIdx];
    if (!ex || !activeWorkout) return;
    const patch: Partial<WorkoutExercise> = {};
    if (override.repRange !== undefined) patch.repRange = override.repRange ? constrainRepRange(override.repRange) : undefined;
    if (override.loadStep !== undefined) patch.loadStep = override.loadStep ?? undefined;
    updateWorkoutExercise(exerciseIdx, patch);
    // The sets still to do follow the new range (and step) right away.
    if (override.repRange !== undefined || override.loadStep !== undefined) {
      const updated = { ...ex, ...patch };
      const examData = getExerciseById(ex.exerciseId);
      retargetForRange({
        sets: ex.sets,
        range: repRangeFor(updated, examData),
        step: loadStepFor(examData, weightUnit, undefined, updated.loadStep),
        isTyped: (i, field) => touched.has(`${ex.exerciseId}-${i}-${field}`),
      }).forEach((p) => updateWorkoutSet(exerciseIdx, p.setIdx, p.patch));
    }
    if (activeMesocycle) {
      const next = applyExerciseOverride(activeMesocycle, activeWorkout.id, ex.exerciseId, override);
      updateMesocycle(activeMesocycle.id, { workouts: next.workouts, weekWorkouts: next.weekWorkouts });
    }
    setOverlay(null);
    showToast("Saved. Future sessions use these.", "success");
  }

  return {
    // data
    activeWorkout, activeMesocycle, exercises, totalExercises, weightUnit, isReview, isAlreadyCompleted,
    currentWeek, weekRIR, dayNumber, sessionKey,
    allCompletedSets, allTotalSets, allLoggedSets, remainingSets,
    // derived
    // The week 1 stimulus check only feeds the weekly set decision, so it is skipped with progression off.
    stimulusHostMap: autoProgression ? stimulusHosts(exercises, getExerciseById) : new Map(),
    firstIncompleteExIdx: exercises.findIndex((ex) => ex.sets.some((s) => !s.completed)),
    derivedJoint: sessionJoint(exercises),
    restActive: !!rest && rest.session === sessionKey && remainingSets > 0 && !isReview,
    nextLabel: rest ? nextSetLabel(exercises, rest.exerciseIdx, weightUnit, (id) => getExerciseById(id)?.name) : undefined,
    // coaching state
    touched, nudges, shakeWeightKey, shakeRepsKey, skippedLeft, reopenedLeft, stimDraft, exerciseRefs,
    exerciseKey,
    // rest timer
    rest, setRest, setRestPreset,
    // overlay
    overlay, setOverlay,
    // handlers
    handleCompleteSet, handleUncompleteSet, handleWeightInput, handleRepInput,
    pickRepsLeft, reopenRepsLeft, dismissRepsLeft, changeStimulus,
    handleEndWorkout, confirmEndWorkout, finishNow, discardWorkout,
    handleExerciseFeedbackSubmit, handleExerciseFeedbackDismiss, handleWorkoutFeedbackSubmit,
    handleSaveAndFinish, redoWorkout, performSwitchDay, handleSwitchDay, handleSwap, saveExerciseSettings,
    cancelWorkout,
  };
}

export type WorkoutSession = ReturnType<typeof useWorkoutSession>;
