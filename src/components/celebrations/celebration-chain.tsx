"use client";

import { useEffect, useRef, useState } from "react";
import { animate, AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { unlockById, unlockLabel } from "@/lib/progress/unlocks";
import { Button } from "@/components/ui";
import { spring } from "@/lib/motion";
import { plural } from "@/lib/home-summary";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/lib/store";
import type { Celebration } from "@/lib/progress/celebrations";
import { pendingCelebrations } from "@/lib/progress/celebrations";
import { storeSnapshot } from "@/lib/review/snapshot";
import { TrainerSays } from "@/components/trainer/trainer";
import { showCelebrations, useCelebrationQueue } from "./queue";
import { BadgeArt, badgeGlow, LevelShield, tierName } from "@/components/badges/badge-art";
import { haptic, StreakFlame, UnlockChest, XpOrb } from "@/components/rewards/reward-art";
import { levelBarFill } from "@/lib/progress/art";
import { badgeDef } from "@/lib/progress/badges";

/**
 * The one-screen moments after "Save and finish": summary with Claim XP, then a grown streak, new badges, then a
 * new level, each cheered by the trainer (in the lifter's chosen outfit). Each screen has one primary button; "Skip" claims the rest and closes. Reduced motion keeps the art still: no pop,
 * rays, burst, flips or count-ups, just the finished state.
 */
export function CelebrationChain() {
  const chain = useCelebrationQueue((s) => s.chain);
  usePendingCelebrations();
  // A new chain remounts, so it always starts at its first screen.
  return chain.length > 0 ? <ChainView key={chain[0].id} chain={chain} /> : null;
}

/**
 * Once the store has loaded (cloud included, so claims from another device count), shows anything the latest
 * Session earned that was never claimed, for example when the app closed mid-chain. Checks once per account.
 */
function usePendingCelebrations() {
  const hydrated = useAppStore((s) => s.hydrated);
  // Local-only mode flags `hydrated` at once, before this browser's saved store has loaded; wait for that too.
  const [restored, setRestored] = useState(() => useAppStore.persist.hasHydrated());
  useEffect(() => useAppStore.persist.onFinishHydration(() => setRestored(true)), []);
  // Local-only mode has no owner; it is one account.
  const owner = useAppStore((s) => s.ownerId) ?? "local";
  const checked = useRef<string | null>(null);
  useEffect(() => {
    if (!hydrated || !restored || checked.current === owner) return;
    checked.current = owner;
    if (useCelebrationQueue.getState().chain.length > 0) return;
    const state = useAppStore.getState();
    const pending = pendingCelebrations(storeSnapshot(state), Date.now(), state.progressSeen);
    if (pending.length > 0) showCelebrations(pending);
  }, [hydrated, restored, owner]);
}

function ChainView({ chain }: { chain: Celebration[] }) {
  const clear = useCelebrationQueue((s) => s.clear);
  const markProgressSeen = useAppStore((s) => s.markProgressSeen);
  const [index, setIndex] = useState(0);
  const reduce = useReducedMotion() ?? false;

  const current = chain[index];
  // A short pulse as each reward screen lands; the summary waits for its Claim XP press.
  useEffect(() => {
    if (current && current.kind !== "summary") haptic([20, 40, 30]);
  }, [current]);
  if (!current) return null;
  const last = index === chain.length - 1;

  const next = () => {
    if (current.kind === "summary") haptic(15);
    markProgressSeen("claimed", [current.id]);
    if (last) clear(); else setIndex(index + 1);
  };
  const skip = () => {
    markProgressSeen("claimed", chain.slice(index).map((c) => c.id));
    clear();
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="celebration-title"
      className="fixed inset-0 z-[var(--z-overlay)] flex flex-col overflow-hidden bg-background">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[55%] transition-colors duration-500"
        style={{ background: `linear-gradient(to bottom, ${backdrop(current)}38, ${backdrop(current)}10 55%, transparent)` }} />
      <div className="relative flex justify-end px-4 pt-[max(env(safe-area-inset-top),12px)]">
        {!last && (
          <button type="button" onClick={skip} className="min-h-[44px] px-2 text-sm text-text-muted">
            Skip
          </button>
        )}
      </div>
      <AnimatePresence mode="wait">
        <motion.div
          key={current.id}
          className="relative flex flex-1 flex-col items-center justify-center px-6 text-center"
          initial={{ opacity: 0, y: reduce ? 0 : 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: reduce ? 0 : -16 }}
          transition={reduce ? { duration: 0.2 } : spring.smooth}
        >
          <Screen celebration={current} reduce={reduce} />
          <TrainerSays pose="cheering" size={64} className="mt-8 w-full max-w-sm text-left">
            <p>{trainerLine(current)}</p>
          </TrainerSays>
        </motion.div>
      </AnimatePresence>
      <div className="relative px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-3">
        <Button block size="lg" onClick={next} autoFocus>
          {current.kind === "summary" ? "Claim XP" : last ? "Done" : "Continue"}
        </Button>
      </div>
    </div>
  );
}

/** The backdrop tint behind each screen: XP teal, flame orange, the badge's own glow, level gold. */
function backdrop(c: Celebration): string {
  if (c.kind === "summary") return "#14b8a6";
  if (c.kind === "streak") return "#f97316";
  if (c.kind === "badge") return badgeGlow(c.badge, c.tier);
  return "#f5c542";
}

function Screen({ celebration: c, reduce }: { celebration: Celebration; reduce: boolean }) {
  if (c.kind === "summary") {
    const bar = levelBarFill(c.xpBefore, c.xp);
    return (
      <>
        <Stage color="#14b8a6" reduce={reduce} burst={false}>
          <XpOrb size={112} />
        </Stage>
        <p className="mt-3 num-display text-[56px] leading-none text-teal" style={{ textShadow: "0 0 24px rgba(20,184,166,0.45)" }}>
          <CountUp to={c.xp} reduce={reduce} prefix="+" delay={0.35} />
        </p>
        <h2 id="celebration-title" className="mt-2 text-xl">XP from this session</h2>
        <div className="mt-6 flex w-full max-w-sm items-center gap-3">
          <LevelShield level={bar.level} size={48} />
          <div className="min-w-0 flex-1 text-left">
            <p className="text-sm text-foreground">Level {bar.level}</p>
            <LevelBar from={bar.from} to={bar.to} reduce={reduce} className="mt-1.5" />
          </div>
        </div>
        <div className="mt-5 grid w-full max-w-sm grid-cols-2 gap-2">
          <Chip label={c.sets === 1 ? "Set logged" : "Sets logged"}><CountUp to={c.sets} reduce={reduce} delay={0.5} /></Chip>
          <Chip label={c.personalBests === 1 ? "Personal best" : "Personal bests"} tone={c.personalBests > 0 ? "text-warning" : undefined}>
            <CountUp to={c.personalBests} reduce={reduce} delay={0.6} />
          </Chip>
        </div>
      </>
    );
  }
  if (c.kind === "streak") {
    return (
      <>
        <Stage color="#f97316" reduce={reduce} flare>
          <StreakFlame current={c.to} size={136} live />
        </Stage>
        <p className="mt-2 num-display text-[76px] leading-none text-foreground" style={{ textShadow: "0 0 28px rgba(249,115,22,0.5)" }}>
          <FlipNumber from={c.from} to={c.to} reduce={reduce} />
        </p>
        <h2 id="celebration-title" className="mt-1 text-xl">week streak</h2>
        <WeekDots dots={c.weekDots} reduce={reduce} />
        <p className="mt-6 max-w-xs text-sm text-text-secondary">
          {c.passesEarned > 0 ? `You earned ${plural(c.passesEarned, "pass", "passes")}. ` : ""}
          Finish next week&apos;s sessions to make it {c.to + 1}.
        </p>
      </>
    );
  }
  if (c.kind === "badge") {
    const def = badgeDef(c.badge);
    return (
      <>
        <Stage color={badgeGlow(c.badge, c.tier)} reduce={reduce}>
          <BadgeArt id={c.badge} tier={c.tier} size={176} />
        </Stage>
        <p className="mt-4 text-sm text-text-muted">Badge earned{def.thresholds.length > 1 ? `, ${tierName(c.tier).toLowerCase()} tier` : ""}</p>
        <h2 id="celebration-title" className="mt-1 text-[28px] font-normal tracking-[-0.02em]">{def.name}</h2>
        <p className="mt-2 max-w-xs text-sm text-text-secondary">{def.earnedLine(def.thresholds[c.tier - 1])}</p>
        {c.earnedAt !== null && (
          <p className="mt-1 text-xs text-text-muted">
            Earned {new Date(c.earnedAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}
          </p>
        )}
      </>
    );
  }
  const unlocked = c.unlocks.map(unlockById).filter((u) => u !== undefined);
  return (
    <>
      <Stage color="#f5c542" reduce={reduce}>
        <LevelShield level={c.to} size={164} />
      </Stage>
      <h2 id="celebration-title" className="mt-4 text-[28px] font-normal tracking-[-0.02em]">Level {c.to}</h2>
      <p className="mt-2 max-w-xs text-sm text-text-secondary">You reached level {c.to}. Keep training to reach level {c.to + 1}.</p>
      {unlocked.length > 0 && (
        <motion.div className="card-flat mt-5 flex w-full max-w-sm items-center gap-3 px-3 py-3 text-left"
          initial={reduce ? false : { opacity: 0, y: 12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={reduce ? { duration: 0 } : { ...spring.bouncy, delay: 0.55 }}>
          <UnlockChest open size={52} />
          <p className="text-sm text-foreground">
            Unlocked: {unlocked.map(unlockLabel).join(", ")}. {unlocked.length > 1 ? "Choose them" : "Choose it"} in Settings, under Look.
          </p>
        </motion.div>
      )}
    </>
  );
}

/** The trainer cheers each screen with one calm line. */
function trainerLine(c: Celebration): string {
  if (c.kind === "summary") return "Good session. Every hard set moves you toward the next level.";
  if (c.kind === "streak") return "Another full week. Showing up like this is what builds muscle.";
  if (c.kind === "badge") return "You earned this one. Nice work.";
  return "New level. Steady training got you here.";
}

/**
 * The reward's stage: a glow and slowly turning rays behind the art, the art popping in with overshoot and a slight
 * turn, then a burst of pieces. `flare` gives the streak flame a hotter, taller pop. Reduced motion shows the art
 * and a still glow only.
 */
function Stage({ color, reduce, burst = true, flare = false, children }: {
  color: string; reduce: boolean; burst?: boolean; flare?: boolean; children: React.ReactNode;
}) {
  return (
    <div className="relative flex items-center justify-center">
      <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 h-[300px] w-[300px] -translate-x-1/2 -translate-y-1/2">
        {!reduce && (
          <motion.div className="absolute inset-0 rounded-full opacity-60"
            style={{
              background: `repeating-conic-gradient(from 0deg, ${color}55 0deg 9deg, transparent 9deg 24deg)`,
              maskImage: "radial-gradient(circle, black 18%, transparent 68%)",
              WebkitMaskImage: "radial-gradient(circle, black 18%, transparent 68%)",
            }}
            initial={{ rotate: 0, scale: 0.4, opacity: 0 }} animate={{ rotate: 360, scale: 1, opacity: 0.6 }}
            transition={{ rotate: { duration: 24, repeat: Infinity, ease: "linear" }, scale: spring.gentle, opacity: { duration: 0.4 } }} />
        )}
        <motion.div className="absolute inset-[18%] rounded-full blur-2xl"
          style={{ background: `radial-gradient(circle, ${color}90 0%, ${color}30 45%, transparent 70%)` }}
          initial={reduce ? false : { scale: 0.3, opacity: 0 }}
          animate={reduce ? { opacity: 1 } : { scale: [0.3, 1.15, 1], opacity: 1 }}
          transition={reduce ? { duration: 0 } : { duration: 0.7, ease: "easeOut" }} />
      </div>
      <motion.div className="relative"
        initial={reduce ? false : flare ? { scale: 0.2, y: 24, opacity: 0 } : { scale: 0.3, rotate: -14, opacity: 0 }}
        animate={reduce ? {} : flare
          ? { scale: [0.2, 1.28, 0.94, 1], y: 0, opacity: 1, filter: ["brightness(1)", "brightness(1.6)", "brightness(1)"] }
          : { scale: 1, rotate: 0, opacity: 1 }}
        transition={reduce ? { duration: 0 } : flare ? { duration: 0.8, ease: "easeOut" } : { ...spring.bouncy, delay: 0.05 }}>
        {children}
      </motion.div>
      {burst && !reduce && <Burst color={color} />}
    </div>
  );
}

const BURST = ["#14b8a6", "#f5c542", "#f97316", "#ec4899", "#60a5fa", "#a855f7", "#ffffff"];

/** Pieces thrown out from the art's centre, then falling away. Never rendered under reduced motion. */
function Burst({ color }: { color: string }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 h-0 w-0">
      {Array.from({ length: 32 }, (_, i) => {
        const angle = (i / 32) * Math.PI * 2 + (i % 3) * 0.13;
        const dist = 110 + (i % 5) * 26;
        const x = Math.cos(angle) * dist, y = Math.sin(angle) * dist;
        const shape = i % 3 === 0 ? "h-2 w-2 rounded-full" : i % 3 === 1 ? "h-2.5 w-1.5 rounded-sm" : "h-1.5 w-3 rounded-sm";
        return (
          <motion.span key={i} className={cn("absolute -ml-1 -mt-1", shape)}
            style={{ background: i % 4 === 0 ? color : BURST[i % BURST.length] }}
            initial={{ x: 0, y: 0, opacity: 0, scale: 0.4, rotate: 0 }}
            animate={{ x: [0, x, x * 1.1], y: [0, y, y + 140], opacity: [0, 1, 0], scale: [0.4, 1, 0.8], rotate: (i % 2 ? 1 : -1) * 300 }}
            transition={{ duration: 1.5, delay: 0.12 + (i % 4) * 0.03, ease: "easeOut", times: [0, 0.35, 1] }} />
        );
      })}
    </div>
  );
}

/** The level bar filling from `from` to `to` (0 to 1) after a beat. Reduced motion shows `to` at once. */
function LevelBar({ from, to, reduce, className }: { from: number; to: number; reduce: boolean; className?: string }) {
  return (
    <div role="progressbar" aria-label="Level progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(to * 100)}
      className={cn("h-3 overflow-hidden rounded-full bg-white/[0.08] shadow-[inset_0_1px_2px_rgba(0,0,0,0.4)]", className)}>
      <motion.div className="h-full rounded-full bg-gradient-to-r from-teal to-[#5eead4] shadow-[0_0_12px_rgba(20,184,166,0.6)]"
        initial={reduce ? false : { width: `${from * 100}%` }} animate={{ width: `${to * 100}%` }}
        transition={reduce ? { duration: 0 } : { ...spring.gentle, delay: 0.7 }} />
    </div>
  );
}

/** This week's dots, filling one by one in flame colours. */
function WeekDots({ dots, reduce }: { dots: Extract<Celebration, { kind: "streak" }>["weekDots"]; reduce: boolean }) {
  return (
    <ol className="mt-6 flex gap-2.5" aria-label="This week">
      {dots.map((d, i) => (
        <li key={d.date} aria-label={`${new Date(d.date).toLocaleDateString(undefined, { weekday: "long" })}${d.trained ? ", trained" : ""}`}
          className={cn("relative h-4 w-4 rounded-full bg-white/[0.1]", d.isToday && "ring-2 ring-white/40 ring-offset-2 ring-offset-background")}>
          {d.trained && (
            <motion.span className="absolute inset-0 rounded-full bg-gradient-to-b from-[#fde047] to-[#f97316] shadow-[0_0_10px_rgba(249,115,22,0.7)]"
              initial={reduce ? false : { scale: 0 }} animate={{ scale: 1 }}
              transition={reduce ? { duration: 0 } : { ...spring.bouncy, delay: 0.6 + i * 0.08 }} />
          )}
        </li>
      ))}
    </ol>
  );
}

/** The streak number ticking up one week at a time, each digit flipping in from below. Reduced motion shows `to`. */
function FlipNumber({ from, to, reduce }: { from: number; to: number; reduce: boolean }) {
  // At most a few ticks, so a long jump still lands quickly.
  const start = Math.max(from, to - 4);
  const [shown, setShown] = useState(reduce ? to : start);
  useEffect(() => {
    if (reduce || shown >= to) return;
    const t = setTimeout(() => setShown((n) => n + 1), shown === start ? 650 : 320);
    return () => clearTimeout(t);
  }, [reduce, shown, start, to]);
  const value = reduce ? to : shown;
  return (
    <span aria-label={String(to)} className="relative inline-flex overflow-hidden px-1">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={value} className="inline-block"
          initial={reduce ? false : { y: "70%", opacity: 0, scale: 0.8 }} animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={reduce ? undefined : { y: "-70%", opacity: 0 }} transition={reduce ? { duration: 0 } : spring.bouncy}>
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Chip({ label, tone, children }: { label: string; tone?: string; children: React.ReactNode }) {
  return (
    <div className="card-flat flex flex-col items-center px-2 py-3.5">
      <span className={cn("num-display text-[26px] leading-none", tone ?? "text-foreground")}>{children}</span>
      <span className="mt-2 text-xs text-text-muted">{label}</span>
    </div>
  );
}

/** Counts up to `to` after `delay` seconds; with reduced motion it shows the number at once. */
function CountUp({ from = 0, to, reduce, prefix = "", delay = 0 }: { from?: number; to: number; reduce: boolean; prefix?: string; delay?: number }) {
  const still = reduce || from === to;
  const [shown, setShown] = useState(from);
  useEffect(() => {
    if (still) return;
    const controls = animate(from, to, { duration: 0.9, delay, ease: "easeOut", onUpdate: (v) => setShown(Math.round(v)) });
    return () => controls.stop();
  }, [from, to, still, delay]);
  return <span aria-label={`${prefix}${to}`}>{prefix}{still ? to : shown}</span>;
}
