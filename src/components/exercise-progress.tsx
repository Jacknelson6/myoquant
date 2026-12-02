"use client";

import { useState, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown, Dumbbell } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { getExerciseById } from "@/lib/exercises";
import { estimate1RM, isLoggedSet } from "@/lib/workout-stats";
import { StatusDot } from "@/components/ui";
import { cn } from "@/lib/utils";
import { spring } from "@/lib/motion";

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
  const mesocycles = useAppStore((s) => s.mesocycles);
  const customExercises = useAppStore((s) => s.customExercises);
  const weightUnit = useAppStore((s) => s.profile?.weightUnit ?? "lbs");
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
      <div className="card p-6 text-center">
        <Dumbbell size={28} className="mx-auto mb-3 text-text-muted opacity-50" aria-hidden="true" />
        <p className="text-sm text-text-muted">No exercise data yet</p>
        <p className="text-xs text-text-muted mt-1">Complete workouts to track progression</p>
      </div>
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
              className="w-full flex items-center gap-3 px-4 py-3 min-h-[56px] active:bg-surface-hover/50 transition-colors"
            >
              {/* Exercise info */}
              <div className="flex-1 min-w-0 text-left">
                <p className="text-sm font-medium truncate">{ex.name}</p>
                <p className="text-xs text-text-muted">
                  {ex.muscle} · {ex.sessions} session{ex.sessions !== 1 ? "s" : ""}
                </p>
              </div>

              {/* Best set */}
              <div className="text-right shrink-0">
                <p className="num-display text-base tabular-nums">{ex.bestWeight} <span className="text-xs text-text-muted">{weightUnit}</span></p>
                <p className="text-xs text-text-muted tabular-nums">× {ex.bestReps} reps</p>
              </div>

              <ChevronDown
                size={14}
                aria-hidden="true"
                className={cn(
                  "text-text-muted shrink-0 transition-transform",
                  isExpanded && "rotate-180"
                )}
              />
            </button>

            <AnimatePresence>
              {isExpanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={spring.snappy}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 border-t border-border">
                    {/* e1RM highlight: inline emphasis, no nested surface */}
                    <div className="mt-3 mb-3">
                      <p className="text-sm">
                        {ex.e1rm > 0 ? (
                          <>
                            <span className="text-text-muted">Estimated max for 1 rep: </span>
                            <span className="font-medium tabular-nums">{ex.e1rm} {weightUnit}</span>
                          </>
                        ) : (
                          <>
                            <span className="text-text-muted">Best: </span>
                            <span className="font-medium tabular-nums">{ex.bestReps} reps, no added weight</span>
                          </>
                        )}
                      </p>
                    </div>
                    {ex.e1rm > 0 && (
                      <p className="mb-3 -mt-1 text-xs text-text-muted">
                        Worked out from your best set, so you never have to test a true max. If this number climbs, you are getting stronger.
                      </p>
                    )}

                    {/* Session history */}
                    <div className="space-y-1.5 pt-2 border-t border-border">
                      {sortedHistory.map((h, i) => {
                        const isPR = prFlags[i];
                        return (
                          <div key={i} className="flex items-center justify-between text-xs">
                            <span className="text-text-muted tabular-nums">
                              {new Date(h.date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="tabular-nums">{h.weight} {weightUnit} × {h.reps}</span>
                              <span className="text-text-muted tabular-nums w-[72px] text-right" title="Estimated 1-rep max">{h.e1rm > 0 ? `≈1RM ${h.e1rm}` : ""}</span>
                              {isPR ? (
                                <StatusDot tone="accent" className="w-[72px]">New best</StatusDot>
                              ) : (
                                <span className="w-[72px]" aria-hidden="true" />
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
