"use client";

import { useEffect, useId, useState } from "react";
import { animate, motion, useReducedMotion } from "framer-motion";
import { barFill } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { REWARD_ACCENT, tint, XP_ART } from "@/lib/progress/art";
import { artSources } from "@/lib/progress/art-sources";

/** A piece of reward art: decorative, never dragged, with a soft ember bloom so it floats like the streak flame. */
function Art({ src, size, className, style }: { src: string; size: number; className?: string; style?: React.CSSProperties }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small static art, already optimized
    <img {...artSources(src, size)} alt="" aria-hidden="true" width={size} height={size} draggable={false} loading="lazy" decoding="async"
      className={cn("shrink-0 object-contain", className)}
      style={{ width: size, height: size, filter: `drop-shadow(0 0 ${Math.max(1, size / 14)}px ${tint(REWARD_ACCENT, 30)})`, ...style }} />
  );
}

/** The ember XP spark. */
export function XpOrb({ size = 24, className }: { size?: number; className?: string }) {
  return <Art src={XP_ART} size={size} className={className} />;
}



// The flame, drawn on a 24 grid: an outer tongue and a hot inner core.
const FLAME_OUTER = "M12 1.8c.7 3.3 2.7 5.3 4.5 7.2 1.7 1.8 3.2 3.8 3.2 6.7A7.7 7.7 0 0 1 12 23.4a7.7 7.7 0 0 1-7.7-7.7c0-2.6 1.1-4.6 2.7-6.1.3 1.7 1.1 2.8 2.4 3.4-.4-4.3 1.2-8.1 2.6-11.2z";
const FLAME_CORE = "M12 12.6c.4 1.7 1.5 2.7 2.3 3.6.7.7 1.1 1.5 1.1 2.5a3.4 3.4 0 0 1-6.8 0c0-1.6.8-2.7 1.7-3.6.2.7.6 1.2 1.2 1.4-.2-1.4.1-2.8.5-3.9z";

/**
 * The streak flame, a crisp vector icon: filled ember with a warm white core while a streak runs, a grey outline
 * when it does not. `live` lets a lit flame breathe gently with a soft ember bloom; reduced motion keeps it still.
 */
export function StreakFlame({ current, size = 32, live = false, className }: { current: number; size?: number; live?: boolean; className?: string }) {
  const reduce = useReducedMotion();
  const id = useId();
  const lit = current > 0;
  const icon = (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={cn("relative shrink-0 overflow-visible", !live && className)}>
      {lit ? (
        <>
          <defs>
            <linearGradient id={`${id}-f`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--color-ember)" />
              <stop offset="1" stopColor="var(--color-ember-deep)" />
            </linearGradient>
          </defs>
          <path d={FLAME_OUTER} fill={`url(#${id}-f)`} style={{ filter: `drop-shadow(0 0 ${Math.max(1, size / 16)}px ${tint(REWARD_ACCENT, 55)})` }} />
          <path d={FLAME_CORE} fill="#ffe2c4" fillOpacity={0.92} />
        </>
      ) : (
        <path d={FLAME_OUTER} fill="none" stroke="var(--color-text-muted)" strokeWidth={1.5} strokeLinejoin="round" />
      )}
    </svg>
  );
  if (!lit || !live || reduce) return live ? <span className={cn("inline-flex shrink-0", className)}>{icon}</span> : icon;
  return (
    <motion.span aria-hidden="true" className={cn("relative inline-flex shrink-0", className)} style={{ width: size, height: size, originY: 1 }}
      animate={{ scaleY: [1, 1.03, 0.99, 1.02, 1] }}
      transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}>
      <span className="absolute inset-[-20%] rounded-full blur-xl" style={{ background: `radial-gradient(circle, ${tint(REWARD_ACCENT, 22)} 0%, transparent 65%)` }} />
      {icon}
    </motion.span>
  );
}

/**
 * The level bar: a real track with an ember fill that grows from `fromXp` to `toXp` of `size`, and the exact numbers
 * under it in mono ("250 / 500 XP"). Reduced motion shows the finished state.
 */
export function LevelBar({ fromXp, toXp, size, delay = 0, label, className }: {
  fromXp?: number; toXp: number; size: number; delay?: number; label: string; className?: string;
}) {
  const reduce = useReducedMotion() ?? false;
  const start = fromXp ?? toXp;
  const pct = (n: number) => (size > 0 ? Math.min(100, Math.max(0, (n / size) * 100)) : 0);
  const still = reduce || start === toXp;
  const [shown, setShown] = useState(start);
  useEffect(() => {
    if (still) return;
    const controls = animate(start, toXp, { duration: 1.2, delay, ease: [0.16, 1, 0.3, 1], onUpdate: (v) => setShown(Math.round(v)) });
    return () => controls.stop();
  }, [still, start, toXp, delay]);
  return (
    <div className={cn("w-full", className)}>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={size} aria-valuenow={toXp}
        className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.09]">
        <motion.span className="absolute inset-0 rounded-full"
          style={{ background: "linear-gradient(90deg, var(--color-ember-deep), var(--color-ember))", boxShadow: `0 0 8px ${tint(REWARD_ACCENT, 45)}` }}
          initial={reduce ? false : barFill(pct(start) / 100)} animate={barFill(Math.max(pct(toXp), toXp > 0 ? 2 : 0) / 100)}
          transition={reduce ? { duration: 0 } : { duration: 1.2, delay, ease: [0.16, 1, 0.3, 1] }} />
      </div>
      <p aria-hidden="true" className="mt-1.5 font-mono text-2xs tabular-nums text-text-muted">
        <span className="text-foreground">{(still ? toXp : shown).toLocaleString()}</span> / {size.toLocaleString()} XP
      </p>
    </div>
  );
}

/** A short haptic pulse where the device supports it. */
export function haptic(pattern: number | number[] = 18) {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(pattern);
}
