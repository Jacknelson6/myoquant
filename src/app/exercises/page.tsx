"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { EXERCISE_DATABASE } from "@/lib/exercises";
import { ALL_MUSCLE_GROUPS, type Exercise, type MuscleGroup } from "@/lib/training/types";
import { PATTERNS, filterLibrary, patternFor, type MovementPattern } from "@/lib/exercise-library";
import { libraryLines } from "@/lib/progress/myo-voice";
import { expandCollapse } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { SELECTED_CHIP } from "@/components/ui";
import { AuthGuard } from "@/components/auth-guard";
import { PageTransition } from "@/components/page-transition";
import { MyoLine } from "@/components/trainer/trainer";
import { MyoFrame } from "@/components/exercises/myo-demo";
import { ExerciseDetailSheet } from "@/components/exercises/exercise-detail";

export default function ExercisesPage() {
  return (
    <AuthGuard>
      <ExerciseLibrary />
    </AuthGuard>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "h-11 rounded-full px-3.5 text-sm font-medium transition-colors",
        on ? SELECTED_CHIP : "bg-white/[0.06] text-text-muted pointer-fine:hover:text-foreground"
      )}
    >
      {children}
    </button>
  );
}

/** Every exercise, grouped by movement pattern. Tap one for Myo's demo, the muscles it works and form cues. */
function ExerciseLibrary() {
  const custom = useAppStore((s) => s.customExercises);
  const [query, setQuery] = useState("");
  const [pattern, setPattern] = useState<MovementPattern | null>(null);
  const [muscle, setMuscle] = useState<MuscleGroup | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [open, setOpen] = useState<Exercise | null>(null);

  const groups = useMemo(() => {
    const found = filterLibrary([...EXERCISE_DATABASE, ...custom], { query, pattern, muscle });
    return PATTERNS.map((p) => ({ ...p, items: found.filter((e) => patternFor(e) === p.id) })).filter((g) => g.items.length > 0);
  }, [custom, query, pattern, muscle]);
  const active = (pattern ? 1 : 0) + (muscle ? 1 : 0);

  return (
    <PageTransition>
      <div className="px-4 pb-24 pt-6">
        <header className="mb-4 flex items-center gap-1">
          <Link href="/workout" aria-label="Back to Workout" className="-ml-2 flex h-11 w-11 items-center justify-center text-text-muted">
            <ChevronLeft size={22} aria-hidden="true" />
          </Link>
          <h1 className="text-title font-normal tracking-[-0.02em]">Exercises</h1>
        </header>

        <div className="flex gap-2">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Search exercises</span>
            <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              enterKeyHint="search"
              className="h-11 w-full rounded-[16px] border border-border bg-surface pl-10 pr-3 text-base text-foreground placeholder:text-text-muted focus:border-accent"
            />
          </label>
          <button
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="library-filters"
            onClick={() => setFiltersOpen((o) => !o)}
            className={cn(
              "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] border border-border",
              filtersOpen || active ? SELECTED_CHIP : "bg-surface text-text-muted"
            )}
          >
            <SlidersHorizontal size={18} aria-hidden="true" />
            <span className="sr-only">Filters{active ? `, ${active} on` : ""}</span>
            {active > 0 && <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-ember" />}
          </button>
        </div>

        <AnimatePresence initial={false}>
          {filtersOpen && (
            <motion.div id="library-filters" key="filters" {...expandCollapse} className="overflow-hidden">
              <div className="space-y-3 pt-4">
                <div role="group" aria-label="Movement" className="flex flex-wrap gap-1.5">
                  {PATTERNS.map((p) => (
                    <Chip key={p.id} on={pattern === p.id} onClick={() => setPattern(pattern === p.id ? null : p.id)}>
                      {p.label}
                    </Chip>
                  ))}
                </div>
                <div role="group" aria-label="Muscle" className="flex flex-wrap gap-1.5 border-t border-border pt-3">
                  {ALL_MUSCLE_GROUPS.map((m) => (
                    <Chip key={m} on={muscle === m} onClick={() => setMuscle(muscle === m ? null : m)}>
                      {m}
                    </Chip>
                  ))}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="mt-5 space-y-5">
          {groups.length === 0 && (
            <MyoLine pose="thinking" className="card-flat px-4 py-3">
              {libraryLines.empty}
            </MyoLine>
          )}
          {groups.map((g) => (
            <section key={g.id} aria-label={g.label}>
              <h2 className="status-label mb-2 text-text-muted">{g.label}</h2>
              <ul className="card divide-y divide-white/[0.06] overflow-hidden">
                {g.items.map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => setOpen(e)}
                      className="flex min-h-[56px] w-full items-center gap-3 px-3 py-1.5 text-left transition-colors pointer-fine:hover:bg-white/[0.03]"
                    >
                      <MyoFrame pattern={g.id} size={44} />
                      <span className="min-w-0 flex-1 truncate text-base text-foreground">{e.name}</span>
                      <ChevronRight size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
      <ExerciseDetailSheet exercise={open} onClose={() => setOpen(null)} />
    </PageTransition>
  );
}
