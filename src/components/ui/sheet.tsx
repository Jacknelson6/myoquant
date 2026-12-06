"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

let scrollLocks = 0;
let savedOverflow = "";
function lockBodyScroll() {
  if (scrollLocks++ === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  return () => {
    if (--scrollLocks === 0) document.body.style.overflow = savedOverflow;
  };
}

const noopSubscribe = () => () => {};

/** iOS sheet curve: fast start, long gentle settle. */
const SHEET_EASE = [0.32, 0.72, 0, 1] as const;

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  /** Small line under the title. */
  description?: ReactNode;
  children: ReactNode;
  /** Sticky action area at the bottom of the sheet. */
  footer?: ReactNode;
  className?: string;
  /** Hide the X button (the sheet still closes on backdrop tap and Escape). */
  hideClose?: boolean;
}

/**
 * The one overlay: a bottom sheet on phones, a centred panel on desktop.
 * Use this instead of hand-rolled `fixed inset-0` modals.
 */
export function Sheet({ open, onClose, title, description, children, footer, className, hideClose }: SheetProps) {
  const reduce = useReducedMotion();

  useEffect(() => (open ? lockBodyScroll() : undefined), [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Portal to <body> so a sheet opened from inline text (a Term inside a <p>) never nests block markup in it.
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[var(--z-modal)] flex items-end justify-center overscroll-contain bg-black/60 desktop:items-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={typeof title === "string" ? title : undefined}
            className={cn(
              "glass-sheet flex max-h-[88dvh] w-full max-w-md flex-col rounded-b-none desktop:rounded-b-[24px]",
              className
            )}
            initial={reduce ? { opacity: 0 } : { y: "100%" }}
            animate={reduce ? { opacity: 1 } : { y: 0 }}
            exit={reduce ? { opacity: 0 } : { y: "100%" }}
            transition={{ duration: 0.36, ease: SHEET_EASE }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-white/20 desktop:hidden" aria-hidden="true" />
            {(title || !hideClose) && (
              <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-3">
                <div className="min-w-0 pt-2">
                  {title && <h2 className="text-lg font-semibold leading-tight">{title}</h2>}
                  {description && <p className="mt-1 text-sm text-text-muted">{description}</p>}
                </div>
                {!hideClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close"
                    className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-muted pointer-fine:hover:text-foreground"
                  >
                    <X size={18} />
                  </button>
                )}
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4 pt-3">{children}</div>
            {footer && (
              <div className="shrink-0 border-t border-border px-5 pt-3 pb-[max(env(safe-area-inset-bottom),16px)]">{footer}</div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
