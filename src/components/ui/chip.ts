import { cn } from "../../lib/utils";

/** The selected chip (DESIGN.md "Selected chip"): the Segmented thumb fill, never a white fill. */
export const SELECTED_CHIP = "bg-white/[0.12] text-foreground";

/** The one chip look: a pill (or, with shape "square", a 16px tile) with a 44px target. Used by Chip and by anything that must stay a custom element. */
export function chipClasses({
  selected,
  shape = "pill",
  className,
}: {
  selected?: boolean;
  shape?: "pill" | "square";
  className?: string;
} = {}) {
  return cn(
    "inline-flex min-h-[44px] items-center justify-center px-3.5 text-sm font-semibold transition-[background-color,color,transform] duration-150 pointer-coarse:active:scale-[0.97]",
    shape === "pill" ? "rounded-full" : "rounded-[16px]",
    selected ? SELECTED_CHIP : "bg-white/[0.06] text-text-muted pointer-fine:hover:text-foreground",
    className
  );
}
