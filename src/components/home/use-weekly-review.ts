"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAppStore } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/toast";
import type { MuscleOver } from "@/lib/training/over-limit";
import { getExerciseById } from "@/lib/exercises";
import { useEffectiveLandmarks } from "@/components/use-landmarks";
import { buildReviewInput } from "@/lib/review/input";
import { afterLoad, decideOnCard, reviewableWeek, showReviewCard, splitSummary, visibleProposals, volumeRows, weeklyVerdict } from "@/lib/review/card-logic";
import { loadReview, requestReview, saveDecisions, type Decision, type StoredReview } from "@/lib/review/client";

/**
 * Weekly review state shared by the coach insight and the review details on Home,
 * so both read the same verdict and the same proposals.
 */
export function useWeeklyReview() {
  const { user } = useAuth();
  const { showToast } = useToast();
  // Narrow selectors: Home re-renders only when the data the review reads changes.
  const meso = useAppStore((s) => s.mesocycles.find((m) => m.active));
  const mesocycles = useAppStore((s) => s.mesocycles);
  const profile = useAppStore((s) => s.profile);
  const restCheckins = useAppStore((s) => s.restCheckins);
  const customExercises = useAppStore((s) => s.customExercises);
  const workoutInProgress = useAppStore((s) => !!s.activeWorkout);
  const landmarks = useEffectiveLandmarks();
  const week = meso ? reviewableWeek(meso) : null;
  const [review, setReview] = useState<StoredReview | null>(null);
  const [busy, setBusy] = useState(false);
  /** Index of the suggestion being applied or dismissed right now. */
  const [deciding, setDeciding] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [itemErrors, setItemErrors] = useState<Record<number, string>>({});
  const [loadFailed, setLoadFailed] = useState(false);
  // An Apply that would go over a Limit waits here for "Recovering well?" (src/lib/training/over-limit.ts).
  const [question, setQuestion] = useState<{ index: number; over: MuscleOver[] } | null>(null);
  const asked = useRef<string | null>(null);
  const visible = showReviewCard({ signedIn: !!user, hasMeso: !!meso, week });
  const key = visible && meso && week ? `${meso.id}:${week}` : null;
  const lookup = (id: string) => getExerciseById(id) ?? customExercises.find((e) => e.id === id);

  async function generate() {
    if (!meso || !week) return;
    setBusy(true); setError(null);
    const result = await requestReview(buildReviewInput(meso, week, lookup, landmarks, profile, mesocycles, restCheckins));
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
    () => (meso && week ? volumeRows(buildReviewInput(meso, week, lookup, landmarks, profile, mesocycles, restCheckins).muscles) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [meso, week, customExercises, profile, landmarks, restCheckins]
  );
  const proposals = review && meso && week ? visibleProposals(meso, week, review.proposals, review.decisions) : [];
  const verdict = review ? weeklyVerdict(volume, proposals, review.decisions) : null;
  const text = review ? splitSummary(review.summary) : null;
  const pending = proposals.filter((p) => !review?.decisions[p.index]).length;

  async function decide(i: number, d: Decision, recoveringWell?: boolean) {
    if (!review || !meso || !week || deciding !== null) return;
    const store = useAppStore.getState();
    if (d === "applied" && store.activeWorkout) return; // never change the plan under a workout in progress
    // The connector's decide_review_suggestion on this device's state (ADR 0002): same rules, same plan change.
    let decisions: Record<string, Decision>, note: string | undefined;
    try {
      const decided = decideOnCard(store, { ...review, mesocycleId: meso.id, week }, i, d === "applied" ? "apply" : "dismiss", undefined, recoveringWell);
      if (decided.question) { setQuestion({ index: i, over: decided.question.over }); return; }
      if (decided.fields) store.updateMesocycle(meso.id, decided.fields);
      decisions = decided.decisions; note = decided.note;
    } catch (e) {
      const reason = (e as Error).message;
      setItemErrors((x) => ({ ...x, [i]: reason }));
      showToast(`Couldn't ${d === "applied" ? "apply that change" : "dismiss that suggestion"}. ${reason}`, "error");
      return;
    }
    setDeciding(i);
    setReview({ ...review, decisions });
    setItemErrors((x) => Object.fromEntries(Object.entries(x).filter(([k]) => Number(k) !== i)));
    try {
      await saveDecisions(review.id, decisions);
      showToast(note ?? (d === "applied" ? "Change applied to your plan." : "Suggestion dismissed."), "success");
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
    workoutInProgress,
    decide, retry: loadFailed ? load : generate,
    question: question?.over ?? null,
    answerQuestion: (recoveringWell: boolean) => { if (question) { setQuestion(null); void decide(question.index, "applied", recoveringWell); } },
    dismissQuestion: () => setQuestion(null),
  };
}

export type WeeklyReviewState = ReturnType<typeof useWeeklyReview>;
