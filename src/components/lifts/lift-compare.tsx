"use client";

import { useState } from "react";
import { useAppStore } from "@/lib/store";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";
import { ownRank, type LiftSummary } from "@/lib/lifts/summary";
import {
  BANDS, comparisonFor, comparisonState, percentileSentence, type Comparison, type MissingField,
} from "@/lib/lifts/standards";
import { Button } from "@/components/ui";
import { cn } from "@/lib/utils";
import { ComparisonProfileForm } from "./comparison-profile-form";

const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

const MISSING_LABEL: Record<MissingField, string> = { bodyweight: "bodyweight", sex: "sex", birthYear: "birth year" };
const listOf = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** The lifter's own history only: where the latest session ranks. Used whenever no comparison is shown. */
function OwnRanking({ lift }: { lift: LiftSummary }) {
  const { rank, of } = ownRank(lift);
  if (of < 2) return <p className="text-sm text-text-muted">Log it again to rank sessions against each other.</p>;
  return (
    <p className="text-sm">
      {rank === 1 ? "Your last session was your best yet" : `Your last session was your ${ordinal(rank)} best`}
      <span className="text-text-muted"> of {of}.</span>
    </p>
  );
}

function BandLadder({ c }: { c: Comparison }) {
  const current = BANDS.findIndex((b) => b.name === c.band);
  const lo = BANDS.findIndex((b) => b.name === c.expected[0]);
  const hi = BANDS.findIndex((b) => b.name === c.expected[1]);
  return (
    <div>
      <ol className="grid grid-cols-5 gap-1" aria-label={`Band: ${c.band}`}>
        {BANDS.map((b, i) => (
          <li key={b.name} aria-current={i === current ? "true" : undefined}>
            {/* TODO(ember): accent fill becomes the ember accent once PR #55 lands. */}
            <span className={cn("block h-1.5 rounded-full", i === current ? "bg-accent" : i < current ? "bg-text-muted/60" : "bg-white/10")} />
            <span className={cn("mt-1.5 block truncate text-2xs", i === current ? "font-medium text-foreground" : "text-text-muted")}>{b.name}</span>
            <span className={cn("mt-0.5 block h-0.5 rounded-full", i >= lo && i <= hi ? "bg-border-strong" : "bg-transparent")} aria-hidden="true" />
          </li>
        ))}
      </ol>
      <p className="mt-1 text-2xs text-text-muted">Underlined: usual for your training experience</p>
    </div>
  );
}

/** "How you compare" for one lift, or an honest reason it can't. */
export function LiftCompare({ lift, year }: { lift: LiftSummary; year: number }) {
  const profile = useAppStore((s) => s.profile);
  const unit = profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT;
  const [editing, setEditing] = useState(false);
  const state = comparisonState(lift.id, profile);

  const comparison = state.kind === "ready" && profile && !lift.bodyweightOnly && profile.sex !== "unspecified"
    ? comparisonFor(lift.best.e1rm, state.lift, {
      sex: profile.sex!, bodyweight: profile.bodyweight!, birthYear: profile.birthYear!,
      trainingAge: profile.trainingAge, weightUnit: unit,
    }, year)
    : null;

  return (
    <section aria-labelledby="how-you-compare" className="card-flat space-y-3 p-4">
      <h3 id="how-you-compare" className="text-sm font-medium">How you compare</h3>

      {state.kind === "needs-profile" && !editing && (
        <div className="space-y-3">
          <p className="hidden text-sm text-text-muted md:block">
            Add your {listOf(state.missing.map((m) => MISSING_LABEL[m]))} to compare this lift with lifters like you.
          </p>
          <Button variant="secondary" block onClick={() => setEditing(true)}>Add details</Button>
        </div>
      )}
      {editing && <ComparisonProfileForm year={year} onSaved={() => setEditing(false)} />}

      {!editing && state.kind === "ready" && comparison && (
        <div className="space-y-3">
          <p className="text-base">{percentileSentence(comparison.percentile)}</p>
          <BandLadder c={comparison} />
          <p className="text-sm">
            {comparison.next
              ? <>Next: {comparison.next.band} at <span className="tabular-nums">{comparison.next.weight} {unit}</span> est. max</>
              : "Top band"}
            <span className="text-text-muted">
              {comparison.versusExpected === "ahead" ? ". Ahead of the usual for your experience."
                : comparison.versusExpected === "building" ? ". Still building toward the usual for your experience."
                : ". On track for your experience."}
            </span>
          </p>
          <p className="text-xs text-text-muted">
            {profile?.sex === "female" ? "Women" : "Men"}, {comparison.weightClass.endsWith("+") ? `over ${comparison.weightClass.slice(0, -1)}` : `up to ${comparison.weightClass}`} kg bodyweight,{" "}
            {comparison.ageFallback ? "all ages (too few in your age band)" : comparison.ageBand === "u24" ? "under 24" : `age ${comparison.ageBand.replace("-", " to ")}`}.
            {" "}Compared with competitive raw lifters, who skew strong. Data: OpenPowerlifting.
          </p>
        </div>
      )}

      {!editing && (state.kind === "no-data" || state.kind === "hidden" || (state.kind === "ready" && !comparison)) && (
        <div className="space-y-2">
          {state.kind !== "hidden" && <p className="text-sm text-text-muted">No comparison data for this lift yet. Here is how it ranks against your own sessions.</p>}
          <OwnRanking lift={lift} />
        </div>
      )}
    </section>
  );
}
