"use client";

import { useState } from "react";
import { HelpCircle } from "lucide-react";
import Link from "next/link";
import { Sheet } from "@/components/ui";
import { TrainerAvatar } from "@/components/trainer/trainer";
import { cn } from "@/lib/utils";

/**
 * A small help button: the trainer explains the page in the standard bottom sheet, so pages stay about the
 * numbers and the words are one tap away. `compact` shows just the icon (for page headers).
 */
export function Explainer({
  title = "How to read this",
  children,
  className,
  compact = false,
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={compact ? title : undefined}
        className={cn(
          "inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full text-sm text-text-muted",
          "transition-[color,transform] duration-150 ease-out active:scale-[0.97] pointer-fine:hover:text-foreground",
          !compact && "px-1",
          className
        )}
      >
        <HelpCircle size={compact ? 20 : 16} aria-hidden="true" />
        {!compact && <span>{title}</span>}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={title}>
        <div className="flex gap-3 pb-2">
          <TrainerAvatar pose="thinking" size={56} />
          <div className="min-w-0 flex-1 space-y-3 text-sm leading-relaxed text-text-muted">
            {children}
            <Link href="/guidebook" className="inline-flex min-h-[44px] items-center font-medium text-accent-text">
              Open the Guidebook
            </Link>
          </div>
        </div>
      </Sheet>
    </>
  );
}
