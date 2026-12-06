"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, ChevronLeft, Lock } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { barFill, expandCollapse } from "@/lib/motion";
import { AuthGuard } from "@/components/auth-guard";
import { PageTransition } from "@/components/page-transition";
import { Sheet } from "@/components/ui";
import { EmberIcon } from "@/components/rewards/ember-icon";
import { Myo } from "@/components/myo/myo";
import { conceptById, CURRICULUM } from "@/lib/progress/curriculum";
import { learnPath, lessonById, POP_STEPS, type PathNode, type PathUnit } from "@/lib/progress/learn";
import { conceptIcon, lessonIcon, unitIcon } from "@/lib/progress/icons";

// The lesson player and its visuals load when a lesson starts.
const LessonPlayer = dynamic(() => import("@/components/learn/lesson-player").then((m) => m.LessonPlayer), { ssr: false });

export default function LearnPage() {
  return (
    <AuthGuard>
      <Suspense>
        <LearnContent />
      </Suspense>
    </AuthGuard>
  );
}

/** Sideways offsets (px) down a unit, so the path winds gently. */
const WIND = [0, 44, 64, 44, 0, -44, -64, -44];

function LearnContent() {
  const learned = useAppStore((s) => s.progressSeen.learned);
  const tips = useAppStore((s) => s.progressSeen.lessons);
  const router = useRouter();
  const params = useSearchParams();
  const [pastOpen, setPastOpen] = useState(false);
  const path = learnPath(learned, tips);
  const playing = lessonById(params.get("lesson") ?? "");
  const pastTips = CURRICULUM.filter((c) => tips.includes(c.id));

  // The open lesson lives in the URL, so the back gesture closes it and Progress can link straight into one.
  const open = (id: string) => router.push(`/progress/learn?lesson=${id}`);
  const close = () => router.replace("/progress/learn");

  return (
    <PageTransition>
      <div className="mx-auto max-w-[640px] px-4 pb-8 pt-6">
        <header className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-1">
            <Link href="/progress" aria-label="Back to Progress" className="-ml-2 flex h-11 w-11 items-center justify-center text-text-muted">
              <ChevronLeft size={22} aria-hidden="true" />
            </Link>
            <h1 className="flex items-center gap-2 text-title font-normal tracking-[-0.02em]"><EmberIcon name="learn" size={30} />Learn</h1>
          </div>
          <span className="font-mono text-sm tabular-nums text-text-muted" aria-label={`${path.done} of ${path.total} lessons done`}>
            {path.done}/{path.total}
          </span>
        </header>

        <div className="space-y-6">
          {path.units.map((u) => <UnitSection key={u.unit.id} unit={u} onOpen={open} />)}
        </div>

        {pastTips.length > 0 && (
          <div className="mt-8 flex justify-center">
            <button type="button" onClick={() => setPastOpen(true)} className="min-h-[44px] px-3 text-sm text-text-muted underline-offset-4 pointer-fine:hover:text-foreground pointer-fine:hover:underline">
              Past tips
            </button>
          </div>
        )}
      </div>

      <PastTipsSheet open={pastOpen} onClose={() => setPastOpen(false)} ids={pastTips.map((c) => c.id)} />
      {playing && <LessonPlayer key={playing.id} lesson={playing} onClose={close} />}
    </PageTransition>
  );
}

function UnitSection({ unit, onOpen }: { unit: PathUnit; onOpen: (id: string) => void }) {
  const reduce = useReducedMotion();
  return (
    <section aria-labelledby={`unit-${unit.unit.id}`}>
      <div className="sticky top-0 z-[var(--z-sticky)] -mx-4 bg-background/85 px-4 pb-2 pt-2 backdrop-blur-md">
        <div className="card-flat flex items-center gap-3 px-4 py-3">
          <EmberIcon name={unitIcon(unit.unit.id)} size={36} />
          <div className="min-w-0 flex-1">
            <span className="block font-mono text-2xs uppercase tracking-[0.08em] text-text-muted">Unit {unit.index + 1}</span>
            <h2 id={`unit-${unit.unit.id}`} className="truncate text-md text-foreground">{unit.unit.title}</h2>
          </div>
          <div className="flex w-16 flex-col items-end gap-1.5">
            <span className="font-mono text-xs tabular-nums text-text-muted">{unit.done}/{unit.total}</span>
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <motion.div className="h-full w-full rounded-full bg-ember" initial={reduce ? false : barFill(0)}
                animate={barFill(unit.done / unit.total)} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }} />
            </div>
          </div>
        </div>
      </div>
      <ol className="pt-4">
        {unit.nodes.map((n, i) => <PathStep key={n.lesson.id} node={n} offset={WIND[i % WIND.length]} onOpen={onOpen} />)}
      </ol>
    </section>
  );
}

function PathStep({ node, offset, onOpen }: { node: PathNode; offset: number; onOpen: (id: string) => void }) {
  const reduce = useReducedMotion();
  const { state, lesson, recommended } = node;
  const locked = state === "locked";
  const current = state === "current";
  const label = `${lesson.title}, ${state === "done" ? "done" : current ? "up next" : locked ? "locked" : "open"}${recommended ? ", recommended" : ""}`;
  return (
    <li className="relative flex h-[118px] justify-center">
      <div className="relative flex flex-col items-center" style={{ transform: `translateX(${offset}px)` }}>
        <div className="relative">
          {current && !reduce && (
            <motion.span aria-hidden="true" className="absolute -inset-2 rounded-full border-2 border-ember"
              animate={{ scale: [1, 1.18], opacity: [0.7, 0] }} transition={{ duration: 1.6, repeat: Infinity, ease: "easeOut" }} />
          )}
          {current && <span aria-hidden="true" className="absolute -inset-2 rounded-full border-2 border-ember shadow-[0_0_18px_var(--color-ember-glow)]" />}
          <button type="button" disabled={locked} onClick={() => onOpen(lesson.id)} aria-label={label}
            className={cn("relative flex h-[68px] w-[68px] items-center justify-center rounded-full transition-transform active:scale-95",
              state === "done" && "border border-ember/60 bg-[linear-gradient(180deg,#2a2c31,#17181b)] shadow-[0_0_16px_var(--color-ember-glow)]",
              current && "bg-[linear-gradient(180deg,#2a2c31,#17181b)] text-ember",
              state === "open" && "border border-ember/50 bg-[linear-gradient(180deg,#2a2c31,#17181b)] text-foreground",
              locked && "border border-white/[0.08] bg-white/[0.04] text-text-muted")}>
            <EmberIcon name={lessonIcon(lesson.id)} size={state === "done" ? 40 : 44} dim={locked} />
            {state === "done" && (
              <span aria-hidden="true" className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-ember text-background shadow-[0_2px_6px_rgba(0,0,0,0.5)]">
                <Check size={14} strokeWidth={3} />
              </span>
            )}
            {locked && (
              <span aria-hidden="true" className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full border border-white/[0.08] bg-card text-text-muted">
                <Lock size={12} />
              </span>
            )}
          </button>
          {recommended && <span className="new-tag absolute -right-3 -top-2" aria-hidden="true">Tip</span>}
        </div>
        <span className={cn("mt-2.5 max-w-[150px] text-center text-sm leading-tight", locked ? "text-text-muted" : "text-foreground")}>{lesson.title}</span>
        {current && (
          <Myo pose="idle" size={56} className={cn("absolute top-1", offset > 0 ? "right-[calc(100%+12px)]" : "left-[calc(100%+12px)]")} />
        )}
      </div>
    </li>
  );
}

/** The pop-up lessons Ember has already shown, each opening to its steps. The one place to revisit them. */
function PastTipsSheet({ open, onClose, ids }: { open: boolean; onClose: () => void; ids: string[] }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <Sheet open={open} onClose={onClose} title="Past tips">
      <ul className="-mx-1 divide-y divide-white/[0.06] pb-2">
        {ids.map((id) => {
          const c = conceptById(id);
          if (!c) return null;
          const isOpen = expanded === id;
          return (
            <li key={id}>
              <button type="button" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : id)}
                className="flex min-h-[52px] w-full items-center gap-3 px-1 text-left text-base text-foreground">
                <EmberIcon name={conceptIcon(c.id)} size={24} />
                <span className="flex-1">{c.title}</span>
                <ChevronDown size={18} aria-hidden="true" className={cn("text-text-muted transition-transform duration-200", isOpen && "rotate-180")} />
              </button>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div key="body" {...expandCollapse} className="overflow-hidden">
                    <div className="space-y-1.5 px-1 pb-4 text-sm leading-relaxed text-text-muted">
                      {(POP_STEPS[c.id] ?? [c.bubble]).map((line) => <p key={line}>{line}</p>)}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
