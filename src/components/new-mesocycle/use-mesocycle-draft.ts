"use client";

import { useMemo, useState } from "react";
import { useAppStore, type Mesocycle, type MuscleGroup, type MusclePriority } from "@/lib/store";
import type { SplitTemplate } from "@/lib/split-templates";
import * as D from "@/lib/training/draft";
import { useEffectiveLandmarks } from "@/components/use-landmarks";
import { useToast } from "@/components/toast";
import { getExerciseById } from "@/lib/exercises";
import { PRIORITY_CYCLE, TRAINING_DAY_OPTIONS } from "./labels";

export type PickerState =
  | { mode: "add"; dayId: string; muscle?: MuscleGroup }
  | { mode: "swap"; dayId: string; exerciseKey: string };

export interface ExerciseRef {
  dayId: string;
  exerciseKey: string;
}

const clampDays = (n: number | undefined, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n ?? 4)));

/**
 * The creation flow's state: the shared MesocycleDraft (every change goes through a draft.ts reducer)
 * plus UI-only state such as the open day, the exercise picker, confirm sheets and the dragged muscle.
 */
export function useMesocycleDraft(initial?: "auto" | "manual") {
  const profile = useAppStore((s) => s.profile);
  const landmarks = useEffectiveLandmarks();
  const favorites = useAppStore((s) => s.favoriteExercises);
  const createMesocycle = useAppStore((s) => s.createMesocycle);
  const { showUndoToast, showToast } = useToast();

  const autoDraft = () =>
    D.draftFromPriorities(
      // Every muscle starts at Train, so "Lay out my days" works at once; the lifter raises or skips from there.
      D.allMuscles("normal"),
      clampDays(profile?.availableDays, TRAINING_DAY_OPTIONS[0], TRAINING_DAY_OPTIONS[TRAINING_DAY_OPTIONS.length - 1]),
      D.DEFAULT_DURATION_WEEKS,
      { withExercises: false },
    );
  const manualDraft = () => D.emptyDraft(clampDays(profile?.availableDays, D.MIN_TRAINING_DAYS, D.MAX_TRAINING_DAYS));

  // Opened straight into a path from the page's chooser: start with that path's draft.
  const [draft, setDraft] = useState<D.MesocycleDraft | null>(() =>
    initial === "auto" ? autoDraft() : initial === "manual" ? manualDraft() : null,
  );
  const [expandedDayId, setExpandedDayId] = useState<string | null>(() => draft?.days[0]?.id ?? null);
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [exerciseMenu, setExerciseMenu] = useState<ExerciseRef | null>(null);
  const [confirmSkip, setConfirmSkip] = useState<MuscleGroup | null>(null);
  const [confirmUnassigned, setConfirmUnassigned] = useState(false);
  const [draggingMuscle, setDraggingMuscle] = useState<MuscleGroup | null>(null);

  const summary = useMemo(
    () => (draft ? D.draftSummary(draft, landmarks ?? undefined) : null),
    [draft, landmarks],
  );
  const volumeRows = useMemo(() => (summary ? D.muscleVolumeRows(summary.volume) : []), [summary]);

  const update = (fn: (d: D.MesocycleDraft) => D.MesocycleDraft) => setDraft((d) => (d ? fn(d) : d));

  function begin(next: D.MesocycleDraft) {
    setDraft(next);
    setExpandedDayId(next.days[0]?.id ?? null);
    setPicker(null);
    setExerciseMenu(null);
  }

  // ── Starting points ───────────────────────────────────────────────────────
  // Going back to the start and picking the same path again keeps the work done so far.

  function startAuto() {
    if (draft?.source === "auto") return;
    begin(autoDraft());
  }

  function startManual() {
    if (draft?.source === "manual") return;
    begin(manualDraft());
  }

  function startTemplate(template: SplitTemplate) {
    if (draft?.source === "template" && draft.templateId === template.id) return;
    begin(D.draftFromTemplate(template));
  }

  // ── Priorities (auto) ─────────────────────────────────────────────────────

  /** Moving a muscle to Skip asks first; every other tier applies at once. */
  function placeMuscle(muscle: MuscleGroup, priority: MusclePriority) {
    if (!draft || draft.musclePriorities[muscle] === priority) return;
    if (priority === "none") setConfirmSkip(muscle);
    else update((d) => D.setPriority(d, muscle, priority));
  }

  function cyclePriority(muscle: MuscleGroup) {
    if (!draft) return;
    const idx = PRIORITY_CYCLE.indexOf(draft.musclePriorities[muscle]);
    placeMuscle(muscle, PRIORITY_CYCLE[(idx + 1) % PRIORITY_CYCLE.length]);
  }

  function confirmSkipMuscle() {
    if (confirmSkip) update((d) => D.setPriority(d, confirmSkip, "none"));
    setConfirmSkip(null);
  }

  function setTrainingDays(count: number) {
    update((d) => D.setTrainingDays(d, count, favorites));
  }

  /**
   * Lays the priorities out on days, the builder's "day split" (muscles per day, exercises filled on the next
   * step). Days the lifter already edited by hand survive a second pass through the priorities.
   */
  function buildDaysFromPriorities() {
    if (!draft) return;
    const next = draft.days.some((d) => d.edited)
      ? D.resplit(draft, favorites, draft.trainingDays)
      : D.draftFromPriorities(draft.musclePriorities, draft.trainingDays, draft.durationWeeks, { name: draft.name, favoriteExerciseIds: favorites });
    // Ember makes sure every trained muscle can reach at least its minimum effective volume.
    begin(landmarks ? D.topUpToFloor(next, landmarks) : next);
  }

  const hasUnassigned = !!draft && Object.values(draft.musclePriorities).some((p) => p === "none");
  const hasAssigned = !!draft && Object.values(draft.musclePriorities).some((p) => p !== "none");

  // ── Removing, with undo ───────────────────────────────────────────────────
  // No confirm dialogs: a removal happens at once and a toast offers to put it back.

  function removeWithUndo(message: string, fn: (d: D.MesocycleDraft) => D.MesocycleDraft) {
    if (!draft) return;
    const before = draft;
    const next = fn(draft);
    if (next === draft) return;
    setDraft(next);
    showUndoToast(message, () => setDraft(before), 6000);
  }

  function removeExercise(dayId: string, key: string) {
    const ex = draft?.days.find((d) => d.id === dayId)?.exercises.find((e) => e.key === key);
    const name = ex ? getExerciseById(ex.exerciseId)?.name ?? "exercise" : "exercise";
    removeWithUndo(`Removed ${name}`, (d) => D.removeExercise(d, dayId, key));
  }

  function removeDay(dayId: string) {
    if (!draft) return;
    const i = draft.days.findIndex((d) => d.id === dayId);
    const label = i >= 0 ? D.dayLabels(draft.days)[i] : "day";
    removeWithUndo(`Removed ${label}`, (d) => D.removeDay(d, dayId));
  }

  /**
   * An add or swap into a muscle's full session takes sets from its other exercises (draft.ts fitSession).
   * Say so, so a stepper that dropped is never a surprise.
   */
  function changeAndNote(dayId: string, fn: (d: D.MesocycleDraft) => D.MesocycleDraft, exceptKey?: string) {
    if (!draft) return;
    const next = fn(draft);
    if (next === draft) return;
    setDraft(next);
    const before = draft.days.find((d) => d.id === dayId)?.exercises ?? [];
    const after = next.days.find((d) => d.id === dayId)?.exercises ?? [];
    const trimmed = before.filter((e) => e.key !== exceptKey && (after.find((x) => x.key === e.key)?.sets ?? e.sets) < e.sets);
    if (trimmed.length > 0) {
      const names = trimmed.map((e) => getExerciseById(e.exerciseId)?.name ?? "exercise");
      showToast(`${trimmed[0].muscle} is full: ${names.join(" and ")} ${names.length === 1 ? "drops" : "drop"} a set`, "success");
    }
  }

  // ── Create ────────────────────────────────────────────────────────────────

  /** Creates the Mesocycle. Returns it, or the first plain-English issue when the draft is not ready. */
  function create(): { mesocycle: Mesocycle } | { error: string } {
    if (!draft) return { error: "Choose how to start first." };
    if (!profile) return { error: "Finish your profile before creating a plan." };
    try {
      const mesocycle = D.draftToMesocycle(draft, landmarks ?? profile.volumeLandmarks, Date.now());
      createMesocycle(mesocycle);
      return { mesocycle };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Something went wrong creating the plan." };
    }
  }

  return {
    draft,
    summary,
    volumeRows,
    hasProfile: !!profile,
    availableDays: profile?.availableDays,
    hasUnassigned,
    hasAssigned,

    startAuto,
    startManual,
    startTemplate,

    placeMuscle,
    cyclePriority,
    confirmSkip,
    setConfirmSkip,
    confirmSkipMuscle,
    confirmUnassigned,
    setConfirmUnassigned,
    draggingMuscle,
    setDraggingMuscle,
    setTrainingDays,
    buildDaysFromPriorities,

    expandedDayId,
    setExpandedDayId,
    picker,
    setPicker,
    exerciseMenu,
    setExerciseMenu,

    renameDay: (dayId: string, name: string) => update((d) => D.renameDay(d, dayId, name)),
    setDayWeekday: (dayId: string, weekday: number) => update((d) => D.setDayWeekday(d, dayId, weekday)),
    addDay: () => update((d) => D.addDay(d)),
    /** A new day already holding an exercise for each muscle given (the short ones on a crowded week); returns its id. */
    addDayFor: (muscles: MuscleGroup[]): string | null => {
      if (!draft) return null;
      const added = D.addDay(draft);
      if (added === draft) return null;
      const dayId = added.days[added.days.length - 1].id;
      setDraft(muscles.reduce((d, m) => D.toggleDayMuscle(d, dayId, m), added));
      return dayId;
    },
    removeDay,
    toggleMuscle: (dayId: string, muscle: MuscleGroup) => {
      const removing = draft?.days.find((d) => d.id === dayId)?.exercises.some((e) => e.muscle === muscle);
      if (removing) removeWithUndo(`Removed ${muscle}`, (d) => D.toggleDayMuscle(d, dayId, muscle));
      else update((d) => D.toggleDayMuscle(d, dayId, muscle));
    },
    addExercise: (dayId: string, exerciseId: string, muscle: MuscleGroup) =>
      changeAndNote(dayId, (d) => D.addExercise(d, dayId, exerciseId, muscle)),
    removeExercise,
    swapExercise: (dayId: string, key: string, exerciseId: string, muscle?: MuscleGroup) =>
      changeAndNote(dayId, (d) => D.swapExercise(d, dayId, key, exerciseId, muscle), key),
    moveExercise: (dayId: string, key: string, toIndex: number) => update((d) => D.moveExercise(d, dayId, key, toIndex)),
    setSets: (dayId: string, key: string, sets: number) => update((d) => D.setExerciseSets(d, dayId, key, sets)),
    fillEmptyDays: () => update((d) => D.fillEmptyDays(d, favorites)),

    setName: (name: string) => update((d) => D.setName(d, name)),
    setDuration: (weeks: number) => update((d) => D.setDuration(d, weeks)),
    create,
  };
}

export type MesocycleDraftState = ReturnType<typeof useMesocycleDraft>;
