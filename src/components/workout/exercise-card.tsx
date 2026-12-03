"use client";

import { MoreVertical, History } from "lucide-react";
import type { WorkoutSet } from "@/lib/store";
import { getExerciseById } from "@/lib/exercises";
import { formatWeight, repRangeFor } from "@/lib/training/engine/progression";
import { IconButton, StatusDot } from "@/components/ui";
import { SetRow } from "./set-row";
import { CoachLine, FirstExposureNote, PainNotice, RepsLeftQuestion, StimulusQuestion } from "./coaching";
import { effortLabel, skipped } from "./flow";
import type { WorkoutSession } from "./use-workout-session";

// --- Mini summary for completed exercises ---
function ExerciseMiniSummary({ sets, unit }: { sets: WorkoutSet[]; unit: string }) {
  const completedSets = sets.filter((s) => s.completed);
  if (sets.length === 0 || completedSets.length !== sets.length) return null;
  const logged = completedSets.filter((s) => s.reps > 0);
  if (logged.length === 0) return <p className="mt-1 text-xs text-text-muted">Skipped</p>;
  const avgWeight = Math.round((logged.reduce((sum, s) => sum + s.weight, 0) / logged.length) * 10) / 10;
  const avgReps = Math.round(logged.reduce((sum, s) => sum + s.reps, 0) / logged.length);
  return (
    <p className="mt-1 text-xs text-text-muted tabular-nums">
      {logged.length} of {sets.length} sets · avg {avgWeight > 0 ? `${avgWeight} ${unit}` : "bodyweight"} × {avgReps}
    </p>
  );
}

/** One exercise in the live workout: its header, coaching lines, set rows and the questions after its last set. */
export function WorkoutExerciseCard({ session, exerciseIdx }: { session: WorkoutSession; exerciseIdx: number }) {
  const {
    exercises, weightUnit, isReview, currentWeek, weekRIR, sessionKey, firstIncompleteExIdx,
    touched, nudges, shakeWeightKey, shakeRepsKey, skippedLeft, reopenedLeft, stimDraft, exerciseRefs,
  } = session;
  const exercise = exercises[exerciseIdx];
  const exData = getExerciseById(exercise.exerciseId);
  if (!exData) return null;

  const allSetsComplete = exercise.sets.length > 0 && exercise.sets.every((s) => s.completed);
  const isCurrentExercise = exerciseIdx === firstIncompleteExIdx;
  const currentSetIdx = isCurrentExercise && !isReview ? exercise.sets.findIndex((s) => !s.completed) : -1;
  const repRange = repRangeFor(exercise, exData);
  // Skipped lifts (every set zeroed) are not asked anything.
  const wasSkipped = skipped(exercise);
  const stimulusMuscle = session.stimulusHostMap.get(exerciseIdx);
  const exKey = session.exerciseKey(exercise.exerciseId);
  const effort = effortLabel(exercise.targetRIR ?? weekRIR);

  return (
    <div
      ref={(el) => {
        if (el) exerciseRefs.current.set(exerciseIdx, el);
      }}
      className="scroll-mt-20 px-4 pb-4 pt-4"
    >
      <p className="status-label text-text-muted">{exData.primaryMuscle}</p>

      {/* Exercise name, effort chip, actions */}
      <div className="flex items-start justify-between gap-2 pt-1">
        <div className="min-w-0 flex-1 pt-1">
          <h3 className="text-[17px] font-semibold leading-snug">{exData.name}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="text-xs capitalize text-text-muted">
              {exData.equipment}
              <span className="normal-case">
                {" "}
                · {repRange.min}-{repRange.max} reps
              </span>
            </p>
            {effort && !isReview && (
              <StatusDot tone="accent" className="normal-case tracking-normal text-xs">
                {effort}
              </StatusDot>
            )}
          </div>
          {!isReview && !exercise.painHold && exercise.targetReason && <CoachLine text={exercise.targetReason} />}
          <ExerciseMiniSummary sets={exercise.sets} unit={weightUnit} />
        </div>
        <div className="-mr-2 flex items-center">
          <IconButton
            label={`${exData.name} history`}
            tone="subtle"
            onClick={() => session.setOverlay({ kind: "history", exerciseId: exercise.exerciseId, name: exData.name })}
          >
            <History size={18} aria-hidden="true" />
          </IconButton>
          {!isReview && (
            <IconButton label={`${exData.name} options`} tone="subtle" onClick={() => session.setOverlay({ kind: "menu", exerciseIdx })}>
              <MoreVertical size={18} aria-hidden="true" />
            </IconButton>
          )}
        </div>
      </div>

      {!isReview && exercise.painHold && <PainNotice onSwap={() => session.setOverlay({ kind: "swap", exerciseIdx })} />}
      {!isReview && exercise.firstExposure && !exercise.sets[0]?.completed && (
        <FirstExposureNote min={repRange.min} max={repRange.max} targetRIR={exercise.targetRIR ?? weekRIR ?? 3} />
      )}

      {/* Quiet guidance, not a CTA */}
      {isCurrentExercise && !allSetsComplete && !isReview && (
        <p className="mt-2 flex items-center gap-2 text-xs text-text-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-accent-text motion-safe:animate-pulse" aria-hidden="true" />
          Muted numbers are your targets. Log a set to keep them.
        </p>
      )}

      {/* Column headers (unit stays visible after a value is typed) */}
      <div className="mt-3 grid grid-cols-[32px_minmax(0,1fr)_minmax(0,1fr)_44px] gap-2 pb-1.5 text-xs text-text-muted">
        <p className="text-center">Set</p>
        <p className="text-center">Weight ({weightUnit})</p>
        <p className="text-center">Reps</p>
        <p className="text-center">Log</p>
      </div>

      {/* Set rows */}
      <div className="space-y-1.5">
        {exercise.sets.map((set, setIdx) => {
          const wKey = `${exercise.exerciseId}-${setIdx}-w`;
          const rKey = `${exercise.exerciseId}-${setIdx}-r`;
          const hasWeight = set.weight > 0 || !!set.bodyweight;
          // Untouched suggested targets read as placeholders; typed and logged values in full foreground.
          // Any value the lifter has not typed or logged is a suggested target.
          const weightIsTarget = !set.completed && !touched.has(wKey) && hasWeight;
          const repsIsTarget = !set.completed && !touched.has(rKey) && set.reps > 0;
          const nudgeWeight = nudges[`${sessionKey}|${exercise.exerciseId}-${setIdx}`];
          return (
            <SetRow
              key={setIdx}
              index={setIdx}
              set={set}
              unit={weightUnit}
              current={setIdx === currentSetIdx}
              locked={isReview}
              weightIsTarget={weightIsTarget}
              repsIsTarget={repsIsTarget}
              weightPlaceholder={exercise.firstExposure && setIdx === 0 ? "Pick" : weightUnit}
              repsPlaceholder={`${repRange.min}-${repRange.max}`}
              shakeWeight={shakeWeightKey === `${exerciseIdx}-${setIdx}`}
              shakeReps={shakeRepsKey === `${exerciseIdx}-${setIdx}`}
              hint={nudgeWeight !== undefined ? `That looked easy. Try ${formatWeight(nudgeWeight, weightUnit)} on this set.` : undefined}
              onWeight={(v) => session.handleWeightInput(exerciseIdx, setIdx, v)}
              onReps={(v) => session.handleRepInput(exerciseIdx, setIdx, v)}
              onLog={() => (set.completed ? session.handleUncompleteSet(exerciseIdx, setIdx) : session.handleCompleteSet(exerciseIdx, setIdx))}
            />
          );
        })}

        {shakeWeightKey?.startsWith(`${exerciseIdx}-`) && (
          <p role="alert" className="pt-0.5 text-center text-xs text-danger">
            Enter a weight first. No added weight (bodyweight or empty machine)? Type 0.
          </p>
        )}
        {shakeRepsKey?.startsWith(`${exerciseIdx}-`) && (
          <p role="alert" className="pt-0.5 text-center text-xs text-danger">
            Enter how many reps you did.
          </p>
        )}
      </div>

      {/* After the last set: reps left (once per exercise), then the week 1 stimulus check. Neither blocks the next lift. */}
      {!isReview && allSetsComplete && !wasSkipped && (
        <>
          {!skippedLeft.has(exKey) && (
            <RepsLeftQuestion
              value={reopenedLeft.has(exKey) ? undefined : exercise.repsInReserve}
              suggested={Math.min(4, exercise.targetRIR ?? weekRIR ?? 2)}
              onPick={(reps) => session.pickRepsLeft(exerciseIdx, exercise.exerciseId, reps)}
              onReopen={() => session.reopenRepsLeft(exercise.exerciseId)}
              onDismiss={() => session.dismissRepsLeft(exercise.exerciseId)}
            />
          )}
          {currentWeek === 1 && stimulusMuscle && (
            <StimulusQuestion
              muscle={stimulusMuscle}
              saved={exercise.stimulus}
              draft={stimDraft[exKey] ?? {}}
              onChange={(next) => session.changeStimulus(exerciseIdx, exercise.exerciseId, next)}
            />
          )}
        </>
      )}
    </div>
  );
}
