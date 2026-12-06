"use client";

import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { streakFlameSrc, STREAK_ART, UNLOCK_ART, XP_ART } from "@/lib/progress/art";

/** A piece of reward art: decorative, never dragged, with a soft drop shadow so it lifts off the glass. */
function Art({ src, size, className, style }: { src: string; size: number; className?: string; style?: React.CSSProperties }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small static art, already optimized
    <img src={src} alt="" aria-hidden="true" width={size} height={size} draggable={false}
      className={cn("shrink-0 object-contain", className)}
      style={{ width: size, height: size, filter: `drop-shadow(0 ${Math.max(1, size / 24)}px ${Math.max(3, size / 10)}px rgba(0,0,0,0.45))`, ...style }} />
  );
}

/** The glossy XP orb. */
export function XpOrb({ size = 24, className }: { size?: number; className?: string }) {
  return <Art src={XP_ART} size={size} className={className} />;
}

/** The streak pass token. */
export function PassToken({ size = 24, className }: { size?: number; className?: string }) {
  return <Art src={STREAK_ART.pass} size={size} className={className} />;
}

/** The unlock chest, closed for the next unlock or open for one just earned. */
export function UnlockChest({ open = false, size = 40, className }: { open?: boolean; size?: number; className?: string }) {
  return <Art src={open ? UNLOCK_ART.open : UNLOCK_ART.closed} size={size} className={className} />;
}

/**
 * The streak flame: lit while a streak runs, grey and out when it does not. `live` lets a lit flame flicker gently;
 * reduced motion keeps it still.
 */
export function StreakFlame({ current, size = 32, live = false, className }: { current: number; size?: number; live?: boolean; className?: string }) {
  const reduce = useReducedMotion();
  const lit = current > 0;
  const src = streakFlameSrc(current);
  if (!lit || !live || reduce) return <Art src={src} size={size} className={className} />;
  return (
    <motion.span aria-hidden="true" className={cn("relative inline-flex shrink-0", className)} style={{ width: size, height: size, originY: 1 }}
      animate={{ scaleY: [1, 1.06, 0.98, 1.04, 1], scaleX: [1, 0.97, 1.02, 0.98, 1] }}
      transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}>
      <span className="absolute inset-[-20%] rounded-full blur-2xl" style={{ background: "radial-gradient(circle, rgba(251,146,60,0.55) 0%, transparent 65%)" }} />
      <Art src={src} size={size} className="relative" />
    </motion.span>
  );
}

/** A short haptic pulse where the device supports it. */
export function haptic(pattern: number | number[] = 18) {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(pattern);
}
