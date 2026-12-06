"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { AnimatePresence, motion, useInView, useReducedMotion, type TargetAndTransition } from "framer-motion";
import { cn } from "@/lib/utils";
import type { MyoPose } from "@/lib/progress/myo-voice";
import { artSources } from "@/lib/progress/art-sources";

type Face = "open" | "blink" | "happy" | "sleepy" | "thinking" | "concerned";
const FACES: Face[] = ["open", "blink", "happy", "sleepy", "thinking", "concerned"];
export const MYO_POSES: MyoPose[] = ["idle", "cheering", "thinking", "sleepy", "concerned", "proud"];

/** Which face each pose wears, and whether it blinks. Squints and sleepy eyes do not. */
const FACE_FOR: Record<MyoPose, { face: Face; blinks: boolean }> = {
  idle: { face: "open", blinks: true },
  cheering: { face: "happy", blinks: false },
  thinking: { face: "thinking", blinks: true },
  sleepy: { face: "sleepy", blinks: false },
  concerned: { face: "concerned", blinks: true },
  proud: { face: "happy", blinks: false },
};

/** Every layer shares one 512px canvas, so they stack with no offsets. The tip pivots where it meets the body. */
const TIP_ORIGIN = "50% 31%";
const FEET_ORIGIN = "50% 96%";

const ease = "easeInOut" as const;
const loop = (duration: number, delay = 0) => ({ duration, delay, ease, repeat: Infinity, repeatType: "loop" as const });

/** Whole-body motion per pose: the idle breath, or a reaction that settles into a held pose. */
function bodyMotion(pose: MyoPose, size: number): TargetAndTransition {
  const hop = -Math.round(size * 0.12);
  switch (pose) {
    case "cheering":
      return { y: [0, 0, hop, 0, hop * 0.5, 0], scaleY: [1, 0.9, 1.06, 0.96, 1.02, 1], scaleX: [1, 1.06, 0.97, 1.03, 1, 1], rotate: 0,
        transition: { duration: 1.1, ease, times: [0, 0.12, 0.35, 0.55, 0.75, 1] } };
    case "proud":
      return { y: [0, hop * 0.3, 0], scale: [1, 1.08, 1.04], rotate: 0, transition: { duration: 0.7, ease } };
    case "thinking":
      return { rotate: [0, 7, 6], y: 0, scale: 1, transition: { duration: 0.6, ease } };
    case "sleepy":
      return { y: Math.round(size * 0.04), scaleY: 0.96, scaleX: 1.02, rotate: -3, transition: { duration: 1.2, ease } };
    case "concerned":
      return { rotate: [0, -3, -2], y: 0, scale: 1, transition: { duration: 0.5, ease } };
    default:
      return { y: 0, rotate: 0, scale: 1, scaleX: 1, scaleY: [1, 1.035, 1], transition: { scaleY: loop(3.2), default: { duration: 0.4, ease } } };
  }
}

/** The flame tip's irregular flicker. Sleepy banks it low. */
function tipMotion(pose: MyoPose, live: boolean): TargetAndTransition {
  if (pose === "sleepy") return { rotate: -6, scale: 0.78, transition: { duration: 1, ease } };
  if (!live) return { rotate: 0, scale: 1 };
  const fast = pose === "cheering" || pose === "proud";
  return {
    rotate: [0, -4, 3, -2, 4, -1, 0],
    scaleY: fast ? [1, 1.12, 0.98, 1.1, 1] : [1, 1.05, 0.98, 1.04, 1],
    transition: { rotate: loop(fast ? 0.7 : 1.3), scaleY: loop(fast ? 0.5 : 0.9) },
  };
}

const GLOW: Record<MyoPose, number> = { idle: 0.75, cheering: 1, thinking: 0.7, sleepy: 0.3, concerned: 0.55, proud: 1 };

/** Blinks every 3 to 6 seconds while `on`. */
function useBlink(on: boolean): boolean {
  const [shut, setShut] = useState(false);
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      timer = setTimeout(() => {
        setShut(true);
        timer = setTimeout(() => { setShut(false); next(); }, 130);
      }, 3000 + Math.random() * 3000);
    };
    next();
    return () => { clearTimeout(timer); setShut(false); };
  }, [on]);
  return on && shut;
}

const src = (name: string) => `/myo/${name}.webp`;

/**
 * Myo, the trainer: an ember flame sprite built from layered art (body, flame tip, face) so he can breathe, flicker,
 * blink and react. Change `pose` to react: cheering bounces, proud puffs up, thinking tilts, sleepy droops. Loops pause
 * off screen. With reduced motion he is a static pose image that only crossfades. Decorative unless `label` is set.
 */
export function Myo({ pose = "idle", size = 64, label, className, style }: { pose?: MyoPose; size?: number; label?: string; className?: string; style?: CSSProperties }) {
  const px = Math.max(32, Math.min(120, Math.round(size)));
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "64px" });
  const live = inView && !reduce;
  const { face, blinks } = FACE_FOR[pose];
  const shut = useBlink(live && blinks);
  const shownFace: Face = shut ? "blink" : face;
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };

  if (reduce) {
    return (
      <div ref={ref} {...a11y} className={cn("relative shrink-0 select-none", className)} style={{ ...style, width: px, height: px }}>
        <AnimatePresence initial={false}>
          <motion.img key={pose} {...artSources(src(`pose-${pose}`), px)} width={px} height={px} alt="" draggable={false} decoding="async"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
            className="absolute inset-0 h-full w-full object-contain" />
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div ref={ref} {...a11y} className={cn("relative shrink-0 select-none", className)} style={{ ...style, width: px, height: px }}>
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[8%] rounded-full blur-md"
        style={{ background: "radial-gradient(circle at 50% 55%, var(--color-ember-glow), transparent 65%)" }}
        animate={live ? { opacity: [GLOW[pose] * 0.8, GLOW[pose], GLOW[pose] * 0.8] } : { opacity: GLOW[pose] }}
        transition={live ? loop(2.4) : { duration: 0.4 }}
      />
      <motion.div className="absolute inset-0" style={{ transformOrigin: FEET_ORIGIN }} animate={live ? bodyMotion(pose, px) : { y: 0, rotate: 0, scale: 1 }}>
        <Layer name="body" px={px} />
        <motion.div className="absolute inset-0" style={{ transformOrigin: TIP_ORIGIN }} animate={tipMotion(pose, live)}>
          <Layer name="tip" px={px} />
        </motion.div>
        {FACES.map((f) => (
          <motion.div key={f} className="absolute inset-0" initial={false}
            animate={{ opacity: f === shownFace ? 1 : 0 }} transition={{ duration: f === "blink" || shut ? 0.04 : 0.15 }}>
            <Layer name={`face-${f}`} px={px} />
          </motion.div>
        ))}
      </motion.div>
    </div>
  );
}

function Layer({ name, px }: { name: string; px: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small static art layers, no optimizer needed
    <img {...artSources(src(name), px)} width={px} height={px} alt="" draggable={false} decoding="async" className="absolute inset-0 h-full w-full object-contain" />
  );
}
