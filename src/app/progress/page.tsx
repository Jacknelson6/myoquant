"use client";

import { useNow } from "@/lib/use-now";
import { localDayKey } from "@/lib/ui-polish";
import { useMemo } from "react";
import { useAppStore } from "@/lib/store";
import { allCompletedSessions, getWeekRange, weeklyVolume } from "@/lib/workout-stats";
import { liftTrend } from "@/lib/progress-summary";
import { MyoInsightCard } from "@/components/myo/myo-insight";
import { VolumeBars } from "@/components/volume-bars";
import { LiftList } from "@/components/lifts/lift-list";
import { PageTransition, StaggerContainer, StaggerItem } from "@/components/page-transition";
import { AuthGuard } from "@/components/auth-guard";
import { Explainer } from "@/components/explainer";
import { SectionTitle, Stat } from "@/components/ui";
import { BadgesLink } from "@/components/badges/badges-link";
import { LearnCard } from "@/components/learn/learn-card";
import { EmberIcon } from "@/components/rewards/ember-icon";

export default function ProgressPage() {
  return (
    <AuthGuard>
      <ProgressContent />
    </AuthGuard>
  );
}


/**
 * One scroll, three questions: how did this week go, did each muscle get enough
 * work, and are my lifts going up. Explanations live behind the ? in the header.
 */
function ProgressContent() {
  const mesocycles = useAppStore((s) => s.mesocycles);
  const dayKey = localDayKey(useNow());

  const stats = useMemo(() => {
    // Aggregate from completedWorkouts history (chronological), matching every other surface.
    const sessions = allCompletedSessions(mesocycles);
    const { start, end } = getWeekRange();
    const trend = liftTrend(sessions, start, end);
    const volume = weeklyVolume(mesocycles);
    return { totalWorkouts: sessions.length, trend, volume };
  // dayKey: recompute the week range after midnight or a new week
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mesocycles, dayKey]);

  return (
    <PageTransition>
      <div className="px-4 pb-4 pt-6">
        <header className="mb-4 flex items-center justify-between">
          <h1 className="flex items-center gap-2 text-title font-normal tracking-[-0.02em]"><EmberIcon name="progress" size={30} />Progress</h1>
          <Explainer compact className="-mr-2">
            <p><strong className="text-foreground">You are progressing</strong> when you lift more weight, or do more reps at the same weight, than last time.</p>
            <p><strong className="text-foreground">New bests</strong> count the sessions where you beat your previous best on a lift.</p>
            <p><strong className="text-foreground">Sets per muscle</strong> counts this week&apos;s hard sets. The muscle an exercise works counts a full set; helper muscles count half. The bar color shows where that lands for you: too little to grow, enough to maintain, growing, or more than you can recover from.</p>
            <p><strong className="text-foreground">Your lifts</strong> lists everything you have logged, most recent first, with its estimated max and the change over the last 4 weeks. Tap one for its full trend and how it compares.</p>
            <p><strong className="text-foreground">Est. max</strong> is the most you could likely lift once, worked out from your best set, so you never have to test it.</p>
            <p><strong className="text-foreground">How you compare</strong> places your squat, bench press and deadlift among competitive raw lifters of your sex, bodyweight and age, from OpenPowerlifting&apos;s public data. Competitors skew strong, so a lower number here is normal.</p>
          </Explainer>
        </header>

        <StaggerContainer className="space-y-8">
          <StaggerItem className="space-y-3">
            <MyoInsightCard surface="progress" />
            <div className="grid grid-cols-3 gap-2">
              <Stat value={stats.volume.logged} label="Sets this week" />
              <Stat value={stats.trend.newBests} label={stats.trend.newBests === 1 ? "New best" : "New bests"} />
              <Stat value={stats.totalWorkouts} label={stats.totalWorkouts === 1 ? "Workout" : "Workouts"} />
            </div>
          </StaggerItem>

          <StaggerItem>
            <LearnCard />
          </StaggerItem>

          <StaggerItem>
            <BadgesLink />
          </StaggerItem>

          <StaggerItem>
            <section aria-labelledby="sets-per-muscle">
              <SectionTitle
              >
                <span id="sets-per-muscle">Sets per muscle</span>
              </SectionTitle>
              <VolumeBars volume={stats.volume} />
            </section>
          </StaggerItem>

          <StaggerItem>
            <section aria-labelledby="your-lifts">
              <SectionTitle>
                <span id="your-lifts">Your lifts</span>
              </SectionTitle>
              <LiftList />
            </section>
          </StaggerItem>
        </StaggerContainer>
      </div>
    </PageTransition>
  );
}
