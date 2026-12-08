"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { animate, motion, useDragControls, useMotionValue, useReducedMotion, type PanInfo } from "framer-motion";
import { ChevronLeft } from "lucide-react";
import { spring } from "@/lib/motion";
import { normalizePath, previousPath } from "@/lib/app-routes";
import { cn } from "@/lib/utils";
import { IconButton } from "./button";

const BAR_HEIGHT = 52;
const EASE = [0.32, 0.72, 0, 1] as const;
/** How far (px) or how fast (px/s) a swipe from the left edge must go to count as back. */
const SWIPE_DISTANCE = 90;
const SWIPE_VELOCITY = 500;

export interface SubPageProps {
  title: ReactNode;
  /** Plain text for the small bar title and the back button's label when `title` is not a string. */
  titleText?: string;
  /** Where back goes when the lifter did not come from there (a deep link). */
  backHref?: string;
  /** Back for an in-page view (a detail over a list). Wins over backHref. */
  onBack?: () => void;
  /** An ember icon before the large title. */
  icon?: ReactNode;
  /** Actions on the right of the bar (an Explainer, a menu, a count). */
  trailing?: ReactNode;
  /** One line under the large title. */
  subtitle?: ReactNode;
  /** Slide in on mount. Off when a parent already animates the view. */
  enter?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * The one sub page frame: a sticky bar with the round back button (the small title fades in once the large one
 * scrolls away), the large title, then the page. On phones a swipe from the left edge drags the page away and goes
 * back, the iOS gesture a home-screen app does not get for free.
 */
export function SubPage({ title, titleText, backHref, onBack, icon, trailing, subtitle, enter = true, className, children }: SubPageProps) {
  const router = useRouter();
  const reduce = useReducedMotion() ?? false;
  const x = useMotionValue(0);
  const drag = useDragControls();
  const leaving = useRef(false);
  const [titleEl, setTitleEl] = useState<HTMLHeadingElement | null>(null);
  const [titleGone, setTitleGone] = useState(false);
  const label = titleText ?? (typeof title === "string" ? title : undefined);

  useEffect(() => {
    if (!titleEl) return;
    const io = new IntersectionObserver(([entry]) => setTitleGone(!entry.isIntersecting), {
      rootMargin: `-${BAR_HEIGHT}px 0px 0px 0px`,
    });
    io.observe(titleEl);
    return () => io.disconnect();
  }, [titleEl]);

  useEffect(() => {
    if (!enter || reduce) return;
    x.set(28);
    const a = animate(x, 0, spring.smooth);
    return () => a.stop();
  }, [enter, reduce, x]);

  function back() {
    if (onBack) return onBack();
    const target = backHref ? normalizePath(backHref) : null;
    // Came from the parent: pop history so the parent keeps its scroll. A deep link: replace, never stack a loop.
    if (!target || previousPath() === target) router.back();
    else router.replace(target);
  }

  function onDragEnd(_: unknown, info: PanInfo) {
    if (leaving.current) return;
    if (info.offset.x > SWIPE_DISTANCE || info.velocity.x > SWIPE_VELOCITY) {
      leaving.current = true;
      animate(x, window.innerWidth, { duration: 0.2, ease: EASE }).then(back);
    } else {
      animate(x, 0, spring.snappy);
    }
  }

  return (
    <>
      {!reduce && (
        <div
          aria-hidden="true"
          className="fixed inset-y-0 left-0 z-[var(--z-sticky)] w-4 touch-none desktop:hidden"
          onPointerDown={(e) => drag.start(e)}
        />
      )}
      <motion.div
        style={{ x }}
        initial={enter && !reduce ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.18 }}
        drag={reduce ? false : "x"}
        dragControls={drag}
        dragListener={false}
        dragDirectionLock
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={{ left: 0, right: 1 }}
        dragMomentum={false}
        onDragEnd={onDragEnd}
        className={cn("min-h-dvh", className)}
      >
        <div className="sticky top-0 z-[var(--z-sticky)] -mt-[env(safe-area-inset-top)] pt-[env(safe-area-inset-top)]">
          <motion.div
            aria-hidden="true"
            className="absolute inset-0 border-b border-white/[0.08] bg-background/70 backdrop-blur-xl backdrop-saturate-150"
            initial={false}
            animate={{ opacity: titleGone ? 1 : 0 }}
            transition={{ duration: reduce ? 0 : 0.18 }}
          />
          <div className="relative flex items-center gap-2 px-4" style={{ height: BAR_HEIGHT }}>
            <IconButton label={label ? `Back from ${label}` : "Back"} onClick={back}>
              <ChevronLeft size={20} aria-hidden="true" />
            </IconButton>
            <motion.p
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-16 truncate text-center text-base font-medium"
              initial={false}
              animate={{ opacity: titleGone ? 1 : 0, y: reduce || titleGone ? 0 : 6 }}
              transition={{ duration: reduce ? 0 : 0.2, ease: EASE }}
            >
              {label ?? title}
            </motion.p>
            {trailing && <div className="ml-auto flex items-center gap-1">{trailing}</div>}
          </div>
        </div>
        <div className="px-4 pb-4 pt-2">
          <h1 ref={setTitleEl} className="flex items-center gap-2 text-title font-normal leading-tight tracking-[-0.02em] [overflow-wrap:anywhere]">
            {icon}
            {title}
          </h1>
          {subtitle && <div className="mt-1.5 text-sm text-text-muted">{subtitle}</div>}
        </div>
        {children}
      </motion.div>
    </>
  );
}
