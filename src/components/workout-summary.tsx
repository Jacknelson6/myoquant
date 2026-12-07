"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ArrowUpRight, ChevronDown, Target, TrendingUp } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { useAppStore, type Workout, type WorkoutSet, type CompletedWorkoutRecord, type Mesocycle } from "@/lib/store";
import { getExerciseById } from "@/lib/exercises";
import { isLoggedSet } from "@/lib/training/metrics";
import { workoutsForWeek } from "@/lib/training/weeks";
import { buildSession } from "@/lib/training/engine/session";
import { explainWeek } from "@/lib/training/lifecycle";
import { getRIRForWeek, isDeloadWeek } from "@/lib/rir";
import { Button, SectionTitle, Stat, StatusDot, type Tone } from "@/components/ui";
import { MyoCard } from "@/components/trainer/trainer";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";

interface WorkoutSummaryProps {
  workout: Workout;
  /** The mesocycle week this session counts toward. */
  week?: number;
  onFinish: () => void;
}

interface Win {
  key: string;
  icon: ReactNode;
  exercise: string;
  change: string;
  status: string;
  tone: Tone;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const round = (n: number) => Math.round(n * 100) / 100;

function topSetOf(sets: WorkoutSet[]): WorkoutSet | undefined {
  return sets.reduce<WorkoutSet | undefined>(
    (best, s) => (!best || s.weight > best.weight || (s.weight === best.weight && s.reps > best.reps) ? s : best),
    undefined
  );
}

function formatVolume(v: number): string {
  if (v >= 10000) return `${(v / 1000).toFixed(1)}k`;
  return Math.round(v).toLocaleString();
}

/** Every logged session of one exercise before this one, oldest first. */
function priorSessions(
  mesocycles: Mesocycle[],
  exerciseId: string,
  exclude: { workoutId: string; week?: number; mesoId?: string }
): { completedAt: number; sets: WorkoutSet[] }[] {
  const out: { completedAt: number; sets: WorkoutSet[] }[] = [];
  for (const meso of mesocycles) {
    for (const rec of meso.completedWorkouts ?? []) {
      // A redo replaces this week's record, so don't compare against it.
      if (meso.id === exclude.mesoId && rec.workoutId === exclude.workoutId && rec.week === exclude.week) continue;
      const sets = rec.exercises.find((e) => e.exerciseId === exerciseId)?.sets.filter(isLoggedSet) ?? [];
      if (sets.length > 0) out.push({ completedAt: rec.completedAt, sets });
    }
  }
  return out.sort((a, b) => a.completedAt - b.completedAt);
}

export function WorkoutSummary({ workout, week, onFinish }: WorkoutSummaryProps) {
  const reduce = useReducedMotion();
  const [whyOpen, setWhyOpen] = useState(false);
  const weightUnit = useAppStore((s) => s.profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT);
  const profile = useAppStore((s) => s.profile);
  const mesocycles = useAppStore((s) => s.mesocycles);
  const restCheckins = useAppStore((s) => s.restCheckins);
  const meso = useMemo(() => mesocycles.find((m) => m.workouts.some((w) => w.id === workout.id)), [mesocycles, workout.id]);
  const [now] = useState(() => Date.now());

  const totals = useMemo(() => {
    let sets = 0;
    let volume = 0;
    let exercisesLogged = 0;
    for (const ex of workout.exercises) {
      const logged = ex.sets.filter(isLoggedSet);
      if (logged.length > 0) exercisesLogged++;
      sets += logged.length;
      for (const s of logged) volume += s.weight * s.reps;
    }
    return { sets, volume, exercisesLogged };
  }, [workout]);

  const durationMin = workout.startedAt ? Math.max(1, Math.round((now - workout.startedAt) / 60000)) : null;

  // Real wins from history: new bests first, then gains vs last time, then sets on target.
  const { wins, firstTimers } = useMemo(() => {
    const list: Win[] = [];
    let first = 0;
    workout.exercises.forEach((ex, i) => {
      const info = getExerciseById(ex.exerciseId);
      const name = info?.name ?? "Exercise";
      const logged = ex.sets.filter(isLoggedSet);
      if (logged.length === 0) return;
      const prior = priorSessions(mesocycles, ex.exerciseId, { workoutId: workout.id, week, mesoId: meso?.id });
      const key = `${ex.exerciseId}-${i}`;
      if (prior.length === 0) {
        first++;
        return;
      }
      const priorSets = prior.flatMap((p) => p.sets);
      const today = topSetOf(logged)!;
      const priorMaxW = Math.max(...priorSets.map((s) => s.weight));

      if (today.weight > 0 && today.weight > priorMaxW) {
        list.push({
          key,
          icon: <TrendingUp size={18} />,
          exercise: name,
          change: `New best: ${today.weight} ${weightUnit} (was ${priorMaxW} ${weightUnit})`,
          status: "New best",
          tone: "good",
        });
        return;
      }

      // More reps at a weight than ever before at that weight or heavier.
      const repBest = logged
        .map((s) => {
          const comparable = priorSets.filter((p) => (s.weight > 0 ? p.weight >= s.weight : p.weight === 0));
          if (comparable.length === 0) return null;
          const prevMax = Math.max(...comparable.map((p) => p.reps));
          return s.reps > prevMax ? s : null;
        })
        .filter((s): s is WorkoutSet => !!s)
        .sort((a, b) => b.weight - a.weight || b.reps - a.reps)[0];
      if (repBest) {
        list.push({
          key,
          icon: <TrendingUp size={18} />,
          exercise: name,
          change: repBest.weight > 0 ? `New best: ${repBest.reps} reps at ${repBest.weight} ${weightUnit}` : `New best: ${repBest.reps} bodyweight reps`,
          status: "New best",
          tone: "good",
        });
        return;
      }

      const last = prior[prior.length - 1];
      const lastTop = topSetOf(last.sets)!;
      const when = now - last.completedAt <= 9 * DAY_MS ? "last week" : "last time";
      if (today.weight > lastTop.weight) {
        list.push({
          key,
          icon: <ArrowUpRight size={18} />,
          exercise: name,
          change: `+${round(today.weight - lastTop.weight)} ${weightUnit} vs ${when}`,
          status: "Up",
          tone: "good",
        });
        return;
      }
      if (today.weight === lastTop.weight && today.reps > lastTop.reps) {
        const diff = today.reps - lastTop.reps;
        list.push({
          key,
          icon: <ArrowUpRight size={18} />,
          exercise: name,
          change: `+${diff} rep${diff === 1 ? "" : "s"} at ${today.weight > 0 ? `${today.weight} ${weightUnit}` : "bodyweight"} vs ${when}`,
          status: "Up",
          tone: "good",
        });
        return;
      }

      // Every planned set done and every one at or above the rep target.
      const planned = ex.sets.length;
      if (ex.targetReps > 0 && logged.length === planned && logged.every((s) => s.reps >= ex.targetReps)) {
        list.push({
          key,
          icon: <Target size={18} />,
          exercise: name,
          change: `All ${planned} sets at ${ex.targetReps}+ reps`,
          status: "On target",
          tone: "accent",
        });
      }
    });
    return { wins: list, firstTimers: first };
  }, [workout, mesocycles, meso?.id, week, weightUnit, now]);

  // The coach's set decisions for the muscles trained today (at most 3 lines, plain English).
  const setLines = useMemo(() => {
    if (!meso || !week || !profile) return [];
    try {
      const trained = new Set(workout.exercises.filter((e) => e.sets.some(isLoggedSet)).map((e) => getExerciseById(e.exerciseId)?.primaryMuscle));
      const { decided, muscles } = explainWeek({ meso, week, profile, lookup: getExerciseById, activeWorkout: workout, mesocycles, restCheckins });
      if (!decided) return [];
      return muscles
        .filter((m) => trained.has(m.muscle) && m.action !== undefined)
        .sort((a, b) => Math.abs(b.setDelta) - Math.abs(a.setDelta))
        .slice(0, 3)
        .map((m) => m.reason);
    } catch {
      return [];
    }
  }, [meso, week, profile, workout, mesocycles, restCheckins]);

  // What happens next, from the progression engine.
  const coach = useMemo(() => {
    if (!meso || !week) return null;
    try {
      const record: CompletedWorkoutRecord = {
        workoutId: workout.id,
        week,
        completedAt: now,
        exercises: workout.exercises,
        feedback: workout.feedback,
      };
      const history = (meso.completedWorkouts ?? []).filter((cw) => !(cw.workoutId === workout.id && cw.week === week));
      const after: Mesocycle = { ...meso, completedWorkouts: [...history, record] };
      const done = (w: number, id: string) => after.completedWorkouts!.some((cw) => cw.workoutId === id && cw.week === w);

      let nextWeek = week;
      let next = workoutsForWeek(after, week).find((w) => !done(week, w.id));
      if (!next && week < meso.durationWeeks) {
        nextWeek = week + 1;
        next = workoutsForWeek(after, nextWeek).find((w) => !done(nextWeek, w.id));
      }

      const lines: string[] = [];
      if (!next) {
        lines.push("That was the last session of this plan. Take a few easy days, then set up the next plan.");
        return lines;
      }
      lines.push(`Next up: ${next.name}${nextWeek !== week ? `, week ${nextWeek}` : ""}.`);

      if (week < meso.durationWeeks) {
        if (isDeloadWeek(week + 1, meso.durationWeeks)) {
          lines.push(`Next week is the deload: lighter loads and fewer sets so you recover and come back stronger.`);
        } else {
          const nextSession = buildSession({ meso: after, workoutId: workout.id, week: week + 1, lookup: getExerciseById, weightUnit, profile: profile ?? undefined });
          const changes: string[] = [];
          for (const ex of nextSession.exercises) {
            const todayEx = workout.exercises.find((e) => e.exerciseId === ex.exerciseId);
            const todayTop = todayEx ? topSetOf(todayEx.sets.filter(isLoggedSet)) : undefined;
            const plan = ex.sets[0];
            if (!todayTop || !plan) continue;
            const exName = getExerciseById(ex.exerciseId)?.name ?? "Exercise";
            const moved = plan.weight > todayTop.weight || (plan.weight === todayTop.weight && plan.reps > todayTop.reps);
            if (!moved) continue;
            // The engine's own reason already reads like a coach ("Up to 62.5 kg, aim for 8 to 10.").
            const fallback = plan.weight > todayTop.weight ? `up to ${plan.weight} ${weightUnit}.` : `aim for ${plan.reps} reps.`;
            const text = ex.targetReason ?? fallback;
            changes.push(changes.length === 0 ? `Next ${workout.name}, ${exName}: ${text}` : `${exName}: ${text}`);
            if (changes.length >= 2) break;
          }
          lines.push(...changes);
          const rirNow = getRIRForWeek(week, meso.durationWeeks);
          const rirNext = getRIRForWeek(week + 1, meso.durationWeeks);
          if (rirNext < rirNow) {
            lines.push(`Effort steps up next week: stop each set with about ${rirNext} rep${rirNext === 1 ? "" : "s"} left in the tank.`);
          }
        }
      }
      return lines;
    } catch {
      return null;
    }
  }, [meso, week, workout, weightUnit, profile, now]);

  const dateLabel = new Date(now).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  const title = `${workout.name}, done`;

  const fade = (delay: number) =>
    reduce
      ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.2 } }
      : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.32, delay, ease: [0.32, 0.72, 0, 1] as const } };

  let emptyMessage: string;
  if (totals.sets === 0) emptyMessage = "No sets were logged this time. Saving still keeps your week in order.";
  else if (firstTimers > 0 && firstTimers === totals.exercisesLogged)
    emptyMessage = "First time logging these lifts. Today's numbers are the baseline your coach builds on.";
  else
    emptyMessage = `No new bests this time. You still put in ${totals.sets} hard set${totals.sets === 1 ? "" : "s"}, and that volume is what drives growth this week.`;

  const hours = durationMin !== null ? Math.floor(durationMin / 60) : 0;

  return (
    <div className="fixed inset-0 z-[var(--z-overlay)] flex flex-col overflow-y-auto bg-background">
      <div className="mx-auto w-full max-w-md flex-1 px-4 pb-6 pt-[max(env(safe-area-inset-top),28px)]">
        <motion.header {...fade(0)} className="mb-5">
          <p className="text-sm text-text-muted">{dateLabel}</p>
          <h1 className="mt-1 text-title font-semibold leading-tight">{title}</h1>
        </motion.header>

        <motion.div {...fade(0.05)} className="mb-7 grid grid-cols-3 gap-2">
          <Stat
            value={durationMin === null ? "-" : hours > 0 ? `${hours}:${String(durationMin % 60).padStart(2, "0")}` : durationMin}
            unit={durationMin === null ? undefined : hours > 0 ? "h" : "min"}
            label="Duration"
          />
          <Stat value={totals.sets} label={totals.sets === 1 ? "Set" : "Sets"} />
          <Stat value={formatVolume(totals.volume)} unit={weightUnit} label="Volume" />
        </motion.div>

        <motion.section {...fade(0.1)} className="mb-6" aria-labelledby="results-title">
          <SectionTitle>
            <span id="results-title">Results</span>
          </SectionTitle>
          {wins.length > 0 ? (
            <ul className="card divide-y divide-border">
              {wins.map((w) => (
                <li key={w.key} className="flex items-center gap-3 px-4 py-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-accent-text" aria-hidden="true">
                    {w.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-medium">{w.exercise}</p>
                    <p className="text-sm text-text-muted tabular-nums">{w.change}</p>
                  </div>
                  <StatusDot tone={w.tone} className="shrink-0">
                    {w.status}
                  </StatusDot>
                </li>
              ))}
            </ul>
          ) : (
            <p className="card px-4 py-3.5 text-base leading-relaxed text-foreground/85">{emptyMessage}</p>
          )}
        </motion.section>

        {(setLines.length > 0 || (coach && coach.length > 0)) && (
          <motion.div {...fade(0.12)}>
            <button
              type="button"
              aria-expanded={whyOpen}
              aria-controls="summary-why"
              onClick={() => setWhyOpen((o) => !o)}
              className="flex h-11 items-center gap-1 text-sm font-medium text-foreground/80"
            >
              Why?
              <ChevronDown size={16} className={whyOpen ? "rotate-180 transition-transform" : "transition-transform"} aria-hidden="true" />
            </button>
            {whyOpen && (
              <div id="summary-why" className="mt-2">
                {setLines.length > 0 && (
                  <section className="mb-6" aria-labelledby="sets-title">
                    <SectionTitle>
                      <span id="sets-title">Your sets this week</span>
                    </SectionTitle>
                    <div className="card space-y-2 px-4 py-3.5 text-base leading-relaxed text-foreground/85">
                      {setLines.map((line, i) => (
                        <p key={i}>{line}</p>
                      ))}
                    </div>
                  </section>
                )}
                {coach && coach.length > 0 && (
                  <MyoCard flat pose="thinking" size={44} className="mt-3">
                    <div className="space-y-2">
                      {coach.map((line, i) => (
                        <p key={i}>{line}</p>
                      ))}
                    </div>
                  </MyoCard>
                )}
              </div>
            )}
          </motion.div>
        )}
      </div>

      <div className="sticky bottom-0 mx-auto w-full max-w-md bg-gradient-to-t from-background via-background to-transparent px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-6">
        <Button size="lg" block onClick={onFinish}>
          Save workout
        </Button>
      </div>
    </div>
  );
}
