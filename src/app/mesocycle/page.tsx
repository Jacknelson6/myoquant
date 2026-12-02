"use client";

import { useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Wrench, LayoutGrid, Copy, ChevronRight, Calendar } from "lucide-react";
import { useAppStore, type Mesocycle } from "@/lib/store";
import { isBlockComplete } from "@/lib/training/weeks";
import { copyMesocycle } from "@/lib/training/plan";
import { ProfileSetup } from "@/components/profile-setup";
import { MesocycleWizard } from "@/components/mesocycle-wizard";
import { MesoBuilder } from "@/components/meso-builder";
import { MesocycleDetail } from "@/components/mesocycle-detail";
import { PageTransition, StaggerContainer, StaggerItem } from "@/components/page-transition";
import { AuthGuard } from "@/components/auth-guard";
import { spring } from "@/lib/motion";
import { Button, Sheet, SectionTitle, StatusDot } from "@/components/ui";

const emptySubscribe = () => () => {};

const CREATE_OPTIONS = [
  {
    id: "builder" as const,
    icon: Wrench,
    title: "Build your own mesocycle",
    desc: "Set priorities, pick days, then auto-generate or build manually.",
  },
  {
    id: "template" as const,
    icon: LayoutGrid,
    title: "Use a mesocycle template",
    desc: "Ready-made splits with pre-programmed exercises.",
  },
  {
    id: "copy" as const,
    icon: Copy,
    title: "Copy a previous mesocycle",
    desc: "Clone a previous mesocycle with progressive overload applied.",
  },
];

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
  const [showWizard, setShowWizard] = useState(false);
  const [showBuilder, setShowBuilder] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  // Copy source pending confirmation (creating a copy deactivates the active meso)
  const [copyConfirmSource, setCopyConfirmSource] = useState<Mesocycle | null>(null);
  const ssrHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const storeHydrated = useAppStore((s) => s.hydrated);

  const needsSetup = ssrHydrated && storeHydrated && !profile && !onboardingComplete;

  if (!ssrHydrated || !storeHydrated) {
    return (
      <div className="px-4 pb-4 pt-6">
        <div className="h-8 w-40 rounded-xl bg-white/[0.06] animate-pulse mb-6" />
        <div className="card p-8 animate-pulse h-48" />
      </div>
    );
  }

  // Show profile setup
  if (needsSetup || showSetup) {
    return <ProfileSetup onComplete={() => setShowSetup(false)} />;
  }

  // Show smart meso builder
  if (showBuilder) {
    return (
      <MesoBuilder
        onClose={() => setShowBuilder(false)}
        onCreated={(id) => {
          setShowBuilder(false);
          setDetailId(id);
        }}
      />
    );
  }

  // Show classic wizard
  if (showWizard) {
    return (
      <MesocycleWizard
        onClose={() => setShowWizard(false)}
        onCreated={(id) => {
          setShowWizard(false);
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

  function handleOptionClick(id: "builder" | "template" | "copy") {
    if (id === "builder") setShowBuilder(true);
    else if (id === "template") setShowWizard(true);
    else if (id === "copy") {
      // Clone the most recent completed mesocycle into a fresh block with
      // overload applied; fall back to the most recent non-active meso, then
      // the most recent overall. The "copy" option is only rendered when at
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

  // Mesocycle list + create options
  return (
    <PageTransition>
      <div className="px-4 pb-4 pt-6">
        <h1 className="mb-1 text-[28px] font-normal tracking-[-0.02em]">Mesocycles</h1>
        <p className="text-sm text-text-muted mb-6">Plan and manage your training blocks</p>

        {/* Existing mesocycles */}
        {mesocycles.length > 0 && (
          <StaggerContainer className="space-y-2 mb-6" delay={0.05}>
            <StaggerItem>
              <SectionTitle className="mb-1">Your mesocycles</SectionTitle>
            </StaggerItem>
            {mesocycles.map((meso) => (
              <StaggerItem key={meso.id}>
                <motion.button
                  onClick={() => setDetailId(meso.id)}
                  className="card w-full p-4 text-left"
                  whileTap={{ scale: 0.98 }}
                  transition={spring.snappy}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.06]">
                        <Calendar size={18} className="text-foreground/80" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="truncate text-[15px] font-medium">{meso.name}</h3>
                          {meso.active && (
                            <StatusDot tone="good" className="shrink-0">Active</StatusDot>
                          )}
                        </div>
                        <p className="text-xs text-text-muted mt-0.5">
                          {meso.split} · {meso.durationWeeks} weeks
                        </p>
                      </div>
                    </div>
                    <ChevronRight size={16} className="text-text-muted shrink-0" />
                  </div>
                </motion.button>
              </StaggerItem>
            ))}
          </StaggerContainer>
        )}

        {/* Create options, always visible */}
        <SectionTitle>{mesocycles.length > 0 ? "New mesocycle" : "Plan a mesocycle"}</SectionTitle>

        <StaggerContainer className="space-y-2" delay={mesocycles.length > 0 ? 0.15 : 0.05}>
          {CREATE_OPTIONS.filter((opt) => {
            // Hide "copy" when no previous mesocycles exist
            if (opt.id === "copy" && mesocycles.length === 0) return false;
            return true;
          }).map((option) => {
            const Icon = option.icon;
            return (
              <StaggerItem key={option.id}>
                <motion.button
                  onClick={() => handleOptionClick(option.id)}
                  className="card w-full p-4 text-left"
                  whileTap={{ scale: 0.98 }}
                  transition={spring.snappy}
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.06]">
                      <Icon size={18} className="text-foreground/80" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-[15px] font-medium">{option.title}</h3>
                      <p className="text-xs text-text-muted mt-0.5">{option.desc}</p>
                    </div>
                    <ChevronRight size={16} className="text-text-muted shrink-0" />
                  </div>
                </motion.button>
              </StaggerItem>
            );
          })}
        </StaggerContainer>

        {/* Copy confirmation: copying deactivates the in-progress meso */}
        <Sheet
          open={!!copyConfirmSource}
          onClose={() => setCopyConfirmSource(null)}
          title="Copy mesocycle?"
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
              your in-progress mesocycle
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
