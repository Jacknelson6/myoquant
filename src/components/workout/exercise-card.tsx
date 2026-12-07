"use client";

import { useState } from "react";
import { MoreVertical, History, MessageCircle } from "lucide-react";
import type { WorkoutSet } from "@/lib/store";
import { getExerciseById } from "@/lib/exercises";
import { formatWeight, repRangeFor } from "@/lib/training/engine/progression";
import { IconButton } from "@/components/ui";
import { SetRow } from "./set-row";
import { CoachSheet, FirstExposureNote, PainNotice, RepsLeftQuestion, StimulusQuestion } from "./coaching";
import { skipped, targetChip } from "./flow";
import type { WorkoutSession } from "./use-workout-session";
import { ExerciseDetailSheet } from "@/components/exercises/exercise-detail";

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
export function WorkoutExerciseCard({ session, exerciseIdx, trainer }: {
  session: WorkoutSession;
  exerciseIdx: number;
  /** This card may show the trainer beside its note (only one trainer is on screen at a time). */
  trainer: boolean;
}) {
  const {
    exercises, weightUnit, isReview, currentWeek, weekRIR, sessionKey, firstIncompleteExIdx,
    touched, typedKey, nudges, shakeWeightKey, shakeRepsKey, skippedLeft, reopenedLeft, exerciseRefs,
  } = session;
  const [coachOpen, setCoachOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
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
  const chip = targetChip(repRange, isReview ? undefined : exercise.targetRIR ?? weekRIR);
  const coachText = !isReview && !exercise.painHold ? exercise.targetReason : undefined;

  return (
    <section
      ref={(el) => {
        if (el) exerciseRefs.current.set(exerciseIdx, el);
      }}
      aria-label={exData.name}
      className="card scroll-mt-32 p-4"
    >
      {/* Muscle eyebrow, name (opens how-to), target line, actions */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-2xs uppercase tracking-[0.06em] text-text-muted">{exData.primaryMuscle}</p>
          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            aria-haspopup="dialog"
            aria-label={`How to do ${exData.name}`}
            className="mt-0.5 block max-w-full rounded-[4px] text-left text-lg font-normal leading-snug tracking-[-0.01em] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-accent-text pointer-fine:hover:text-white"
          >
            {exData.name}
          </button>
          <p className="mt-0.5 text-sm tabular-nums text-text-muted">{chip}</p>
          <ExerciseMiniSummary sets={exercise.sets} unit={weightUnit} />
        </div>
        <div className="-mr-2 -mt-1 flex items-center">
          {coachText && (
            <IconButton label={`Coach note for ${exData.name}`} tone="subtle" aria-haspopup="dialog" onClick={() => setCoachOpen(true)}>
              <MessageCircle size={18} className="text-ember" aria-hidden="true" />
            </IconButton>
          )}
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

      {!isReview && exercise.painHold && <PainNotice trainer={trainer} onSwap={() => session.setOverlay({ kind: "swap", exerciseIdx })} />}
      {!isReview && exercise.firstExposure && !exercise.sets[0]?.completed && (
        <FirstExposureNote trainer={trainer} min={repRange.min} max={repRange.max} targetRIR={exercise.targetRIR ?? weekRIR ?? 3} />
      )}

      {/* Set rows under quiet column labels */}
      <div className="mt-3 grid grid-cols-[32px_minmax(0,1fr)_minmax(0,1fr)_44px] gap-2 px-0.5 font-mono text-2xs uppercase tracking-[0.06em] text-text-muted" aria-hidden="true">
        <span className="text-center">Set</span>
        <span className="text-center">{weightUnit}</span>
        <span className="text-center">Reps</span>
        <span />
      </div>
      <div className="mt-1.5 space-y-1.5">
        {exercise.sets.map((set, setIdx) => {
          const wKey = typedKey(exercise.exerciseId, setIdx, "w");
          const rKey = typedKey(exercise.exerciseId, setIdx, "r");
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
              exerciseIdx={exerciseIdx}
              repsTyped={touched.has(rKey)}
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
              onLog={() => session.handleToggleSet(exerciseIdx, setIdx)}
            />
          );
        })}

        {shakeWeightKey?.startsWith(`${exerciseIdx}-`) && (
          <p role="alert" className="pt-0.5 text-center text-xs text-danger">
            Enter a weight. Bodyweight? Type 0.
          </p>
        )}
        {shakeRepsKey?.startsWith(`${exerciseIdx}-`) && (
          <p role="alert" className="pt-0.5 text-center text-xs text-danger">
            Enter your reps.
          </p>
        )}
      </div>

      {/* After the last set: reps left (once per exercise), then the week 1 effort and pump rows. Neither blocks the next lift. */}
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
              draft={session.stimulusDraft(exercise.exerciseId)}
              onPick={(field, value) => session.pickStimulus(exerciseIdx, exercise.exerciseId, exercise.stimulus, field, value)}
            />
          )}
        </>
      )}

      <ExerciseDetailSheet exercise={infoOpen ? exData : null} onClose={() => setInfoOpen(false)} />
      {coachText && <CoachSheet open={coachOpen} exerciseName={exData.name} text={coachText} onClose={() => setCoachOpen(false)} />}
    </section>
  );
}
