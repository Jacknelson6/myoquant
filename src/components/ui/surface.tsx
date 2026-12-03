import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type Tone = "good" | "ok" | "warn" | "bad" | "neutral" | "accent";

const TONE_TEXT: Record<Tone, string> = {
  good: "text-success",
  ok: "text-[#eab308]",
  warn: "text-warning",
  bad: "text-danger",
  neutral: "text-text-muted",
  accent: "text-accent-text",
};
export const TONE_DOT: Record<Tone, string> = {
  good: "bg-success",
  ok: "bg-[#eab308]",
  warn: "bg-warning",
  bad: "bg-danger",
  neutral: "bg-text-muted",
  accent: "bg-accent-text",
};

/** ● OPTIMAL style micro label. */
export function StatusDot({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("status-label inline-flex items-center gap-1.5", tone === "accent" ? TONE_TEXT.accent : "text-text-muted", className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", TONE_DOT[tone])} aria-hidden="true" />
      {children}
    </span>
  );
}

/** Premium slate card. `flat` drops the gradient for dense lists. */
export function Card({
  children,
  className,
  flat,
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  flat?: boolean;
  as?: "div" | "section" | "article";
}) {
  return <Tag className={cn(flat ? "card-flat" : "card", className)}>{children}</Tag>;
}

/** Big light numeral with a small unit, e.g. `<BigNumber value={26} unit="sets" />`. */
export function BigNumber({
  value,
  unit,
  size = "lg",
  className,
}: {
  value: ReactNode;
  unit?: ReactNode;
  size?: "md" | "lg" | "xl";
  className?: string;
}) {
  const sz = size === "xl" ? "text-[44px]" : size === "lg" ? "text-[32px]" : "text-[24px]";
  return (
    <span className={cn("inline-flex items-baseline gap-1", className)}>
      <span className={cn("num-display", sz)}>{value}</span>
      {unit && <span className="text-sm font-normal text-text-muted">{unit}</span>}
    </span>
  );
}

/** One cell of a three-stat row: big number over a quiet label. */
export function Stat({ value, unit, label, className }: { value: ReactNode; unit?: ReactNode; label: ReactNode; className?: string }) {
  return (
    <div className={cn("card-flat min-w-0 px-3.5 py-3", className)}>
      <BigNumber value={value} unit={unit} size="md" />
      <p className="mt-1.5 text-xs leading-snug text-text-muted">{label}</p>
    </div>
  );
}

/** Section title: regular weight, generous size, optional trailing action. */
export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-3 flex items-end justify-between gap-3", className)}>
      <h2 className="text-xl font-normal tracking-[-0.01em]">{children}</h2>
      {action}
    </div>
  );
}

/** Ring icon used for the assistant's voice. */
export function InsightRing({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block h-[18px] w-[18px] shrink-0 rounded-full border-[2.5px] border-accent-text/80 border-r-accent-text/25", className)}
    />
  );
}

/** The assistant's voice: one clear message in plain English, Rythm-style. */
export function InsightCard({
  title = "Your coach",
  meta,
  children,
  action,
  className,
}: {
  title?: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("card p-4", className)} aria-label={typeof title === "string" ? title : "Insight"}>
      <div className="flex items-center gap-2.5">
        <InsightRing />
        <h2 className="text-[15px] font-medium">{title}</h2>
        {meta && <span className="ml-auto text-[11px] uppercase tracking-wide text-text-muted">{meta}</span>}
      </div>
      <div className="mt-2.5 text-[15px] leading-relaxed text-foreground/85">{children}</div>
      {action && <div className="mt-3.5">{action}</div>}
    </section>
  );
}
