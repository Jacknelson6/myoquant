"use client";

import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";
import dynamic from "next/dynamic";
import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { EmberIcon } from "@/components/rewards/ember-icon";
import { useAppStore } from "@/lib/store";
import { getExerciseById } from "@/lib/exercises";
import { estimate1RM, isLoggedSet } from "@/lib/workout-stats";
import { EmptyState, StatusDot } from "@/components/ui";
import { cn } from "@/lib/utils";
import { expandCollapse } from "@/lib/motion";

// The chart library loads only when a lift is expanded.
const LiftTrendChart = dynamic(() => import("./exercise-progress-chart").then((m) => m.LiftTrendChart), { ssr: false });

interface ExerciseRecord {
  id: string;
  name: string;
  muscle: string;
  sessions: number;
  bestWeight: number;
  bestReps: number;
  e1rm: number;
  lastDate: number;
  history: { date: number; weight: number; reps: number; e1rm: number }[];
}

export function ExerciseProgress() {
  const router = useRouter();
  const mesocycles = useAppStore((s) => s.mesocycles);
  const customExercises = useAppStore((s) => s.customExercises);
  const weightUnit = useAppStore((s) => s.profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const exercises = useMemo(() => {
    const map = new Map<string, ExerciseRecord>();

    function processExercises(exercises: typeof mesocycles[0]["workouts"][0]["exercises"], completedAt: number) {
      for (const ex of exercises) {
        const completedSets = ex.sets.filter(isLoggedSet);
        if (completedSets.length === 0) continue;

        // Resolve via the reactive store selection too, the module-global
        // custom-exercise lookup registers in an effect after this render.
        const exercise =
          getExerciseById(ex.exerciseId) ??
          customExercises.find((e) => e.id === ex.exerciseId);
        if (!exercise) continue;

        // Session best = the set with the highest estimated 1RM (not the
        // heaviest weight, a heavy single can understate a rep PR).
        const scored = completedSets.map((s) => ({
          set: s,
          e1rm: estimate1RM(s.weight, s.reps),
        }));
        // Bodyweight sets have no 1RM estimate, so more reps breaks the tie.
        const best = scored.reduce((a, b) => (b.e1rm > a.e1rm || (b.e1rm === a.e1rm && b.set.reps > a.set.reps) ? b : a));
        const bestSet = best.set;
        const e1rm = best.e1rm;

        const existing = map.get(ex.exerciseId);
        const historyEntry = {
          date: completedAt,
          weight: bestSet.weight,
          reps: bestSet.reps,
          e1rm,
        };

        if (existing) {
          existing.sessions++;
          existing.history.push(historyEntry);
          if (e1rm > existing.e1rm || (e1rm === 0 && existing.e1rm === 0 && bestSet.reps > existing.bestReps)) {
            existing.bestWeight = bestSet.weight;
            existing.bestReps = bestSet.reps;
            existing.e1rm = e1rm;
          }
          if (completedAt > existing.lastDate) {
            existing.lastDate = completedAt;
          }
        } else {
          map.set(ex.exerciseId, {
            id: ex.exerciseId,
            name: exercise.name,
            muscle: exercise.primaryMuscle,
            sessions: 1,
            bestWeight: bestSet.weight,
            bestReps: bestSet.reps,
            e1rm,
            lastDate: completedAt,
            history: [historyEntry],
          });
        }
      }
    }

    for (const meso of mesocycles) {
      const hasHistory = (meso.completedWorkouts ?? []).length > 0;

      if (hasHistory) {
        // Use completedWorkouts as the single source of truth
        for (const record of meso.completedWorkouts!) {
          processExercises(record.exercises, record.completedAt);
        }
      } else {
        // Fallback for older mesocycles without completedWorkouts
        for (const workout of meso.workouts) {
          if (!workout.completed || !workout.completedAt) continue;
          processExercises(workout.exercises, workout.completedAt);
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => b.lastDate - a.lastDate);
  }, [mesocycles, customExercises]);

  if (exercises.length === 0) {
    return (
      <EmptyState art={<EmberIcon name="workout" size={36} />} title="No lifts yet" body="Your lifts show up after your first workout."
        action={{ label: "Start a workout", onClick: () => router.push("/workout") }} />
    );
  }

  return (
    <div className="space-y-2">
      {exercises.map((ex) => {
        const isExpanded = expandedId === ex.id;
        const sortedHistory = [...ex.history].sort((a, b) => a.date - b.date);
        // PR = strictly beats every earlier session (running max), so merely
        // tying the best doesn't badge every repeat session.
        let runningMax = 0;
        let runningReps = 0;
        const prFlags = sortedHistory.map((h) => {
          // Bodyweight sessions (no added load) set a PR by beating the most reps.
          if (h.e1rm === 0) {
            const pr = h.reps > runningReps;
            if (pr) runningReps = h.reps;
            return pr;
          }
          const pr = h.e1rm > runningMax;
          if (pr) runningMax = h.e1rm;
          return pr;
        });

        return (
          <div key={ex.id} className="card-flat overflow-hidden">
            <button
              type="button"
              onClick={() => setExpandedId(isExpanded ? null : ex.id)}
              aria-expanded={isExpanded}
              aria-label={`${ex.name}, ${isExpanded ? "collapse" : "expand"} history`}
              className="flex min-h-[56px] w-full items-center gap-3 px-4 py-3 transition-colors active:bg-surface-hover/50"
            >
              {/* Exercise info */}
              <div className="flex-1 min-w-0 text-left">
                <p className="text-sm font-medium truncate">{ex.name}</p>
                <p className="text-xs text-text-muted">
                  {ex.muscle} · {ex.sessions} session{ex.sessions !== 1 ? "s" : ""}
                </p>
              </div>

              {/* Best set */}
              <p className="shrink-0 whitespace-nowrap text-right tabular-nums" aria-label={`Best ${ex.bestWeight} ${weightUnit} for ${ex.bestReps} reps`}>
                <span className="num-display text-base">{ex.bestWeight}</span>
                <span className="text-xs text-text-muted"> {weightUnit} × {ex.bestReps}</span>
              </p>

              <ChevronDown
                size={16}
                aria-hidden="true"
                className={cn(
                  "ml-1 shrink-0 text-text-muted transition-transform duration-200 ease-out",
                  isExpanded && "rotate-180"
                )}
              />
            </button>

            <AnimatePresence>
              {isExpanded && (
                <motion.div
                  {...expandCollapse}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 border-t border-border">
                    <div className="pt-3">
                      <LiftTrendChart exerciseId={ex.id} />
                    </div>
                    {ex.e1rm > 0 && (
                      <p className="mt-2 text-xs text-text-muted">
                        Estimated 1-rep max <span className="font-medium tabular-nums text-foreground">{ex.e1rm} {weightUnit}</span>
                      </p>
                    )}

                    {/* Session history */}
                    <div className="mt-3 space-y-1.5 border-t border-border pt-3">
                      {sortedHistory.map((h, i) => {
                        const isPR = prFlags[i];
                        return (
                          <div key={i} className="flex items-center justify-between text-xs">
                            <span className="text-text-muted tabular-nums">
                              {new Date(h.date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="tabular-nums">{h.weight} {weightUnit} × {h.reps}</span>
                              {isPR ? (
                                <StatusDot tone="accent" className="w-[84px] whitespace-nowrap">New best</StatusDot>
                              ) : (
                                <span className="w-[84px]" aria-hidden="true" />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}
