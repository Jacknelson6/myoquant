"use client";

import { useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { barFill } from "@/lib/motion";
import { onUserDataCleared, useAppStore } from "@/lib/store";
import { Button, Sheet } from "@/components/ui";
import { MyoLine } from "@/components/trainer/trainer";
import { conceptById, type Concept, type ConceptId } from "@/lib/progress/curriculum";
import { POP_STEPS } from "@/lib/progress/learn";
import { conceptIcon } from "@/lib/progress/icons";
import { EmberIcon } from "@/components/rewards/ember-icon";
import { closeActiveLesson, drawerState, resetLessonQueue, subscribeLessons, type DrawerState } from "@/lib/progress/lesson-queue";

onUserDataCleared(resetLessonQueue);

const CLOSED: DrawerState = { id: null, open: false, run: 0 };
const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * The one pop-up lesson drawer, mounted once in Providers. It shows the queue's open concept as a tiny stepped
 * lesson and keeps it mounted while it slides out.
 */
export function LessonDrawerHost() {
  const { id, open, run } = useSyncExternalStore(subscribeLessons, drawerState, () => CLOSED);
  const concept = id ? conceptById(id) : undefined;
  if (!concept) return null;
  return <PopLesson key={`${concept.id}:${run}`} concept={concept} open={open} />;
}

/** Two or three tiny steps with a progress bar, Ember on the first, Continue, then Done. Closing at any step saves it. */
function PopLesson({ concept, open }: { concept: Concept; open: boolean }) {
  const steps = POP_STEPS[concept.id as ConceptId] ?? [concept.bubble];
  const [step, setStep] = useState(0);
  const reduce = useReducedMotion();
  const markProgressSeen = useAppStore((s) => s.markProgressSeen);
  const last = step === steps.length - 1;
  const close = () => {
    markProgressSeen("lessons", [concept.id]); // saved to Learn, under Past tips
    closeActiveLesson();
  };

  return (
    <Sheet open={open} onClose={close} hideClose
      footer={<Button block size="lg" onClick={last ? close : () => setStep(step + 1)}>{last ? "Done" : "Continue"}</Button>}>
      <div className="flex items-center gap-3 pt-1">
        <EmberIcon name={conceptIcon(concept.id)} size={28} />
        <span className="min-w-0 shrink truncate font-mono text-2xs uppercase tracking-[0.08em] text-text-muted">{concept.title}</span>
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.08]" role="progressbar" aria-label="Lesson progress"
          aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step + 1}>
          <motion.div className="h-full w-full rounded-full bg-gradient-to-r from-ember-deep to-ember shadow-[0_0_10px_var(--color-ember-glow)]"
            initial={false} animate={barFill((step + 1) / steps.length)} transition={reduce ? { duration: 0 } : { duration: 0.35, ease: EASE }} />
        </div>
      </div>
      <div className="min-h-[132px] pb-2 pt-6">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={step} initial={reduce ? { opacity: 0 } : { opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: -20 }} transition={{ duration: reduce ? 0.1 : 0.22, ease: EASE }}>
            {step === 0 ? (
              <MyoLine pose={concept.pose} size={56}><p className="text-lg leading-snug text-foreground">{steps[0]}</p></MyoLine>
            ) : (
              <p className="text-xl leading-snug tracking-[-0.01em] text-foreground">{steps[step]}</p>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </Sheet>
  );
}
