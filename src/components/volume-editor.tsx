"use client";

import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Minus, Plus, AlertTriangle } from "lucide-react";
import type { MuscleGroup, VolumeLandmarks } from "@/lib/store";
import { expandCollapse } from "@/lib/motion";
import { createHoldRepeater } from "@/lib/ui-polish";
import { recalculateRamp } from "@/lib/volume-calc";
import { CountUp } from "./count-up";

interface VolumeEditorProps {
  muscle: MuscleGroup;
  progression: number[];
  landmarks: VolumeLandmarks;
  durationWeeks: number;
  onChange: (muscle: MuscleGroup, newProgression: number[]) => void;
}

/** Round +/- button: tap steps once, press and hold repeats. */
function StepButton({ label, step, children }: { label: string; step: () => void; children: ReactNode }) {
  // Keep the latest step so a long hold never repeats a stale value.
  const stepRef = useRef(step);
  useEffect(() => { stepRef.current = step; });
  const holdRef = useRef<ReturnType<typeof createHoldRepeater> | null>(null);
  useEffect(() => {
    const hold = createHoldRepeater(() => stepRef.current());
    holdRef.current = hold;
    return hold.stop;
  }, []);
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
}: {
  label: string;
  value: number;
  less: string;
  more: string;
  onStep: (delta: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-base">{label}</span>
      <div className="flex items-center gap-2">
        <StepButton label={less} step={() => onStep(-1)}>
          <Minus size={16} />
        </StepButton>
        <CountUp value={value} from={value} className="num-display text-2xl w-9 text-center tabular-nums" />
        <StepButton label={more} step={() => onStep(1)}>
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
}: VolumeEditorProps) {
  // Defensive: cloud-hydrated data can miss muscle keys: default instead of crashing
  const prog = progression ?? [];

  // Start sets = first week, end sets = second-to-last week (peak), deload = last week
  const startSets = prog[0] ?? 0;
  const peakSets = prog[prog.length - 2] ?? 0;
  const deloadSets = prog[prog.length - 1] ?? 0;

  const adjustStart = useCallback(
    (delta: number) => {
      const newStart = Math.max(0, startSets + delta);
      const newProg = recalculateRamp(newStart, peakSets, deloadSets, durationWeeks);
      onChange(muscle, newProg);
    },
    [startSets, peakSets, deloadSets, durationWeeks, muscle, onChange]
  );

  const adjustPeak = useCallback(
    (delta: number) => {
      const newPeak = Math.max(0, peakSets + delta);
      const newProg = recalculateRamp(startSets, newPeak, deloadSets, durationWeeks);
      onChange(muscle, newProg);
    },
    [startSets, peakSets, deloadSets, durationWeeks, muscle, onChange]
  );

  // Guard after all hooks: without landmarks or a progression there is nothing to edit
  if (!landmarks || prog.length === 0) return null;

  const exceedsMRV = peakSets > landmarks.mrv;

  return (
    <div className="space-y-2">
      <StepperRow
        label="Week 1"
        value={startSets}
        less="Fewer sets in the first week"
        more="More sets in the first week"
        onStep={adjustStart}
      />
      <StepperRow
        label={`Peak, week ${Math.max(1, durationWeeks - 1)}`}
        value={peakSets}
        less="Fewer sets in the hardest week"
        more="More sets in the hardest week"
        onStep={adjustPeak}
      />

      <AnimatePresence initial={false}>
        {exceedsMRV && (
          <motion.div {...expandCollapse} className="overflow-hidden">
            <div role="status" className="mt-2 flex items-center gap-2 rounded-[16px] border border-danger/20 bg-danger/10 px-3 py-2.5">
              <AlertTriangle size={16} className="shrink-0 text-danger" aria-hidden="true" />
              <p className="text-xs text-danger">Over your limit of {landmarks.mrv}. Try fewer sets.</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
