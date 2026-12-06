"use client";

import { useMemo, useState } from "react";
import { useAppStore, type Mesocycle, type MuscleGroup, type MusclePriority } from "@/lib/store";
import type { SplitTemplate } from "@/lib/split-templates";
import * as D from "@/lib/training/draft";
import { useEffectiveLandmarks } from "@/components/use-landmarks";
import { PRIORITY_CYCLE, TRAINING_DAY_OPTIONS } from "./labels";

export type PickerState =
  | { mode: "add"; dayId: string }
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

  const autoDraft = () =>
    D.draftFromPriorities(
      D.allMuscles("none"),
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
      : D.draftFromPriorities(draft.musclePriorities, draft.trainingDays, draft.durationWeeks, { withExercises: false, name: draft.name });
    begin(next);
  }

  const hasUnassigned = !!draft && Object.values(draft.musclePriorities).some((p) => p === "none");
  const hasAssigned = !!draft && Object.values(draft.musclePriorities).some((p) => p !== "none");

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
    addDay: () => update((d) => D.addDay(d)),
    removeDay: (dayId: string) => update((d) => D.removeDay(d, dayId)),
    toggleMuscle: (dayId: string, muscle: MuscleGroup) => update((d) => D.toggleDayMuscle(d, dayId, muscle)),
    addExercise: (dayId: string, exerciseId: string, muscle: MuscleGroup) => update((d) => D.addExercise(d, dayId, exerciseId, muscle)),
    removeExercise: (dayId: string, key: string) => update((d) => D.removeExercise(d, dayId, key)),
    swapExercise: (dayId: string, key: string, exerciseId: string, muscle?: MuscleGroup) =>
      update((d) => D.swapExercise(d, dayId, key, exerciseId, muscle)),
    moveExercise: (dayId: string, key: string, toIndex: number) => update((d) => D.moveExercise(d, dayId, key, toIndex)),
    setSets: (dayId: string, key: string, sets: number) => update((d) => D.setExerciseSets(d, dayId, key, sets)),
    fillEmptyDays: () => update((d) => D.fillEmptyDays(d, favorites)),

    setName: (name: string) => update((d) => D.setName(d, name)),
    setDuration: (weeks: number) => update((d) => D.setDuration(d, weeks)),
    create,
  };
}

export type MesocycleDraftState = ReturnType<typeof useMesocycleDraft>;
