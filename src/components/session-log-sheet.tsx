"use client";

import { useMemo } from "react";
import { useAppStore, type Mesocycle } from "@/lib/store";
import { getExerciseById } from "@/lib/exercises";
import { estimate1RM, isLoggedSet } from "@/lib/training/metrics";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";
import { EmptyState, Sheet } from "@/components/ui";
import { EmberIcon } from "@/components/rewards/ember-icon";

export interface SessionRef {
  workoutId: string;
  week: number;
  name: string;
}

/** Read-only look back at a finished Session: each exercise with its logged sets, PB marks and the note. */
export function SessionLogSheet({ meso, session, open, onClose }: { meso: Mesocycle; session: SessionRef | null; open: boolean; onClose: () => void }) {
  const mesocycles = useAppStore((s) => s.mesocycles);
  const customExercises = useAppStore((s) => s.customExercises);
  const unit = useAppStore((s) => s.profile?.weightUnit) ?? DEFAULT_WEIGHT_UNIT;

  const record = useMemo(
    () =>
      session
        ? [...(meso.completedWorkouts ?? [])]
            .filter((c) => c.workoutId === session.workoutId && c.week === session.week)
            .sort((a, b) => b.completedAt - a.completedAt)[0] ?? null
        : null,
    [meso.completedWorkouts, session]
  );

  const exercises = useMemo(() => {
    if (!record) return [];
    // Best estimated 1RM per exercise from every Session logged before this one.
    const priorBest = new Map<string, number>();
    for (const m of mesocycles) {
      for (const c of m.completedWorkouts ?? []) {
        if (c.completedAt >= record.completedAt) continue;
        for (const ex of c.exercises) {
          for (const set of ex.sets) {
            if (!isLoggedSet(set)) continue;
            const e = estimate1RM(set.weight, set.reps);
            if (e > (priorBest.get(ex.exerciseId) ?? 0)) priorBest.set(ex.exerciseId, e);
          }
        }
      }
    }
    return record.exercises
      .map((ex) => {
        const sets = ex.sets.filter(isLoggedSet);
        const before = priorBest.get(ex.exerciseId) ?? 0;
        let pbIdx = -1;
        let best = before;
        sets.forEach((set, i) => {
          const e = estimate1RM(set.weight, set.reps);
          if (before > 0 && e > best) {
            best = e;
            pbIdx = i;
          }
        });
        const name =
          getExerciseById(ex.exerciseId)?.name ??
          customExercises.find((c) => c.id === ex.exerciseId)?.name ??
          "Exercise";
        return { id: ex.exerciseId, name, sets, pbIdx };
      })
      .filter((ex) => ex.sets.length > 0);
  }, [record, mesocycles, customExercises]);

  const date = record
    ? new Date(record.completedAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })
    : undefined;
  const note = record?.feedback?.notes?.trim();

  return (
    <Sheet open={open} onClose={onClose} title={session?.name} description={date}>
      {!record || exercises.length === 0 ? (
        <EmptyState bare art={<EmberIcon name="workout" size={36} />} title="No sets logged" />
      ) : (
        <div className="space-y-5">
          {exercises.map((ex) => (
            <section key={ex.id} aria-label={ex.name}>
              <h3 className="mb-1.5 text-base font-medium">{ex.name}</h3>
              <ol className="divide-y divide-white/[0.07]">
                {ex.sets.map((set, i) => (
                  <li key={i} className="flex min-h-[36px] items-center gap-3 text-sm">
                    <span className="w-5 text-xs tabular-nums text-text-muted">{i + 1}</span>
                    <span className="tabular-nums">
                      {set.weight > 0 ? `${set.weight} ${unit}` : "Bodyweight"} × {set.reps}
                    </span>
                    {i === ex.pbIdx && <span className="status-label ml-auto text-ember">PB</span>}
                  </li>
                ))}
              </ol>
            </section>
          ))}
          {note && (
            <div className="border-t border-border pt-4">
              <h3 className="mb-1 text-base font-medium">Note</h3>
              <p className="whitespace-pre-wrap text-sm text-text-muted">{note}</p>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
