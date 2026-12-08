"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { barFill } from "@/lib/motion";
import { Check, ChevronLeft } from "lucide-react";
import { useAppStore, type Goal, type TrainingAge, type UserProfile, type WeightUnit } from "@/lib/store";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";
import { useAuth } from "@/lib/auth";
import { VOLUME_DEFAULTS } from "@/lib/volume-defaults";
import { cn } from "@/lib/utils";
import type { IconName } from "@/lib/progress/icons";
import { onboardingLines as lines, type MyoPose } from "@/lib/progress/myo-voice";
import { Button, ChoiceGroup, RadioTile } from "@/components/ui";
import { Myo } from "@/components/myo/myo";
import { EmberIcon } from "@/components/rewards/ember-icon";

type Diet = UserProfile["dietPhase"];
type Option<T> = { value: T; label: string; icon: IconName };

const EXPERIENCE: Option<TrainingAge>[] = [
  { value: "beginner", label: "Under a year", icon: "learn" },
  { value: "intermediate", label: "1 to 3 years", icon: "progress" },
  { value: "advanced", label: "3 years or more", icon: "level" },
];
const GOALS: Option<Goal>[] = [
  { value: "hypertrophy", label: "Build muscle", icon: "grow" },
  { value: "strength", label: "Get stronger", icon: "workout" },
  { value: "maintenance", label: "Keep what I have", icon: "keep" },
];
const DIET: Option<Diet>[] = [
  { value: "hypocaloric", label: "Cutting", icon: "deload" },
  { value: "maintenance", label: "Maintaining", icon: "sweet-spot" },
  { value: "hypercaloric", label: "Gaining", icon: "grow" },
];
const DAYS = [2, 3, 4, 5, 6];
const UNITS: { value: WeightUnit; short: string; label: string }[] = [
  { value: "kg", short: "kg", label: "Kilograms" },
  { value: "lbs", short: "lb", label: "Pounds" },
];

/** Question screens in order, then the payoff. Ember asks with one pose and reacts with another once answered. */
const STEPS = ["name", "experience", "goal", "eating", "days", "units", "done"] as const;
type Step = (typeof STEPS)[number];
const POSE: Record<Exclude<Step, "done">, { ask: MyoPose; answered: MyoPose }> = {
  name: { ask: "cheering", answered: "proud" },
  experience: { ask: "thinking", answered: "proud" },
  goal: { ask: "idle", answered: "cheering" },
  eating: { ask: "thinking", answered: "proud" },
  days: { ask: "idle", answered: "cheering" },
  units: { ask: "thinking", answered: "proud" },
};
const QUESTIONS = STEPS.length - 1;

const EASE = [0.22, 1, 0.36, 1] as const;
/** Calm spring: settles without a visible bounce. */
const SLIDE = { type: "spring" as const, stiffness: 380, damping: 36, mass: 0.9 };

/**
 * First run, Duolingo-style: one question per screen under a thin ember progress bar, Ember asking each one, big glass
 * tiles, a sticky Continue, and a short payoff that leads into building the first plan. Skip stays possible (quietly)
 * and keeps whatever was answered. `preview` (dev only) walks the flow without saving anything.
 */
export function ProfileSetup({ onComplete, preview = false }: { onComplete: () => void; preview?: boolean }) {
  const router = useRouter();
  const { user } = useAuth();
  const setProfile = useAppStore((s) => s.setProfile);
  const setOnboardingComplete = useAppStore((s) => s.setOnboardingComplete);
  const reduce = useReducedMotion();

  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  // Prefill the name captured at sign-up (Supabase auth metadata) so it is not typed twice.
  const [name, setName] = useState<string>(() => {
    const metaName = user?.user_metadata?.name;
    return typeof metaName === "string" ? metaName : "";
  });
  const [trainingAge, setTrainingAge] = useState<TrainingAge | null>(null);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [diet, setDiet] = useState<Diet | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const [unit, setUnit] = useState<WeightUnit>(DEFAULT_WEIGHT_UNIT);

  const step = STEPS[index];
  const answered: Record<Step, boolean> = {
    name: name.trim().length > 0, experience: trainingAge !== null, goal: goal !== null, eating: diet !== null,
    days: days !== null, units: true, done: true,
  };

  const go = (delta: number) => {
    setDirection(delta);
    setIndex((i) => Math.min(Math.max(i + delta, 0), STEPS.length - 1));
  };
  const next = () => { if (answered[step]) go(1); };

  /** Saves what was answered; anything skipped falls back to the old defaults. */
  function save() {
    if (preview) return;
    const age = trainingAge ?? "intermediate";
    setProfile({
      name: name.trim(),
      trainingAge: age,
      goal: goal ?? "hypertrophy",
      availableDays: days ?? 4,
      dietPhase: diet ?? "maintenance",
      weightUnit: unit,
      volumeLandmarks: VOLUME_DEFAULTS[age],
    });
    setOnboardingComplete(true);
  }

  function skip() {
    save();
    onComplete();
  }

  function finish() {
    save();
    if (preview) { onComplete(); return; }
    router.push("/mesocycle");
    onComplete();
  }

  const progress = Math.min(index, QUESTIONS) / QUESTIONS;
  const pose = step === "done" ? "cheering" : answered[step] && step !== "units" ? POSE[step].answered : POSE[step].ask;

  return (
    <div role="dialog" aria-modal="true" aria-label="Set up your profile"
      className="fixed inset-0 z-[var(--z-overlay)] flex flex-col bg-background pt-[max(env(safe-area-inset-top),8px)]">
      <header className="mx-auto flex w-full max-w-[640px] items-center gap-2 px-2">
        <span className="flex w-11 shrink-0 justify-center">
          {index > 0 && (
            <button type="button" onClick={() => go(-1)} aria-label="Back"
              className="flex h-11 w-11 items-center justify-center text-text-muted pointer-fine:hover:text-foreground">
              <ChevronLeft size={24} aria-hidden="true" />
            </button>
          )}
        </span>
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.08]" role="progressbar" aria-label="Setup progress"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <motion.div className="h-full w-full rounded-full bg-gradient-to-r from-ember-deep to-ember shadow-[0_0_10px_var(--color-ember-glow)]"
            initial={false} animate={barFill(Math.max(0.04, progress))}
            transition={reduce ? { duration: 0 } : { duration: 0.45, ease: EASE }} />
        </div>
        <span className="flex w-11 shrink-0 justify-center">
          {step !== "done" && (
            <button type="button" onClick={skip}
              className="flex h-11 min-w-11 items-center justify-center text-sm text-text-muted/70 pointer-fine:hover:text-foreground">
              Skip
            </button>
          )}
        </span>
      </header>

      <main className="relative flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div key={step} custom={direction}
            className="mx-auto flex min-h-full w-full max-w-[640px] flex-col px-5 pb-6 pt-6"
            variants={{
              enter: (d: number) => (reduce ? { opacity: 0 } : { opacity: 0, x: d * 56 }),
              center: { opacity: 1, x: 0 },
              exit: (d: number) => (reduce ? { opacity: 0 } : { opacity: 0, x: d * -56 }),
            }}
            initial="enter" animate="center" exit="exit"
            transition={reduce ? { duration: 0.12 } : { x: SLIDE, opacity: { duration: 0.18 } }}>
            {step === "done" ? (
              <Payoff name={name.trim()} />
            ) : (
              <>
                <Ask pose={pose}>{lines[step]}</Ask>
                <div className="mt-7">
                  {step === "name" && (
                    <>
                      <label htmlFor="profile-name" className="sr-only">Your name</label>
                      <div className="card px-4">
                        <input id="profile-name" maxLength={60} type="text" autoComplete="given-name" enterKeyHint="next"
                          value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name"
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); next(); } }}
                          className="h-14 w-full bg-transparent text-lg text-foreground outline-none placeholder:text-text-muted" />
                      </div>
                      <p className="mt-3 text-sm text-text-muted">{lines.reassure}</p>
                    </>
                  )}
                  {step === "experience" && <Tiles label={lines.experience} options={EXPERIENCE} value={trainingAge} onPick={setTrainingAge} />}
                  {step === "goal" && <GoalStep value={goal} onChange={setGoal} />}
                  {step === "eating" && <Tiles label={lines.eating} options={DIET} value={diet} onPick={setDiet} />}
                  {step === "days" && <DayTiles value={days} onPick={setDays} />}
                  {step === "units" && <UnitTiles value={unit} onPick={setUnit} />}
                </div>
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      <footer className="border-t border-white/[0.06] bg-background pb-[max(env(safe-area-inset-bottom),16px)]">
        <div className="mx-auto w-full max-w-[640px] px-5 pt-4">
          {step === "done" ? (
            <Button block size="lg" onClick={finish}>Build my first plan</Button>
          ) : (
            <Button block size="lg" disabled={!answered[step]} onClick={next} className="disabled:opacity-40">Continue</Button>
          )}
        </div>
      </footer>
    </div>
  );
}

/** Ember beside the question. The question is the screen's headline; his pose is the reaction. */
function Ask({ pose, children }: { pose: MyoPose; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4">
      <Myo pose={pose} size={72} className="shrink-0" />
      <h2 className="min-w-0 flex-1 text-2xl font-semibold leading-tight tracking-[-0.02em]">{children}</h2>
    </div>
  );
}

/** Ember ring and tint over a selected glass tile (overlaid, since `.card` sets its own border). */
function Selected({ on }: { on: boolean }) {
  return (
    <motion.span aria-hidden="true" initial={false} animate={{ opacity: on ? 1 : 0 }} transition={{ duration: 0.15 }}
      className="pointer-events-none absolute inset-0 rounded-[20px] bg-[color-mix(in_oklab,var(--color-ember)_10%,transparent)] ring-2 ring-inset ring-ember shadow-[0_0_18px_var(--color-ember-glow)]" />
  );
}

/** Tiles enter one after another, a short calm stagger (none with reduced motion). */
function useTileIn() {
  const reduce = useReducedMotion();
  return (i: number) => (reduce ? {} : {
    initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 },
    transition: { duration: 0.28, ease: EASE, delay: 0.08 + i * 0.05 },
  });
}

/** An option tile that fades in and presses like the rest of the setup flow. */
const MotionTile = motion.create(RadioTile);

function Tiles<T extends string>({ label, options, value, onPick }: {
  label: string; options: Option<T>[]; value: T | null; onPick: (v: T) => void;
}) {
  const tileIn = useTileIn();
  return (
    <ChoiceGroup label={label} className="space-y-3">
      {options.map((o, i) => {
        const on = value === o.value;
        return (
          <MotionTile key={o.value} selected={on} onClick={() => onPick(o.value)}
            {...tileIn(i)} whileTap={{ scale: 0.98 }}
            className="card flex min-h-[68px] w-full items-center gap-4 px-4 text-left">
            <Selected on={on} />
            <EmberIcon name={o.icon} size={40} dim={value !== null && !on} className="transition-[filter,opacity] duration-200" />
            <span className="relative flex-1 text-md font-medium text-foreground">{o.label}</span>
            {on && <Check size={20} aria-hidden="true" className="relative shrink-0 text-ember" />}
          </MotionTile>
        );
      })}
    </ChoiceGroup>
  );
}

/**
 * The goal question. Single pick for now; built as its own value/onChange step so a ranked goals picker can drop in
 * here (the profile keeps `goal` as the top pick either way).
 */
function GoalStep({ value, onChange }: { value: Goal | null; onChange: (g: Goal) => void }) {
  return <Tiles label={lines.goal} options={GOALS} value={value} onPick={onChange} />;
}

function DayTiles({ value, onPick }: { value: number | null; onPick: (d: number) => void }) {
  const tileIn = useTileIn();
  return (
    <ChoiceGroup label={lines.days} className="grid grid-cols-5 gap-2.5">
      {DAYS.map((d, i) => {
        const on = value === d;
        return (
          <MotionTile key={d} selected={on} aria-label={`${d} days`} onClick={() => onPick(d)}
            {...tileIn(i)} whileTap={{ scale: 0.95 }}
            className="card flex aspect-[4/5] items-center justify-center">
            <Selected on={on} />
            <span className={cn("relative font-mono text-title font-light tabular-nums", on ? "text-ember" : "text-foreground")}>{d}</span>
          </MotionTile>
        );
      })}
    </ChoiceGroup>
  );
}

function UnitTiles({ value, onPick }: { value: WeightUnit; onPick: (u: WeightUnit) => void }) {
  const tileIn = useTileIn();
  return (
    <ChoiceGroup label={lines.units} className="grid grid-cols-2 gap-3">
      {UNITS.map((u, i) => {
        const on = value === u.value;
        return (
          <MotionTile key={u.value} selected={on} onClick={() => onPick(u.value)}
            {...tileIn(i)} whileTap={{ scale: 0.97 }}
            className="card flex flex-col items-center justify-center gap-1 py-7">
            <Selected on={on} />
            <span className={cn("relative font-mono text-4xl font-light", on ? "text-ember" : "text-foreground")}>{u.short}</span>
            <span className="relative text-base text-foreground/90">{u.label}</span>
          </MotionTile>
        );
      })}
    </ChoiceGroup>
  );
}

const NEXT_ICONS: IconName[] = ["plan", "workout", "streak"];

/** The payoff: Ember celebrates, three short lines on what happens next, and the one button below. */
function Payoff({ name }: { name: string }) {
  const reduce = useReducedMotion();
  const rise = (delay: number) => (reduce ? {} : {
    initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.4, ease: EASE, delay },
  });
  return (
    <div className="flex flex-1 flex-col items-center justify-center text-center">
      <div className="relative">
        <span aria-hidden="true" className="absolute inset-[-28%] rounded-full bg-[radial-gradient(closest-side,var(--color-ember-glow),transparent)]" />
        <Myo pose="cheering" size={120} className="relative" />
      </div>
      <motion.h2 {...rise(0.1)} className="mt-6 text-3xl font-semibold leading-tight tracking-[-0.02em]">{lines.done(name)}</motion.h2>
      <motion.p {...rise(0.18)} className="mt-2 text-base text-text-muted">{lines.doneLine}</motion.p>
      <motion.ul {...rise(0.28)} className="card mt-8 w-full divide-y divide-white/[0.06] text-left">
        {lines.next.map((line, i) => (
          <li key={line} className="flex items-center gap-3 px-4 py-3">
            <EmberIcon name={NEXT_ICONS[i]} size={32} />
            <span className="text-base text-foreground">{line}</span>
          </li>
        ))}
      </motion.ul>
    </div>
  );
}
