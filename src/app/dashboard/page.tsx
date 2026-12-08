"use client";

import { useState, useMemo, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { motion } from "framer-motion";
import { useAppStore } from "@/lib/store";
import { workoutsForWeek } from "@/lib/training/weeks";
import { getExerciseById } from "@/lib/exercises";
import { buildSession } from "@/lib/training/engine/session";
import { autoProgressionOn } from "@/lib/training/types";
import { workoutNotes } from "@/lib/training/notes";
import { effortInWords, lastTrainedLabel, plural, startTarget, weekProgress } from "@/lib/home-summary";
import { weekStateOf } from "@/lib/derived";
import { PageTransition, StaggerContainer, StaggerItem } from "@/components/page-transition";
import { AuthGuard } from "@/components/auth-guard";
import { ProposalCards } from "@/components/proposal-card";
import { MyoInsightCard } from "@/components/myo/myo-insight";
import { Myo } from "@/components/myo/myo";
import { ProgressCard } from "@/components/home/progress-card";
import { RestDayCard } from "@/components/home/rest-day-card";
import { WakeCard } from "@/components/home/wake-card";
import { RecoveryCard } from "@/components/home/recovery-card";
import { DayAskCard, TakeDayOff, useRestingToday } from "@/components/home/day-off";
import { useProgress } from "@/components/use-progress";
import { Button, Card, EmptyState, PageSkeleton, SectionTitle } from "@/components/ui";
import { getRIRForWeek } from "@/lib/rir";
import { fadeSlide } from "@/lib/motion";
import { useNow } from "@/lib/use-now";
import { localDayKey } from "@/lib/ui-polish";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";

// Onboarding and the install guide load only when shown; the weekly review (and the shared engine it uses) loads after Home.
const ProfileSetup = dynamic(() => import("@/components/profile-setup").then((m) => m.ProfileSetup), {
  ssr: false,
  loading: () => <PageSkeleton title="w-52" blocks={["h-[132px]", "h-56", "h-20"]} />,
});
const WeeklyReviewSection = dynamic(() => import("@/components/home/weekly-review-section").then((m) => m.WeeklyReviewSection), { ssr: false });
const FirstRunInstallGuide = dynamic(() => import("@/components/install-guide").then((m) => m.FirstRunInstallGuide), { ssr: false });

const emptySubscribe = () => () => {};

/** The week's effort in a few words, for the pill on the hero card. */
function effortShort(week: number, total: number) {
  if (week === total) return "Deload";
  const rir = getRIRForWeek(week, total);
  return rir === 0 ? "Close to failure" : `~${rir} rep${rir === 1 ? "" : "s"} left`;
}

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
  const now = useNow();
  const dayKey = localDayKey(now);
  const profile = useAppStore((s) => s.profile);
  const onboardingComplete = useAppStore((s) => s.onboardingComplete);
  const mesocycles = useAppStore((s) => s.mesocycles);
  const activeMesocycle = useAppStore((s) => s.mesocycles.find((m) => m.active));
  const [showSetup, setShowSetup] = useState(false);
  // Dev only: /dashboard?onboarding=preview walks the first-run flow without saving, so it can be checked on a set-up profile.
  const [previewSetup, setPreviewSetup] = useState(() => process.env.NODE_ENV !== "production" && typeof window !== "undefined"
    && new URLSearchParams(window.location.search).get("onboarding") === "preview");
  const ssrHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const storeHydrated = useAppStore((s) => s.hydrated);
  const workoutInProgress = useAppStore((s) => !!s.activeWorkout && !s.activeWorkout.isReview);
  // Skipped or checked in as a rest day: today is settled, so Home offers tomorrow's workout without a Start button.
  const restingToday = useRestingToday() && !workoutInProgress;

  const needsSetup = ssrHydrated && storeHydrated && !profile && !onboardingComplete;

  // One source of truth for the week: weekState drives the next-action card.
  // dayKey re-derives the week after midnight or a new week. Shared with Workout's Today, computed once per change.
  const state = activeMesocycle ? weekStateOf(activeMesocycle, dayKey) : null;
  const lastTrained = lastTrainedLabel(mesocycles, now.getTime());

  // Next session: the same selection /workout auto-starts (first slot of the current
  // week without a completion record), so the hero names what Start workout launches.
  const nextWorkout = useMemo(() => {
    if (!activeMesocycle || !state || state.status === "blockComplete") return null;
    const target = startTarget(activeMesocycle);
    return target.kind === "workout" ? target.workout : workoutsForWeek(activeMesocycle, state.currentWeek)[0] ?? null;
  }, [activeMesocycle, state]);

  // Preview what Start workout will prescribe (before any check-in), not the raw template.
  const weightUnit = profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT;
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
      `${muscle} ${delta > 0 ? "+" : "−"}${Math.abs(delta)} ${Math.abs(delta) === 1 ? "set" : "sets"}`;
    const shown = rows.length > 3 ? rows.slice(0, 2) : rows;
    const lines = shown.map(line);
    if (rows.length > shown.length) lines.push(`${rows.length - shown.length} more`);
    return lines;
  }, [activeMesocycle, state, autoProgression]);

  // Streak, XP and level, derived from Session history (nothing stored). Rolls over with the day and new Sessions.
  const progressNow = useProgress();

  // Most recent workout notes, newest first.
  const recentNotes = useMemo(() => workoutNotes(mesocycles, 3), [mesocycles]);

  if (!ssrHydrated || !storeHydrated) {
    return (
      <PageSkeleton title="w-52" blocks={["h-[132px]", "h-56", "h-20"]} />
    );
  }

  if (previewSetup) {
    return <ProfileSetup preview onComplete={() => setPreviewSetup(false)} />;
  }

  if (needsSetup || showSetup) {
    return <ProfileSetup onComplete={() => setShowSetup(false)} />;
  }

  const rawName = profile?.name?.trim();
  const name = rawName && !["Lifter", "Athlete"].includes(rawName) ? rawName : "";

  return (
    <>
    <FirstRunInstallGuide />
    <PageTransition>
      <div className="px-4 pb-4 pt-6">
        {/* Greeting */}
        <motion.header {...fadeSlide} className="mb-5 flex items-center gap-3">
          {/* Ember greets: proud after a session, sleepy on a rest day, cheering when the plan is done */}
          <span aria-hidden="true" className="relative -my-2 -ml-1 flex h-14 w-14 shrink-0 items-end justify-center">
            <span className="pointer-events-none absolute inset-2 rounded-full bg-ember/20 blur-xl" />
            <Myo
              size={52}
              pose={
                state?.status === "blockComplete" ? "cheering"
                : lastTrained === "today" ? "proud"
                : state?.status === "rest" || restingToday ? "sleepy"
                : "idle"
              }
            />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-normal leading-tight tracking-[-0.01em] [overflow-wrap:anywhere] [text-wrap:balance]">
              {greeting(now)}{name ? `, ${name}` : ""}
            </h1>
            <p className="text-sm text-text-muted">
              {now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
            </p>
          </div>
        </motion.header>

        {/* Wake Me Up: this morning's photo while its window is open, or what is owed. Between plans too. */}
        <WakeCard className="mb-4" />

        {activeMesocycle && state ? (
          <StaggerContainer delay={0.1} className="space-y-4">
            {/* Last week's recap: one line from Ember, dismissed once read */}
            <WeeklyReviewSection />

            <StaggerItem>
              <ProgressCard progress={progressNow} />
            </StaggerItem>

            {/* Today's wearable reading, one row; nothing without Oura */}
            <StaggerItem>
              <RecoveryCard />
            </StaggerItem>

            {/* Ember asks once about a missed training day nobody explained */}
            <StaggerItem>
              <DayAskCard />
            </StaggerItem>

            {/* The next action: what's next, when, and one button. Nothing here repeats elsewhere on Home. */}
            <StaggerItem>
              <Card as="section" className="relative p-5">
                {state.status === "blockComplete" ? (
                  <>
                    <p className="text-sm text-text-muted">{plural(state.totalWeeks, "week")}, every session logged</p>
                    <h2 className="mt-1 text-title font-normal leading-tight tracking-[-0.02em]">Plan complete</h2>
                    <Button block size="lg" className="mt-5" onClick={() => router.push("/mesocycle")}>
                      Start your next plan
                    </Button>
                  </>
                ) : state.status === "rest" || restingToday ? (
                  <>
                    <p className="text-sm text-text-muted">{restingToday ? "Resting today · Next up tomorrow" : "Next up, Monday"}</p>
                    <h2 className="mt-1 line-clamp-1 text-title font-normal leading-tight tracking-[-0.02em]" title={nextWorkout?.name}>
                      {nextWorkout?.name ?? `Week ${state.currentWeek}`}
                    </h2>
                    {heroContext && (
                      <p className="mt-1 line-clamp-1 text-sm text-text-muted">
                        {plural(heroContext.exerciseCount, "exercise")}
                        {heroContext.totalSets > 0 && ` · about ${heroContext.estMin} min`}
                      </p>
                    )}
                    {!restingToday && (
                      <Button block size="lg" variant="secondary" className="mt-5" onClick={() => router.push("/workout")}>
                        Go to workout
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm text-text-muted">
                        Week {state.currentWeek} of {state.totalWeeks}
                        {state.isDeload && " · Deload"}
                        {lastTrained && lastTrained !== "today" && ` · Last trained ${lastTrained}`}
                      </p>
                      <span className="truncate rounded-full bg-white/[0.06] px-2.5 py-0.5 text-xs text-text-muted" title={effortInWords(state.currentWeek, state.totalWeeks)}>
                        {effortShort(state.currentWeek, state.totalWeeks)}
                      </span>
                    </div>
                    <h2
                      className="mt-2 line-clamp-1 text-title font-normal leading-tight tracking-[-0.02em]"
                      title={nextWorkout?.name}
                    >
                      {nextWorkout?.name ?? "Next workout"}
                    </h2>
                    {heroContext && (
                      <p className="mt-1 line-clamp-1 text-sm text-text-muted">
                        {plural(heroContext.exerciseCount, "exercise")}
                        {heroContext.totalSets > 0 && ` · about ${heroContext.estMin} min`}
                        {heroContext.muscles.length > 0 && ` · ${heroContext.muscles.slice(0, 3).join(", ")}`}
                      </p>
                    )}
                    {progress && progress.plannedSets > 0 && (
                      <div className="mt-4" aria-label={`${progress.doneSets} of ${progress.plannedSets} sets done this week`}>
                        <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden="true">
                          <div
                            className="h-full rounded-full bg-accent-text/80 transition-[width] duration-500 ease-out"
                            style={{ width: `${Math.min(100, (progress.doneSets / progress.plannedSets) * 100)}%` }}
                          />
                        </div>
                        <p className="mt-1.5 text-xs tabular-nums text-text-muted" aria-hidden="true">
                          {progress.doneSets} of {progress.plannedSets} sets this week
                        </p>
                      </div>
                    )}
                    {setChanges.length > 0 && (
                      <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Set changes this week">
                        {setChanges.map((l) => (
                          <li key={l} className="rounded-full bg-white/[0.06] px-2.5 py-1 text-xs text-foreground/85">{l}</li>
                        ))}
                      </ul>
                    )}
                    {workoutInProgress ? (
                      <Button variant="priority" block size="lg" className="mt-5" onClick={() => router.push("/workout")}>
                        Resume workout
                      </Button>
                    ) : (
                      <Button variant="priority" block size="lg" className="mt-5" onClick={() => router.push("/workout?start=1")}>
                        Start workout
                      </Button>
                    )}
                  </>
                )}
              </Card>
              {state.status === "next" && !workoutInProgress && !restingToday && <TakeDayOff workoutId={nextWorkout?.id} />}
            </StaggerItem>

            {/* Rest day check-in beside the next workout, only on a day the lifter can skip */}
            {state.status !== "blockComplete" && (
              <StaggerItem>
                <RestDayCard />
              </StaggerItem>
            )}

            {/* Suggestions that wait for a yes: nothing changes until the lifter accepts */}
            {state.status !== "blockComplete" && <ProposalCards />}

            {/* Myo's one insight, only when there is something worth saying */}
            <StaggerItem>
              <MyoInsightCard surface="home" />
            </StaggerItem>

            {recentNotes.length > 0 && (
              <StaggerItem>
                <section className="pt-2">
                  <SectionTitle>Recent notes</SectionTitle>
                  <Card flat className="divide-y divide-border px-4">
                    {recentNotes.slice(0, 2).map((note) => (
                      <div key={note.at} className="py-3">
                        <div className="mb-1 flex items-baseline justify-between gap-2">
                          <span className="line-clamp-1 text-sm" title={note.dayName}>{note.dayName}</span>
                          <span className="shrink-0 text-xs text-text-muted">
                            {new Date(note.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                          </span>
                        </div>
                        <p className="line-clamp-2 max-w-[65ch] text-sm text-text-muted">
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
              <EmptyState
                art={<Myo pose="cheering" size={88} />}
                title="Build your first plan"
                action={{ label: "Create plan", onClick: () => router.push("/mesocycle") }}
              />
            </StaggerItem>
          </StaggerContainer>
        )}
      </div>
    </PageTransition>
    </>
  );
}
