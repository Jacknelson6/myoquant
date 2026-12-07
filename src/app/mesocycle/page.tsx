"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import dynamic from "next/dynamic";
import { ChevronRight, Plus } from "lucide-react";
import { useAppStore, type Mesocycle } from "@/lib/store";
import { currentTrainingWeek, isBlockComplete } from "@/lib/training/weeks";
import { copyMesocycle } from "@/lib/training/plan";
import { NewMesocycleChooser, type NewMesocycleChoice } from "@/components/new-mesocycle/new-mesocycle-chooser";
import { PageTransition, StaggerContainer, StaggerItem } from "@/components/page-transition";
import { AuthGuard } from "@/components/auth-guard";
import { MyoFrame } from "@/components/exercises/myo-demo";
import { spring } from "@/lib/motion";
import { useHistoryLayer } from "@/lib/use-history-layer";
import { Button, EmptyState, PageSkeleton, Sheet, SectionTitle, StatusDot } from "@/components/ui";
import { EmberIcon } from "@/components/rewards/ember-icon";

// Onboarding, the plan builder, the AI hand-off sheet and the plan detail (with its share and print actions)
// load when opened, so the plan list stays light.
const skeleton = () => <PageSkeleton title="w-40" blocks={["h-20", "h-48"]} />;
const ProfileSetup = dynamic(() => import("@/components/profile-setup").then((m) => m.ProfileSetup), { ssr: false, loading: skeleton });
const NewMesocycleFlow = dynamic(() => import("@/components/new-mesocycle/new-mesocycle-flow").then((m) => m.NewMesocycleFlow), { ssr: false, loading: skeleton });
const MesocycleDetail = dynamic(() => import("@/components/mesocycle-detail").then((m) => m.MesocycleDetail), { ssr: false, loading: skeleton });
const AiHandoffSheet = dynamic(() => import("@/components/new-mesocycle/ai-handoff-sheet").then((m) => m.AiHandoffSheet), { ssr: false });

const emptySubscribe = () => () => {};

// Every scheduled slot across the full block must be completed.
function isComplete(m: Mesocycle): boolean {
  return isBlockComplete(m);
}

export default function MesocyclePage() {
  return (
    <AuthGuard>
      <MesocycleContent />
    </AuthGuard>
  );
}

function MesocycleContent() {
  const profile = useAppStore((s) => s.profile);
  const onboardingComplete = useAppStore((s) => s.onboardingComplete);
  const mesocycles = useAppStore((s) => s.mesocycles);
  const createMesocycle = useAppStore((s) => s.createMesocycle);

  const [showSetup, setShowSetup] = useState(false);
  // Which chooser option opened the creation flow, if any
  const [creating, setCreating] = useState<"auto" | "templates" | "manual" | null>(null);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  // Copy source pending confirmation (creating a copy deactivates the active meso)
  const [copyConfirmSource, setCopyConfirmSource] = useState<Mesocycle | null>(null);
  const ssrHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const storeHydrated = useAppStore((s) => s.hydrated);

  // Swipe-back closes the detail view instead of leaving the page.
  useHistoryLayer(!!detailId, () => { setDetailId(null); });

  const needsSetup = ssrHydrated && storeHydrated && !profile && !onboardingComplete;

  if (!ssrHydrated || !storeHydrated) {
    return (
      <PageSkeleton title="w-40" blocks={["h-20", "h-48"]} />
    );
  }

  // Show profile setup
  if (needsSetup || showSetup) {
    return <ProfileSetup onComplete={() => setShowSetup(false)} />;
  }

  // The one creation flow (Myo builds it, a template, or build it yourself)
  if (creating) {
    return (
      <NewMesocycleFlow
        initial={creating}
        onClose={() => setCreating(null)}
        onCreated={(id) => {
          setCreating(null);
          setDetailId(id);
        }}
      />
    );
  }

  // Show detail view
  if (detailId) {
    return (
      <AnimatePresence mode="wait">
        <MesocycleDetail
          key={detailId}
          mesocycleId={detailId}
          onBack={() => setDetailId(null)}
          onOpenPlan={setDetailId}
        />
      </AnimatePresence>
    );
  }

  function performCopy(source: Mesocycle) {
    const copy = copyMesocycle(source);
    createMesocycle(copy);
    setCopyConfirmSource(null);
    setDetailId(copy.id);
  }

  function handleChoice(id: NewMesocycleChoice) {
    setChooserOpen(false);
    if (id === "auto" || id === "templates" || id === "manual") setCreating(id);
    else if (id === "ai") setAiOpen(true);
    else if (id === "copy") {
      // Clone the most recent completed mesocycle into a fresh block with
      // overload applied; fall back to the most recent non-active meso, then
      // the most recent overall. The "copy" option is disabled until at
      // least one mesocycle exists.
      const sorted = [...mesocycles].sort((a, b) => b.createdAt - a.createdAt);
      const source = sorted.find(isComplete) ?? sorted.find((m) => !m.active) ?? sorted[0];
      if (!source) return;
      // createMesocycle deactivates every other meso. If the user is mid-way
      // through an active block, require explicit confirmation first.
      const activeInProgress = mesocycles.some((m) => m.active && !isComplete(m));
      if (activeInProgress) {
        setCopyConfirmSource(source);
        return;
      }
      performCopy(source);
    }
  }

  const activeInProgressMeso = mesocycles.find((m) => m.active && !isComplete(m));
  const current = mesocycles.find((m) => m.active);
  const past = mesocycles.filter((m) => m !== current).sort((x, y) => y.createdAt - x.createdAt);

  return (
    <PageTransition>
      <div className="px-4 pb-4 pt-6">
        <h1 className="mb-6 flex items-center gap-2 text-title font-normal tracking-[-0.02em]"><EmberIcon name="plan" size={30} />Plans</h1>

        <StaggerContainer className="space-y-6" delay={0.05}>
          {/* The current mesocycle: the one thing most visits are for */}
          {current ? (
            <StaggerItem>
              <SectionTitle className="mb-2">Current plan</SectionTitle>
              <motion.button
                onClick={() => setDetailId(current.id)}
                className="card w-full p-5 text-left"
                whileTap={{ scale: 0.98 }}
                transition={spring.snappy}
              >
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <StatusDot tone={isComplete(current) ? "neutral" : "good"}>
                      {isComplete(current) ? "Finished" : "Active"}
                    </StatusDot>
                    <h2 className="mt-2 truncate text-xl font-medium">{current.name}</h2>
                    <p className="mt-1 text-sm text-text-muted">
                      {isComplete(current)
                        ? `${current.split} · ${current.durationWeeks} weeks`
                        : `Week ${currentTrainingWeek(current)} of ${current.durationWeeks} · ${current.split}`}
                    </p>
                  </div>
                  <ChevronRight size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
                </div>
              </motion.button>
            </StaggerItem>
          ) : (
            <StaggerItem>
              <EmptyState
                art={<EmberIcon name="plan" size={48} />}
                title={mesocycles.length > 0 ? "No plan running" : "Build your first plan"}
                body={mesocycles.length > 0 ? "Start a new one, or open a past one below." : "A few weeks of training that build, then a deload."}
                action={{ label: "New plan", onClick: () => setChooserOpen(true) }}
              />
            </StaggerItem>
          )}

          {current && (
            <StaggerItem>
              {/* TODO: swap to <Button variant="glass"> once PR #55's glass variant lands on main. */}
              <Button variant="secondary" block size="lg" onClick={() => setChooserOpen(true)}>
                <Plus size={18} aria-hidden="true" />
                New plan
              </Button>
            </StaggerItem>
          )}

          {/* Past mesocycles, tucked into one compact list */}
          {past.length > 0 && (
            <StaggerItem>
              <SectionTitle className="mb-2">Past plans</SectionTitle>
              <ul className="card-flat divide-y divide-border overflow-hidden">
                {past.map((meso) => (
                  <li key={meso.id}>
                    <button
                      type="button"
                      onClick={() => setDetailId(meso.id)}
                      className="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors pointer-fine:hover:bg-white/[0.04] active:bg-white/[0.06]"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{meso.name}</span>
                        <span className="block text-xs text-text-muted">
                          {meso.split} · {meso.durationWeeks} weeks
                        </span>
                      </span>
                      <ChevronRight size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </StaggerItem>
          )}
          <StaggerItem>
            <Link
              href="/exercises"
              className="card flex min-h-[60px] items-center gap-3 px-3 py-2 transition-colors pointer-fine:hover:bg-white/[0.03]"
            >
              <MyoFrame pattern="curl" size={44} />
              <span className="flex-1 text-base text-foreground">Exercises</span>
              <ChevronRight size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
            </Link>
          </StaggerItem>
        </StaggerContainer>

        <NewMesocycleChooser
          open={chooserOpen}
          onClose={() => setChooserOpen(false)}
          canCopy={mesocycles.length > 0}
          onChoose={handleChoice}
        />
        <AiHandoffSheet open={aiOpen} onClose={() => setAiOpen(false)} />

        {/* Copy confirmation: copying deactivates the in-progress meso */}
        <Sheet
          open={!!copyConfirmSource}
          onClose={() => setCopyConfirmSource(null)}
          title="Copy plan?"
          footer={
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={() => setCopyConfirmSource(null)}>
                Cancel
              </Button>
              <Button className="flex-1" onClick={() => copyConfirmSource && performCopy(copyConfirmSource)}>
                Copy and start
              </Button>
            </div>
          }
        >
          {copyConfirmSource && (
            <p className="text-sm text-text-muted">
              This will copy &ldquo;{copyConfirmSource.name}&rdquo; and deactivate
              your in-progress plan
              {activeInProgressMeso ? (
                <> &ldquo;{activeInProgressMeso.name}&rdquo;</>
              ) : null}
              . Your data will be kept.
            </p>
          )}
        </Sheet>
      </div>
    </PageTransition>
  );
}
