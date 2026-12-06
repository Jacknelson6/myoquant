"use client";

import dynamic from "next/dynamic";
import { ArrowDown, ArrowUp, ChevronRight, Minus, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { getExerciseById } from "@/lib/exercises";
import { MAX_SETS, MAX_TRAINING_DAYS, MIN_SETS } from "@/lib/training/draft";
import { Button, IconButton, Sheet } from "@/components/ui";
import { StepLayout } from "./step-layout";
import { plural } from "./labels";
import { DayCard } from "./day-card";
import type { MesocycleDraftState } from "./use-mesocycle-draft";

// The exercise picker (full library and search) loads when opened.
const ExercisePicker = dynamic(() => import("@/components/exercise-picker").then((m) => m.ExercisePicker), { ssr: false });

const SUBTITLES = {
  auto: "Your muscles are laid out across the week. Fill the days with exercises, then make any changes you like.",
  template: "Change anything you like: rename days, swap exercises or set the sets.",
  manual: "Name each day, add the muscles you want to train, then pick exercises.",
} as const;

function ExerciseMenu({ h }: { h: MesocycleDraftState }) {
  const ref = h.exerciseMenu;
  const day = ref ? h.draft?.days.find((d) => d.id === ref.dayId) : undefined;
  const idx = day && ref ? day.exercises.findIndex((e) => e.key === ref.exerciseKey) : -1;
  const ex = day && idx >= 0 ? day.exercises[idx] : undefined;
  const close = () => h.setExerciseMenu(null);

  return (
    <Sheet
      open={!!ex}
      onClose={close}
      title={ex ? getExerciseById(ex.exerciseId)?.name ?? "Exercise" : undefined}
      description={ex ? `${ex.muscle} · ${day?.name.trim() || "This day"}` : undefined}
    >
      {ex && day && (
        <div className="space-y-4">
          <div className="card-flat flex items-center justify-between px-4 py-2">
            <span className="text-sm">Sets per workout</span>
            <div className="flex items-center gap-1">
              <IconButton label="One set fewer" disabled={ex.sets <= MIN_SETS} onClick={() => h.setSets(day.id, ex.key, ex.sets - 1)} className="disabled:opacity-30">
                <Minus size={16} aria-hidden="true" />
              </IconButton>
              <span className="num-display w-10 text-center text-2xl" aria-live="polite">{ex.sets}</span>
              <IconButton label="One set more" disabled={ex.sets >= MAX_SETS} onClick={() => h.setSets(day.id, ex.key, ex.sets + 1)} className="disabled:opacity-30">
                <Plus size={16} aria-hidden="true" />
              </IconButton>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" disabled={idx === 0} onClick={() => h.moveExercise(day.id, ex.key, idx - 1)}>
              <ArrowUp size={16} aria-hidden="true" /> Move up
            </Button>
            <Button variant="secondary" disabled={idx === day.exercises.length - 1} onClick={() => h.moveExercise(day.id, ex.key, idx + 1)}>
              <ArrowDown size={16} aria-hidden="true" /> Move down
            </Button>
          </div>
          <Button
            variant="secondary"
            block
            onClick={() => { close(); h.setPicker({ mode: "swap", dayId: day.id, exerciseKey: ex.key }); }}
          >
            <RefreshCw size={16} aria-hidden="true" /> Swap exercise
          </Button>
          <Button variant="danger" block onClick={() => { h.removeExercise(day.id, ex.key); close(); }}>
            <Trash2 size={16} aria-hidden="true" /> Remove from day
          </Button>
        </div>
      )}
    </Sheet>
  );
}

/** Edit days and exercises. One implementation for every way of starting, built on the draft reducers. */
export function DaysStep({ h, onNext }: { h: MesocycleDraftState; onNext: () => void }) {
  const draft = h.draft!;
  const empty = draft.days.filter((d) => d.exercises.length === 0).length;
  // The coach can only fill a day from priorities; a hand-built draft has none.
  const canFill = empty > 0 && draft.source !== "manual";
  const totalExercises = draft.days.reduce((sum, d) => sum + d.exercises.length, 0);

  const picker = h.picker;
  const pickerDay = picker ? draft.days.find((d) => d.id === picker.dayId) : undefined;
  const swapping = picker?.mode === "swap" ? pickerDay?.exercises.find((e) => e.key === picker.exerciseKey) : undefined;

  return (
    <StepLayout
      title={draft.source === "manual" ? "Build your days" : "Your days"}
      subtitle={SUBTITLES[draft.source]}
      footer={
        <>
          {empty > 0 && (
            <p className="mb-2 text-center text-xs text-text-muted">
              {plural(empty, "day")} {empty === 1 ? "has" : "have"} no exercises yet.
            </p>
          )}
          <Button size="lg" block onClick={onNext} disabled={totalExercises === 0}>
            Review
            <ChevronRight size={16} aria-hidden="true" />
          </Button>
        </>
      }
    >
      {canFill && (
        <Button variant="secondary" block className="mb-4" onClick={h.fillEmptyDays}>
          <Sparkles size={16} aria-hidden="true" />
          {empty === draft.days.length ? "Fill my days with exercises" : `Fill ${plural(empty, "empty day")}`}
        </Button>
      )}

      <div className="space-y-3">
        {draft.days.map((day, i) => (
          <DayCard key={day.id} h={h} day={day} index={i} canRemove={draft.days.length > 1} />
        ))}
      </div>

      {draft.days.length < MAX_TRAINING_DAYS && (
        <button
          type="button"
          onClick={h.addDay}
          className="mt-3 flex min-h-[52px] w-full items-center justify-center gap-1.5 rounded-[20px] border border-dashed border-white/[0.16] text-sm text-text-muted active:scale-[0.98] pointer-fine:hover:text-foreground"
        >
          <Plus size={15} aria-hidden="true" />
          Add a day
        </button>
      )}

      <ExerciseMenu h={h} />

      {picker && pickerDay && (
        <ExercisePicker
          key={picker.mode === "swap" ? `swap-${picker.exerciseKey}` : `add-${picker.dayId}`}
          open
          mode={picker.mode}
          filterMuscle={swapping?.muscle ?? pickerDay.muscles[0]}
          excludeIds={pickerDay.exercises.map((e) => e.exerciseId)}
          onClose={() => h.setPicker(null)}
          onSelect={(picked) => {
            if (picker.mode === "swap") h.swapExercise(picker.dayId, picker.exerciseKey, picked.id, picked.primaryMuscle);
            else h.addExercise(picker.dayId, picked.id, picked.primaryMuscle);
          }}
        />
      )}
    </StepLayout>
  );
}
