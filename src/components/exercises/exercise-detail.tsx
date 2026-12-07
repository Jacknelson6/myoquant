"use client";

import { useMemo, useState } from "react";
import { Info } from "lucide-react";
import { IconButton, Sheet } from "@/components/ui";
import { useAppStore } from "@/lib/store";
import type { Exercise } from "@/lib/training/types";
import { allCompletedSessions } from "@/lib/workout-stats";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";
import { exerciseRecord, musclesFor, patternFor, patternLabel } from "@/lib/exercise-library";
import { formCues, setText } from "@/lib/progress/myo-voice";
import { MyoDemo } from "./myo-demo";
import { MuscleMap } from "./muscle-map";

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });

function Detail({ exercise }: { exercise: Exercise }) {
  const pattern = patternFor(exercise);
  const { primary, secondary } = musclesFor(exercise);
  const cues = formCues[pattern];
  const mesocycles = useAppStore((s) => s.mesocycles);
  const unit = useAppStore((s) => s.profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT);
  const record = useMemo(() => exerciseRecord(allCompletedSessions(mesocycles), exercise.id), [mesocycles, exercise.id]);

  return (
    <div className="space-y-6 pb-2">
      <MyoDemo pattern={pattern} label={`Ember demonstrating ${patternLabel(pattern).toLowerCase()}`} className="mx-auto w-full max-w-[240px]" />

      <section aria-label="Muscles">
        <MuscleMap primary={primary} secondary={secondary} />
        <p className="mt-3 flex flex-wrap justify-center gap-x-3 gap-y-1 text-sm">
          {primary.map((m) => (
            <span key={m} className="font-medium text-ember">{m}</span>
          ))}
          {secondary.map((m) => (
            <span key={m} className="text-ember/60">{m}</span>
          ))}
        </p>
      </section>

      <section aria-label="Form">
        <h3 className="mb-2 text-sm text-text-muted">Form</h3>
        <dl className="card-flat divide-y divide-white/[0.06]">
          {([["Setup", cues.setup], ["The rep", cues.rep], ["Watch for", cues.mistake]] as const).map(([k, v]) => (
            <div key={k} className="px-4 py-3">
              <dt className="status-label text-text-muted">{k}</dt>
              <dd className="mt-1 text-base leading-snug text-foreground/90">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      {record && (
        <section aria-label="Your lifts" className="grid grid-cols-2 gap-2">
          <div className="card-flat px-4 py-3">
            <p className="status-label text-text-muted">Best</p>
            <p className="mt-1 font-mono text-base tabular-nums">{setText(record.best.weight, record.best.reps, unit)}</p>
            <p className="text-xs text-text-muted">{day(record.best.completedAt)}</p>
          </div>
          <div className="card-flat px-4 py-3">
            <p className="status-label text-text-muted">Last time</p>
            <p className="mt-1 font-mono text-base tabular-nums">{setText(record.last.top.weight, record.last.top.reps, unit)}</p>
            <p className="text-xs text-text-muted">{day(record.last.completedAt)}</p>
          </div>
        </section>
      )}
    </div>
  );
}

/** The one exercise detail: Myo's demo, the muscle map, form cues and the lifter's best and last. */
export function ExerciseDetailSheet({ exercise, onClose }: { exercise: Exercise | null; onClose: () => void }) {
  // Keep the last exercise mounted while the sheet slides away.
  const [shown, setShown] = useState<Exercise | null>(exercise);
  if (exercise && exercise !== shown) setShown(exercise);
  return (
    <Sheet open={!!exercise} onClose={onClose} title={shown?.name}>
      <div className="pb-[env(safe-area-inset-bottom)]">{shown && <Detail exercise={shown} />}</div>
    </Sheet>
  );
}

/** The info button that opens an exercise's detail. */
export function ExerciseInfoButton({ name, onOpen, className }: { name: string; onOpen: () => void; className?: string }) {
  return (
    <IconButton label={`How to do ${name}`} tone="subtle" aria-haspopup="dialog" onClick={onOpen} className={className}>
      <Info size={18} aria-hidden="true" />
    </IconButton>
  );
}
