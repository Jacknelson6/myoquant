"use client";

import { useEffect, useReducer, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { barFill } from "@/lib/motion";
import { Check, X } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Button, Sheet } from "@/components/ui";
import { Myo } from "@/components/myo/myo";
import { EmberIcon } from "@/components/rewards/ember-icon";
import { lessonIcon } from "@/lib/progress/icons";
import { MyoLine } from "@/components/trainer/trainer";
import { XP_TABLE } from "@/lib/progress/engine";
import { holdLessons } from "@/lib/progress/lesson-queue";
import { learnLines, pickLine } from "@/lib/progress/myo-voice";
import {
  choiceShuffle, isCheck, orderShuffle, playerReducer, rightAnswerText, startPlayer, type Answer, type Lesson, type PlayerState,
  type Screen,
} from "@/lib/progress/learn";
import { LandmarkBar, LessonVisual, WeekBars } from "./visuals";

const EASE = [0.22, 1, 0.36, 1] as const;
const noopSubscribe = () => () => {};

/**
 * A lesson, full screen: a progress bar with an X across the top, one screen at a time, and a bottom bar that checks
 * the answer, shows right or wrong, then continues. Wrong answers can be retried at the end; finishing marks the
 * lesson learned (lesson XP comes from that list).
 */
export function LessonPlayer({ lesson, onClose }: { lesson: Lesson; onClose: () => void }) {
  const [state, dispatch] = useReducer((s: PlayerState, a: Parameters<typeof playerReducer>[2]) => playerReducer(lesson, s, a), lesson, startPlayer);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const markProgressSeen = useAppStore((s) => s.markProgressSeen);
  const reduce = useReducedMotion();
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);

  const screenIndex = state.phase === "screens" ? state.queue[state.pos] : -1;
  const screen = screenIndex >= 0 ? lesson.screens[screenIndex] : undefined;
  const midLesson = state.phase !== "done" && (state.pos > 0 || state.feedback !== null || state.round === 2);
  const quit = () => (midLesson ? setConfirmQuit(true) : onClose());

  useEffect(() => {
    if (state.phase === "done") markProgressSeen("learned", [lesson.id]);
  }, [state.phase, lesson.id, markProgressSeen]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const release = holdLessons(); // no pop-up lesson over a full-screen one
    return () => { document.body.style.overflow = prev; release(); };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !confirmQuit) quit(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const check = () => { if (answer !== null) dispatch({ type: "check", answer }); };
  const next = () => { setAnswer(null); dispatch({ type: "continue" }); };
  const stepKey = `${state.round}-${state.pos}-${state.phase}`;

  if (!mounted) return null;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={lesson.title}
      className="fixed inset-0 z-[var(--z-overlay)] flex flex-col bg-background pt-[max(env(safe-area-inset-top),8px)]">
      <header className="mx-auto flex w-full max-w-[640px] items-center gap-2 px-2">
        <button type="button" onClick={quit} aria-label="Quit lesson"
          className="flex h-11 w-11 shrink-0 items-center justify-center text-text-muted pointer-fine:hover:text-foreground">
          <X size={22} aria-hidden="true" />
        </button>
        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/[0.08]" role="progressbar" aria-label="Lesson progress"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(state.progress * 100)}>
          <motion.div className="h-full w-full rounded-full bg-gradient-to-r from-ember-deep to-ember shadow-[0_0_10px_var(--color-ember-glow)]"
            initial={false} animate={barFill(Math.max(0.04, state.progress))} transition={reduce ? { duration: 0 } : { duration: 0.4, ease: EASE }} />
        </div>
        <span className="flex w-11 shrink-0 items-center justify-center"><EmberIcon name={lessonIcon(lesson.id)} size={32} /></span>
      </header>

      <main className="relative flex-1 overflow-y-auto overscroll-contain">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={stepKey} className="mx-auto flex min-h-full w-full max-w-[640px] flex-col px-5 pb-6 pt-6"
            initial={reduce ? { opacity: 0 } : { opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: -24 }} transition={{ duration: reduce ? 0.12 : 0.24, ease: EASE }}>
            {screen && <ScreenView lesson={lesson} screen={screen} answer={answer} setAnswer={setAnswer} feedback={state.feedback} />}
            {state.phase === "retry-offer" && <RetryOffer count={state.wrong.length} />}
            {state.phase === "done" && <Finish state={state} lessonId={lesson.id} />}
          </motion.div>
        </AnimatePresence>
      </main>

      <BottomBar state={state} screen={screen} answer={answer} onCheck={check} onContinue={next}
        onRetry={() => { setAnswer(null); dispatch({ type: "retry" }); }} onFinish={() => dispatch({ type: "finish" })} onClose={onClose} />

      <Sheet open={confirmQuit} onClose={() => setConfirmQuit(false)} title={learnLines.quit}>
        <div className="flex flex-col gap-2 pb-2">
          <Button block onClick={() => setConfirmQuit(false)}>Keep going</Button>
          <Button block variant="ghost" onClick={() => { setConfirmQuit(false); onClose(); }}>Quit</Button>
        </div>
      </Sheet>
    </div>,
    document.body,
  );
}

// ---- Screens ---------------------------------------------------------------------------------------------------------

function ScreenView({ lesson, screen, answer, setAnswer, feedback }: {
  lesson: Lesson; screen: Screen; answer: Answer | null; setAnswer: (a: Answer | null) => void; feedback: PlayerState["feedback"];
}) {
  const pose = feedback === "right" ? "cheering" : screen.kind === "explain" ? lesson.pose : "thinking";
  if (screen.kind === "explain") {
    return (
      <div className="flex flex-1 flex-col">
        <h2 className="text-3xl font-normal leading-tight tracking-[-0.02em]">{screen.title}</h2>
        <MyoLine pose={pose} size={48} className="mt-4"><p>{screen.body}</p></MyoLine>
        {screen.visual && <div className="mt-8 flex flex-1 items-start"><LessonVisual visual={screen.visual} /></div>}
      </div>
    );
  }
  const reveal = feedback !== null;
  return (
    <div className="flex flex-1 flex-col">
      <MyoLine pose={pose} size={48}><p className="text-lg leading-snug text-foreground">{screen.prompt}</p></MyoLine>
      {screen.visual && <div className="mt-6"><LessonVisual visual={screen.visual} /></div>}
      <div className="mt-6">
        {screen.kind === "choice" && <ChoiceOptions screen={screen} picked={typeof answer === "number" ? answer : null} reveal={reveal} onPick={setAnswer} />}
        {screen.kind === "tap" && (
          screen.target === "zone"
            ? <LandmarkBar tap={{ picked: typeof answer === "number" ? answer : null, onPick: setAnswer, reveal: reveal ? screen.answer : null }} />
            : <WeekBars show="sets" tap={{ picked: typeof answer === "number" ? answer : null, onPick: setAnswer, reveal: reveal ? screen.answer : null }} />
        )}
        {screen.kind === "order" && <OrderPicker screen={screen} picked={Array.isArray(answer) ? answer : []} reveal={reveal} onChange={setAnswer} />}
      </div>
    </div>
  );
}

function ChoiceOptions({ screen, picked, reveal, onPick }: {
  screen: Extract<Screen, { kind: "choice" }>; picked: number | null; reveal: boolean; onPick: (i: number) => void;
}) {
  const order = choiceShuffle(screen);
  return (
    <div className="space-y-2.5" role="radiogroup" aria-label={screen.prompt}>
      {order.map((i) => {
        const right = reveal && i === screen.answer;
        const chosen = picked === i;
        return (
          <button key={i} type="button" role="radio" aria-checked={chosen} disabled={reveal} onClick={() => onPick(i)}
            className={cn("flex min-h-[56px] w-full items-center gap-3 rounded-[16px] border px-4 py-3 text-left text-md transition-[border-color,background-color,opacity] duration-150",
              right ? "border-ember bg-[color-mix(in_oklab,var(--color-ember)_12%,transparent)] text-foreground"
                : chosen ? "border-foreground/80 bg-white/[0.07] text-foreground" : "border-white/[0.1] bg-white/[0.03] text-foreground/90 pointer-fine:hover:bg-white/[0.06]",
              reveal && !right && !chosen && "opacity-45")}>
            <span className="flex-1">{screen.options[i]}</span>
            {right && <Check size={18} className="shrink-0 text-ember" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

/** Tap the items into order; tap a placed item to send it back. */
function OrderPicker({ screen, picked, reveal, onChange }: {
  screen: Extract<Screen, { kind: "order" }>; picked: number[]; reveal: boolean; onChange: (a: number[] | null) => void;
}) {
  const pool = orderShuffle(screen).filter((i) => !picked.includes(i));
  const set = (next: number[]) => onChange(next.length > 0 ? next : null);
  return (
    <div className="space-y-5">
      <ol className="space-y-2" aria-label="Your order">
        {screen.items.map((_, slot) => {
          const item = picked[slot];
          const placed = item !== undefined;
          const right = reveal && item === slot;
          return (
            <li key={slot}>
              <button type="button" disabled={!placed || reveal} onClick={() => set(picked.filter((_, k) => k !== slot))}
                aria-label={placed ? `${slot + 1}. ${screen.items[item]}, tap to remove` : `Slot ${slot + 1}, empty`}
                className={cn("flex min-h-[48px] w-full items-center gap-3 rounded-[16px] border px-3 text-left text-base",
                  placed ? "border-white/[0.14] bg-white/[0.05] text-foreground" : "border-dashed border-white/[0.12] text-text-muted",
                  right && "border-ember/70")}>
                <span className="w-5 font-mono text-xs tabular-nums text-text-muted">{slot + 1}</span>
                <span className="flex-1">{placed ? screen.items[item] : ""}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {pool.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Items to place">
          {pool.map((i) => (
            <button key={i} type="button" disabled={reveal} onClick={() => set([...picked, i])}
              className="min-h-[44px] rounded-full border border-white/[0.14] bg-white/[0.06] px-4 text-base text-foreground pointer-fine:hover:bg-white/[0.1]">
              {screen.items[i]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function RetryOffer({ count }: { count: number }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center text-center">
      <Myo pose="thinking" size={96} />
      <h2 className="mt-5 text-3xl font-normal tracking-[-0.02em]">{learnLines.retry(count)}</h2>
    </div>
  );
}

function Finish({ state, lessonId }: { state: PlayerState; lessonId: string }) {
  const reduce = useReducedMotion();
  return (
    <div className="flex flex-1 flex-col items-center justify-center text-center">
      <Myo pose="cheering" size={112} />
      <motion.p className="mt-6 font-mono text-display font-light tabular-nums text-ember [text-shadow:0_0_24px_var(--color-ember-glow)]"
        initial={reduce ? false : { opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5, ease: EASE, delay: 0.15 }}>
        +{XP_TABLE.lesson} XP
      </motion.p>
      <h2 className="mt-2 text-2xl font-normal tracking-[-0.01em]">{pickLine(learnLines.finish, lessonId)}</h2>
      {state.checks > 0 && (
        <p className="mt-2 font-mono text-sm tabular-nums text-text-muted">{state.right}/{state.checks} first try</p>
      )}
    </div>
  );
}

// ---- Bottom bar --------------------------------------------------------------------------------------------------------

function BottomBar({ state, screen, answer, onCheck, onContinue, onRetry, onFinish, onClose }: {
  state: PlayerState; screen: Screen | undefined; answer: Answer | null;
  onCheck: () => void; onContinue: () => void; onRetry: () => void; onFinish: () => void; onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const fb = state.feedback;
  const ready = screen?.kind === "order" ? Array.isArray(answer) && answer.length === screen.items.length : answer !== null;
  const seed = `${state.round}-${state.pos}`;
  return (
    <footer className={cn("border-t pb-[max(env(safe-area-inset-bottom),16px)] transition-colors duration-200",
      fb === "right" ? "border-ember/40 bg-[color-mix(in_oklab,var(--color-ember)_12%,var(--color-background))]"
        : fb === "wrong" ? "border-white/[0.1] bg-surface" : "border-white/[0.06] bg-background")}>
      <div className="mx-auto w-full max-w-[640px] px-5 pt-4">
        <AnimatePresence initial={false}>
          {fb && screen && (
            <motion.div key="fb" initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
              transition={{ duration: 0.22, ease: EASE }} className="mb-3" role="status" aria-live="polite">
              <p className={cn("text-md font-medium", fb === "right" ? "text-ember" : "text-foreground")}>
                {pickLine(fb === "right" ? learnLines.right : learnLines.wrong, seed)}
              </p>
              {fb === "wrong" && <p className="mt-1 text-base text-foreground">{rightAnswerText(screen)}</p>}
              {screen.kind !== "explain" && <p className="mt-1 text-sm leading-snug text-text-muted">{screen.why}</p>}
            </motion.div>
          )}
        </AnimatePresence>
        {state.phase === "done" ? (
          <Button block variant="glass" size="lg" onClick={onClose}>Continue</Button>
        ) : state.phase === "retry-offer" ? (
          <div className="flex flex-col gap-1">
            <Button block size="lg" onClick={onRetry}>Retry</Button>
            <Button block variant="ghost" onClick={onFinish}>Finish</Button>
          </div>
        ) : screen && isCheck(screen) && !fb ? (
          <Button block size="lg" disabled={!ready} onClick={onCheck} className="disabled:opacity-40">Check</Button>
        ) : (
          <Button block size="lg" onClick={onContinue}>Continue</Button>
        )}
      </div>
    </footer>
  );
}
