"use client";

import { useState, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAppStore } from "@/lib/store";
import { allCompletedSessions, getWeekRange, weeklyVolume } from "@/lib/workout-stats";
import { liftTrend, liftTrendSentence } from "@/lib/progress-summary";
import { VolumeBars } from "@/components/volume-bars";
import { ExerciseProgress } from "@/components/exercise-progress";
import { ExerciseProgressChart } from "@/components/exercise-progress-chart";
import { PageTransition, StaggerContainer, StaggerItem } from "@/components/page-transition";
import { AuthGuard } from "@/components/auth-guard";
import { Explainer } from "@/components/explainer";
import { InsightCard, Segmented, SectionTitle, Stat } from "@/components/ui";
import { spring } from "@/lib/motion";

type TabId = "volume" | "exercises";
const TABS: { value: TabId; label: string }[] = [
  { value: "volume", label: "Volume" },
  { value: "exercises", label: "Lifts" },
];

export default function ProgressPage() {
  return (
    <AuthGuard>
      <ProgressContent />
    </AuthGuard>
  );
}

function ProgressContent() {
  const [activeTab, setActiveTab] = useState<TabId>("volume");
  const mesocycles = useAppStore((s) => s.mesocycles);

  const stats = useMemo(() => {
    // Aggregate from completedWorkouts history (chronological), matching every other surface.
    const sessions = allCompletedSessions(mesocycles);
    const { start, end } = getWeekRange();
    const trend = liftTrend(sessions, start, end);
    const volume = weeklyVolume(mesocycles);
    return { totalWorkouts: sessions.length, trend, volume };
  }, [mesocycles]);

  return (
    <PageTransition>
      <div className="px-4 pb-4 pt-6">
        <h1 className="mb-4 text-[28px] font-normal tracking-[-0.02em]">Progress</h1>

        <StaggerContainer className="space-y-3 mb-6">
          <StaggerItem>
            <InsightCard title="This week">
              <p>{liftTrendSentence(stats.trend)}</p>
            </InsightCard>
          </StaggerItem>
          <StaggerItem>
            <div className="grid grid-cols-3 gap-2">
              <Stat value={stats.volume.logged} label="Sets this week" />
              <Stat value={stats.trend.newBests} label={stats.trend.newBests === 1 ? "New best" : "New bests"} />
              <Stat value={stats.totalWorkouts} label={stats.totalWorkouts === 1 ? "Workout logged" : "Workouts logged"} />
            </div>
          </StaggerItem>
        </StaggerContainer>

        <Explainer id="progress-page" className="mb-5">
          <p><strong className="text-foreground">You are progressing</strong> when you lift more weight, or do more reps at the same weight, than last time. That is the whole game.</p>
          <p><strong className="text-foreground">New bests</strong> count the sessions where you beat your previous best on a lift.</p>
          <p><strong className="text-foreground">Volume</strong> shows how many sets each muscle got this week. More sets means more growth, as long as you can recover.</p>
          <p><strong className="text-foreground">Lifts</strong> shows your best set each session. A line going up over time means you are getting stronger.</p>
        </Explainer>

        <Segmented id="progress-tabs" label="Progress views" value={activeTab} onChange={setActiveTab} options={TABS} className="mb-5" />

        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            role="tabpanel"
            aria-label={activeTab === "volume" ? "Volume" : "Lifts"}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={spring.smooth}
          >
            {activeTab === "volume" && (
              <section>
                <SectionTitle>Sets per muscle</SectionTitle>
                <VolumeBars volume={stats.volume} />
              </section>
            )}
            {activeTab === "exercises" && (
              <div className="space-y-6">
                <section>
                  <SectionTitle>Strength trend</SectionTitle>
                  <ExerciseProgressChart />
                </section>
                <section>
                  <SectionTitle>Your lifts</SectionTitle>
                  <ExerciseProgress />
                </section>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </PageTransition>
  );
}
