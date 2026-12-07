"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check } from "lucide-react";
import { Button } from "@/components/ui";
import { RestTimer } from "./rest-timer";
import type { WorkoutSession } from "./use-workout-session";

/**
 * Bottom dock: rest timer while resting, finish actions once every set is done.
 * On phones it sits just above the tab bar (4rem bar + its bottom inset); on desktop the bar is a sidebar.
 */
export function WorkoutDock({ session }: { session: WorkoutSession }) {
  const { activeWorkout, isReview, isAlreadyCompleted, rest, restActive, nextLabel, overlay } = session;
  if (!activeWorkout) return null;
  const showFinishBar = (session.remainingSets === 0 || isReview) && overlay?.kind !== "exerciseFeedback";

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4rem+max(env(safe-area-inset-bottom),12px))] z-[var(--z-nav)] px-4 pb-2 pt-6 desktop:left-60 desktop:bottom-0 desktop:pb-[max(env(safe-area-inset-bottom),16px)]">
      <div className="pointer-events-auto mx-auto w-full max-w-md">
        <AnimatePresence mode="wait">
          {restActive && rest && !showFinishBar ? (
            <RestTimer
              key="rest"
              rest={rest}
              next={nextLabel}
              onChange={(r) => session.setRest((prev) => (prev ? { ...prev, ...r } : prev))}
              onSkip={() => session.setRest(null)}
              onPreset={(sec) => {
                session.setRestPreset(sec);
                session.setRest((prev) => (prev ? { ...prev, endsAt: prev.startedAt + sec * 1000 } : prev));
              }}
            />
          ) : showFinishBar ? (
            <motion.div
              key="finish"
              initial={{ y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 24, opacity: 0 }}
              transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
            >
              {isReview ? (
                <div className="flex flex-col gap-2">
                  <p className="flex items-center justify-center gap-2 text-sm text-text-muted">
                    <Check size={16} className="text-success" aria-hidden="true" />
                    {activeWorkout.completedAt
                      ? `Completed ${new Date(activeWorkout.completedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                      : "Workout completed"}
                  </p>
                  <Button variant="secondary" block onClick={session.redoWorkout}>
                    Redo workout
                  </Button>
                </div>
              ) : isAlreadyCompleted ? (
                <p className="card flex h-14 items-center justify-center gap-2 text-sm text-text-muted">
                  <Check size={18} className="text-success" aria-hidden="true" />
                  Workout completed
                </p>
              ) : (
                <Button variant="priority" size="lg" block onClick={session.handleEndWorkout}>
                  <Check size={20} aria-hidden="true" />
                  Finish workout
                </Button>
              )}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}
