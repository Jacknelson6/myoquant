"use client";

import { useState, useCallback, useEffect } from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";
import { ChevronLeft, MoreHorizontal } from "lucide-react";
import { spring, staggerContainer, staggerItem } from "@/lib/motion";
import { useAppStore, type MuscleGroup, ALL_MUSCLE_GROUPS } from "@/lib/store";
import { useEffectiveLandmarks } from "@/components/use-landmarks";
import { calculateVolumeProgression } from "@/lib/volume-calc";
import { currentTrainingWeek } from "@/lib/training/weeks";
import { withGoodRecovery } from "@/lib/training/over-limit";
import { VolumeChart } from "./volume-chart";
import { VolumeEditor } from "./volume-editor";
import { MuscleVolumeGrid } from "./muscle-volume-grid";
import { CountUp } from "./count-up";
import { MesocyclePath } from "./mesocycle-path";
import { TrainingDays } from "./workout/day-picker";
import { PlanActions } from "./plan-actions";
import { IconButton, Sheet, Segmented, StatusDot } from "@/components/ui";

type Tab = "path" | "volume";
const TAB_ORDER: Tab[] = ["path", "volume"];

const TAB_EASE = [0.32, 0.72, 0, 1] as const;
/** Sticky top bar height, not counting the safe area. */
const BAR_HEIGHT = 52;
/** Tab panels slide toward the tab you picked and crossfade. `custom` is the direction (+1 right, -1 left, 0 none). */
const tabPanel: Variants = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 28 }),
  center: { opacity: 1, x: 0, transition: { duration: 0.26, ease: TAB_EASE } },
  exit: (dir: number) => ({ opacity: 0, x: dir * -20, transition: { duration: 0.14, ease: "easeIn" } }),
};

interface MesocycleDetailProps {
  mesocycleId: string;
  onBack: () => void;
  /** Open another plan (after Duplicate). */
  onOpenPlan?: (id: string) => void;
}

export function MesocycleDetail({ mesocycleId, onBack, onOpenPlan }: MesocycleDetailProps) {
  const mesocycle = useAppStore((s) =>
    s.mesocycles.find((m) => m.id === mesocycleId)
  );
  const profile = useAppStore((s) => s.profile);
  const effective = useEffectiveLandmarks();
  const updateMesocycle = useAppStore((s) => s.updateMesocycle);

  const reduce = useReducedMotion();
  const [[tab, tabDir], setTabState] = useState<[Tab, number]>(["path", 0]);
  const changeTab = (next: Tab) =>
    setTabState(([prev]) => [next, Math.sign(TAB_ORDER.indexOf(next) - TAB_ORDER.indexOf(prev))]);
  // The open muscle drives the sheet; the last one stays rendered while it slides away.
  const [openMuscle, setOpenMuscle] = useState<MuscleGroup | null>(null);
  const [sheetMuscle, setSheetMuscle] = useState<MuscleGroup>(ALL_MUSCLE_GROUPS[0]);
  const openSheet = (muscle: MuscleGroup) => {
    setSheetMuscle(muscle);
    setOpenMuscle(muscle);
  };

  // iOS large title: once the big title scrolls under the bar, the bar turns to glass and shows a small title.
  const [titleEl, setTitleEl] = useState<HTMLHeadingElement | null>(null);
  const [titleGone, setTitleGone] = useState(false);
  useEffect(() => {
    if (!titleEl) return;
    const io = new IntersectionObserver(([entry]) => setTitleGone(!entry.isIntersecting), {
      rootMargin: `-${BAR_HEIGHT}px 0px 0px 0px`,
    });
    io.observe(titleEl);
    return () => io.disconnect();
  }, [titleEl]);
  const [menuOpen, setMenuOpen] = useState(false);

  const handleVolumeChange = useCallback(
    (muscle: MuscleGroup, newProgression: number[]) => {
      if (!mesocycle) return;
      updateMesocycle(mesocycleId, {
        volumeProgression: {
          ...mesocycle.volumeProgression,
          [muscle]: newProgression,
        },
      });
    },
    [mesocycle, mesocycleId, updateMesocycle]
  );

  // "Recovering well?" Yes on the ramp: a good-recovery mark for the muscle in the current week.
  const handleRecoveredWell = useCallback(
    (muscle: MuscleGroup) => {
      if (!mesocycle) return;
      updateMesocycle(mesocycleId, { goodRecoveryWeeks: withGoodRecovery(mesocycle, [muscle], currentTrainingWeek(mesocycle)) });
    },
    [mesocycle, mesocycleId, updateMesocycle]
  );

  if (!mesocycle || !profile || !effective) return null;

  // Effective landmarks fill every muscle (defaults for missing or malformed ones) and include the eating phase.
  const landmarks = effective;

  const progressionFor = (muscle: MuscleGroup): number[] =>
    mesocycle.volumeProgression?.[muscle] ??
    calculateVolumeProgression(
      landmarks[muscle],
      mesocycle.durationWeeks,
      mesocycle.musclePriorities?.[muscle] ?? "normal"
    );

  const thisWeek = currentTrainingWeek(mesocycle);
  const rows = ALL_MUSCLE_GROUPS.map((muscle) => ({
    muscle,
    progression: progressionFor(muscle),
    landmarks: landmarks[muscle],
  }));
  // Same clamp as the tiles: a stored ramp can be shorter than the plan.
  const weekTotal = rows.reduce(
    (sum, r) => sum + (r.progression[Math.min(thisWeek, r.progression.length) - 1] ?? 0),
    0
  );
  const isDeloadWeek = thisWeek === mesocycle.durationWeeks;

  return (
    <motion.div
      initial={{ opacity: 0, x: 100 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 100 }}
      transition={spring.smooth}
      className="min-h-screen"
    >
      {/* Sticky top bar: back stays pinned; the small title fades in once the large one scrolls away */}
      <div className="sticky top-0 z-[var(--z-sticky)] -mt-[env(safe-area-inset-top)] pt-[env(safe-area-inset-top)]">
        <motion.div
          aria-hidden="true"
          className="absolute inset-0 border-b border-white/[0.08] bg-background/70 backdrop-blur-xl backdrop-saturate-150"
          initial={false}
          animate={{ opacity: titleGone ? 1 : 0 }}
          transition={{ duration: reduce ? 0 : 0.18 }}
        />
        <div className="relative flex items-center gap-2 px-4" style={{ height: BAR_HEIGHT }}>
          <IconButton label="Back" onClick={onBack}>
            <ChevronLeft size={20} />
          </IconButton>
          <motion.p
            aria-hidden={!titleGone}
            className="pointer-events-none absolute inset-x-16 truncate text-center text-base font-medium"
            initial={false}
            animate={{ opacity: titleGone ? 1 : 0, y: reduce || titleGone ? 0 : 6 }}
            transition={{ duration: reduce ? 0 : 0.2, ease: TAB_EASE }}
          >
            {mesocycle.name}
          </motion.p>
          <IconButton label="Plan options" className="ml-auto" onClick={() => setMenuOpen(true)}>
            <MoreHorizontal size={20} />
          </IconButton>
        </div>
      </div>

      {/* Large title on its own line so it never squeezes */}
      <motion.div
        className="px-4 pt-2 pb-4"
        variants={staggerContainer(0.05, 0.05)}
        initial={reduce ? false : "hidden"}
        animate="visible"
      >
        <motion.h1 ref={setTitleEl} variants={staggerItem} className="text-title font-normal leading-tight tracking-[-0.02em] [overflow-wrap:anywhere]">{mesocycle.name}</motion.h1>
        <motion.p variants={staggerItem} className="mt-1.5 flex flex-wrap items-center gap-x-2 text-sm text-text-muted">
          {mesocycle.split} · {mesocycle.durationWeeks} weeks
          {mesocycle.active && <StatusDot tone="good">Active</StatusDot>}
        </motion.p>
      </motion.div>

      {/* Tab switcher */}
      <div className="px-4 mb-4">
        <Segmented
          id="meso-detail-tabs"
          label="Plan view"
          value={tab}
          onChange={changeTab}
          options={[
            { value: "path", label: "Path" },
            { value: "volume", label: "Volume" },
          ]}
        />
      </div>

      <div className="px-4 overflow-x-clip">
        <AnimatePresence mode="wait" initial={false} custom={reduce ? 0 : tabDir}>
          <motion.div
            key={tab}
            custom={reduce ? 0 : tabDir}
            variants={tabPanel}
            initial="enter"
            animate="center"
            exit="exit"
          >
            {tab === "path" && (
              <>
                <MesocyclePath meso={mesocycle} />
                <TrainingDays meso={mesocycle} />
              </>
            )}

            {tab === "volume" && (
              <section aria-label="Sets per muscle">
                <div className="mb-3 flex items-baseline justify-between px-0.5">
                  <h2 className="text-base font-normal">
                    {isDeloadWeek ? "Deload week" : `Week ${thisWeek}`}
                    <span className="text-text-muted"> of {mesocycle.durationWeeks}</span>
                  </h2>
                  <p className="text-sm text-text-muted">
                    <CountUp value={weekTotal} className="text-foreground tabular-nums" /> sets
                  </p>
                </div>
                <MuscleVolumeGrid rows={rows} currentWeek={thisWeek} onOpen={openSheet} />
              </section>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* One muscle: set the ramp, see every week */}
      <Sheet open={openMuscle !== null} onClose={() => setOpenMuscle(null)} title={sheetMuscle}>
        <div className="space-y-5">
          <VolumeEditor
            muscle={sheetMuscle}
            progression={progressionFor(sheetMuscle)}
            landmarks={landmarks[sheetMuscle]}
            durationWeeks={mesocycle.durationWeeks}
            onChange={handleVolumeChange}
            onRecoveredWell={handleRecoveredWell}
          />
          <div className="border-t border-border pt-5">
            <VolumeChart
              muscle={sheetMuscle}
              progression={progressionFor(sheetMuscle)}
              landmarks={landmarks[sheetMuscle]}
              currentWeek={thisWeek}
            />
          </div>
          <p className="text-center text-xs text-text-muted">Changes save as you go.</p>
        </div>
      </Sheet>

      <PlanActions
        meso={mesocycle}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        onOpenPlan={onOpenPlan}
        onDeleted={onBack}
      />
    </motion.div>
  );
}
