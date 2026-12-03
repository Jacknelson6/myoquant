"use client";

import { useState, useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Dumbbell } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { workoutsForWeek } from "@/lib/training/weeks";
import { getExerciseById } from "@/lib/exercises";
import { buildSession } from "@/lib/training/engine/session";
import { autoProgressionOn } from "@/lib/training/types";
import { coachMessage, effortInWords, plural, weekProgress, weekState, weekStrip } from "@/lib/home-summary";
import { ProfileSetup } from "@/components/profile-setup";
import { FirstRunInstallGuide } from "@/components/install-guide";
import { PageTransition, StaggerContainer, StaggerItem } from "@/components/page-transition";
import { AuthGuard } from "@/components/auth-guard";
import { WeeklyReviewCard } from "@/components/weekly-review-card";
import { ProposalCards } from "@/components/proposal-card";
import { WeekStrip } from "@/components/home/week-strip";
import { useWeeklyReview } from "@/components/home/use-weekly-review";
import { Button, Card, InsightCard, SectionTitle, Stat, StatusDot } from "@/components/ui";
import { fadeSlide } from "@/lib/motion";

const emptySubscribe = () => () => {};

export default function DashboardPage() {
  return (
    <AuthGuard>
      <DashboardContent />
    </AuthGuard>
  );
}

function greeting(now: Date): string {
  const h = now.getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function DashboardContent() {
  const router = useRouter();
  const profile = useAppStore((s) => s.profile);
  const onboardingComplete = useAppStore((s) => s.onboardingComplete);
  const mesocycles = useAppStore((s) => s.mesocycles);
  const activeMesocycle = useAppStore((s) => s.getActiveMesocycle)();
  const [showSetup, setShowSetup] = useState(false);
  const ssrHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const storeHydrated = useAppStore((s) => s.hydrated);
  const review = useWeeklyReview();

  const needsSetup = ssrHydrated && storeHydrated && !profile && !onboardingComplete;

  // One source of truth for the week: weekState drives the hero, the strip, the stats and the coach.
  const state = useMemo(() => (activeMesocycle ? weekState(activeMesocycle) : null), [activeMesocycle]);

  // Next session: the same selection /workout auto-starts (first slot of the current
  // week without a completion record), so the hero names what Start workout launches.
  const nextWorkout = useMemo(() => {
    if (!activeMesocycle || !state || state.status === "blockComplete") return null;
    const done = activeMesocycle.completedWorkouts ?? [];
    const slots = workoutsForWeek(activeMesocycle, state.currentWeek);
    return slots.find((w) => !done.some((c) => c.workoutId === w.id && c.week === state.currentWeek)) ?? slots[0] ?? null;
  }, [activeMesocycle, state]);

  // Preview what Start workout will prescribe (before any check-in), not the raw template.
  const weightUnit = profile?.weightUnit ?? "kg";
  const heroContext = useMemo(() => {
    if (!nextWorkout || !activeMesocycle || !state) return null;
    let workout = nextWorkout;
    try {
      workout = buildSession({ meso: activeMesocycle, workoutId: nextWorkout.id, week: state.currentWeek,
        lookup: getExerciseById, weightUnit, profile: profile ?? undefined });
    } catch { workout = nextWorkout; }
    const totalSets = workout.exercises.reduce((sum, ex) => sum + ex.targetSets, 0);
    const muscles = [...new Set(workout.exercises.map((ex) => getExerciseById(ex.exerciseId)?.primaryMuscle).filter(Boolean))] as string[];
    return { exerciseCount: workout.exercises.length, totalSets, muscles, estMin: totalSets * 3 };
  }, [nextWorkout, activeMesocycle, state, weightUnit, profile]);

  const progress = useMemo(
    () => (activeMesocycle && state ? weekProgress(activeMesocycle, state.currentWeek) : null),
    [activeMesocycle, state]
  );

  const strip = useMemo(
    () => weekStrip(activeMesocycle ?? null, undefined, state?.status === "next"),
    [activeMesocycle, state]
  );

  const coach = useMemo(() => {
    if (!state || !progress) return [];
    return coachMessage({ state, nextName: nextWorkout?.name ?? null, verdict: review.verdict, reviewedWeek: review.week, progress });
  }, [state, progress, nextWorkout, review.verdict, review.week]);

  // Plain-English set changes for this week: adaptive sets versus the original plan. Empty when nothing moved.
  const autoProgression = autoProgressionOn(profile);
  const setChanges = useMemo(() => {
    // With automatic progression off, sessions follow the plan, so earlier set changes no longer apply.
    if (!activeMesocycle || !state || state.status === "blockComplete" || !autoProgression) return [];
    const rows: { muscle: string; delta: number }[] = [];
    for (const [muscle, weeks] of Object.entries(activeMesocycle.adaptiveSets ?? {})) {
      const adapted = weeks?.[state.currentWeek - 1];
      const planned = activeMesocycle.volumeProgression?.[muscle as keyof typeof activeMesocycle.volumeProgression]?.[state.currentWeek - 1];
      if (adapted === undefined || planned === undefined || adapted === planned) continue;
      rows.push({ muscle, delta: adapted - planned });
    }
    rows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    const line = ({ muscle, delta }: { muscle: string; delta: number }) =>
      `${muscle}: ${Math.abs(delta)} ${delta > 0 ? "more" : "fewer"} ${Math.abs(delta) === 1 ? "set" : "sets"} this week`;
    const shown = rows.length > 3 ? rows.slice(0, 2) : rows;
    const lines = shown.map(line);
    if (rows.length > shown.length) lines.push(`and ${rows.length - shown.length} more`);
    return lines;
  }, [activeMesocycle, state, autoProgression]);

  // Most recent workout notes, newest first.
  const recentNotes = useMemo(() => {
    const notes: { at: number; notes: string; dayName: string }[] = [];
    for (const meso of mesocycles) {
      for (const record of meso.completedWorkouts ?? []) {
        if (!record.feedback?.notes) continue;
        notes.push({
          at: record.completedAt,
          notes: record.feedback.notes,
          dayName: meso.workouts.find((w) => w.id === record.workoutId)?.name ?? "Workout",
        });
      }
    }
    return notes.sort((a, b) => b.at - a.at).slice(0, 3);
  }, [mesocycles]);

  if (!ssrHydrated || !storeHydrated) {
    return (
      <div className="px-4 pb-4 pt-6 animate-pulse">
        <div className="h-8 w-48 bg-surface rounded-xl mb-6" />
        <div className="h-16 bg-surface rounded-xl mb-4" />
        <div className="card mb-4 h-52" />
        <div className="card h-24" />
      </div>
    );
  }

  if (needsSetup || showSetup) {
    return <ProfileSetup onComplete={() => setShowSetup(false)} />;
  }

  const rawName = profile?.name?.trim();
  const name = rawName && !["Lifter", "Athlete"].includes(rawName) ? rawName : "";
  const now = new Date();

  return (
    <>
    <FirstRunInstallGuide />
    <PageTransition>
      <div className="px-4 pb-4 pt-6">
        {/* Greeting */}
        <motion.header {...fadeSlide} className="mb-5 flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-base text-foreground"
          >
            {name ? name[0].toUpperCase() : "M"}
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-normal leading-tight tracking-[-0.01em] [text-wrap:balance]">
              {greeting(now)}{name ? `, ${name}` : ""}
            </h1>
            <p className="text-sm text-text-muted">
              {now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
            </p>
          </div>
        </motion.header>

        {activeMesocycle && state ? (
          <StaggerContainer delay={0.1} className="space-y-4">
            <StaggerItem>
              <WeekStrip days={strip} />
            </StaggerItem>

            {/* Hero: the one thing to do today */}
            <StaggerItem>
              <Card as="section" className="p-5">
                {state.status === "blockComplete" ? (
                  <>
                    <StatusDot tone="good">Block complete</StatusDot>
                    <h2 className="mt-2 text-2xl font-normal tracking-[-0.01em]">Every session logged</h2>
                    <p className="mt-1 text-sm text-text-muted">
                      {plural(state.totalWeeks, "week")} done. Review your lifts, then plan your next mesocycle.
                    </p>
                    <Button block size="lg" pill className="mt-5" onClick={() => router.push("/mesocycle")}>
                      Plan next mesocycle
                    </Button>
                  </>
                ) : state.status === "rest" ? (
                  <>
                    <p className="text-sm text-text-muted">Week {state.currentWeek} of {state.totalWeeks}</p>
                    <h2 className="mt-1 text-2xl font-normal tracking-[-0.01em]">Week {state.finishedWeek} is done</h2>
                    <p className="mt-1 text-sm text-text-muted">
                      Recover well. Week {state.currentWeek} starts Monday. {effortInWords(state.currentWeek, state.totalWeeks)}.
                    </p>
                    <Link
                      href="/workout"
                      className="mt-3 inline-flex min-h-[44px] items-center text-sm font-medium text-accent-text"
                    >
                      See next week
                    </Link>
                  </>
                ) : (
                  <>
                    <p className="text-sm text-text-muted">
                      Week {state.currentWeek} of {state.totalWeeks}
                      {state.isDeload && " · Deload"}
                    </p>
                    <h2
                      className="mt-1 line-clamp-1 text-[28px] font-normal leading-tight tracking-[-0.02em]"
                      title={nextWorkout?.name}
                    >
                      {nextWorkout?.name ?? "Next workout"}
                    </h2>
                    {heroContext && (
                      <p className="mt-1 text-sm text-text-muted">
                        {plural(heroContext.exerciseCount, "exercise")} · {plural(heroContext.totalSets, "set")}
                        {heroContext.totalSets > 0 && ` · about ${heroContext.estMin} min`}
                      </p>
                    )}
                    {heroContext && heroContext.muscles.length > 0 && (
                      <p className="mt-0.5 line-clamp-1 text-sm text-text-muted">{heroContext.muscles.join(", ")}</p>
                    )}
                    <p className="mt-3 text-sm text-foreground/85">{effortInWords(state.currentWeek, state.totalWeeks)}.</p>
                    <Button block size="lg" pill className="mt-5" onClick={() => router.push("/workout?start=1")}>
                      Start workout
                    </Button>
                    <Link
                      href="/workout"
                      className="mt-1 flex min-h-[44px] w-full items-center justify-center text-sm font-medium text-text-muted"
                    >
                      View this week&apos;s workouts
                    </Link>
                  </>
                )}
              </Card>
            </StaggerItem>

            {/* Suggestions that wait for a yes: nothing changes until the lifter accepts */}
            {state.status !== "blockComplete" && <ProposalCards />}

            {/* The assistant's read on the week */}
            {coach.length > 0 && (
              <StaggerItem>
                <InsightCard title="Your coach" meta={review.verdict ? "Updated" : undefined}>
                  <div className="space-y-1.5">
                    {coach.map((line, i) => <p key={i}>{line}</p>)}
                  </div>
                </InsightCard>
              </StaggerItem>
            )}

            {setChanges.length > 0 && (
              <StaggerItem>
                <Card flat className="px-4 py-3">
                  <p className="status-label text-text-muted">This week</p>
                  <ul className="mt-1.5 space-y-1 text-sm text-foreground/85">
                    {setChanges.map((l) => <li key={l}>{l}</li>)}
                  </ul>
                </Card>
              </StaggerItem>
            )}

            {/* This training week at a glance */}
            {progress && state.status !== "blockComplete" && (
              <StaggerItem>
                <div className="grid grid-cols-3 gap-2" aria-label={`Week ${state.currentWeek} at a glance`}>
                  <Stat value={progress.doneSets} unit={`/${progress.plannedSets}`} label={`Sets, week ${state.currentWeek}`} />
                  <Stat value={progress.doneWorkouts} unit={`/${progress.plannedWorkouts}`} label="Workouts done" />
                  <Stat value={state.weeksToGo} label={state.weeksToGo === 1 ? "Week to go" : "Weeks to go"} />
                </div>
              </StaggerItem>
            )}

            {/* Weekly review, folded into one line */}
            {review.visible && (
              <StaggerItem>
                <WeeklyReviewCard review={review} />
              </StaggerItem>
            )}

            {recentNotes.length > 0 && (
              <StaggerItem>
                <section className="pt-2">
                  <SectionTitle>Recent notes</SectionTitle>
                  <Card flat className="divide-y divide-border px-4">
                    {recentNotes.map((note) => (
                      <div key={note.at} className="py-3">
                        <div className="mb-1 flex items-baseline justify-between gap-2">
                          <span className="line-clamp-1 text-sm" title={note.dayName}>{note.dayName}</span>
                          <span className="shrink-0 text-xs text-text-muted">
                            {new Date(note.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                          </span>
                        </div>
                        <p className="line-clamp-3 max-w-[65ch] text-sm text-text-muted">
                          &ldquo;{note.notes}&rdquo;
                        </p>
                      </div>
                    ))}
                  </Card>
                </section>
              </StaggerItem>
            )}
          </StaggerContainer>
        ) : (
          /* New-user empty state: one focused moment */
          <StaggerContainer delay={0.1}>
            <StaggerItem>
              <Card className="flex flex-col items-center p-6 text-center">
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-white/[0.08]">
                  <Dumbbell size={22} className="text-foreground" aria-hidden="true" />
                </div>
                <h2 className="text-xl font-normal">Plan your first mesocycle</h2>
                <p className="mb-5 mt-2 max-w-[65ch] text-sm text-text-muted">
                  Build a training block from your muscle priorities, then track weekly
                  volume against your targets as you train.
                </p>
                <Button block size="lg" pill onClick={() => router.push("/mesocycle")}>
                  Create mesocycle
                </Button>
              </Card>
            </StaggerItem>
          </StaggerContainer>
        )}
      </div>
    </PageTransition>
    </>
  );
}
