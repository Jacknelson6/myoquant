"use client";

import type { ReactNode } from "react";

/** Shared step layout: a scrolling body with a light title, and a sticky action bar. */
export function StepLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <>
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-8 pt-4">
        <h2 className="text-title font-normal leading-tight tracking-[-0.02em] [text-wrap:balance]">{title}</h2>
        {subtitle && <p className="mt-1.5 hidden text-sm text-text-muted md:block">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </div>
      {footer && (
        <div className="shrink-0 border-t border-white/[0.06] bg-background/95 px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-3">
          {footer}
        </div>
      )}
    </>
  );
}
