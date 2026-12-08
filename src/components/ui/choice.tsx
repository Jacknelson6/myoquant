"use client";

import { forwardRef, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { chipClasses } from "./chip";

/** The container for a single choice that is not a Segmented (chip rows, option tiles). Items are Chip or RadioTile with kind "radio". */
export function ChoiceGroup({
  label,
  className,
  style,
  children,
}: {
  label: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={className} style={style}>
      {children}
    </div>
  );
}

/** Equal-width columns for a ChoiceGroup of chips. */
export const chipColumns = (count: number): CSSProperties => ({ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` });

export interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  /** radio: one of a ChoiceGroup. toggle: an on/off filter (aria-pressed). action: a plain button that only looks like a chip. */
  kind?: "radio" | "toggle" | "action";
  shape?: "pill" | "square";
  /** Outlined, not selected: the answer we expect. */
  suggested?: boolean;
}

/** The one chip button. Pills for rows of answers or filters; DESIGN.md's selected chip look. */
export const Chip = forwardRef<HTMLButtonElement, ChipProps>(function Chip(
  { selected, kind = "action", shape, suggested, className, type = "button", ...props },
  ref
) {
  const aria =
    kind === "radio" ? { role: "radio" as const, "aria-checked": !!selected } : kind === "toggle" ? { "aria-pressed": !!selected } : {};
  return (
    <button
      ref={ref}
      type={type}
      {...aria}
      className={chipClasses({
        selected,
        shape,
        className: cn(!selected && suggested && "text-foreground ring-1 ring-inset ring-white/30", className),
      })}
      {...props}
    />
  );
});

/** A full-width option tile for a ChoiceGroup (setup questions, quiz answers). The caller styles it. */
export const RadioTile = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { selected: boolean }>(function RadioTile(
  { selected, type = "button", ...props },
  ref
) {
  return <button ref={ref} type={type} role="radio" aria-checked={selected} {...props} />;
});
