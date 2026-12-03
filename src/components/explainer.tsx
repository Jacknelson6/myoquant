"use client";

import { useState } from "react";
import { HelpCircle } from "lucide-react";
import { Sheet } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * A small help button that opens the explanation in the standard bottom sheet,
 * so pages stay about the numbers and the words are one tap away.
 * `compact` shows just the icon (for page headers).
 */
export function Explainer({
  title = "How to read this",
  children,
  className,
  compact = false,
}: {
  /** Kept for call sites; the sheet no longer remembers an open state. */
  id?: string;
  title?: string;
  children: React.ReactNode;
  className?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={compact ? title : undefined}
        className={cn(
          "inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full text-sm text-text-muted",
          "transition-[color,transform] duration-150 ease-out active:scale-[0.97] pointer-fine:hover:text-foreground",
          !compact && "px-1",
          className
        )}
      >
        <HelpCircle size={compact ? 20 : 16} aria-hidden="true" />
        {!compact && <span>{title}</span>}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={title}>
        <div className="space-y-3 pb-2 text-sm leading-relaxed text-text-muted">{children}</div>
      </Sheet>
    </>
  );
}

/** Plain-English meaning of each volume landmark, shared by every volume screen. */
export function VolumeLandmarksGlossary() {
  return (
    <>
      <p>
        <strong className="text-foreground">Sets per week</strong> means hard sets for a muscle across the whole week. A hard set is one you take close to failure.
        More sets grow more muscle, up to the point you can no longer recover.
      </p>
      <ul className="space-y-1">
        <li><strong className="text-foreground">Keep:</strong> enough to keep the muscle you have.</li>
        <li><strong className="text-foreground">Grow:</strong> the least work that still builds muscle. Blocks start here.</li>
        <li><strong className="text-foreground">Sweet spot:</strong> where most people grow best.</li>
        <li><strong className="text-foreground">Limit:</strong> the most you can recover from. Going past it makes you weaker, not bigger.</li>
      </ul>
      <p>
        Each week adds a few sets, climbing from Grow toward your Limit. The last week is a <strong className="text-foreground">deload</strong>: fewer, easier sets so your body recovers before the next block.
      </p>
      <p>
        <strong className="text-foreground">Reps left</strong> is how many more reps you could have done when you stopped. 3 left is comfortable; 0 left is all-out.
        Effort climbs week by week alongside the sets.
      </p>
    </>
  );
}
