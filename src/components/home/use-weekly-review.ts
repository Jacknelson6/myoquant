"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAppStore } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/toast";
import { getExerciseById } from "@/lib/exercises";
import { buildReviewInput } from "@/lib/review/input";
import { afterLoad, planApply, reviewableWeek, showReviewCard, splitSummary, visibleProposals, volumeRows, weeklyVerdict } from "@/lib/review/card-logic";
import { loadReview, requestReview, saveDecisions, type Decision, type StoredReview } from "@/lib/review/client";

/**
 * Weekly review state shared by the coach insight and the review details on Home,
 * so both read the same verdict and the same proposals.
 */
export function useWeeklyReview() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const meso = useAppStore((s) => s.getActiveMesocycle)();
  const store = useAppStore();
  const week = meso ? reviewableWeek(meso) : null;
  const [review, setReview] = useState<StoredReview | null>(null);
  const [busy, setBusy] = useState(false);
  /** Index of the suggestion being applied or dismissed right now. */
  const [deciding, setDeciding] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [itemErrors, setItemErrors] = useState<Record<number, string>>({});
  const [loadFailed, setLoadFailed] = useState(false);
  const asked = useRef<string | null>(null);
  const visible = showReviewCard({ signedIn: !!user, hasMeso: !!meso, week });
  const key = visible && meso && week ? `${meso.id}:${week}` : null;
  const lookup = (id: string) => getExerciseById(id) ?? store.customExercises.find((e) => e.id === id);

  async function generate() {
    if (!meso || !week) return;
    setBusy(true); setError(null);
    const result = await requestReview(buildReviewInput(meso, week, lookup, store.profile?.volumeLandmarks ?? null, store.profile));
    if ("review" in result) setReview(result.review); else setError(result.error);
    setBusy(false);
  }

  /** Reads the stored review; generates only when the read succeeded and found nothing. */
  async function load() {
    if (!meso || !week) return;
    setBusy(true); setError(null); setLoadFailed(false);
    const next = afterLoad(await loadReview(meso.id, week));
    if (next.kind === "show") { setReview(next.review); setBusy(false); }
    else if (next.kind === "error") { setError(next.message); setLoadFailed(true); setBusy(false); }
    else await generate();
  }

  useEffect(() => {
    if (!key || asked.current === key) return;
    asked.current = key; // at most one automatic request per mounted meso/week
    setReview(null); setError(null); setItemErrors({});
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const volume = useMemo(
    () => (meso && week ? volumeRows(buildReviewInput(meso, week, lookup, store.profile?.volumeLandmarks ?? null, store.profile).muscles) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [meso, week, store.customExercises, store.profile]
  );
  const proposals = review && meso && week ? visibleProposals(meso, week, review.proposals, review.decisions) : [];
  const verdict = review ? weeklyVerdict(volume, proposals, review.decisions) : null;
  const text = review ? splitSummary(review.summary) : null;
  const pending = proposals.filter((p) => !review?.decisions[p.index]).length;

  async function decide(i: number, d: Decision) {
    if (!review || !meso || !week || deciding !== null) return;
    if (d === "applied") {
      if (store.activeWorkout) return; // never change the plan under a workout in progress
      try { store.updateMesocycle(meso.id, planApply(store, meso, week, review.proposals[i])); }
      catch (e) {
        const reason = (e as Error).message;
        setItemErrors((x) => ({ ...x, [i]: reason }));
        showToast(`Couldn't apply that change. ${reason}`, "error");
        return;
      }
    }
    setDeciding(i);
    const decisions = { ...review.decisions, [i]: d };
    setReview({ ...review, decisions });
    setItemErrors((x) => Object.fromEntries(Object.entries(x).filter(([k]) => Number(k) !== i)));
    try {
      await saveDecisions(review.id, decisions);
      showToast(d === "applied" ? "Change applied to your plan." : "Suggestion dismissed.", "success");
    } catch {
      // Keep the choice on screen: an applied change already edited the plan, so reverting would invite a double apply.
      // The next save writes the full decisions map, which retries this one.
      showToast("Couldn't save your choice. Check your connection and try again.", "error");
    } finally { setDeciding(null); }
  }

  return {
    visible: visible && !!meso && week !== null,
    week, review, busy, error, loadFailed, itemErrors, deciding,
    proposals, volume, verdict, text, pending,
    workoutInProgress: !!store.activeWorkout,
    decide, retry: loadFailed ? load : generate,
  };
}

export type WeeklyReviewState = ReturnType<typeof useWeeklyReview>;
