"use client";

import { useId, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useAppStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { XP_TABLE } from "@/lib/progress/engine";
import { estimate1RM } from "@/lib/training/metrics";
import {
  BLOCK_EXAMPLE, ZONE_LABEL, ZONES, exampleMuscle, zoneFor, type ExampleMuscle, type LandmarkZone, type Visual,
} from "@/lib/progress/learn";

const EASE = [0.22, 1, 0.36, 1] as const;

/** The lifter's most trained muscle in this block, or the example chest. */
export function useExampleMuscle(): ExampleMuscle {
  const profile = useAppStore((s) => s.profile);
  const mesocycles = useAppStore((s) => s.mesocycles);
  return useMemo(() => exampleMuscle(profile, mesocycles), [profile, mesocycles]);
}

/** A tappable visual: which index the lifter picked, and once checked, which one was right. */
export interface TapState { picked: number | null; onPick: (i: number) => void; reveal: number | null }

export function LessonVisual({ visual }: { visual: Visual }) {
  switch (visual.kind) {
    case "landmarks": return <LandmarkBar highlight={visual.highlight} marker={visual.marker} slider={visual.slider} />;
    case "weeks": return <WeekBars show={visual.show} highlight={visual.highlight} />;
    case "block": return <BlockChart highlight={visual.highlight} />;
    case "checkin": return <CheckinRows highlight={visual.highlight} />;
    case "stimulus": return <StimulusRows />;
    case "reps": return <RepPips done={visual.done} left={visual.left} />;
    case "ranges": return <RangeBands />;
    case "lift": return <LiftCard />;
    case "xp": return <XpRows />;
  }
}

// ---- Landmark bar ------------------------------------------------------------------------------------------------------

const ZONE_FILL: Record<LandmarkZone, string> = {
  below: "bg-white/[0.05]",
  keep: "bg-white/[0.14]",
  grow: "bg-[color-mix(in_oklab,var(--color-ember)_38%,transparent)]",
  "sweet-spot": "bg-[color-mix(in_oklab,var(--color-ember)_80%,transparent)]",
  limit: "bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.14)_0_4px,rgba(255,255,255,0.04)_4px_8px)]",
};

/** Keep, Grow, Sweet spot and Limit on one bar, from the lifter's own numbers. */
export function LandmarkBar({ highlight, marker, slider, tap }: { highlight?: LandmarkZone; marker?: boolean; slider?: boolean; tap?: TapState }) {
  const m = useExampleMuscle();
  const reduce = useReducedMotion();
  const sliderId = useId();
  const lm = m.landmarks;
  const max = Math.max(lm.mrv + 4, Math.ceil(lm.mrv * 1.25));
  const now = m.ramp[m.week - 1] ?? lm.mev;
  const [sets, setSets] = useState(now);
  const edges = [0, lm.mv, lm.mev, lm.mav, lm.mrv, max];
  // Tap checks give every zone the same width, so each is a fair touch target; ticks follow the same scale.
  const share = (n: number) => {
    const v = Math.min(max, Math.max(0, n));
    if (!tap) return v / max;
    const i = Math.max(0, edges.findIndex((e, k) => k > 0 && v <= e) - 1);
    const span = edges[i + 1] - edges[i];
    return (i + (span > 0 ? (v - edges[i]) / span : 0)) / ZONES.length;
  };
  const pct = (n: number) => `${share(n) * 100}%`;
  const zone = zoneFor(sets, lm);
  const ticks = [
    { name: "Keep", at: lm.mv, up: false }, { name: "Grow", at: lm.mev, up: true },
    { name: "Sweet spot", at: lm.mav, up: false }, { name: "Limit", at: lm.mrv, up: true },
  ];
  const showMarker = marker || slider;

  return (
    <figure className="w-full">
      {showMarker && (
        <figcaption className="mb-2 flex items-baseline justify-between gap-3 text-sm">
          <span className="text-foreground">{m.muscle}</span>
          <span className="font-mono tabular-nums text-text-muted" aria-live="polite">
            <span className="text-foreground">{sets}</span> sets <span className="text-ember">{ZONE_LABEL[zone]}</span>
          </span>
        </figcaption>
      )}
      <div className="relative px-1 pb-9 pt-9">
        {ticks.filter((t) => t.up).map((t) => <Tick key={t.name} {...t} left={pct(t.at)} dim={!!highlight && !matches(highlight, t.name)} />)}
        <div className={cn("relative flex w-full overflow-hidden rounded-full", tap ? "h-11" : "h-3.5")}>
          {ZONES.map((z, i) => {
            const width = `${(share(edges[i + 1]) - share(edges[i])) * 100}%`;
            const dim = highlight ? highlight !== z : false;
            const cls = cn("relative h-full transition-opacity duration-300", ZONE_FILL[z], dim && "opacity-35",
              i > 0 && "border-l border-background/70");
            if (!tap) return <motion.span key={z} className={cls} style={{ width }} initial={reduce ? false : { opacity: 0 }} animate={{ opacity: dim ? 0.35 : 1 }} transition={{ duration: 0.4, delay: reduce ? 0 : i * 0.06 }} />;
            const picked = tap.picked === i;
            const right = tap.reveal === i;
            return (
              <button key={z} type="button" style={{ width }} aria-label={ZONE_LABEL[z]} aria-pressed={picked}
                disabled={tap.reveal !== null} onClick={() => tap.onPick(i)}
                className={cn(cls, "outline-none", picked && "ring-2 ring-inset ring-foreground", right && "ring-2 ring-inset ring-ember")} />
            );
          })}
          {showMarker && (
            <motion.span aria-hidden="true" className="absolute inset-y-0 w-[3px] -translate-x-1/2 rounded-full bg-foreground shadow-[0_0_10px_rgba(255,255,255,0.6)]"
              initial={false} animate={{ left: pct(sets) }} transition={reduce ? { duration: 0 } : { duration: 0.25, ease: EASE }} />
          )}
        </div>
        {ticks.filter((t) => !t.up).map((t) => <Tick key={t.name} {...t} left={pct(t.at)} dim={!!highlight && !matches(highlight, t.name)} />)}
      </div>
      {slider && (
        <div className="mt-1">
          <label htmlFor={sliderId} className="sr-only">Weekly sets for {m.muscle}</label>
          <input id={sliderId} type="range" min={0} max={max} step={1} value={sets} onChange={(e) => setSets(Number(e.target.value))}
            className="h-11 w-full cursor-pointer accent-[var(--color-ember)]" />
        </div>
      )}
    </figure>
  );
}

const matches = (z: LandmarkZone, name: string) => ZONE_LABEL[z] === name;

function Tick({ name, at, up, left, dim }: { name: string; at: number; up: boolean; left: string; dim: boolean }) {
  return (
    <span className={cn("absolute flex -translate-x-1/2 flex-col items-center whitespace-nowrap text-2xs leading-tight transition-opacity",
      up ? "top-0" : "bottom-0 flex-col-reverse", dim ? "opacity-40" : "opacity-100")} style={{ left }}>
      <span className="text-foreground/85">{name}</span>
      <span className="font-mono tabular-nums text-text-muted">{at}</span>
    </span>
  );
}

// ---- Week bars -----------------------------------------------------------------------------------------------------------

/** BLOCK_EXAMPLE by week: sets or reps left. Tappable for "tap the week" checks. */
export function WeekBars({ show, highlight, tap }: { show: "sets" | "repsLeft"; highlight?: number; tap?: TapState }) {
  const reduce = useReducedMotion();
  const top = show === "sets" ? Math.max(...BLOCK_EXAMPLE.map((w) => w.sets)) : 4;
  return (
    <div className="flex h-44 w-full items-end gap-2" role={tap ? "group" : "img"}
      aria-label={tap ? "Weeks of the plan" : BLOCK_EXAMPLE.map((w) => `Week ${w.week}: ${w.deload ? "deload" : show === "sets" ? `${w.sets} sets` : `${w.repsLeft} left`}`).join(", ")}>
      {BLOCK_EXAMPLE.map((w, i) => {
        const value = show === "sets" ? w.sets : w.repsLeft;
        const h = w.deload && show === "repsLeft" ? 0.18 : Math.max(0.06, value / top);
        const hot = highlight === i || tap?.reveal === i;
        const picked = tap?.picked === i;
        const label = w.deload ? (show === "sets" ? String(w.sets) : "Easy") : show === "sets" ? String(value) : `${value}`;
        const bar = (
          <>
            <span className="mb-1.5 font-mono text-xs tabular-nums text-text-muted">{label}</span>
            <motion.span className={cn("w-full origin-bottom rounded-[4px]",
              w.deload ? "border border-dashed border-white/25 bg-white/[0.04]" : hot ? "bg-ember shadow-[0_0_16px_var(--color-ember-glow)]" : "bg-white/[0.16]",
              w.deload && hot && "border-ember bg-[color-mix(in_oklab,var(--color-ember)_25%,transparent)]")}
              style={{ height: `${h * 100}%` }}
              initial={reduce ? false : { scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 0.45, ease: EASE, delay: reduce ? 0 : i * 0.06 }} />
            <span className={cn("mt-2 text-xs", hot ? "text-foreground" : "text-text-muted")}>{w.deload ? "Deload" : `W${w.week}`}</span>
          </>
        );
        return tap ? (
          <button key={w.week} type="button" onClick={() => tap.onPick(i)} disabled={tap.reveal !== null} aria-pressed={picked}
            aria-label={`Week ${w.week}${w.deload ? ", deload" : ""}`}
            className={cn("flex h-full min-w-[44px] flex-1 flex-col items-center justify-end rounded-[16px] px-1 pb-1 pt-2 transition-colors",
              picked ? "bg-white/[0.08] ring-2 ring-foreground" : "pointer-fine:hover:bg-white/[0.04]")}>
            {bar}
          </button>
        ) : (
          <div key={w.week} className="flex h-full flex-1 flex-col items-center justify-end">{bar}</div>
        );
      })}
    </div>
  );
}

// ---- Block chart ---------------------------------------------------------------------------------------------------------

/** One lift across BLOCK_EXAMPLE: sets as bars, the weight as a step line, reps and reps left under each week. */
export function BlockChart({ highlight }: { highlight?: number }) {
  const reduce = useReducedMotion();
  const weeks = BLOCK_EXAMPLE;
  const maxSets = Math.max(...weeks.map((w) => w.sets));
  const hard = weeks.filter((w) => !w.deload);
  const lo = Math.min(...hard.map((w) => w.weight)), hi = Math.max(...hard.map((w) => w.weight));
  const x = (i: number) => (i + 0.5) * 20; // viewBox 100 wide, 5 columns
  const y = (wt: number) => (hi === lo ? 10 : 16 - ((wt - lo) / (hi - lo)) * 12);
  const points = hard.map((w, i) => `${x(i)},${y(w.weight)}`).join(" ");
  return (
    <figure className="w-full" aria-label="One lift across a 5-week plan">
      <svg viewBox="0 0 100 20" className="h-10 w-full overflow-visible" aria-hidden="true" preserveAspectRatio="none">
        <motion.polyline points={points} fill="none" stroke="var(--color-ember)" strokeWidth="1.2" vectorEffect="non-scaling-stroke"
          initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.8, ease: EASE }} />
      </svg>
      <div className="grid grid-cols-5 gap-2 text-center">
        {weeks.map((w, i) => {
          const hot = highlight === i;
          return (
            <div key={w.week} className={cn("rounded-[16px] py-2 transition-colors", hot && "bg-[color-mix(in_oklab,var(--color-ember)_14%,transparent)] ring-1 ring-ember/60")}>
              <div className={cn("font-mono text-sm tabular-nums", hot ? "text-ember" : "text-foreground")}>{w.deload ? "Easy" : w.weight}</div>
              <div className="font-mono text-2xs tabular-nums text-text-muted">{w.deload ? " " : `×${w.reps}`}</div>
              <div className="mx-auto mt-2 flex h-16 w-5 items-end">
                <motion.span className={cn("block w-full origin-bottom rounded-[4px]", w.deload ? "border border-dashed border-white/25" : "bg-white/[0.18]")}
                  style={{ height: `${(w.sets / maxSets) * 100}%` }}
                  initial={reduce ? false : { scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 0.45, ease: EASE, delay: reduce ? 0 : 0.2 + i * 0.06 }} />
              </div>
              <div className="mt-1 font-mono text-2xs tabular-nums text-text-muted">{w.sets} sets</div>
              <div className="font-mono text-2xs tabular-nums text-text-muted">{w.deload ? "Deload" : `${w.repsLeft} left`}</div>
            </div>
          );
        })}
      </div>
      <figcaption className="mt-2 text-center text-xs text-text-muted">kg</figcaption>
    </figure>
  );
}

// ---- Small visuals -------------------------------------------------------------------------------------------------------

const ROW = "flex min-h-[48px] items-center justify-between rounded-[16px] border px-4 text-base";

function CheckinRows({ highlight }: { highlight?: "fresh" | "okay" | "sore" }) {
  const rows = [
    { id: "fresh", label: "Fresh", effect: "Up to 3 more sets" },
    { id: "okay", label: "Okay", effect: "Sets hold" },
    { id: "sore", label: "Sore", effect: "Sets hold" },
  ] as const;
  const hot = (id: string) => highlight === id || (highlight === "sore" && id === "okay");
  return (
    <div className="w-full space-y-2">
      {rows.map((r) => (
        <div key={r.id} className={cn(ROW, hot(r.id) ? "border-ember/60 bg-[color-mix(in_oklab,var(--color-ember)_10%,transparent)]" : "border-white/[0.08] bg-white/[0.03]")}>
          <span className="text-foreground">{r.label}</span>
          <span className={cn("text-sm", hot(r.id) ? "text-ember" : "text-text-muted")}>{r.effect}</span>
        </div>
      ))}
    </div>
  );
}

function StimulusRows() {
  const rows = [
    { label: "Barely felt it", effect: "+2 to 4 sets" },
    { label: "Good work", effect: "Same sets" },
    { label: "Way too much", effect: "−1 to 2 sets" },
  ];
  return (
    <div className="w-full space-y-2">
      {rows.map((r, i) => (
        <div key={r.label} className={cn(ROW, i === 0 ? "border-ember/60 bg-[color-mix(in_oklab,var(--color-ember)_10%,transparent)]" : "border-white/[0.08] bg-white/[0.03]")}>
          <span className="text-foreground">{r.label}</span>
          <span className={cn("font-mono text-sm tabular-nums", i === 0 ? "text-ember" : "text-text-muted")}>{r.effect}</span>
        </div>
      ))}
    </div>
  );
}

function RepPips({ done, left }: { done: number; left: number }) {
  const reduce = useReducedMotion();
  return (
    <figure className="w-full" aria-label={`${done} reps done, ${left} left`}>
      <div className="flex flex-wrap justify-center gap-1.5">
        {Array.from({ length: done + left }, (_, i) => (
          <motion.span key={i} className={cn("h-9 w-6 rounded-[4px]", i < done ? "bg-white/[0.22]" : "border-2 border-ember shadow-[0_0_10px_var(--color-ember-glow)]")}
            initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, delay: reduce ? 0 : i * 0.04 }} />
        ))}
      </div>
      <figcaption className="mt-3 text-center font-mono text-sm tabular-nums text-text-muted">
        <span className="text-foreground">{done}</span> done <span className="ml-3 text-ember">{left}</span> left
      </figcaption>
    </figure>
  );
}

function RangeBands() {
  const bands = [{ name: "Heavy", min: 5, max: 10 }, { name: "Moderate", min: 10, max: 20 }, { name: "Light", min: 20, max: 30 }];
  return (
    <div className="w-full space-y-3">
      {bands.map((b, i) => (
        <div key={b.name}>
          <div className="mb-1 flex justify-between text-sm">
            <span className="text-foreground">{b.name}</span>
            <span className="font-mono tabular-nums text-text-muted">{b.min} to {b.max}</span>
          </div>
          <div className="relative h-2.5 rounded-full bg-white/[0.06]">
            <span className="absolute inset-y-0 rounded-full" style={{ left: `${(b.min / 30) * 100}%`, width: `${((b.max - b.min) / 30) * 100}%`,
              background: `color-mix(in oklab, var(--color-ember) ${80 - i * 25}%, transparent)` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function LiftCard() {
  const max = Math.round(estimate1RM(100, 8));
  return (
    <div className="card-flat flex w-full items-center justify-between px-4 py-4">
      <div>
        <div className="text-base text-foreground">Bench press</div>
        <div className="font-mono text-sm tabular-nums text-text-muted">100 × 8</div>
      </div>
      <div className="text-right">
        <div className="font-mono text-2xl font-light tabular-nums text-ember">{max}</div>
        <div className="text-xs text-text-muted">Est. max</div>
      </div>
    </div>
  );
}

function XpRows() {
  const rows: [string, number][] = [["Session", XP_TABLE.session], ["Hard set", XP_TABLE.hardSet], ["New best", XP_TABLE.personalBest],
    ["Perfect week", XP_TABLE.perfectWeek], ["Lesson", XP_TABLE.lesson], ["Rest day check-in", XP_TABLE.restCheckin]];
  return (
    <div className="card-flat w-full divide-y divide-white/[0.06]">
      {rows.map(([label, xp]) => (
        <div key={label} className="flex min-h-[44px] items-center justify-between px-4 text-base">
          <span className="text-foreground">{label}</span>
          <span className="font-mono tabular-nums text-ember">+{xp}</span>
        </div>
      ))}
    </div>
  );
}
