"use client";

import { motion } from "framer-motion";
import { CalendarDays, X } from "lucide-react";
import { IconButton, StatusDot } from "@/components/ui";
import { spring } from "@/lib/motion";
import { WorkoutSummary } from "./workout-summary";
import { useWorkoutSession } from "./workout/use-workout-session";
import { sessionHeader, trainerCardIndex } from "./workout/flow";
import { WorkoutExerciseCard } from "./workout/exercise-card";
import { WorkoutOverlays } from "./workout/overlays";
import { WorkoutDock } from "./workout/dock";
import { SetInputAccessory } from "./workout/input-accessory";
import { TrainerBubbleSlot } from "./trainer/trainer";
import { useTrainerLesson } from "./trainer/use-trainer-lesson";

export function ActiveWorkout() {
  const session = useWorkoutSession();
  const { activeWorkout, activeMesocycle, isReview, currentWeek, dayNumber, remainingSets, overlay, setOverlay } = session;
  const lesson = useTrainerLesson(isReview ? null : activeWorkout);

  if (!activeWorkout) return null;
  if (overlay?.kind === "summary") {
    return <WorkoutSummary workout={activeWorkout} week={currentWeek} onFinish={session.handleSaveAndFinish} />;
  }

  const mesoName = activeMesocycle?.name ?? "";
  const { allCompletedSets, allTotalSets } = session;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Sticky header */}
      <div className="sticky top-0 z-10 border-b border-border bg-background/90 backdrop-blur-xl">
        <div className="flex items-center justify-between gap-2 px-4 pb-2.5 pt-[max(env(safe-area-inset-top),12px)]">
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              <h1 className="line-clamp-2 text-lg font-semibold leading-tight">{activeWorkout.name}</h1>
              {isReview && <StatusDot tone="good">Completed</StatusDot>}
            </div>
            <p
              className="truncate text-xs text-text-muted"
              title={`Week ${currentWeek} · Day ${dayNumber}${mesoName ? ` · ${mesoName}` : ""}`}
            >
              {sessionHeader(currentWeek, dayNumber)}
              {isReview && activeWorkout.completedAt
                ? ` · logged ${new Date(activeWorkout.completedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
                : ""}
            </p>
          </div>
          <IconButton
            label="Mesocycle calendar"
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
            className="-mr-2"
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

        {/* Session progress */}
        <div className="h-[2px] bg-white/[0.04]">
          <motion.div
            className="h-full bg-accent-text"
            animate={{ width: `${allTotalSets > 0 ? (allCompletedSets / allTotalSets) * 100 : 0}%` }}
            transition={spring.smooth}
          />
        </div>
      </div>

      {/* Exercise list. Bottom padding clears the floating rest timer / finish bar. */}
      <div className="flex-1 overflow-y-auto pb-[calc(10rem+env(safe-area-inset-bottom,0px))]">
        {/* The trainer's Lesson sits in the flow above the lifts, so it never covers a set row or the rest timer. */}
        <TrainerBubbleSlot concept={lesson.concept} onDismiss={lesson.dismiss} className="px-4 pt-3" />
        <div className="divide-y divide-border">
          {session.exercises.map((exercise, exerciseIdx) => (
            <WorkoutExerciseCard
              key={`${exercise.exerciseId}-${exerciseIdx}`}
              session={session}
              exerciseIdx={exerciseIdx}
              trainer={exerciseIdx === trainerCardIndex(!!lesson.concept, session.firstIncompleteExIdx)}
            />
          ))}
        </div>
      </div>

      <WorkoutOverlays session={session} />
      <WorkoutDock session={session} />
      {!session.isReview && <SetInputAccessory />}
    </div>
  );
}
