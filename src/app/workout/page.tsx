"use client";

import { currentTrainingWeek, workoutsForWeek } from "@/lib/training/weeks";

import { useEffect, useRef, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { useAppStore, type Workout } from "@/lib/store";
import { useToast } from "@/components/toast";
import { startTarget } from "@/lib/home-summary";
import { ActiveWorkout } from "@/components/active-workout";
import { TodayCard } from "@/components/workout/today";
import { RecoveryCheckInSheet } from "@/components/recovery-checkin";
import { ProposalCards } from "@/components/proposal-card";
import { PageTransition } from "@/components/page-transition";
import { AuthGuard } from "@/components/auth-guard";
import { EmptyState, PageSkeleton } from "@/components/ui";
import { EmberIcon } from "@/components/rewards/ember-icon";
import { Myo } from "@/components/myo/myo";
import { MyoFrame } from "@/components/exercises/myo-demo";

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
  const hasWorkouts = !!activeMeso && workoutsForWeek(activeMeso, currentTrainingWeek(activeMeso)).length > 0;

  // The page opens on Today; nothing starts (and no soreness check-in appears)
  // until you press Start. Home and the plan link here with ?start=1 to skip
  // straight to the next session.
  const handledParams = useRef(false);
  useEffect(() => {
    if (handledParams.current || !storeHydrated || !activeMeso) return;
    handledParams.current = true;
    const params = new URLSearchParams(window.location.search);
    if (params.get("start") === "1" && !activeWorkout && !pendingStart) {
      const target = startTarget(activeMeso);
      if (target.kind === "workout") requestStart({ ...target.workout, targetWeek: target.week } as Workout & { targetWeek?: number });
      else showToast("Every workout in this plan is already logged.", "success");
    }
    if (params.has("start")) window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeHydrated, activeMeso]);

  // SSR + async data hydration guard
  if (!ssrHydrated || !storeHydrated) {
    return (
      <PageSkeleton title="w-32" blocks={["h-40", "h-20"]} />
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

  // No active plan: empty state
  if (!activeMeso || !hasWorkouts) {
    return (
      <PageTransition>
        <div className="px-4 pb-4 pt-6">
          <h1 className="mb-6 flex items-center gap-2 text-title font-normal tracking-[-0.02em]"><EmberIcon name="workout" size={30} />Today</h1>
          <EmptyState
            art={<Myo pose="idle" size={88} />}
            title="No plan yet"
            action={{ label: "Create plan", onClick: () => router.push("/mesocycle") }}
          />
          <ExercisesEntry className="mt-3" />
        </div>
      </PageTransition>
    );
  }

  // No workout open: the next workout, nothing else. Weeks live on the plan.
  return (
    <PageTransition>
      <div className="px-4 pb-4 pt-6">
        <h1 className="mb-6 flex items-center gap-2 text-title font-normal tracking-[-0.02em]"><EmberIcon name="workout" size={30} />Today</h1>
        <ProposalCards className="mb-4" />
        <TodayCard meso={activeMeso} />
        <ExercisesEntry className="mt-3" />
      </div>
      <RecoveryCheckInSheet />
    </PageTransition>
  );
}

/** The way into the exercise library, where Ember demos every movement. */
function ExercisesEntry({ className }: { className?: string }) {
  return (
    <Link
      href="/exercises"
      className={`card flex min-h-[60px] items-center gap-3 px-3 py-2 transition-colors pointer-fine:hover:bg-white/[0.03] ${className ?? ""}`}
    >
      <MyoFrame pattern="curl" size={44} />
      <span className="flex-1 text-base text-foreground">Exercises</span>
      <ChevronRight size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
    </Link>
  );
}
