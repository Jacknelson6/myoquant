"use client";

import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "outline";
type Size = "sm" | "md" | "lg";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-foreground text-background shadow-[inset_0_-1px_0_rgba(0,0,0,0.12)] pointer-fine:hover:bg-white",
  secondary: "glass text-foreground pointer-fine:hover:bg-white/[0.12]",
  outline: "border border-white/25 text-foreground pointer-fine:hover:bg-white/[0.06]",
  ghost: "text-text-muted pointer-fine:hover:text-foreground pointer-fine:hover:bg-white/[0.05]",
  danger: "bg-danger/12 text-danger border border-danger/25 pointer-fine:hover:bg-danger/20",
};

// Every size keeps a 44px minimum touch target.
const SIZES: Record<Size, string> = {
  sm: "min-h-[44px] px-3.5 text-sm",
  md: "h-12 px-5 text-sm",
  lg: "h-14 px-6 text-base",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  block?: boolean;
  pill?: boolean;
}

/** The one button. Use it instead of hand-rolling classes per screen. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", block, pill, className, type = "button", ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-2 font-semibold select-none",
        "transition-[transform,background-color,color,opacity] duration-150 ease-out active:scale-[0.97]",
        "disabled:pointer-events-none disabled:opacity-40",
        pill ? "rounded-full" : "rounded-xl",
        VARIANTS[variant],
        SIZES[size],
        block && "w-full",
        className
      )}
      {...props}
    />
  );
});

/** Square icon-only button with a required accessible name and a 44px target. */
export const IconButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { label: string; tone?: "default" | "subtle" }
>(function IconButton({ label, tone = "default", className, type = "button", ...props }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-[transform,background-color] duration-150 active:scale-95",
        tone === "default" ? "bg-white/[0.06] text-foreground pointer-fine:hover:bg-white/[0.1]" : "text-text-muted pointer-fine:hover:text-foreground",
        className
      )}
      {...props}
    />
  );
});
