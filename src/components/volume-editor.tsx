"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Minus, Plus } from "lucide-react";
import type { MuscleGroup, VolumeLandmarks } from "@/lib/store";
import { expandCollapse } from "@/lib/motion";
import { createHoldRepeater } from "@/lib/ui-polish";
import { recalculateRamp } from "@/lib/volume-calc";
import { checkRampOverLimit } from "@/lib/training/over-limit";
import { CountUp } from "./count-up";
import { RecoveringWellSheet } from "./recovering-well-sheet";

interface VolumeEditorProps {
  muscle: MuscleGroup;
  progression: number[];
  landmarks: VolumeLandmarks;
  durationWeeks: number;
  onChange: (muscle: MuscleGroup, newProgression: number[]) => void;
  /** The lifter answered Yes to "Recovering well?" for going over this muscle's Limit. */
  onRecoveredWell: (muscle: MuscleGroup) => void;
}

/** Round +/- button: tap steps once, press and hold repeats. */
function StepButton({ label, step, paused, children }: { label: string; step: () => void; paused?: boolean; children: ReactNode }) {
  // Keep the latest step so a long hold never repeats a stale value.
  const stepRef = useRef(step);
  useEffect(() => { stepRef.current = step; });
  const holdRef = useRef<ReturnType<typeof createHoldRepeater> | null>(null);
  useEffect(() => {
    const hold = createHoldRepeater(() => stepRef.current());
    holdRef.current = hold;
    return hold.stop;
  }, []);
  // A question opened mid-hold: stop repeating so the answer is never followed by more steps.
  useEffect(() => { if (paused) holdRef.current?.stop(); }, [paused]);
  const start = () => holdRef.current?.start();
  const stop = () => holdRef.current?.stop();
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      // Keyboard activation has no pointer events (detail is 0); pointer clicks already stepped.
      onClick={(e) => { if (e.detail === 0) step(); }}
      className="min-h-[44px] min-w-[44px] rounded-full bg-white/[0.06] flex items-center justify-center touch-none select-none active:scale-95 transition-transform pointer-fine:hover:bg-white/[0.1]"
    >
      {children}
    </button>
  );
}

/** One stepper row: a short label, then minus, the number, plus. */
function StepperRow({
  label,
  value,
  less,
  more,
  onStep,
  paused,
}: {
  label: string;
  value: number;
  less: string;
  more: string;
  onStep: (delta: number) => void;
  paused?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-base">{label}</span>
      <div className="flex items-center gap-2">
        <StepButton label={less} step={() => onStep(-1)} paused={paused}>
          <Minus size={16} />
        </StepButton>
        <CountUp value={value} from={value} className="num-display text-2xl w-9 text-center tabular-nums" />
        <StepButton label={more} step={() => onStep(1)} paused={paused}>
          <Plus size={16} />
        </StepButton>
      </div>
    </div>
  );
}

/**
 * Start and peak sets for one muscle. Every step rebuilds the ramp with
 * recalculateRamp and writes it through onChange (the store action).
 */
export function VolumeEditor({
  muscle,
  progression,
  landmarks,
  durationWeeks,
  onChange,
  onRecoveredWell,
}: VolumeEditorProps) {
  // Defensive: cloud-hydrated data can miss muscle keys: default instead of crashing
  const prog = progression ?? [];

  // Start sets = first week, end sets = second-to-last week (peak), deload = last week
  const startSets = prog[0] ?? 0;
  const peakSets = prog[prog.length - 2] ?? 0;
  const deloadSets = prog[prog.length - 1] ?? 0;

  // Any step up that leaves the peak over the Limit waits for "Recovering well?" (src/lib/training/over-limit.ts).
  const [pending, setPending] = useState<number[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const mrv = landmarks?.mrv ?? Infinity;
  const propose = useCallback(
    (newProg: number[]) => {
      if (pending) return;
      if (checkRampOverLimit(newProg, mrv, progression ?? [])) { setPending(newProg); return; }
      setNote(null);
      onChange(muscle, newProg);
    },
    [pending, mrv, progression, muscle, onChange]
  );
  const answer = (recoveringWell: boolean) => {
    if (!pending) return;
    const check = checkRampOverLimit(pending, mrv);
    if (recoveringWell || !check) {
      onChange(muscle, pending);
      if (check) onRecoveredWell(muscle);
    } else {
      onChange(muscle, check.trimmed);
      setNote(check.note);
    }
    setPending(null);
  };

  const adjustStart = useCallback(
    (delta: number) => {
      const newStart = Math.max(0, startSets + delta);
      const newProg = recalculateRamp(newStart, peakSets, deloadSets, durationWeeks);
      propose(newProg);
    },
    [startSets, peakSets, deloadSets, durationWeeks, propose]
  );

  const adjustPeak = useCallback(
    (delta: number) => {
      const newPeak = Math.max(0, peakSets + delta);
      const newProg = recalculateRamp(startSets, newPeak, deloadSets, durationWeeks);
      propose(newProg);
    },
    [startSets, peakSets, deloadSets, durationWeeks, propose]
  );

  // Guard after all hooks: without landmarks or a progression there is nothing to edit
  if (!landmarks || prog.length === 0) return null;

  return (
    <div className="space-y-2">
      <StepperRow
        label="Week 1"
        value={startSets}
        less="Fewer sets in the first week"
        more="More sets in the first week"
        onStep={adjustStart}
        paused={pending !== null}
      />
      <StepperRow
        label={`Peak, week ${Math.max(1, durationWeeks - 1)}`}
        value={peakSets}
        less="Fewer sets in the hardest week"
        more="More sets in the hardest week"
        onStep={adjustPeak}
        paused={pending !== null}
      />

      <AnimatePresence initial={false}>
        {note && (
          <motion.div {...expandCollapse} className="overflow-hidden">
            <p role="status" className="pt-2 text-xs text-text-muted">{note}</p>
          </motion.div>
        )}
      </AnimatePresence>
      <RecoveringWellSheet
        over={pending ? [{ muscle, sets: pending[pending.length - 2] ?? 0, limit: landmarks.mrv }] : null}
        onAnswer={answer}
        onDismiss={() => setPending(null)}
      />
    </div>
  );
}
