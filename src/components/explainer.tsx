"use client";

import { useState, useSyncExternalStore } from "react";
import { HelpCircle, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const noopSubscribe = () => () => {};
function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * A "How to read this" panel. Open the first time someone sees it, then it
 * remembers whether they closed it, so returning users are not nagged.
 */
export function Explainer({
  id,
  title = "How to read this",
  children,
  className,
}: {
  id: string;
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const storageKey = `myoquant:explainer:${id}`;
  const stored = useSyncExternalStore(
    noopSubscribe,
    () => readStored(storageKey),
    () => "closed" // Server render: closed, so the static HTML never flashes a panel.
  );
  const [override, setOverride] = useState<boolean | null>(null);
  const open = override ?? stored === "open";

  function toggle() {
    const next = !open;
    setOverride(next);
    try {
      window.localStorage.setItem(storageKey, next ? "open" : "closed");
    } catch {
      // Private mode: the panel just won't remember.
    }
  }

  return (
    <div className={cn("rounded-sm border border-border bg-surface/60", className)}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex min-h-[44px] w-full items-center gap-2 px-3 text-left text-sm font-semibold"
      >
        <HelpCircle size={16} className="shrink-0 text-accent-text" aria-hidden="true" />
        <span className="flex-1">{title}</span>
        <ChevronDown size={16} className={cn("shrink-0 text-text-muted transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && <div className="space-y-2 px-3 pb-3 text-xs leading-relaxed text-text-muted">{children}</div>}
    </div>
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
        <li><strong className="text-foreground">MV, maintenance:</strong> enough to keep the muscle you have.</li>
        <li><strong className="text-foreground">MEV, minimum to grow:</strong> the least work that still builds muscle. Blocks start here.</li>
        <li><strong className="text-foreground">MAV, sweet spot:</strong> where most people grow best.</li>
        <li><strong className="text-foreground">MRV, recovery limit:</strong> the most you can recover from. Going past it makes you weaker, not bigger.</li>
      </ul>
      <p>
        Each week adds a few sets, climbing from MEV toward MRV. The last week is a <strong className="text-foreground">deload</strong>: fewer, easier sets so your body recovers before the next block.
      </p>
      <p>
        <strong className="text-foreground">RIR</strong> means reps in reserve: how many more reps you could have done when you stopped. 3 RIR is comfortable; 0 RIR is all-out.
        Effort climbs week by week alongside the sets.
      </p>
    </>
  );
}
