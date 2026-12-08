"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The one on/off setting: a full-width 44px row with the label left and the switch right. */
export function Switch({
  checked,
  onChange,
  children,
  className,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** The visible label; it is also the accessible name. */
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex min-h-[44px] w-full items-center justify-between gap-3 text-left text-sm text-foreground/85 outline-none focus-visible:ring-2 focus-visible:ring-accent-text",
        className
      )}
    >
      {children}
      <span className={cn("relative h-6 w-10 shrink-0 rounded-full transition-colors duration-150", checked ? "bg-accent-text" : "bg-white/15")} aria-hidden="true">
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white transition-[left] duration-150 motion-reduce:transition-none", checked ? "left-[18px]" : "left-0.5")} />
      </span>
    </button>
  );
}
