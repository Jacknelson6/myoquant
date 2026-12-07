"use client";

import { useRef } from "react";
import { motion, useInView, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { demoFrames, type MovementPattern } from "@/lib/exercise-library";

// One calm rep: about 1.2s up, a short hold, about 1.6s down, a short hold at the start.
const UP = 1.2;
const TOP = 0.35;
const DOWN = 1.6;
const BOTTOM = 0.45;
const REP = UP + TOP + DOWN + BOTTOM;
const at = (s: number) => s / REP;
const T = [0, at(UP), at(UP + TOP), at(UP + TOP + DOWN), 1];
const ease = "easeInOut" as const;
const loop = { duration: REP, times: T, ease, repeat: Infinity };
// A light squash on the way up, a light stretch on the way down, settling at each end.
const SQUASH_T = [0, at(UP * 0.5), at(UP), at(UP + TOP), at(UP + TOP + DOWN * 0.5), at(UP + TOP + DOWN), 1];
const squash = { duration: REP, times: SQUASH_T, ease, repeat: Infinity };

function Frame({ src, className }: { src: string; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small static art frames, no optimizer needed
    <img src={src} alt="" draggable={false} decoding="async" className={cn("absolute inset-0 h-full w-full object-contain", className)} />
  );
}

/**
 * Myo demonstrating a movement pattern: his start and end key frames crossfade at a calm rep tempo with a slight
 * squash and stretch. Pauses off screen. With reduced motion the two frames sit side by side, still.
 */
export function MyoDemo({ pattern, label, className }: { pattern: MovementPattern; label: string; className?: string }) {
  const { start, end } = demoFrames(pattern);
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const live = useInView(ref, { margin: "64px" }) && !reduce;

  if (reduce) {
    return (
      <div ref={ref} role="img" aria-label={label} className={cn("grid grid-cols-2 gap-2", className)}>
        {[start, end].map((src) => (
          <div key={src} className="relative aspect-square">
            <Frame src={src} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div ref={ref} role="img" aria-label={label} className={cn("relative aspect-square", className)}>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[18%] rounded-full blur-2xl"
        style={{ background: "radial-gradient(circle, var(--color-ember-glow), transparent 70%)", opacity: 0.45 }}
      />
      <motion.div
        className="absolute inset-0"
        style={{ transformOrigin: "50% 96%" }}
        animate={live ? { scaleY: [1, 0.975, 1, 1, 1.02, 1, 1], scaleX: [1, 1.015, 1, 1, 0.99, 1, 1] } : { scaleY: 1, scaleX: 1 }}
        transition={live ? squash : { duration: 0.3 }}
      >
        <motion.div className="absolute inset-0" animate={live ? { opacity: [1, 0, 0, 1, 1] } : { opacity: 1 }} transition={live ? loop : { duration: 0.3 }}>
          <Frame src={start} />
        </motion.div>
        <motion.div className="absolute inset-0" animate={live ? { opacity: [0, 1, 1, 0, 0] } : { opacity: 0 }} transition={live ? loop : { duration: 0.3 }}>
          <Frame src={end} />
        </motion.div>
      </motion.div>
    </div>
  );
}

/** Myo's start frame, still, for list rows. */
export function MyoFrame({ pattern, size = 44, className }: { pattern: MovementPattern; size?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("relative shrink-0", className)} style={{ width: size, height: size }}>
      <Frame src={demoFrames(pattern).start} />
    </div>
  );
}
