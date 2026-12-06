"use client";

import dynamic from "next/dynamic";
import { useAppStore } from "@/lib/store";
import { getExerciseById } from "@/lib/exercises";
import { loadStepFor, repRangeFor } from "@/lib/training/engine/progression";
import { workoutsForWeek } from "@/lib/training/weeks";
import { Button, Sheet } from "@/components/ui";
import { DayPreviewSheet } from "../week-overview";
import { MesoCalendarGrid } from "./calendar-grid";
import { ExerciseHistoryList } from "./history-list";
import { ExerciseActionsList } from "./actions-list";
import { ExerciseFeedbackSheet, WorkoutFeedbackSheet } from "./sheets";
import { ExerciseSettingsSheet } from "./settings-sheet";
import type { WorkoutSession } from "./use-workout-session";

// The exercise picker (full library and search) loads when opened.
const ExercisePicker = dynamic(() => import("../exercise-picker").then((m) => m.ExercisePicker), { ssr: false });

/** Every sheet that can sit over the live workout. Which one is open comes from the session's `overlay`. */
export function WorkoutOverlays({ session }: { session: WorkoutSession }) {
  const { overlay, setOverlay, exercises, activeWorkout, activeMesocycle, allCompletedSets, remainingSets, weightUnit } = session;
  const addSet = useAppStore((s) => s.addSetToActiveExercise);
  const removeSet = useAppStore((s) => s.removeSetFromActiveExercise);
  const skipExercise = useAppStore((s) => s.skipActiveExercise);
  const removeExercise = useAppStore((s) => s.removeActiveExercise);
  const reorder = useAppStore((s) => s.reorderActiveExercise);
  if (!activeWorkout) return null;

  const close = () => setOverlay(null);
  const kind = overlay?.kind;
  const menuIdx = overlay?.kind === "menu" ? overlay.exerciseIdx : null;
  const deleteIdx = overlay?.kind === "delete" ? overlay.exerciseIdx : null;
  const swapIdx = overlay?.kind === "swap" ? overlay.exerciseIdx : null;
  const switchTo = overlay?.kind === "switch" ? overlay : null;
  const previewAt = overlay?.kind === "preview" ? overlay : null;
  const previewWorkout = previewAt && activeMesocycle ? workoutsForWeek(activeMesocycle, previewAt.weekNum)[previewAt.dayIdx] : undefined;
  const settingsEx = overlay?.kind === "settings" ? exercises[overlay.exerciseIdx] : undefined;
  const settingsData = settingsEx ? getExerciseById(settingsEx.exerciseId) : undefined;
  const swapMuscle = swapIdx !== null ? getExerciseById(exercises[swapIdx]?.exerciseId ?? "")?.primaryMuscle : undefined;
  const nameAt = (idx: number | null) => (idx === null ? undefined : getExerciseById(exercises[idx]?.exerciseId ?? "")?.name);
  const sets = (n: number) => `${n} set${n !== 1 ? "s" : ""}`;

  return (
    <>
      {/* Mesocycle calendar */}
      <Sheet
        open={kind === "calendar" && !!activeMesocycle}
        onClose={close}
        title="Plan"
        description="Tap any day to look at it. Ticks are done."
        subtext
      >
        {activeMesocycle && (
          <MesoCalendarGrid
            mesocycle={activeMesocycle}
            currentWorkoutId={activeWorkout.id}
            currentWeek={session.currentWeek}
            onPick={(dayIdx, weekNum) => {
              close();
              session.handleSwitchDay(dayIdx, weekNum);
            }}
          />
        )}
      </Sheet>

      {/* Read-only day preview (keeps the current workout intact) */}
      {previewAt && activeMesocycle && previewWorkout && (
        <DayPreviewSheet
          meso={activeMesocycle}
          workout={previewWorkout}
          dayNumber={previewAt.dayIdx + 1}
          week={previewAt.weekNum}
          onClose={close}
          onSwitch={() => setOverlay({ kind: "switch", dayIdx: previewAt.dayIdx, weekNum: previewAt.weekNum })}
        />
      )}

      {/* Discard-progress confirmation for calendar day switches */}
      <Sheet
        open={kind === "switch"}
        onClose={close}
        title="Leave this workout?"
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={close}>
              Stay
            </Button>
            <Button
              variant="danger"
              className="flex-1"
              onClick={() => {
                if (!switchTo) return;
                close();
                session.performSwitchDay(switchTo.dayIdx, switchTo.weekNum);
              }}
            >
              Discard and switch
            </Button>
          </div>
        }
      >
        <p className="text-base text-text-muted">
          {allCompletedSets > 0
            ? `Switching days discards the ${sets(allCompletedSets)} you've logged in this workout.`
            : "Switching days ends the workout in progress. Nothing has been logged yet."}
        </p>
      </Sheet>

      {/* End early: skip remaining and finish, or discard */}
      <Sheet
        open={kind === "finishEarly"}
        onClose={close}
        title={allCompletedSets === 0 ? "No sets logged yet" : "Finish early?"}
        footer={
          allCompletedSets === 0 ? (
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={close}>
                Keep going
              </Button>
              <Button variant="danger" className="flex-1" onClick={() => setOverlay({ kind: "discard" })}>
                Discard
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex gap-2">
                <Button variant="secondary" className="flex-1" onClick={close}>
                  Keep going
                </Button>
                <Button className="flex-1" onClick={session.finishNow}>
                  Finish now
                </Button>
              </div>
              <Button variant="ghost" block className="text-danger" onClick={() => setOverlay({ kind: "discard" })}>
                Discard workout
              </Button>
            </div>
          )
        }
      >
        <p className="text-base text-text-muted">
          {allCompletedSets === 0
            ? "Log at least one set to finish this workout, or discard it."
            : `${remainingSets} set${remainingSets !== 1 ? "s" : ""} left. They'll be saved as skipped.`}
        </p>
      </Sheet>

      {/* Discard workout confirmation */}
      <Sheet
        open={kind === "discard"}
        onClose={close}
        title="Discard this workout?"
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={close}>
              Keep workout
            </Button>
            <Button variant="danger" className="flex-1" onClick={session.discardWorkout}>
              Discard
            </Button>
          </div>
        }
      >
        <p className="text-base text-text-muted">
          {allCompletedSets > 0
            ? `The ${sets(allCompletedSets)} you've logged won't be saved. This can't be undone.`
            : "Nothing will be saved for this session."}
        </p>
      </Sheet>

      {/* Exercise history */}
      <Sheet
        open={kind === "history"}
        onClose={close}
        title={overlay?.kind === "history" ? overlay.name : undefined}
        description="Every time you've logged it"
        subtext
      >
        {overlay?.kind === "history" && <ExerciseHistoryList exerciseId={overlay.exerciseId} />}
      </Sheet>

      {/* Exercise actions */}
      <Sheet open={menuIdx !== null} onClose={close} title={nameAt(menuIdx)}>
        {menuIdx !== null && (
          <ExerciseActionsList
            exerciseIdx={menuIdx}
            totalExercises={session.totalExercises}
            canRemoveSet={(exercises[menuIdx]?.sets.length ?? 0) > 1}
            onClose={close}
            onSwap={() => setOverlay({ kind: "swap", exerciseIdx: menuIdx })}
            onSettings={() => setOverlay({ kind: "settings", exerciseIdx: menuIdx })}
            onAddSet={() => addSet(menuIdx)}
            onRemoveSet={() => removeSet(menuIdx)}
            onSkip={() => skipExercise(menuIdx)}
            onMoveUp={() => reorder(menuIdx, "up")}
            onMoveDown={() => reorder(menuIdx, "down")}
            onDelete={() => setOverlay({ kind: "delete", exerciseIdx: menuIdx })}
          />
        )}
      </Sheet>

      {/* Rep range and weight step */}
      {settingsEx && overlay?.kind === "settings" && (
        <ExerciseSettingsSheet
          key={`${overlay.exerciseIdx}-${settingsEx.exerciseId}`}
          exerciseName={settingsData?.name ?? "Exercise"}
          unit={weightUnit}
          currentRange={repRangeFor(settingsEx, settingsData)}
          currentStep={settingsEx.loadStep ?? null}
          defaultStep={loadStepFor(settingsData, weightUnit)}
          onSave={(o) => session.saveExerciseSettings(overlay.exerciseIdx, o)}
          onClose={close}
        />
      )}

      {/* Swap picker (this session only) */}
      {swapIdx !== null && (
        <ExercisePicker
          key={swapIdx}
          open
          filterMuscle={swapMuscle}
          onClose={close}
          onSelect={(picked) => session.handleSwap(swapIdx, picked)}
        />
      )}

      {/* Remove from mesocycle confirmation */}
      <Sheet
        open={deleteIdx !== null}
        onClose={close}
        title="Remove from plan?"
        footer={
          <div className="space-y-2">
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={close}>
                Cancel
              </Button>
              <Button
                variant="danger"
                className="flex-1"
                onClick={() => {
                  if (deleteIdx !== null) removeExercise(deleteIdx);
                  close();
                }}
              >
                Remove
              </Button>
            </div>
            <Button
              variant="ghost"
              block
              onClick={() => deleteIdx !== null && setOverlay({ kind: "swap", exerciseIdx: deleteIdx })}
            >
              Swap it for this session instead
            </Button>
          </div>
        }
      >
        <p className="text-base text-text-muted">
          {deleteIdx !== null && (nameAt(deleteIdx) ?? "This exercise")} is removed from this day for every remaining week of the
          plan. This can&apos;t be undone.
        </p>
      </Sheet>

      {/* Exercise feedback */}
      <ExerciseFeedbackSheet
        key={overlay?.kind === "exerciseFeedback" ? `${overlay.exerciseIdx}-${overlay.name}` : "none"}
        open={kind === "exerciseFeedback"}
        exerciseName={overlay?.kind === "exerciseFeedback" ? overlay.name : ""}
        onSubmit={session.handleExerciseFeedbackSubmit}
        onClose={session.handleExerciseFeedbackDismiss}
      />

      {/* Workout feedback */}
      <WorkoutFeedbackSheet
        open={kind === "workoutFeedback"}
        derivedJoint={session.derivedJoint}
        onSubmit={session.handleWorkoutFeedbackSubmit}
        onClose={close}
      />

      {/* End workout confirmation */}
      <Sheet
        open={kind === "endConfirm"}
        onClose={close}
        title="End workout?"
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={close}>
              Keep going
            </Button>
            <Button variant="danger" className="flex-1" onClick={session.confirmEndWorkout}>
              End workout
            </Button>
          </div>
        }
      >
        <p className="text-base text-text-muted">
          {remainingSets} set{remainingSets !== 1 ? "s" : ""} left. End early anyway?
        </p>
      </Sheet>
    </>
  );
}
