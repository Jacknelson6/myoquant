"use client";

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown } from "lucide-react";
import { Button, SkeletonBlock, StatusDot, type Tone } from "@/components/ui";
import type { VolumeStatus } from "@/lib/review/card-logic";
import type { WeeklyReviewState } from "@/components/home/use-weekly-review";
import { plural } from "@/lib/home-summary";
import { cn } from "@/lib/utils";
import { RecoveringWellSheet } from "./recovering-well-sheet";

const STATUS_TONE: Record<VolumeStatus, Tone> = { under: "ok", on: "good", over: "neutral" };
const STATUS_LABEL: Record<VolumeStatus, string> = { under: "under target", on: "on target", over: "over target" };

/**
 * The weekly review, folded into one line on Home. Expanding shows the coach's
 * notes, sets vs target per muscle, and any suggested changes with Apply and Dismiss.
 * State lives in useWeeklyReview so the coach insight above reads the same verdict.
 */
export function WeeklyReviewCard({ review: r }: { review: WeeklyReviewState }) {
  const reduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  if (!r.visible || r.week === null) return null;

  const deloadInPlay = r.proposals.some((p) => p.proposal.type === "deload_now");
  // The model's headline can say "Solid week" while a deload is proposed; the data-driven
  // verdict is the headline, and the model's text only appears as supporting notes.
  const notes = r.text ? [...(deloadInPlay ? [] : [r.text.headline]), ...r.text.points].filter(Boolean) : [];
  const summaryLine = r.busy && !r.review
    ? "Reviewing your week"
    : r.verdict
      ? r.verdict.label
      : r.error
        ? "Review unavailable"
        : "Not reviewed yet";
  const panelId = `week-${r.week}-review`;

  return (
    <div className="card-flat overflow-hidden" aria-busy={r.busy}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">Week {r.week} recap</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-text-muted">
            {r.verdict ? <StatusDot tone={r.verdict.tone}>{summaryLine}</StatusDot> : <span>{summaryLine}</span>}
            {r.pending > 0 && <span>{plural(r.pending, "suggestion")} to review</span>}
          </span>
        </span>
        <ChevronDown size={18} aria-hidden="true" className={cn("shrink-0 text-text-muted transition-transform duration-200", open && "rotate-180")} />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={panelId}
            initial={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={reduceMotion ? { opacity: 1 } : { height: "auto", opacity: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
            className="overflow-hidden"
          >
            <div className="border-t border-border px-4 pb-4 pt-3">
              {r.busy && !r.review && (
                <div className="space-y-2" aria-label="Reviewing your week">
                  {["w-full", "w-11/12", "w-2/3"].map((w) => (
                    <SkeletonBlock key={w} className={cn("h-3 rounded-full", w)} />
                  ))}
                </div>
              )}
              {!r.busy && r.error && <p className="text-sm text-text-muted">{r.error}</p>}
              {r.verdict && <p className="text-base leading-snug">{r.verdict.sentence}</p>}
              {notes.length > 0 && (
                <ul className="mt-2.5 space-y-2">
                  {notes.map((point, i) => (
                    <li key={i} className="flex gap-2.5 text-sm leading-snug text-text-muted">
                      <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-text-muted" aria-hidden="true" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              )}

              {r.volume.length > 0 && (
                <div className="mt-4">
                  <h3 className="mb-2 text-sm text-text-muted">Sets vs target</h3>
                  <ul className="space-y-2">
                    {r.volume.map((v) => (
                      <li key={v.muscle} className="flex items-center gap-3 text-xs">
                        <span className="w-20 shrink-0 truncate">{v.muscle}</span>
                        <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden="true">
                          <span className="absolute inset-y-0 left-0 rounded-full bg-accent-text/70" style={{ width: `${Math.min(100, (v.done / v.target) * 100)}%` }} />
                        </span>
                        <span className="w-12 shrink-0 text-right tabular-nums text-text-muted">
                          {v.done}/{v.target}
                          <span className="sr-only"> sets, {STATUS_LABEL[v.status]}</span>
                        </span>
                        <StatusDot tone={STATUS_TONE[v.status]} className="w-3 justify-center"><span className="sr-only">{STATUS_LABEL[v.status]}</span></StatusDot>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {r.proposals.length > 0 && (
                <div className="mt-4 space-y-2">
                  <h3 className="text-sm text-text-muted">Suggested for next week</h3>
                  {r.proposals.map(({ proposal: p, index: i }) => {
                    const decision = r.review?.decisions[i];
                    return (
                      <div key={i} className={cn("rounded-[16px] border border-border bg-white/[0.03] p-3 transition-opacity duration-200", decision && "opacity-60")}>
                        <p className="text-sm font-medium">{p.title}</p>
                        <p className="mt-1 text-xs leading-relaxed text-text-muted">{p.rationale}</p>
                        {r.itemErrors[i] && <p className="mt-2 text-xs text-danger">{r.itemErrors[i]}</p>}
                        {decision ? (
                          <p className="mt-2 flex items-center gap-1 text-xs text-text-muted">
                            {decision === "applied" && <Check className="h-3.5 w-3.5 text-accent-text" aria-hidden="true" />}
                            {decision === "applied" ? "Applied" : "Dismissed"}
                          </p>
                        ) : (
                          <div className="mt-3 flex gap-2">
                            <Button variant="ghost" size="sm" className="flex-1" disabled={r.deciding !== null} onClick={() => r.decide(i, "dismissed")}>{r.deciding === i ? "Saving..." : "Dismiss"}</Button>
                            {r.workoutInProgress ? (
                              <p className="flex-[2] self-center text-xs text-text-muted">Finish your workout to apply this.</p>
                            ) : (
                              <Button variant="secondary" size="sm" className="flex-[2]" disabled={r.deciding !== null} onClick={() => r.decide(i, "applied")}>{r.deciding === i ? "Applying..." : "Apply"}</Button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {!r.review && !r.busy && (
                <Button variant="secondary" size="sm" block className="mt-3" onClick={() => void r.retry()}>
                  {r.error ? "Retry" : "Review my week"}
                </Button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <RecoveringWellSheet over={r.question} onAnswer={r.answerQuestion} onDismiss={r.dismissQuestion} />
    </div>
  );
}
