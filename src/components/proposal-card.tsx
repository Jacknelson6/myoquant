"use client";

import { useMemo, useState } from "react";
import { useAppStore } from "@/lib/store";
import { getExerciseById } from "@/lib/exercises";
import { currentTrainingWeek, deloadNow } from "@/lib/training/weeks";
import { proposalsFor } from "@/lib/training/engine/volume";
import { sickDaysThisWeek } from "@/lib/training/day-schedule";
import { useNow } from "@/lib/use-now";
import type { Mesocycle, TrainingProposal } from "@/lib/training/types";
import { Button, InsightCard } from "@/components/ui";
import { useToast } from "@/components/toast";
import { cn } from "@/lib/utils";

/** One calm suggestion from the coach. Nothing changes until the lifter says "Sounds good". */
export function ProposalCard({ proposal, meso }: { proposal: TrainingProposal; meso: Mesocycle }) {
  const updateMesocycle = useAppStore((s) => s.updateMesocycle);
  const { showToast } = useToast();
  // Set while a choice is being saved, so a second tap cannot apply it twice.
  const [busy, setBusy] = useState<"accept" | "dismiss" | null>(null);

  function dismiss(extra?: Partial<Mesocycle>) {
    updateMesocycle(meso.id, { ...extra, dismissedProposals: [...new Set([...(meso.dismissedProposals ?? []), proposal.id])] });
  }

  function accept() {
    if (busy) return;
    setBusy("accept");
    if (proposal.kind === "recovery_session") {
      const have = meso.recoveryWeeks ?? [];
      const added = proposal.muscles
        .filter((muscle) => !have.some((r) => r.muscle === muscle && r.week === proposal.week))
        .map((muscle) => ({ muscle, week: proposal.week }));
      // Also retire the card, otherwise it would keep showing after the lifter said yes.
      dismiss({ recoveryWeeks: [...have, ...added] });
      showToast("Recovery session added to your week.", "success");
      return;
    }
    try {
      const next = deloadNow(meso, proposal.week);
      updateMesocycle(meso.id, { durationWeeks: next.durationWeeks, weekWorkouts: next.weekWorkouts });
      showToast("Deload moved up. Your plan is updated.", "success");
    } catch (e) {
      showToast(`Couldn't move your deload up. ${(e as Error).message}`, "error");
      setBusy(null);
    }
  }

  return (
    <InsightCard title={proposal.title}>
      <p>{proposal.body}</p>
      <div className="mt-3.5 flex gap-2">
        <Button size="sm" onClick={accept} disabled={busy !== null} aria-busy={busy === "accept"}>
          {busy === "accept" ? "Saving..." : "Sounds good"}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => { setBusy("dismiss"); dismiss(); }}>
          {busy === "dismiss" ? "Saving..." : "Not now"}
        </Button>
      </div>
    </InsightCard>
  );
}

/** Every open suggestion for this week. Renders nothing when there is none. */
export function ProposalCards({ className }: { className?: string }) {
  const meso = useAppStore((s) => s.mesocycles.find((m) => m.active));
  const customExercises = useAppStore((s) => s.customExercises);
  const autoProgression = useAppStore((s) => s.profile?.autoProgression);
  const daySchedule = useAppStore((s) => s.daySchedule);
  const now = useNow().getTime();
  const proposals = useMemo(() => {
    if (!meso) return [];
    try {
      return proposalsFor({
        meso,
        week: currentTrainingWeek(meso),
        lookup: (id) => getExerciseById(id) ?? customExercises.find((e) => e.id === id),
        profile: { autoProgression },
        sickDays: sickDaysThisWeek(daySchedule, now),
      });
    } catch {
      return [];
    }
  }, [meso, customExercises, autoProgression, daySchedule, now]);

  if (!meso || proposals.length === 0) return null;
  return (
    <div className={cn("space-y-3", className)}>
      {proposals.map((p) => <ProposalCard key={p.id} proposal={p} meso={meso} />)}
    </div>
  );
}
