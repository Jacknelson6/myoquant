"use client";

import { useEffect, useMemo, useState } from "react";
import { Info } from "lucide-react";
import { IconButton, Sheet } from "@/components/ui";
import { useAppStore } from "@/lib/store";
import type { Exercise } from "@/lib/training/types";
import { allCompletedSessions } from "@/lib/workout-stats";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";
import { demoFor, exerciseRecord, musclesFor, patternFor } from "@/lib/exercise-library";
import { formCues, setText } from "@/lib/progress/myo-voice";
import type { ExerciseCues } from "@/lib/exercise-cues";
import { MyoDemo } from "./myo-demo";
import { MuscleMap } from "./muscle-map";

// The per-exercise cue table is large, so it loads on first use instead of riding in every page that can open a sheet.
type CueTable = Record<string, ExerciseCues>;
let cueTable: CueTable | undefined;
let cueLoad: Promise<CueTable> | undefined;
const loadCues = () => (cueLoad ??= import("@/lib/exercise-cues").then((m) => (cueTable = m.EXERCISE_CUES)));

/** The cue table, once loaded (undefined on the first render of the first sheet). */
function useCueTable(): CueTable | undefined {
  const [table, setTable] = useState(cueTable);
  useEffect(() => {
    if (!table) void loadCues().then(setTable);
  }, [table]);
  return table;
}

/** This exercise's own form cues; a custom exercise falls back to its movement pattern's. */
export function cuesFor(exercise: Exercise, table: CueTable): ExerciseCues {
  return table[exercise.id] ?? formCues[patternFor(exercise)];
}

/** Setup, the rep, and the mistake to watch for: the one form list, in the detail sheet and on a lift's progress. */
export function FormCues({ exercise, className }: { exercise: Exercise; className?: string }) {
  const table = useCueTable();
  const cues = table && cuesFor(exercise, table);
  return (
    <dl className={`card-flat divide-y divide-white/[0.06] ${className ?? ""}`} aria-busy={!cues}>
      {([["Setup", cues?.setup], ["The rep", cues?.rep], ["Watch for", cues?.mistake]] as const).map(([k, v]) => (
        <div key={k} className="px-4 py-3">
          <dt className="status-label text-text-muted">{k}</dt>
          <dd className="mt-1 min-h-[1.375em] text-base leading-snug text-foreground/90">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });

function Detail({ exercise }: { exercise: Exercise }) {
  const { primary, secondary } = musclesFor(exercise);
  const mesocycles = useAppStore((s) => s.mesocycles);
  const unit = useAppStore((s) => s.profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT);
  const record = useMemo(() => exerciseRecord(allCompletedSessions(mesocycles), exercise.id), [mesocycles, exercise.id]);

  return (
    <div className="space-y-6 pb-2">
      <MyoDemo demo={demoFor(exercise)} label={`Ember demonstrating ${exercise.name}`} className="mx-auto w-full max-w-[240px]" />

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
        <FormCues exercise={exercise} />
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
export function ExerciseDetailSheet({ exercise, note, onClose }: {
  exercise: Exercise | null;
  /** In a workout: why today's target is what it is, shown above the how-to. */
  note?: string;
  onClose: () => void;
}) {
  // Keep the last exercise mounted while the sheet slides away.
  const [shown, setShown] = useState<Exercise | null>(exercise);
  if (exercise && exercise !== shown) setShown(exercise);
  return (
    <Sheet open={!!exercise} onClose={onClose} title={shown?.name}>
      <div className="pb-[env(safe-area-inset-bottom)]">
        {note && <p className="mb-4 rounded-[16px] bg-white/[0.04] p-3 text-sm leading-relaxed text-foreground/85">{note}</p>}
        {shown && <Detail exercise={shown} />}
      </div>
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
