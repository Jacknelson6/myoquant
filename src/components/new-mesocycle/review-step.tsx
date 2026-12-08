"use client";

import { Check, ChevronRight, TriangleAlert } from "lucide-react";
import { DEFAULT_DRAFT_NAME, MINUTES_PER_SET, dayLabels, dayWeekdays, draftName } from "@/lib/training/draft";
import { WEEKDAY_LONG, WEEKDAY_SHORT } from "@/lib/training/day-schedule";
import { Button, Card, SELECTED_CHIP, Segmented, StatusDot } from "@/components/ui";
import { TextField } from "@/components/ui/text-field";
import { VOLUME_STATUS as STATUS } from "./volume-strip";
import { StepLayout } from "./step-layout";
import { DURATION_OPTIONS, plural } from "./labels";
import type { MesocycleDraftState } from "./use-mesocycle-draft";
import type { MuscleGroup } from "@/lib/store";

/** The week at a glance, each day with its sets and time, the live sets per muscle, and anything blocking Create. */
export function ReviewStep({ h, onCreate, onFixDay, onAddDayFor }: { h: MesocycleDraftState; onCreate: () => void; onFixDay: (dayId: string, muscle?: MuscleGroup) => void; onAddDayFor: (muscles: MuscleGroup[]) => void }) {
  // Two crowded days can't hold every muscle: one Add a day action replaces a Fix on each short muscle.
  const short = h.volumeRows.filter((r) => r.status === "capped").map((r) => r.muscle);
  const crowded = (h.summary?.daysPerWeek ?? 0) <= 2 && short.length >= 3;
  const draft = h.draft!;
  const summary = h.summary!;
  const weekdays = dayWeekdays(draft.days);
  const labels = dayLabels(draft.days);
  const byWeekday = new Map(weekdays.map((w, i) => [w, i]));
  const fallbackName = draft.source === "template" ? draftName({ ...draft, name: "" }) : DEFAULT_DRAFT_NAME;
  // Days in week order, Monday first.
  const ordered = draft.days.map((d, i) => ({ d, i, w: weekdays[i] })).sort((a, b) => a.w - b.w);

  /** The day to open for a muscle: the first one that trains it, else the lightest day. */
  function dayFor(muscle: string): string {
    const withIt = ordered.find(({ d }) => d.exercises.some((e) => e.muscle === muscle));
    if (withIt) return withIt.d.id;
    const lightest = [...summary.days].sort((a, b) => a.sets - b.sets)[0];
    return lightest?.id ?? draft.days[0].id;
  }

  return (
    <StepLayout
      title="Review"
      subtitle="Name it, choose how long it runs, and check the week."
      footer={
        <>
          {!h.hasProfile && <p className="mb-2 text-center text-xs text-text-muted">Finish your profile to create a plan.</p>}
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
                : issue.code === "no-name" ? () => document.getElementById("plan-name")?.focus() : undefined;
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

      <TextField id="plan-name" label="Name" value={draft.name} onChange={(e) => h.setName(e.target.value)} placeholder={fallbackName} />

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

      <section className="mt-8" aria-labelledby="week-title">
        <div className="flex items-baseline justify-between gap-3">
          <h3 id="week-title" className="text-xl font-normal tracking-[-0.01em]">Your week</h3>
          <span className="truncate text-xs text-text-muted">{summary.splitLabel}</span>
        </div>
        <ol className="mt-3 grid grid-cols-7 gap-1" aria-label="Training days">
          {WEEKDAY_SHORT.map((d, w) => {
            const i = byWeekday.get(w);
            const on = i !== undefined;
            return (
              <li key={d}>
                <button
                  type="button"
                  disabled={!on}
                  onClick={() => on && onFixDay(draft.days[i].id)}
                  aria-label={on ? `${WEEKDAY_LONG[w]}: ${labels[i]}` : `${WEEKDAY_LONG[w]}: rest`}
                  className={`flex h-12 w-full flex-col items-center justify-center rounded-[16px] text-xs font-medium uppercase tracking-[0.04em] ${
                    on ? SELECTED_CHIP : "bg-white/[0.02] text-text-disabled"
                  }`}
                >
                  {d.slice(0, 1)}
                  <span className={`mt-1 h-1 w-1 rounded-full ${on ? "bg-foreground" : "bg-transparent"}`} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ol>
        <Card flat className="mt-3 p-0" as="div">
          <ul className="divide-y divide-white/[0.06]">
            {ordered.map(({ d, i, w }) => {
              const sets = summary.days[i]?.sets ?? 0;
              const peak = summary.days[i]?.peakSets ?? sets;
              const long = summary.days[i]?.long;
              const minutes = peak > sets ? `${sets * MINUTES_PER_SET} to ${peak * MINUTES_PER_SET} min` : `about ${sets * MINUTES_PER_SET} min`;
              return (
                <li key={d.id}>
                  <button type="button" onClick={() => onFixDay(d.id)} className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2 text-left">
                    <span className="w-9 shrink-0 text-xs font-medium uppercase tracking-[0.06em] text-text-muted">{WEEKDAY_SHORT[w]}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{labels[i]}</span>
                      <span className={`block text-xs tabular-nums ${long ? "text-warning" : "text-text-muted"}`}>
                        {d.exercises.length === 0 ? "No exercises yet" : `${plural(d.exercises.length, "exercise")} · ${plural(sets, "set")} · ${minutes}`}
                      </span>
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
      </section>

      <section className="mt-8" aria-labelledby="volume-title">
        <h3 id="volume-title" className="text-xl font-normal tracking-[-0.01em]">Sets per week</h3>
        <p className="mt-1 hidden text-sm text-text-muted md:block">
          Week 1, and the most Ember will build to as you recover. The last week is an easy deload.
        </p>
        {crowded && (
          <div className="mt-3 flex items-center gap-3">
            <p className="min-w-0 flex-1 text-sm text-text-muted">Two days can&apos;t hold full sets for every muscle.</p>
            <Button variant="secondary" size="sm" onClick={() => onAddDayFor(short)}>Add a day</Button>
          </div>
        )}
        {h.volumeRows.length === 0 ? (
          <p className="mt-3 text-sm text-text-muted">Add exercises to see the sets per muscle.</p>
        ) : (
          <Card flat className="mt-3 p-0" as="div">
            <ul className="divide-y divide-white/[0.06]">
              {h.volumeRows.map((r) => {
                // Missing, capped or low: add an exercise for it. Too many sets: open its day to trim.
                const add = r.status === "missing" || (r.status === "capped" && !crowded) || r.status === "low";
                const trim = r.status === "high" || r.status === "over";
                const fix = add || trim;
                return (
                  <li key={r.muscle} className="flex min-h-[56px] items-center gap-3 px-4 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{r.muscle}</span>
                      {r.status && (
                        <StatusDot tone={STATUS[r.status].tone} className="normal-case tracking-normal">
                          {STATUS[r.status].label}
                        </StatusDot>
                      )}
                    </span>
                    <span className="shrink-0 text-sm tabular-nums">{r.peakSets > r.startSets ? `${r.startSets} to ${r.peakSets} sets` : plural(r.startSets, "set")}</span>
                    {fix && (
                      <Button variant="secondary" size="sm" onClick={() => onFixDay(dayFor(r.muscle), add ? r.muscle : undefined)} aria-label={add ? `Add an exercise for ${r.muscle}` : `Trim sets for ${r.muscle}`}>
                        Fix
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </section>
    </StepLayout>
  );
}
