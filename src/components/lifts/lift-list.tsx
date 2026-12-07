"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { ChevronRight, Search, X } from "lucide-react";
import { EmberIcon } from "@/components/rewards/ember-icon";
import { EmptyState } from "@/components/ui";
import { useAppStore } from "@/lib/store";
import { getExerciseById } from "@/lib/exercises";
import { allCompletedSessions } from "@/lib/workout-stats";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";
import { useNow } from "@/lib/use-now";
import { changeLabel, filterLifts, liftSummaries } from "@/lib/lifts/summary";
import { Sparkline } from "./sparkline";

// The chart library and the strength standards load only when a lift is opened.
const LiftDetail = dynamic(() => import("./lift-detail").then((m) => m.LiftDetail), { ssr: false });

/** Every logged lift, searchable, newest first. A row opens the lift's progression and comparison. */
export function LiftList() {
  const router = useRouter();
  const mesocycles = useAppStore((s) => s.mesocycles);
  const customExercises = useAppStore((s) => s.customExercises);
  const unit = useAppStore((s) => s.profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT);
  const now = useNow();
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const lifts = useMemo(() => {
    // Resolve custom exercises from the reactive store too: the module lookup registers after this render.
    const lookup = (id: string) => getExerciseById(id) ?? customExercises.find((e) => e.id === id);
    return liftSummaries(allCompletedSessions(mesocycles), lookup, now.getTime());
  }, [mesocycles, customExercises, now]);
  const shown = useMemo(() => filterLifts(lifts, query), [lifts, query]);
  const open = lifts.find((l) => l.id === openId) ?? null;

  if (lifts.length === 0) {
    return (
      <EmptyState art={<EmberIcon name="workout" size={36} />} title="No lifts yet" body="Your lifts show up after your first workout."
        action={{ label: "Start a workout", onClick: () => router.push("/workout") }} />
    );
  }

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search your lifts"
          placeholder="Search lifts or muscles"
          enterKeyHint="search"
          autoComplete="off"
          className="rp-input min-h-[44px] w-full rounded-[16px] pl-10 pr-11 text-base [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button type="button" onClick={() => setQuery("")} aria-label="Clear search"
            className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-text-muted pointer-fine:hover:text-foreground">
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>

      {shown.length === 0 ? (
        <div className="card-flat p-5 text-center">
          <p className="text-sm text-text-muted">No lifts match &ldquo;{query.trim()}&rdquo;</p>
          <button type="button" onClick={() => setQuery("")} className="mt-2 min-h-[44px] px-3 text-sm font-medium text-accent-text">
            Clear search
          </button>
        </div>
      ) : (
        <ul className="card-flat divide-y divide-border overflow-hidden" aria-label="Your lifts">
          {shown.map((lift) => {
            const change = changeLabel(lift, unit);
            const value = lift.bodyweightOnly ? lift.best.reps : lift.best.e1rm;
            return (
              <li key={lift.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(lift.id)}
                  aria-label={`${lift.name}, ${lift.bodyweightOnly ? `best ${value} reps` : `estimated max ${value} ${unit}`}${change ? `, ${change} in 4 weeks` : ""}`}
                  className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors active:bg-surface-hover/50 pointer-fine:hover:bg-surface-hover/40"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{lift.name}</span>
                    <span className="block truncate text-xs text-text-muted">
                      {lift.muscle}{change && <> · <span className="tabular-nums">{change}</span>{change !== "New" && change !== "No change" ? " in 4 wk" : ""}</>}
                    </span>
                  </span>
                  <Sparkline values={lift.spark} />
                  <span className="w-[72px] shrink-0 text-right">
                    <span className="block text-2xs text-text-muted">{lift.bodyweightOnly ? "Best reps" : "Est. max"}</span>
                    <span className="num-display text-base tabular-nums">{value}</span>
                    {!lift.bodyweightOnly && <span className="text-xs text-text-muted"> {unit}</span>}
                  </span>
                  <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-text-muted" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <LiftDetail lift={open} unit={unit} year={now.getFullYear()} onClose={() => setOpenId(null)} />
    </div>
  );
}
