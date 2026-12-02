"use client";

import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { layoutSpring } from "@/lib/motion";

/** Real tabs (or a segmented choice) with a sliding thumb. One look app-wide. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  id,
  label,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  /** Unique id so the thumb animation doesn't jump between instances. */
  id: string;
  label: string;
  className?: string;
}) {
  const reduce = useReducedMotion();
  return (
    <div role="tablist" aria-label={label} className={cn("flex gap-1 rounded-full bg-white/[0.05] p-1", className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "relative min-h-[44px] flex-1 rounded-full px-3 text-sm font-medium transition-colors",
              on ? "text-foreground" : "text-text-muted pointer-fine:hover:text-foreground"
            )}
          >
            {on && (
              <motion.span
                layoutId={`seg-${id}`}
                className="absolute inset-0 rounded-full bg-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                transition={reduce ? { duration: 0 } : layoutSpring}
                aria-hidden="true"
              />
            )}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
