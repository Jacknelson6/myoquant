"use client";

import { currentTrainingWeek, workoutsForWeek } from "@/lib/training/weeks";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Dumbbell, Calendar } from "lucide-react";
import { useAppStore, type Workout } from "@/lib/store";
import { useToast } from "@/components/toast";
import { startTarget } from "@/lib/home-summary";
import { ActiveWorkout } from "@/components/active-workout";
import { WeekOverview } from "@/components/week-overview";
import { RecoveryCheckInSheet } from "@/components/recovery-checkin";
import { ProposalCards } from "@/components/proposal-card";
import { PageTransition } from "@/components/page-transition";
import { AuthGuard } from "@/components/auth-guard";
import { Button, Card } from "@/components/ui";

const emptySubscribe = () => () => {};

export default function WorkoutPage() {
  return (
    <AuthGuard>
      <WorkoutContent />
    </AuthGuard>
  );
}

function WorkoutContent() {
  const ssrHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const storeHydrated = useAppStore((s) => s.hydrated);
  const router = useRouter();
  const { showToast } = useToast();
  const activeWorkout = useAppStore((s) => s.activeWorkout);
  const pendingStart = useAppStore((s) => s.pendingStart);
  const requestStart = useAppStore((s) => s.requestStart);
  // Subscribe to the data, not the stable getter, otherwise mesocycle edits
  // (e.g. adding/removing weeks) never re-render this page.
  const activeMeso = useAppStore((s) => s.mesocycles.find((m) => m.active));
  const workouts = activeMeso ? workoutsForWeek(activeMeso, currentTrainingWeek(activeMeso)) : [];

  // The page opens on the week overview; nothing starts (and no soreness
  // check-in appears) until you press Start. The dashboard's Start Workout
  // button links here with ?start=1 to skip straight to the next session.
  const [initialWeek, setInitialWeek] = useState<number | undefined>(undefined);
  const handledParams = useRef(false);
  useEffect(() => {
    if (handledParams.current || !storeHydrated || !activeMeso) return;
    handledParams.current = true;
    const params = new URLSearchParams(window.location.search);
    const week = Number(params.get("week"));
    if (week > 0) setInitialWeek(week);
    if (params.get("start") === "1" && !activeWorkout && !pendingStart) {
      const target = startTarget(activeMeso);
      if (target.kind === "workout") requestStart({ ...target.workout, targetWeek: target.week } as Workout & { targetWeek?: number });
      else showToast("Every workout in this mesocycle is already logged.", "success");
    }
    if (params.has("start") || params.has("week")) window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeHydrated, activeMeso]);

  // SSR + async data hydration guard
  if (!ssrHydrated || !storeHydrated) {
    return (
      <div className="px-4 pb-4 pt-6 animate-pulse">
        <div className="mb-6 h-8 w-32 rounded-xl bg-white/[0.05]" />
        <div className="card mb-3 h-40 p-5" />
        <div className="card h-20 p-5" />
      </div>
    );
  }

  // A workout in progress always comes first, even if its mesocycle was changed underneath it
  if (activeWorkout) {
    return (
      <>
        <ActiveWorkout />
        <RecoveryCheckInSheet />
      </>
    );
  }

  // No active mesocycle: empty state
  if (!activeMeso || workouts.length === 0) {
    return (
      <PageTransition>
        <div className="px-4 pb-4 pt-6">
          <h1 className="mb-6 text-2xl font-semibold">Workout</h1>
          <Card className="flex flex-col items-center p-8 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-white/[0.06]">
              <Dumbbell size={26} className="text-accent-text" aria-hidden="true" />
            </div>
            <h2 className="mb-2 text-lg font-semibold">No active mesocycle</h2>
            <p className="mb-6 max-w-[260px] text-[15px] text-text-muted">
              Create a mesocycle first and your workouts show up here.
            </p>
            <Button onClick={() => router.push("/mesocycle")}>
              <Calendar size={18} aria-hidden="true" />
              Create mesocycle
            </Button>
          </Card>
        </div>
      </PageTransition>
    );
  }

  // No workout open: show the week at a glance.
  return (
    <PageTransition>
      <ProposalCards className="px-4 pt-4" />
      <WeekOverview key={initialWeek ?? 0} initialWeek={initialWeek} />
      <RecoveryCheckInSheet />
    </PageTransition>
  );
}
