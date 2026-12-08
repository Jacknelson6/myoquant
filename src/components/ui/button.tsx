"use client";

import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

type Variant = "priority" | "primary" | "secondary" | "ghost" | "danger" | "outline" | "glass";
type Size = "sm" | "md" | "lg";

const VARIANTS: Record<Variant, string> = {
  priority: "btn-priority font-semibold",
  primary: "btn-ember",
  secondary: "glass text-foreground pointer-fine:hover:bg-white/[0.12]",
  outline: "border border-white/25 text-foreground pointer-fine:hover:bg-white/[0.06]",
  ghost: "text-text-muted pointer-fine:hover:text-foreground pointer-fine:hover:bg-white/[0.05]",
  glass: "btn-glass",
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
}

/** The one set of button classes, shared by Button and LinkButton so the two can never drift. */
export function buttonClasses({
  variant = "primary",
  size = "md",
  block,
  className,
}: {
  variant?: Variant;
  size?: Size;
  block?: boolean;
  className?: string;
} = {}) {
  return cn(
    "inline-flex items-center justify-center gap-2 font-semibold select-none",
    variant !== "glass" && "transition-[transform,background-color,color,opacity] duration-150 ease-out",
    "active:scale-[0.97]",
    "disabled:pointer-events-none disabled:opacity-40",
    "rounded-[16px]",
    VARIANTS[variant],
    SIZES[size],
    block && "w-full",
    className
  );
}

/** The one button. Use it instead of hand-rolling classes per screen. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", block, className, type = "button", ...props },
  ref
) {
  return <button ref={ref} type={type} className={buttonClasses({ variant, size, block, className })} {...props} />;
});

export interface LinkButtonProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  href: string;
  variant?: Variant;
  size?: Size;
  block?: boolean;
  prefetch?: boolean;
}

/** A navigation link that looks exactly like Button. */
export const LinkButton = forwardRef<HTMLAnchorElement, LinkButtonProps>(function LinkButton(
  { variant = "primary", size = "md", block, className, ...props },
  ref
) {
  return <Link ref={ref} className={buttonClasses({ variant, size, block, className })} {...props} />;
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
