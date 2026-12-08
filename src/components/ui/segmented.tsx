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
  size = "md",
}: {
  /** Undefined shows no choice yet (an optional answer); tapping the selected option calls onChange with it again. */
  value: T | undefined;
  onChange: (v: T) => void;
  /** ariaLabel names an option whose label is short, like "M" for Monday. */
  options: { value: T; label: string; ariaLabel?: string }[];
  /** Unique id so the thumb animation doesn't jump between instances. */
  id: string;
  label: string;
  className?: string;
  /** sm: compact control that sits inside a settings row; its tap area still reaches 44px. */
  size?: "md" | "sm";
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
            aria-label={o.ariaLabel}
            onClick={() => onChange(o.value)}
            className={cn(
              size === "sm"
                ? "relative min-h-[32px] flex-1 rounded-full px-2.5 text-sm font-medium transition-colors after:absolute after:inset-x-0 after:-inset-y-1.5"
                : "relative min-h-[44px] flex-1 rounded-full px-3 text-sm font-medium transition-colors",
              on ? "text-foreground" : "text-text-muted pointer-fine:hover:text-foreground"
            )}
          >
            {on && (
              <motion.span
                layoutId={`seg-${id}`}
                className="absolute inset-0 rounded-full bg-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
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
