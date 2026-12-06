"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useDragControls, useReducedMotion, type PanInfo } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { holdLessons } from "@/lib/progress/lesson-queue";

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
  /** The description is sub copy: shown from tablet width up, hidden on phones. */
  subtext?: boolean;
  children: ReactNode;
  /** Sticky action area at the bottom of the sheet. */
  footer?: ReactNode;
  className?: string;
  /** Hide the X button on desktop (phones never show it: they swipe the handle). The sheet still closes on backdrop tap and Escape. */
  hideClose?: boolean;
}

/**
 * The one overlay: a bottom sheet on phones, a centred panel on desktop.
 * Use this instead of hand-rolled `fixed inset-0` modals.
 */
export function Sheet({ open, onClose, title, description, subtext, children, footer, className, hideClose }: SheetProps) {
  const reduce = useReducedMotion();
  const drag = useDragControls();
  // Swipe down on the handle or header to dismiss (phones). Past 100px or a quick flick closes it.
  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y > 100 || info.velocity.y > 500) onClose();
  };

  useEffect(() => (open ? lockBodyScroll() : undefined), [open]);
  // Lessons that come up on their own wait while any sheet is open (see lesson-queue.ts).
  useEffect(() => (open ? holdLessons() : undefined), [open]);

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
              "glass-sheet flex max-h-[88dvh] w-full max-w-md flex-col rounded-b-none border-b-0 desktop:rounded-b-[24px] desktop:border-b",
              className
            )}
            initial={reduce ? { opacity: 0 } : { y: "100%" }}
            animate={reduce ? { opacity: 1 } : { y: 0 }}
            exit={reduce ? { opacity: 0 } : { y: "100%" }}
            transition={{ duration: 0.36, ease: SHEET_EASE }}
            onClick={(e) => e.stopPropagation()}
            drag={reduce ? false : "y"}
            dragControls={drag}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.7 }}
            onDragEnd={onDragEnd}
          >
            <div
              className="flex shrink-0 cursor-grab touch-none justify-center pt-2 pb-1 desktop:hidden"
              onPointerDown={(e) => drag.start(e)}
              aria-hidden="true"
            >
              <div className="h-1 w-9 rounded-full bg-white/20" />
            </div>
            {(title || !hideClose) && (
              <div
                className="flex shrink-0 touch-none items-start justify-between gap-3 px-5 pt-2 desktop:touch-auto"
                onPointerDown={(e) => drag.start(e)}
              >
                <div className="min-w-0 pt-2">
                  {title && <h2 className="text-lg font-semibold leading-tight">{title}</h2>}
                  {description && <p className={cn("mt-1 text-sm text-text-muted", subtext ? "hidden md:block" : "")}>{description}</p>}
                </div>
                {!hideClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close"
                    className="-mr-2 hidden h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-muted pointer-fine:hover:text-foreground desktop:flex"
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
