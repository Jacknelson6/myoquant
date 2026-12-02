"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ChevronLeft,
  ChevronRight,
  Check,
  X,
  Calendar,
  Layers,
  BarChart3,
} from "lucide-react";
import {
  useAppStore,
  type MuscleGroup,
  type MusclePriority,
  ALL_MUSCLE_GROUPS,
} from "@/lib/store";
import { SPLIT_TEMPLATES } from "@/lib/split-templates";
import { newMesocycle, workoutsFromSplitTemplate } from "@/lib/training/plan";
import { calculateAllVolumeProgressions } from "@/lib/volume-calc";
import { getVolumeZoneLabel } from "@/lib/volume-calc";
import { Button, IconButton, StatusDot, type Tone } from "@/components/ui";
import { useToast } from "@/components/toast";
import { slideVariants, slideTransition } from "@/lib/motion";

// Priority labels for the template's emphasized muscles (top/high only: the
// muscles that make each template distinct).
const PRIORITY_CHIP_LABEL: Record<string, string> = {
  top: "Emphasize",
  high: "Grow",
};

const ZONE_TONE: Record<string, Tone> = {
  "Too little": "neutral",
  Maintain: "ok",
  Growing: "good",
  "Pushing it": "warn",
  "Too much": "bad",
};

interface MesocycleWizardProps {
  onClose: () => void;
  onCreated: (id: string) => void;
}

export function MesocycleWizard({ onClose, onCreated }: MesocycleWizardProps) {
  const profile = useAppStore((s) => s.profile);
  const createMesocycle = useAppStore((s) => s.createMesocycle);
  const { showToast } = useToast();

  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const [mesoName, setMesoName] = useState("");
  const [duration, setDuration] = useState(5);
  const [selectedSplit, setSelectedSplit] = useState<string>(() => {
    const days = profile?.availableDays ?? 5;
    return (
      SPLIT_TEMPLATES.find((t) => t.daysPerWeek === days)?.id ??
      SPLIT_TEMPLATES.find((t) => t.daysPerWeek <= days)?.id ??
      SPLIT_TEMPLATES[0].id
    );
  });

  const splitTemplate = SPLIT_TEMPLATES.find((s) => s.id === selectedSplit);
  const landmarks = profile?.volumeLandmarks ?? {} as Record<string, { mv: number; mev: number; mav: number; mrv: number }>;

  // Apply the template's suggested muscle priorities (default the rest to "normal").
  const priorities: Record<MuscleGroup, MusclePriority> = ALL_MUSCLE_GROUPS.reduce(
    (acc, m) => {
      acc[m] = splitTemplate?.suggestedPriorities[m] ?? "normal";
      return acc;
    },
    {} as Record<MuscleGroup, MusclePriority>
  );

  const volumeProgression = profile
    ? calculateAllVolumeProgressions(profile.volumeLandmarks, duration, priorities)
    : null;

  function next() {
    setDirection(1);
    setStep((s) => Math.min(s + 1, 2));
  }

  function prev() {
    setDirection(-1);
    setStep((s) => Math.max(s - 1, 0));
  }

  function handleCreate() {
    if (!profile || !splitTemplate || !volumeProgression) return;

    const workouts = workoutsFromSplitTemplate(splitTemplate);

    const totalExercises = workouts.reduce((sum, w) => sum + w.exercises.length, 0);
    if (totalExercises === 0) {
      showToast("This split produced no exercises. Try another split.", "error");
      return;
    }

    const mesocycle = newMesocycle({
      name: mesoName || splitTemplate.name,
      split: splitTemplate.name,
      durationWeeks: duration,
      workouts,
      volumeProgression,
      musclePriorities: priorities,
    });

    createMesocycle(mesocycle);
    onCreated(mesocycle.id);
  }

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] bg-background flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),12px)] pb-2 border-b border-white/[0.08]">
        <IconButton
          label={step === 0 ? "Close" : "Back"}
          tone="subtle"
          onClick={step === 0 ? onClose : prev}
          className="rounded-full bg-white/[0.06]"
        >
          {step === 0 ? <X size={20} aria-hidden="true" /> : <ChevronLeft size={20} aria-hidden="true" />}
        </IconButton>
        <h1 className="sr-only">New mesocycle</h1>
        <div className="flex items-center gap-2 flex-1 max-w-[180px] mx-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className={`h-1 flex-1 rounded-full transition-all duration-300 ${
                i <= step ? "bg-foreground" : "bg-white/10"
              }`}
            />
          ))}
        </div>
        <div className="w-11 shrink-0" />
      </div>

      {/* Steps */}
      <div className="flex-1 overflow-hidden relative">
        <AnimatePresence mode="wait" custom={direction}>
          {step === 0 && (
            <motion.div
              key="wiz-step0"
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={slideTransition}
              className="absolute inset-0 overflow-y-auto px-4 pt-6 pb-[calc(9rem+env(safe-area-inset-bottom))]"
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-white/[0.06] mb-4">
                <Calendar size={28} className="text-foreground" aria-hidden="true" />
              </div>
              <h2 className="text-2xl font-normal tracking-[-0.01em] mb-2">Name and duration</h2>
              <p className="text-sm text-text-muted mb-6">
                Choose a name and how many weeks this mesocycle will run.
              </p>

              <label className="block text-sm font-medium mb-2">
                Mesocycle name
              </label>
              <input
                type="text"
                value={mesoName}
                onChange={(e) => setMesoName(e.target.value)}
                placeholder="e.g., Hypertrophy Block 1"
                className="w-full h-12 rounded-xl bg-white/[0.05] border border-border px-4 text-foreground placeholder:text-text-muted mb-6 focus:border-border-strong"
              />

              <label className="block text-sm font-medium mb-3">
                Duration (weeks)
              </label>
              <div className="grid grid-cols-5 gap-2">
                {[4, 5, 6, 7, 8].map((w) => (
                  <button
                    key={w}
                    onClick={() => setDuration(w)}
                    aria-pressed={duration === w}
                    className={`min-h-[44px] rounded-xl text-base tabular-nums transition-all ${
                      duration === w
                        ? "bg-accent text-background font-medium"
                        : "bg-white/[0.05] border border-border text-foreground"
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>
              <p className="text-xs text-text-muted mt-2">
                {duration - 1} training weeks and 1 deload week
              </p>
            </motion.div>
          )}

          {step === 1 && (
            <motion.div
              key="wiz-step1"
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={slideTransition}
              className="absolute inset-0 overflow-y-auto px-4 pt-6 pb-[calc(9rem+env(safe-area-inset-bottom))]"
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-white/[0.06] mb-4">
                <Layers size={28} className="text-foreground" aria-hidden="true" />
              </div>
              <h2 className="text-2xl font-normal tracking-[-0.01em] mb-2">Choose a split</h2>
              <p className="text-sm text-text-muted mb-6">
                Each template emphasizes different muscles.
              </p>

              <div className="space-y-2">
                {SPLIT_TEMPLATES.map((template) => {
                  const isSelected = selectedSplit === template.id;
                  // Emphasized muscles (top/high), the distinguishing focus of each template.
                  const emphasized = (Object.entries(template.suggestedPriorities) as [string, string][])
                    .filter(([, p]) => p === "top" || p === "high")
                    .sort(([, a], [, b]) => (a === "top" ? -1 : 1) - (b === "top" ? -1 : 1));
                  return (
                    <button
                      key={template.id}
                      onClick={() => setSelectedSplit(template.id)}
                      aria-pressed={isSelected}
                      className={`w-full min-h-[44px] rounded-xl px-3 py-2.5 text-left transition-all border ${
                        isSelected
                          ? "bg-white/[0.08] border-border-strong"
                          : "bg-white/[0.03] border-border"
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        {/* Days per week as the anchor (template names share words) */}
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-sm tabular-nums"
                          aria-hidden="true"
                        >
                          {template.daysPerWeek}D
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="font-medium text-sm">{template.name}</div>
                            <span className="text-xs text-text-muted shrink-0">
                              {template.daysPerWeek} days/wk
                            </span>
                          </div>
                          <div className="text-xs text-foreground/70 mt-0.5">
                            {template.subtitle}
                          </div>
                          <p className="text-xs text-text-muted mt-1.5 leading-relaxed line-clamp-2">
                            {template.description}
                          </p>
                          {/* Suggested priority muscle chips, always labelled, not color-only */}
                          {emphasized.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-2">
                              {emphasized.map(([muscle, priority]) => {
                                const isTop = priority === "top";
                                return (
                                  <span
                                    key={muscle}
                                    className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-xs border border-border ${isTop ? "bg-white/[0.08] text-foreground" : "text-foreground/85"}`}
                                  >
                                    {muscle}
                                    <span className="text-text-muted">
                                      {PRIORITY_CHIP_LABEL[priority] ?? ""}
                                    </span>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div
              key="wiz-step2"
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={slideTransition}
              className="absolute inset-0 overflow-y-auto px-4 pt-6 pb-[calc(9rem+env(safe-area-inset-bottom))]"
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-white/[0.06] mb-4">
                <BarChart3 size={28} className="text-foreground" aria-hidden="true" />
              </div>
              <h2 className="text-2xl font-normal tracking-[-0.01em] mb-2">Volume review</h2>
              <p className="text-sm text-text-muted mb-4">
                Sets per muscle each week. Growing muscles add a little each week, from
                the minimum that grows muscle (MEV) toward the most you can recover from
                (MRV). Maintained muscles hold steady. The last bar is an easy deload week.
              </p>

              {splitTemplate && (
                <p className="mb-4 text-sm text-foreground/85">
                  {splitTemplate.days.length} {splitTemplate.days.length === 1 ? "workout" : "workouts"} a week for {duration} weeks:{" "}
                  {splitTemplate.days.length * duration} workouts in total.
                </p>
              )}

              {volumeProgression && (
                <div className="space-y-2">
                  {ALL_MUSCLE_GROUPS.map((muscle) => {
                    const prog = volumeProgression[muscle];
                    const lm = landmarks[muscle as keyof typeof landmarks] as { mv: number; mev: number; mav: number; mrv: number } | undefined;
                    if (!prog || !lm) return null;
                    const priority = priorities[muscle];
                    const training = prog.slice(0, -1);
                    const flat = training.every((v) => v === training[0]);
                    const peak = Math.max(...training, 0);
                    const zone = getVolumeZoneLabel(peak, lm);
                    // Mirrors calculateVolumeProgression: maintenance holds at MV, the rest ramp.
                    const summary = priority === "none"
                      ? "Not trained"
                      : flat
                        ? `Holds at ${training[0]} ${training[0] === 1 ? "set" : "sets"}, deload ${prog[prog.length - 1]}`
                        : `${training[0]} to ${peak} sets, deload ${prog[prog.length - 1]}`;
                    return (
                      <div key={muscle} className="card-flat p-3">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="text-sm">{muscle}</span>
                          <span className="text-xs text-text-muted tabular-nums">{summary}</span>
                        </div>
                        <div className="flex gap-1 items-end h-8" aria-hidden="true">
                          {prog.map((sets, i) => {
                            const height = lm.mrv > 0 ? (sets / lm.mrv) * 32 : 0;
                            const isDeload = i === prog.length - 1;
                            return (
                              <div
                                key={i}
                                className={`flex-1 rounded-md transition-all ${isDeload ? "bg-white/20" : "bg-white/75"}`}
                                style={{ height: `${Math.max(4, height)}px` }}
                              />
                            );
                          })}
                        </div>
                        {priority !== "none" && (
                          <div className="mt-2">
                            <StatusDot tone={ZONE_TONE[zone] ?? "neutral"}>{priority === "maintenance" ? "Maintain" : `Peaks: ${zone}`}</StatusDot>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Navigation */}
      <div className="absolute bottom-0 left-0 right-0 p-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-10 bg-gradient-to-t from-background via-background/95 to-transparent">
        {step < 2 ? (
          <Button size="lg" pill block onClick={next}>
            Continue
            <ChevronRight size={16} aria-hidden="true" />
          </Button>
        ) : (
          <Button size="lg" pill block onClick={handleCreate}>
            <Check size={16} aria-hidden="true" />
            Create mesocycle
          </Button>
        )}
      </div>
    </div>
  );
}
