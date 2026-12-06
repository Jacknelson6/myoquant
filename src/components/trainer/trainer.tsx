"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { Sheet } from "@/components/ui";
import { useAppStore } from "@/lib/store";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { conceptById, CURRICULUM, type Concept, type ConceptId, type TrainerPose } from "@/lib/progress/curriculum";
import { useLook } from "@/components/look";

/** The trainer (working name Myo): static art, one image per pose and outfit. Wears the lifter's chosen outfit unless `outfit` is given. */
export function TrainerAvatar({ pose = "neutral", size = 64, outfit, className }: { pose?: TrainerPose; size?: number; outfit?: string; className?: string }) {
  const look = useLook();
  const worn = outfit ?? look.outfit;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small static art, no optimizer needed
    <img
      src={worn === "classic" ? `/trainer/myo-${pose}.webp` : `/trainer/myo-${pose}-${worn}.webp`}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      decoding="async"
      className={cn("shrink-0 select-none object-contain", className)}
      style={{ width: size, height: size }}
    />
  );
}

/** The trainer beside a one or two line speech bubble. */
export function TrainerSays({
  pose = "neutral",
  children,
  size = 56,
  action,
  avatar = true,
  className,
}: {
  pose?: TrainerPose;
  children: ReactNode;
  size?: number;
  /** Show the trainer beside the bubble. Off when another trainer is already on screen. */
  avatar?: boolean;
  /** A trailing control, such as a dismiss button. */
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-end gap-2", className)}>
      {avatar && <TrainerAvatar pose={pose} size={size} />}
      <div className="card-flat relative min-w-0 flex-1 rounded-bl-[6px] px-3.5 py-2.5 text-sm leading-snug text-foreground/90">
        <div className="flex items-start gap-1">
          <div className="min-w-0 flex-1">{children}</div>
          {action}
        </div>
      </div>
    </div>
  );
}

/** A Lesson's bubble, with a link into its Guidebook entry and a dismiss button. */
export function LessonBubble({ concept, onDismiss, className }: { concept: Concept; onDismiss: () => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  return (
    <>
      <motion.div
        role="status"
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, y: 12 }}
        transition={spring.gentle}
        className={className}
      >
        <TrainerSays
          pose={concept.pose}
          action={
            <button
              type="button"
              aria-label="Dismiss the trainer's tip"
              onClick={onDismiss}
              className="-my-2 -mr-2.5 flex h-11 w-9 shrink-0 items-center justify-center text-text-muted pointer-fine:hover:text-foreground"
            >
              <X size={16} aria-hidden="true" />
            </button>
          }
        >
          <p>{concept.bubble}</p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-0.5 min-h-[32px] text-[13px] font-medium text-accent-text underline-offset-2 pointer-fine:hover:underline"
          >
            More in the Guidebook
          </button>
        </TrainerSays>
      </motion.div>
      <LessonSheet id={open ? concept.id : null} onClose={() => setOpen(false)} />
    </>
  );
}

/** The Lesson the trainer is showing now, animated in and out. */
export function TrainerBubbleSlot({ concept, onDismiss, className }: { concept: Concept | null; onDismiss: () => void; className?: string }) {
  return (
    <AnimatePresence>
      {concept && <LessonBubble key={concept.id} concept={concept} onDismiss={onDismiss} className={className} />}
    </AnimatePresence>
  );
}

const LINKABLE = CURRICULUM.filter((c) => c.term !== "Paused" && c.term !== "Target");
/** Landmark names stay capitalized in copy; lowercase "keep", "grow" and "limit" are plain verbs, never links. */
const CASED = new Set<ConceptId>(["keep", "grow", "sweet-spot", "limit"]);
const escape = (t: string) => t.replace(/[-]/g, "\\-");
/** Other terms match in sentence case either way: "Mesocycle" starting a sentence, "mesocycle" inside one. */
const termPattern = (c: Concept) => (CASED.has(c.id) ? escape(c.term) : `[${c.term[0].toUpperCase()}${c.term[0].toLowerCase()}]${escape(c.term.slice(1))}`);
const TERM_RE = new RegExp(`\\b(${[...LINKABLE].sort((a, b) => b.term.length - a.term.length).map(termPattern).join("|")})\\b`, "g");
const conceptForTerm = (part: string) => LINKABLE.find((c) => c.term.toLowerCase() === part.toLowerCase());

/** A paragraph with each key term made tappable (first mention only, and never the entry's own term). */
function LinkedText({ text, self, onTerm }: { text: string; self: ConceptId; onTerm: (id: ConceptId) => void }) {
  const used = new Set<string>();
  const parts = text.split(TERM_RE);
  return (
    <>
      {parts.map((part, i) => {
        const concept = i % 2 === 1 ? conceptForTerm(part) : undefined;
        if (!concept || concept.id === self || used.has(concept.id)) return <Fragment key={i}>{part}</Fragment>;
        used.add(concept.id);
        return (
          <button
            key={i}
            type="button"
            onClick={() => onTerm(concept.id)}
            className="font-medium text-foreground underline decoration-white/30 underline-offset-2"
          >
            {part}
          </button>
        );
      })}
    </>
  );
}

/** One Guidebook entry: the trainer, the bubble, then the longer write-up with tappable key terms. */
export function GuideEntry({ concept, onTerm }: { concept: Concept; onTerm: (id: ConceptId) => void }) {
  return (
    <div className="space-y-3 text-sm leading-relaxed text-text-muted">
      <TrainerSays pose={concept.pose} size={64}>
        <p>{concept.bubble}</p>
      </TrainerSays>
      {concept.guide.map((p) => (
        <p key={p}>
          <LinkedText text={p} self={concept.id} onTerm={onTerm} />
        </p>
      ))}
    </div>
  );
}

/**
 * A Guidebook entry in a bottom sheet. Tapping a key term inside swaps to that entry. Reading an entry counts as
 * seeing its Lesson, so it joins the Guidebook and the bubble never repeats it.
 */
export function LessonSheet({ id, onClose }: { id: ConceptId | null; onClose: () => void }) {
  const [current, setCurrent] = useState<{ from: ConceptId | null; id: ConceptId | null }>({ from: id, id });
  // A new `id` from the caller restarts the sheet on that entry; a tapped term moves within it.
  const shown = current.from === id ? current.id : id;
  const markProgressSeen = useAppStore((s) => s.markProgressSeen);
  useEffect(() => {
    if (shown) markProgressSeen("lessons", [shown]);
  }, [shown, markProgressSeen]);
  const concept = shown ? conceptById(shown) : undefined;
  return (
    <Sheet open={!!id && !!concept} onClose={onClose} title={concept?.title ?? ""}>
      {concept && (
        <div className="pb-2">
          <GuideEntry concept={concept} onTerm={(next) => setCurrent({ from: id, id: next })} />
          <Link href="/guidebook" className="mt-4 inline-flex min-h-[44px] items-center text-sm font-medium text-accent-text">
            Open the Guidebook
          </Link>
        </div>
      )}
    </Sheet>
  );
}

/** A key term anywhere in the app: tap it for the trainer's short explanation. */
export function Term({ id, children, className }: { id: ConceptId; children?: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const concept = conceptById(id);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("underline decoration-white/30 decoration-dotted underline-offset-[3px]", className)}
      >
        {children ?? concept?.term}
      </button>
      <LessonSheet id={open ? id : null} onClose={() => setOpen(false)} />
    </>
  );
}

/** A line of copy with its key terms tappable (first mention of each). For coach and summary lines. */
export function TermText({ text }: { text: string }) {
  const used = new Set<ConceptId>();
  return (
    <>
      {text.split(TERM_RE).map((part, i) => {
        const concept = i % 2 === 1 ? conceptForTerm(part) : undefined;
        if (!concept || used.has(concept.id)) return <Fragment key={i}>{part}</Fragment>;
        used.add(concept.id);
        return <Term key={i} id={concept.id}>{part}</Term>;
      })}
    </>
  );
}
