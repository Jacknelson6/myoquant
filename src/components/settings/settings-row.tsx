"use client";

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Card, SectionTitle } from "@/components/ui";
import { cn } from "@/lib/utils";

/** One settings section: a light title, an optional plain intro, then a glass group of rows. */
export function SettingsGroup({
  title,
  intro,
  id,
  children,
  overlays,
}: {
  title: string;
  intro?: ReactNode;
  id?: string;
  children: ReactNode;
  /** Sheets and hidden inputs. Rendered outside the card, because its blur would trap fixed overlays. */
  overlays?: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <SectionTitle>
        <span id={id}>{title}</span>
      </SectionTitle>
      {intro && <p className="-mt-1 mb-3 text-sm leading-relaxed text-text-muted">{intro}</p>}
      <Card className="divide-y divide-white/[0.08] overflow-hidden">{children}</Card>
      {overlays}
    </section>
  );
}

const ROW = "flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left";

/**
 * A row: label left, value or control right. Pass `onClick` to make it a
 * button with a chevron; pass `href` for an external link.
 */
export function SettingsRow({
  label,
  value,
  hint,
  onClick,
  href,
  disabled,
  tone = "default",
  children,
}: {
  label: ReactNode;
  value?: ReactNode;
  hint?: ReactNode;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
  tone?: "default" | "danger";
  /** A control shown on the right instead of a value. */
  children?: ReactNode;
}) {
  const body = (
    <>
      <span className="min-w-0">
        <span className={cn("block text-[15px]", tone === "danger" ? "text-danger" : "text-foreground")}>{label}</span>
        {hint && <span className="mt-0.5 block text-xs leading-snug text-text-muted">{hint}</span>}
      </span>
      <span className="flex min-w-0 shrink-0 items-center gap-1.5 text-[15px] text-text-muted">
        {value !== undefined && <span className="truncate">{value}</span>}
        {children}
        {(onClick || href) && <ChevronRight size={16} className="shrink-0 text-text-light" aria-hidden="true" />}
      </span>
    </>
  );
  const interactive = "transition-colors active:bg-white/[0.04] pointer-fine:hover:bg-white/[0.03] disabled:opacity-50";
  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cn(ROW, interactive)}>
        {body}
      </a>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} disabled={disabled} className={cn(ROW, interactive)}>
        {body}
      </button>
    );
  }
  return <div className={ROW}>{body}</div>;
}
