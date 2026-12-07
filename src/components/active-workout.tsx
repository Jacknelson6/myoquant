"use client";

import { motion } from "framer-motion";
import { CalendarDays, X } from "lucide-react";
import { IconButton, StatusDot } from "@/components/ui";
import { barFill, spring } from "@/lib/motion";
import { WorkoutSummary } from "./workout-summary";
import { useWorkoutSession } from "./workout/use-workout-session";
import { sessionHeader, trainerCardIndex } from "./workout/flow";
import { WorkoutExerciseCard } from "./workout/exercise-card";
import { WorkoutOverlays } from "./workout/overlays";
import { WorkoutDock } from "./workout/dock";
import { SetInputAccessory } from "./workout/input-accessory";
import { useTrainerLesson } from "./trainer/use-trainer-lesson";

export function ActiveWorkout() {
  const session = useWorkoutSession();
  const { activeWorkout, activeMesocycle, isReview, currentWeek, dayNumber, remainingSets, overlay, setOverlay } = session;
  useTrainerLesson(isReview ? null : activeWorkout);

  if (!activeWorkout) return null;
  if (overlay?.kind === "summary") {
    return <WorkoutSummary workout={activeWorkout} week={currentWeek} onFinish={session.handleSaveAndFinish} />;
  }

  const mesoName = activeMesocycle?.name ?? "";
  const { allCompletedSets, allTotalSets } = session;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Sticky header: the same eyebrow and page title as every other screen, and an ember progress line. */}
      <div className="sticky top-0 z-10 bg-background/85 backdrop-blur-xl">
        <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-[max(env(safe-area-inset-top),16px)] desktop:px-0 desktop:pt-8">
          <div className="min-w-0 flex-1">
            <p
              className="flex items-center gap-2 truncate text-sm text-text-muted"
              title={`Week ${currentWeek} · Day ${dayNumber}${mesoName ? ` · ${mesoName}` : ""}`}
            >
              {sessionHeader(currentWeek, dayNumber)}
              {isReview && activeWorkout.completedAt
                ? ` · logged ${new Date(activeWorkout.completedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
                : ""}
              {isReview && <StatusDot tone="good">Completed</StatusDot>}
            </p>
            <h1 className="mt-0.5 line-clamp-2 text-title font-normal leading-tight tracking-[-0.02em]">{activeWorkout.name}</h1>
          </div>
          <div className="-mr-2 flex items-center">
            <IconButton
              label="Plan calendar"
              tone="subtle"
              onClick={() => setOverlay({ kind: "calendar" })}
              aria-expanded={overlay?.kind === "calendar"}
              aria-haspopup="dialog"
            >
              <CalendarDays size={20} aria-hidden="true" />
            </IconButton>
            <IconButton
              label={isReview ? "Close workout review" : remainingSets === 0 ? "Finish workout" : "End or discard workout"}
              tone="subtle"
              onClick={() => {
                if (isReview) session.cancelWorkout();
                else if (remainingSets === 0) session.handleEndWorkout();
                else setOverlay({ kind: "finishEarly" });
              }}
              aria-haspopup={!isReview && remainingSets > 0 ? "dialog" : undefined}
            >
              <X size={20} aria-hidden="true" />
            </IconButton>
          </div>
        </div>

        {/* Session progress */}
        <div className="flex items-center gap-3 px-4 pb-3 desktop:px-0">
          <div className="h-[2px] flex-1 overflow-hidden rounded-full bg-white/[0.08]">
            <motion.div
              className="h-full w-full origin-left bg-ember"
              initial={false}
              animate={barFill(allTotalSets > 0 ? allCompletedSets / allTotalSets : 0)}
              transition={spring.smooth}
            />
          </div>
          <span className="font-mono text-2xs tabular-nums text-text-muted">
            {allCompletedSets} / {allTotalSets} sets
          </span>
        </div>
      </div>

      {/* Exercise cards. Bottom padding clears the floating rest timer / finish bar. */}
      <div className="flex-1 space-y-3 px-4 pt-1 pb-[calc(12rem+env(safe-area-inset-bottom,0px))] desktop:px-0">
        {session.exercises.map((exercise, exerciseIdx) => (
          <WorkoutExerciseCard
            key={`${exercise.exerciseId}-${exerciseIdx}`}
            session={session}
            exerciseIdx={exerciseIdx}
            trainer={exerciseIdx === trainerCardIndex(false, session.firstIncompleteExIdx)}
          />
        ))}
      </div>

      <WorkoutOverlays session={session} />
      <WorkoutDock session={session} />
      {!session.isReview && <SetInputAccessory />}
    </div>
  );
}
