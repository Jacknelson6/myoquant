"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronLeft, X } from "lucide-react";
import { Button, IconButton, Sheet } from "@/components/ui";
import { useToast } from "@/components/toast";
import { slideTransition, slideVariants } from "@/lib/motion";
import { useHistoryLayer } from "@/lib/use-history-layer";
import type { MuscleGroup } from "@/lib/store";
import { useMesocycleDraft } from "./use-mesocycle-draft";
import { StartStep } from "./start-step";
import { PrioritiesStep } from "./priorities-step";
import { DaysStep } from "./days-step";
import { ReviewStep } from "./review-step";

type Step = "start" | "priorities" | "days" | "review";

const fadeVariants = { enter: { opacity: 0 }, center: { opacity: 1 }, exit: { opacity: 0 } };

interface NewMesocycleFlowProps {
  /**
   * Which path the page's chooser picked. "auto" (Myo builds it) opens on priorities, "manual" on days,
   * "templates" on the template list. "start" shows the in-flow chooser.
   */
  initial?: "start" | "templates" | "auto" | "manual";
  onClose: () => void;
  onCreated: (id: string) => void;
}

/**
 * The one way to create a Mesocycle. Every path builds the same MesocycleDraft:
 * - Myo builds it: start, priorities, days, review
 * - Start from a template: start (template list), days, review
 * - Build it myself: start, days, review
 */
export function NewMesocycleFlow({ initial = "start", onClose, onCreated }: NewMesocycleFlowProps) {
  const direct = initial === "auto" || initial === "manual";
  const h = useMesocycleDraft(direct ? initial : undefined);
  const { showToast } = useToast();
  const reduce = useReducedMotion();
  const [step, setStep] = useState<Step>(initial === "auto" ? "priorities" : initial === "manual" ? "days" : "start");
  // On Days the sticky volume strip sits under the header: drop toasts below it so an undo never covers the sets.
  useEffect(() => {
    if (step !== "days") return;
    const root = document.documentElement;
    root.style.setProperty("--toast-offset", "116px");
    return () => { root.style.removeProperty("--toast-offset"); };
  }, [step]);
  const [direction, setDirection] = useState(1);
  const [confirmClose, setConfirmClose] = useState(false);

  const source = h.draft?.source;
  const pathSteps: Step[] = source === "auto" || !source ? ["start", "priorities", "days", "review"] : ["start", "days", "review"];
  // Opened straight into a path: the page's chooser was the start, so back from the first step closes.
  const steps = direct ? pathSteps.filter((s) => s !== "start") : pathSteps;
  const index = steps.indexOf(step);

  function go(to: Step) {
    setDirection(steps.indexOf(to) >= index ? 1 : -1);
    setStep(to);
  }

  function forward(to: Step) {
    setDirection(1);
    setStep(to);
  }

  function back() {
    if (index > 0) go(steps[index - 1]);
  }

  function close() {
    if (h.draft) setConfirmClose(true);
    else onClose();
  }

  // Swipe-back steps back through the flow, then asks before discarding a draft.
  useHistoryLayer(true, () => {
    if (index > 0) { back(); return true; }
    if (h.draft) { setConfirmClose(true); return true; }
    onClose();
    return false;
  });

  function create() {
    const result = h.create();
    if ("error" in result) showToast(result.error, "error");
    else onCreated(result.mesocycle.id);
  }

  /** From the review step: open the day it names, and with a muscle, the picker for it. */
  function fixDay(dayId: string, muscle?: MuscleGroup) {
    h.setExpandedDayId(dayId);
    if (muscle) h.setPicker({ mode: "add", dayId, muscle });
    go("days");
  }

  /** From the review step on a crowded week: a new day for the muscles that ran out of room, opened on the Days step. */
  function addDayFor(muscles: MuscleGroup[]) {
    const dayId = h.addDayFor(muscles);
    if (!dayId) return;
    h.setExpandedDayId(dayId);
    go("days");
  }

  return (
    <div className="fixed inset-0 z-[var(--z-overlay)] flex flex-col overflow-hidden bg-background">
      <h1 className="sr-only">New plan</h1>
      <header className="flex items-center gap-3 px-4 pb-2 pt-[max(env(safe-area-inset-top),12px)]">
        {index > 0 ? (
          <IconButton label="Back" onClick={back}>
            <ChevronLeft size={20} aria-hidden="true" />
          </IconButton>
        ) : (
          <span className="h-11 w-11 shrink-0" aria-hidden="true" />
        )}
        <div
          className="mx-auto flex max-w-[200px] flex-1 items-center gap-1.5"
          role="progressbar"
          aria-label="Progress"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={index + 1}
          aria-valuetext={`Step ${index + 1} of ${steps.length}`}
        >
          {steps.map((s, i) => (
            <span
              key={s}
              className={`h-1 flex-1 rounded-full transition-colors duration-300 ${i <= index ? "bg-foreground" : "bg-white/10"}`}
            />
          ))}
        </div>
        <IconButton label="Close" onClick={close}>
          <X size={20} aria-hidden="true" />
        </IconButton>
      </header>

      <div className="relative flex-1 overflow-hidden">
        <AnimatePresence mode="wait" custom={direction} initial={false}>
          <motion.div
            key={step}
            custom={direction}
            variants={reduce ? fadeVariants : slideVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={reduce ? { duration: 0.12 } : slideTransition}
            className="absolute inset-0 flex flex-col"
          >
            {step === "start" && (
              <StartStep
                h={h}
                initialTemplatesOpen={initial === "templates"}
                templatesOnly={initial === "templates"}
                onAuto={() => { h.startAuto(); forward("priorities"); }}
                onManual={() => { h.startManual(); forward("days"); }}
                onTemplate={(t) => { h.startTemplate(t); forward("days"); }}
              />
            )}
            {step === "priorities" && h.draft && (
              <PrioritiesStep h={h} onNext={() => { h.buildDaysFromPriorities(); go("days"); }} />
            )}
            {step === "days" && h.draft && <DaysStep h={h} onNext={() => go("review")} />}
            {step === "review" && h.draft && <ReviewStep h={h} onCreate={create} onFixDay={fixDay} onAddDayFor={addDayFor} />}
          </motion.div>
        </AnimatePresence>
      </div>

      <Sheet
        open={confirmClose}
        onClose={() => setConfirmClose(false)}
        title="Leave without creating?"
        footer={
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={() => setConfirmClose(false)}>
              Keep editing
            </Button>
            <Button variant="danger" className="flex-1" onClick={onClose}>
              Leave
            </Button>
          </div>
        }
      >
        <p className="text-sm text-text-muted">The plan you started will not be saved.</p>
      </Sheet>
    </div>
  );
}
