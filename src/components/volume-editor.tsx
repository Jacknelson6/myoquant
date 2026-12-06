"use client";

import { useState, useCallback, useEffect, useRef, type ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Minus, Plus, AlertTriangle, ChevronDown, ChevronUp } from "lucide-react";
import type { MuscleGroup, VolumeLandmarks } from "@/lib/store";
import { spring } from "@/lib/motion";
import { createHoldRepeater } from "@/lib/ui-polish";
import { getVolumeZoneColor, getVolumeZoneLabel, recalculateRamp } from "@/lib/volume-calc";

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

export function VolumeEditor({
  muscle,
  progression,
  landmarks,
  durationWeeks,
  onChange,
}: VolumeEditorProps) {
  const [expanded, setExpanded] = useState(false);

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
  const zoneColor = getVolumeZoneColor(peakSets, landmarks);
  const zoneLabel = getVolumeZoneLabel(peakSets, landmarks);

  return (
    <div className="card-flat overflow-hidden">
      {/* Header - always visible */}
      <button
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between"
      >
        <div className="flex items-center gap-3">
          <div
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: zoneColor }}
            aria-hidden="true"
          />
          <div className="text-left">
            <div className="text-[15px] font-medium">{muscle}</div>
            <div className="text-xs text-text-muted">
              {startSets}→{peakSets} sets/wk · {zoneLabel}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {exceedsMRV && (
            <AlertTriangle size={16} className="text-danger" />
          )}
          {expanded ? (
            <ChevronUp size={18} className="text-text-muted" />
          ) : (
            <ChevronDown size={18} className="text-text-muted" />
          )}
        </div>
      </button>

      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={spring.snappy}
            className="overflow-hidden"
          >
            <div className="px-4 pb-4 space-y-4">
              {/* Landmark indicator bar */}
              <div className="relative h-6 rounded-full bg-white/[0.04] overflow-hidden">
                {/* MV zone */}
                <div
                  className="absolute inset-y-0 left-0"
                  style={{
                    width: `${(landmarks.mv / (landmarks.mrv + 4)) * 100}%`,
                    backgroundColor: "rgba(255, 255, 255, 0.04)",
                  }}
                />
                {/* MEV zone */}
                <div
                  className="absolute inset-y-0"
                  style={{
                    left: `${(landmarks.mv / (landmarks.mrv + 4)) * 100}%`,
                    width: `${((landmarks.mev - landmarks.mv) / (landmarks.mrv + 4)) * 100}%`,
                    backgroundColor: "rgba(255, 255, 255, 0.08)",
                  }}
                />
                {/* Optimal zone */}
                <div
                  className="absolute inset-y-0"
                  style={{
                    left: `${(landmarks.mev / (landmarks.mrv + 4)) * 100}%`,
                    width: `${((landmarks.mav - landmarks.mev) / (landmarks.mrv + 4)) * 100}%`,
                    backgroundColor: "rgba(255, 255, 255, 0.16)",
                  }}
                />
                {/* MAV-MRV zone */}
                <div
                  className="absolute inset-y-0"
                  style={{
                    left: `${(landmarks.mav / (landmarks.mrv + 4)) * 100}%`,
                    width: `${((landmarks.mrv - landmarks.mav) / (landmarks.mrv + 4)) * 100}%`,
                    backgroundColor: "rgba(255, 255, 255, 0.1)",
                  }}
                />
                {/* Peak indicator */}
                <div
                  className="absolute top-0 bottom-0 w-1 rounded-full"
                  style={{
                    left: `${Math.min((peakSets / (landmarks.mrv + 4)) * 100, 100)}%`,
                    backgroundColor: "rgba(255, 255, 255, 0.9)",
                  }}
                />
                {/* Landmark labels */}
                <div className="absolute inset-0 flex items-center text-xs text-text-muted">
                  <span
                    className="absolute"
                    style={{ left: `${(landmarks.mv / (landmarks.mrv + 4)) * 100}%`, transform: "translateX(-50%)" }}
                  >
                    MV
                  </span>
                  <span
                    className="absolute"
                    style={{ left: `${(landmarks.mev / (landmarks.mrv + 4)) * 100}%`, transform: "translateX(-50%)" }}
                  >
                    MEV
                  </span>
                  <span
                    className="absolute"
                    style={{ left: `${(landmarks.mav / (landmarks.mrv + 4)) * 100}%`, transform: "translateX(-50%)" }}
                  >
                    MAV
                  </span>
                  <span
                    className="absolute"
                    style={{ left: `${(landmarks.mrv / (landmarks.mrv + 4)) * 100}%`, transform: "translateX(-50%)" }}
                  >
                    MRV
                  </span>
                </div>
              </div>

              {/* Start volume control */}
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-medium">Week 1 sets</div>
                  <div className="text-xs text-text-muted">Start near the minimum to grow ({landmarks.mev})</div>
                </div>
                <div className="flex items-center gap-2">
                  <StepButton label="Fewer sets in the first week" step={() => adjustStart(-1)}>
                    <Minus size={16} />
                  </StepButton>
                  <span className="num-display text-[22px] w-8 text-center">
                    {startSets}
                  </span>
                  <StepButton label="More sets in the first week" step={() => adjustStart(1)}>
                    <Plus size={16} />
                  </StepButton>
                </div>
              </div>

              {/* Peak volume control */}
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-medium">
                    Hardest week sets (Week {durationWeeks - 1})
                  </div>
                  <div className="text-xs text-text-muted">Stay at or under your limit ({landmarks.mrv})</div>
                </div>
                <div className="flex items-center gap-2">
                  <StepButton label="Fewer sets in the hardest week" step={() => adjustPeak(-1)}>
                    <Minus size={16} />
                  </StepButton>
                  <span className="num-display text-[22px] w-8 text-center">
                    {peakSets}
                  </span>
                  <StepButton label="More sets in the hardest week" step={() => adjustPeak(1)}>
                    <Plus size={16} />
                  </StepButton>
                </div>
              </div>

              {/* Weekly breakdown */}
              <div>
                <div className="text-xs font-medium mb-2">Sets each week (last bar is the easy deload week)</div>
                <div className="flex gap-1 items-end h-10">
                  {prog.map((sets, i) => {
                    const maxH = 40;
                    const height =
                      landmarks.mrv > 0
                        ? (sets / (landmarks.mrv + 2)) * maxH
                        : 0;
                    const isDeload = i === prog.length - 1;
                    return (
                      <div key={i} className="flex-1 flex flex-col items-center gap-0.5">
                        <span className="text-xs text-text-muted tabular-nums">{sets}</span>
                        <div
                          className="w-full rounded-md transition-all"
                          style={{
                            height: `${Math.max(4, height)}px`,
                            backgroundColor: isDeload
                              ? "rgba(255, 255, 255, 0.22)"
                              : "rgba(255, 255, 255, 0.78)",
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Warning */}
              {exceedsMRV && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-danger/10 border border-danger/20">
                  <AlertTriangle size={16} className="text-danger flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-danger">
                    {peakSets} sets is more than you can likely recover from ({landmarks.mrv}, your MRV).
                    Too much volume makes you weaker, not bigger. Try lowering it.
                  </p>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
