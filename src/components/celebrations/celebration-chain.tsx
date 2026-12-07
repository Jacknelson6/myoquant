"use client";

import { useEffect, useRef, useState } from "react";
import { animate, AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Button } from "@/components/ui";
import { plural } from "@/lib/home-summary";
import { useAppStore } from "@/lib/store";
import type { Celebration } from "@/lib/progress/celebrations";
import { pendingCelebrations } from "@/lib/progress/celebrations";
import { storeSnapshot } from "@/lib/review/snapshot";
import { Myo } from "@/components/myo/myo";
import { momentLines, pickLine, type MyoPose } from "@/lib/progress/myo-voice";
import { showCelebrations, useCelebrationQueue } from "./queue";
import { BadgeArt, LevelShield, tierName } from "@/components/badges/badge-art";
import { haptic, LevelBar, StreakFlame, XpOrb } from "@/components/rewards/reward-art";
import { WeekRow } from "@/components/streak/week-row";
import { useProgress } from "@/components/use-progress";
import { bandGlow, REWARD_ACCENT, tierGlow, tint } from "@/lib/progress/art";
import { levelBarFill } from "@/lib/progress/engine";
import { badgeDef } from "@/lib/progress/badges";
import { holdLessons } from "@/lib/progress/lesson-queue";

/**
 * The one-screen moments after "Save and finish": summary with Claim XP, then a grown streak, new badges, then a
 * new level, each cheered by Myo. Every screen shares one rhythm: the art centered in the upper half, a tight
 * title group, Myo's slot, and one glass button pinned at the bottom. There is no Skip: Escape or the back
 * gesture does what the button does. The look is measured and ember only: a calm heat bloom, numbers counting up, a
 * bar filling. Reduced motion keeps everything still and shows the finished state.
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
  useEffect(() => holdLessons(), []);
  const reduce = useReducedMotion() ?? false;

  const current = chain[index];
  // A short pulse as each reward screen lands; the summary waits for its Claim XP press.
  useEffect(() => {
    if (current && current.kind !== "summary") haptic([20, 40, 30]);
  }, [current]);

  const last = index === chain.length - 1;
  /** Claims this screen and moves on. `fromBack` is the back gesture, which already popped our history entry. */
  const advance = (fromBack: boolean) => {
    if (!current) return;
    if (current.kind === "summary") haptic(15);
    markProgressSeen("claimed", [current.id]);
    if (last) {
      clear();
      if (!fromBack && isChainEntry()) history.back();
    } else {
      setIndex(index + 1);
      if (fromBack) pushChainEntry();
    }
  };
  const advanceRef = useRef(advance);
  useEffect(() => { advanceRef.current = advance; });

  // Escape and the back gesture both act as the button. A same-URL history entry catches back without leaving the page.
  useEffect(() => {
    if (!isChainEntry()) pushChainEntry();
    const onPop = () => advanceRef.current(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      advanceRef.current(false);
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  if (!current) return null;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="celebration-title"
      className="fixed inset-0 z-[var(--z-overlay)] flex flex-col overflow-hidden bg-background pt-[max(env(safe-area-inset-top),12px)]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[55%]"
        style={{ background: `linear-gradient(to bottom, ${tint(REWARD_ACCENT, glowFor(current) / 3)}, transparent)` }} />
      <AnimatePresence mode="wait">
        <motion.div
          key={current.id}
          className="relative flex min-h-0 flex-1 flex-col items-center px-6 text-center"
          initial={{ opacity: 0, y: reduce ? 0 : 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: reduce ? 0 : -8 }}
          transition={{ duration: reduce ? 0.15 : 0.35, ease: EASE }}
        >
          <Screen celebration={current} reduce={reduce} />
          {/* Myo's slot: same place and height on every screen. He reacts to the moment; his line slides in beside him. */}
          <div className="mt-auto flex min-h-[80px] w-full max-w-sm items-end gap-3 pt-4">
            <Myo pose={poseFor(current)} size={72} />
            <motion.p className="min-w-0 flex-1 pb-3 text-left text-base leading-snug text-foreground/90"
              initial={reduce ? { opacity: 0 } : { opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }}
              transition={{ duration: reduce ? 0.15 : 0.45, delay: reduce ? 0 : 0.55, ease: EASE }}>
              {myoLine(current)}
            </motion.p>
          </div>
        </motion.div>
      </AnimatePresence>
      <div className="relative px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-4">
        <Button block size="lg" variant="glass" onClick={() => advance(false)} autoFocus>
          {current.kind === "summary" ? "Claim XP" : last ? "Done" : "Continue"}
        </Button>
      </div>
    </div>
  );
}

const isChainEntry = () => typeof history !== "undefined" && Boolean((history.state as { celebration?: boolean } | null)?.celebration);
// Keeps the router's own state so going back lands on the same page, untouched.
const pushChainEntry = () => history.pushState({ ...(history.state as object | null), celebration: true }, "");

/** A long, settled ease out: motion that measures rather than bounces. */
const EASE = [0.16, 1, 0.3, 1] as const;

/** How hot the ember glows behind each screen: the badge's tier or the level's band sets it. */
function glowFor(c: Celebration): number {
  if (c.kind === "badge") return tierGlow(c.tier);
  if (c.kind === "level") return bandGlow(c.to);
  return 26;
}

/**
 * One screen's layout: the art centered in the upper half with room around it, then the title group (eyebrow,
 * title, one line, and an optional detail such as the earned date or a bar).
 */
function Layout({ art, eyebrow, title, line, children }: {
  art: React.ReactNode; eyebrow: string; title: React.ReactNode; line?: React.ReactNode; children?: React.ReactNode;
}) {
  return (
    <>
      <div className="flex h-[44%] min-h-[200px] w-full shrink-0 items-center justify-center">{art}</div>
      <div className="flex w-full max-w-sm flex-col items-center">
        <p className="font-mono text-2xs uppercase tracking-[0.14em] text-text-muted">{eyebrow}</p>
        <h2 id="celebration-title" className="mt-2 text-title font-light leading-tight tracking-[-0.02em] text-foreground">{title}</h2>
        {line && <p className="mt-1.5 text-sm text-text-muted">{line}</p>}
        {children}
      </div>
    </>
  );
}

function Screen({ celebration: c, reduce }: { celebration: Celebration; reduce: boolean }) {
  if (c.kind === "summary") {
    const bar = levelBarFill(c.xpBefore, c.xp);
    return (
      <Layout art={<Stage glow={glowFor(c)} reduce={reduce}><XpOrb size={112} /></Stage>}
        eyebrow="Session complete"
        title={<span className="font-mono text-display-lg font-light tracking-[-0.04em] tabular-nums"><CountUp to={c.xp} reduce={reduce} prefix="+" delay={0.35} /> <span className="text-title text-text-muted">XP</span></span>}
        line={`${plural(c.sets, "set")}, ${plural(c.personalBests, "personal best")}`}>
        <div className="mt-6 w-full text-left">
          <p className="mb-2 text-xs text-text-muted">Level {bar.level}</p>
          <LevelBar fromXp={bar.fromXp} toXp={bar.toXp} size={bar.size} delay={0.7} label={`Level ${bar.level} progress`} />
        </div>
      </Layout>
    );
  }
  if (c.kind === "streak") {
    return (
      <Layout art={<Stage glow={glowFor(c)} reduce={reduce} flare><StreakFlame current={c.to} size={112} live /></Stage>}
        eyebrow="Streak"
        title={<><span className="font-mono text-display-lg font-light tracking-[-0.04em] tabular-nums"><FlipNumber from={c.from} to={c.to} reduce={reduce} /></span> day streak</>}
        line={c.passesEarned > 0 ? `You earned ${plural(c.passesEarned, "pass", "passes")}.` : undefined}>
        <WeekRow dots={c.weekDots} delay={0.6} className="mt-6" />
      </Layout>
    );
  }
  if (c.kind === "badge") {
    const def = badgeDef(c.badge);
    return (
      <Layout art={<Stage glow={glowFor(c)} reduce={reduce}><BadgeArt id={c.badge} tier={c.tier} size={168} /></Stage>}
        eyebrow={def.thresholds.length > 1 ? `${tierName(c.tier)} tier` : "Badge earned"}
        title={def.name}
        line={def.earnedLine(def.thresholds[c.tier - 1])}>
        {c.earnedAt !== null && (
          <p className="mt-3 font-mono text-2xs text-text-muted">
            Earned {new Date(c.earnedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
          </p>
        )}
      </Layout>
    );
  }
  return <LevelScreen celebration={c} reduce={reduce} />;
}

function LevelScreen({ celebration: c, reduce }: { celebration: Extract<Celebration, { kind: "level" }>; reduce: boolean }) {
  const { xp } = useProgress();
  // The bar shows where this level stands now; a later level only appears if the chain is stale.
  const showBar = xp.level === c.to;
  return (
    <Layout art={<Stage glow={glowFor(c)} reduce={reduce}><LevelShield level={c.to} size={152} /></Stage>}
      eyebrow="Level reached"
      title={`Level ${c.to}`}>
      {showBar && (
        <div className="mt-6 w-full text-left">
          <p className="mb-2 text-xs text-text-muted">Toward level {c.to + 1}</p>
          <LevelBar fromXp={0} toXp={xp.intoLevel} size={xp.intoLevel + xp.toNextLevel} delay={0.6} label={`Level ${c.to} progress`} />
        </div>
      )}
    </Layout>
  );
}

/** Myo's line for each screen, from his voice file. Variants are picked by the screen's id, so a line never flickers. */
function myoLine(c: Celebration): string {
  if (c.kind === "summary") return pickLine(momentLines.sessionSaved, c.id);
  if (c.kind === "streak") return momentLines.streak(c.to);
  if (c.kind === "badge") return pickLine(momentLines.badge, c.id);
  return momentLines.levelUp;
}

/** How Myo reacts: a bounce for a badge or a streak, proud for a level or a personal best. */
function poseFor(c: Celebration): MyoPose {
  if (c.kind === "level") return "proud";
  if (c.kind === "summary") return c.personalBests > 0 ? "proud" : "cheering";
  return "cheering";
}

/**
 * The reward's stage: a calm ember heat bloom behind the art, at the strength its tier or band earns, and the art
 * settling in. `flare` lifts the streak flame with a brief brightening. Reduced motion shows a still glow.
 */
function Stage({ glow, reduce, flare = false, children }: { glow: number; reduce: boolean; flare?: boolean; children: React.ReactNode }) {
  return (
    <div className="relative flex items-center justify-center">
      <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 h-[280px] w-[280px] -translate-x-1/2 -translate-y-1/2">
        <motion.div className="absolute inset-[14%] rounded-full blur-3xl"
          style={{ background: `radial-gradient(circle, ${tint(REWARD_ACCENT, glow)} 0%, ${tint(REWARD_ACCENT, glow / 3)} 45%, transparent 70%)` }}
          initial={reduce ? false : { scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={reduce ? { duration: 0 } : { duration: 1.4, ease: EASE }} />
      </div>
      <motion.div className="relative"
        initial={reduce ? false : { scale: 0.94, y: 6, opacity: 0 }}
        animate={reduce ? {} : flare
          ? { scale: 1, y: 0, opacity: 1, filter: ["brightness(1)", "brightness(1.2)", "brightness(1)"] }
          : { scale: 1, y: 0, opacity: 1 }}
        transition={reduce ? { duration: 0 } : { duration: flare ? 1.1 : 0.8, ease: EASE }}>
        {children}
      </motion.div>
    </div>
  );
}

/** The streak number ticking up one day at a time, each figure sliding in. Reduced motion shows `to`. */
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
          initial={reduce ? false : { y: "50%", opacity: 0 }} animate={{ y: 0, opacity: 1 }}
          exit={reduce ? undefined : { y: "-50%", opacity: 0 }} transition={reduce ? { duration: 0 } : { duration: 0.3, ease: EASE }}>
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** Counts up to `to` after `delay` seconds; with reduced motion it shows the number at once. */
function CountUp({ from = 0, to, reduce, prefix = "", delay = 0 }: { from?: number; to: number; reduce: boolean; prefix?: string; delay?: number }) {
  const still = reduce || from === to;
  const [shown, setShown] = useState(from);
  useEffect(() => {
    if (still) return;
    const controls = animate(from, to, { duration: 1.1, delay, ease: EASE, onUpdate: (v) => setShown(Math.round(v)) });
    return () => controls.stop();
  }, [from, to, still, delay]);
  return <span aria-label={`${prefix}${to}`}>{prefix}{still ? to : shown}</span>;
}
