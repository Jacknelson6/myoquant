"use client";

import { motion, useReducedMotion } from "framer-motion";
import { AlertTriangle } from "lucide-react";
import type { MuscleGroup, VolumeLandmarks } from "@/lib/store";
import { getVolumeZoneLabel } from "@/lib/volume-calc";
import { staggerContainer, staggerItem } from "@/lib/motion";
import { TONE_DOT } from "@/components/ui";
import { cn } from "@/lib/utils";
import { CountUp } from "./count-up";
import { weekTone } from "./volume-chart";

export interface MuscleVolumeRow {
  muscle: MuscleGroup;
  progression: number[];
  landmarks: VolumeLandmarks;
}

const BAR_EASE = [0.32, 0.72, 0, 1] as const;

/** Tiny week-by-week bars, tinted by zone. This week is solid, the rest are dimmed. */
function Sparkline({ progression, landmarks, nowIdx, delay }: { progression: number[]; landmarks: VolumeLandmarks; nowIdx: number; delay: number }) {
  const reduce = useReducedMotion();
  const max = Math.max(...progression, landmarks.mrv, 1);
  return (
    <div className="flex h-7 items-end gap-[3px]" aria-hidden="true">
      {progression.map((sets, i) => {
        const isDeload = i === progression.length - 1;
        const isNow = nowIdx === i;
        return (
          <motion.span
            key={i}
            className={cn(
              "flex-1 origin-bottom rounded-[4px]",
              TONE_DOT[weekTone(sets, landmarks, isDeload)],
              isNow ? "opacity-100" : "opacity-30"
            )}
            style={{ height: `${Math.max(10, (sets / max) * 100)}%` }}
            initial={reduce ? false : { scaleY: 0 }}
            animate={{ scaleY: 1 }}
            transition={reduce ? { duration: 0 } : { duration: 0.45, ease: BAR_EASE, delay: delay + i * 0.03 }}
          />
        );
      })}
    </div>
  );
}

function MuscleTile({ row, currentWeek, index, onOpen }: { row: MuscleVolumeRow; currentWeek: number; index: number; onOpen: (m: MuscleGroup) => void }) {
  const { muscle, progression, landmarks } = row;
  const weekIdx = Math.min(Math.max(currentWeek, 1), progression.length) - 1;
  const sets = progression[weekIdx] ?? 0;
  const isDeload = weekIdx === progression.length - 1;
  const zone = isDeload ? "Deload" : getVolumeZoneLabel(sets, landmarks);
  const peak = progression[progression.length - 2] ?? 0;
  const overLimit = peak > landmarks.mrv;

  return (
    <motion.li variants={staggerItem}>
      <button
        type="button"
        onClick={() => onOpen(muscle)}
        aria-label={`${muscle}: ${sets} ${sets === 1 ? "set" : "sets"} this week, ${zone}${overLimit ? ", peak is over your limit" : ""}`}
        className="card w-full p-3.5 text-left transition-transform duration-150 pointer-coarse:active:scale-[0.97] pointer-fine:hover:brightness-110"
      >
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-sm text-text-muted">{muscle}</span>
          {overLimit && <AlertTriangle size={13} className="shrink-0 text-danger" aria-hidden="true" />}
        </span>
        <span className="mt-1 mb-2.5 flex items-baseline gap-1" aria-hidden="true">
          <CountUp value={sets} className="num-display text-title leading-none tabular-nums" />
          <span className="text-xs text-text-muted">sets</span>
        </span>
        <Sparkline progression={progression} landmarks={landmarks} nowIdx={weekIdx} delay={0.12 + index * 0.03} />
      </button>
    </motion.li>
  );
}

/** Every muscle at once: this week's sets, the week-by-week shape, tap for detail. */
export function MuscleVolumeGrid({ rows, currentWeek, onOpen }: { rows: MuscleVolumeRow[]; currentWeek: number; onOpen: (m: MuscleGroup) => void }) {
  const reduce = useReducedMotion();
  return (
    <motion.ul
      className="grid grid-cols-2 gap-2.5 desktop:grid-cols-3"
      variants={staggerContainer(0.035, 0.04)}
      initial={reduce ? false : "hidden"}
      animate="visible"
    >
      {rows
        .filter((r) => r.landmarks && r.progression.length > 0)
        .map((row, i) => (
          <MuscleTile key={row.muscle} row={row} currentWeek={currentWeek} index={i} onOpen={onOpen} />
        ))}
    </motion.ul>
  );
}
