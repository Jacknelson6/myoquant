"use client";

import { Check, ChevronRight, TriangleAlert } from "lucide-react";
import { DEFAULT_DRAFT_NAME, draftName } from "@/lib/training/draft";
import { Button, Card, Segmented, StatusDot } from "@/components/ui";
import { StepLayout } from "./step-layout";
import { DURATION_OPTIONS, PRIORITY_LABEL, ZONE_TONE, plural } from "./labels";
import type { MesocycleDraftState } from "./use-mesocycle-draft";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <span className="text-text-muted">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}

/** Name, length, the weekly volume preview and anything still blocking Create. */
export function ReviewStep({ h, onCreate, onFixDay }: { h: MesocycleDraftState; onCreate: () => void; onFixDay: (dayId: string) => void }) {
  const draft = h.draft!;
  const summary = h.summary!;
  const trained = summary.volume.filter((v) => v.priority !== "none");
  const skipped = summary.volume.filter((v) => v.priority === "none").map((v) => v.muscle);
  const tallest = Math.max(1, ...trained.flatMap((v) => v.weeklySets));
  const fallbackName = draft.source === "template" ? draftName({ ...draft, name: "" }) : DEFAULT_DRAFT_NAME;

  return (
    <StepLayout
      title="Review"
      subtitle="Name it, choose how long it runs, and check the weekly sets."
      footer={
        <>
          {!summary.canCreate && <p className="mb-2 text-center text-xs text-text-muted">Fix the items above to create it.</p>}
          <Button size="lg" block onClick={onCreate} disabled={!summary.canCreate || !h.hasProfile}>
            <Check size={16} aria-hidden="true" />
            Create plan
          </Button>
        </>
      }
    >
      {summary.issues.length > 0 && (
        <Card flat className="mb-6 px-4 py-3" as="section">
          <h3 className="flex items-center gap-2 text-sm font-medium text-warning">
            <TriangleAlert size={16} aria-hidden="true" />
            {summary.issues.length === 1 ? "One thing to fix" : `${summary.issues.length} things to fix`}
          </h3>
          <ul className="mt-1">
            {summary.issues.map((issue) => {
              const action = issue.dayId
                ? () => onFixDay(issue.dayId!)
                : issue.code === "no-name" ? () => document.getElementById("mesocycle-name")?.focus() : undefined;
              return (
                <li key={`${issue.code}-${issue.dayId ?? ""}`}>
                  {action ? (
                    <button type="button" onClick={action} className="flex min-h-[44px] w-full items-center gap-2 text-left text-sm text-foreground/90">
                      <span className="flex-1">{issue.message}</span>
                      <ChevronRight size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
                    </button>
                  ) : (
                    <p className="py-2.5 text-sm text-foreground/90">{issue.message}</p>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <label className="block">
        <span className="mb-2 block text-sm font-medium">Name</span>
        <input
          id="mesocycle-name"
          type="text"
          value={draft.name}
          onChange={(e) => h.setName(e.target.value)}
          placeholder={fallbackName}
          className="h-12 w-full rounded-[16px] border border-white/[0.1] bg-white/[0.04] px-4 text-base text-foreground placeholder:text-text-muted focus:border-white/30"
        />
      </label>

      <div className="mt-6">
        <p className="mb-2 text-sm font-medium">Weeks</p>
        <Segmented
          id="duration"
          label="Length in weeks"
          value={String(draft.durationWeeks)}
          onChange={(v) => h.setDuration(Number(v))}
          options={DURATION_OPTIONS.map((w) => ({ value: String(w), label: String(w) }))}
        />
        <p className="mt-2 hidden text-xs text-text-muted md:block">
          {plural(draft.durationWeeks - 1, "training week")} and 1 easy deload week
        </p>
      </div>

      <Card flat className="mt-6 px-4 py-2" as="section">
        <Row label="Split" value={summary.splitLabel} />
        <Row label="Days per week" value={String(summary.daysPerWeek)} />
        <Row label="Workouts in total" value={String(summary.totalWorkouts)} />
      </Card>

      <section className="mt-8" aria-labelledby="volume-title">
        <h3 id="volume-title" className="text-xl font-normal tracking-[-0.01em]">Weekly sets</h3>
        <p className="mt-1 hidden text-sm text-text-muted md:block">
          Growing muscles add a few sets each week. Maintained muscles hold steady. The last bar is the deload.
        </p>
        {!h.hasProfile || trained.length === 0 ? (
          <p className="mt-3 text-sm text-text-muted">Pick muscles or exercises to see the weekly sets.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {trained.map((v) => (
              <li key={v.muscle} className="card-flat p-3">
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <span className="text-sm">
                    {v.muscle} <span className="text-xs text-text-muted">{PRIORITY_LABEL[v.priority]}</span>
                  </span>
                  <span className="text-xs tabular-nums text-text-muted">{v.line}</span>
                </div>
                <div className="flex h-8 items-end gap-1" aria-hidden="true">
                  {v.weeklySets.map((sets, i) => (
                    <span
                      key={i}
                      className={`flex-1 rounded-[4px] ${i === v.weeklySets.length - 1 ? "bg-white/20" : "bg-white/75"}`}
                      style={{ height: `${Math.max(4, (sets / tallest) * 32)}px` }}
                    />
                  ))}
                </div>
                {v.peakZone && (
                  <StatusDot className="mt-2 normal-case tracking-normal" tone={ZONE_TONE[v.peakZone] ?? "neutral"}>
                    {v.priority === "maintenance" ? "Maintain" : `Hardest week: ${v.peakZone.toLowerCase()}`}
                  </StatusDot>
                )}
              </li>
            ))}
          </ul>
        )}
        {skipped.length > 0 && <p className="mt-3 text-xs text-text-muted">Not trained: {skipped.join(", ")}</p>}
      </section>

      <section className="mt-8" aria-labelledby="days-title">
        <h3 id="days-title" className="text-xl font-normal tracking-[-0.01em]">Sets per workout</h3>
        <Card flat className="mt-3 px-4 py-2">
          {summary.days.map((d, i) => (
            <div key={d.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 truncate">{d.name.trim() || `Day ${i + 1}`}</span>
              <span className={`inline-flex shrink-0 items-center gap-1.5 tabular-nums ${d.long ? "text-warning" : "text-foreground"}`}>
                {d.long && <TriangleAlert size={13} aria-hidden="true" />}
                {d.long && <span className="sr-only">Long workout:</span>}
                {plural(d.sets, "set")}
              </span>
            </div>
          ))}
          {summary.days.some((d) => d.long) && (
            <p className="pb-2 pt-1 text-xs text-text-muted">Over 25 sets makes for a long workout. Consider moving an exercise to another day.</p>
          )}
        </Card>
      </section>
    </StepLayout>
  );
}
