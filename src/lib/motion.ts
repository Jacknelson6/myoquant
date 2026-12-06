// Shared spring configs and animation variants for consistent motion throughout the app. Every preset moves only
// transform and opacity (tests/motion.test.ts); MotionConfig reducedMotion="user" drops the transforms on request.
// Springs feel more natural than duration-based easing and handle interruption gracefully.

// ── Spring Configs ───────────────────────────────────────────────────────────

export const spring = {
  /** Buttons, toggles, small interactive elements */
  snappy: { type: "spring" as const, stiffness: 500, damping: 30 },
  /** Cards, panels, modals: the workhorse */
  smooth: { type: "spring" as const, stiffness: 300, damping: 25 },
  /** Page transitions, large elements */
  gentle: { type: "spring" as const, stiffness: 200, damping: 20 },
  /** Notifications, badges, celebratory moments */
  bouncy: { type: "spring" as const, stiffness: 400, damping: 15 },
};

// ── Shared Variants ──────────────────────────────────────────────────────────

/** Fade in + rise from below: the bread-and-butter entrance */
export const fadeRise = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 20 },
  transition: spring.smooth,
};

/** Slide from left: for headers, titles */
export const fadeSlide = {
  initial: { opacity: 0, x: -16 },
  animate: { opacity: 1, x: 0 },
  transition: spring.smooth,
};

/** Scale + fade: modals, popups, overlays */
export const scaleFade = {
  initial: { opacity: 0, scale: 0.95 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.95 },
  transition: spring.smooth,
};

/** Stagger container: wrap children in StaggerItem */
export const staggerContainer = (staggerDelay = 0.06, startDelay = 0.1) => ({
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: staggerDelay,
      delayChildren: startDelay,
    },
  },
});

/** Stagger child: used inside staggerContainer */
export const staggerItem = {
  hidden: { opacity: 0, y: 16 },
  visible: {
    opacity: 1,
    y: 0,
    transition: spring.smooth,
  },
};

/**
 * Expand/collapse for accordions: the content fades and settles into place while the space it takes opens at once.
 * Animating height would run layout every frame (and stall at the end of a collapse), so only opacity and a short
 * slide move. Under reduced motion the slide drops and it is a plain fade.
 */
const COLLAPSE_EASE = [0.32, 0.72, 0, 1] as const;
export const expandCollapse = {
  initial: { opacity: 0, y: -6 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.22, ease: COLLAPSE_EASE } },
  exit: { opacity: 0, y: -6, transition: { duration: 0.14, ease: COLLAPSE_EASE } },
};

/** Slide transitions: for multi-step wizards */
export const slideVariants = {
  enter: (dir: number) => ({
    x: dir > 0 ? 300 : -300,
    opacity: 0,
  }),
  center: { x: 0, opacity: 1 },
  exit: (dir: number) => ({
    x: dir > 0 ? -300 : 300,
    opacity: 0,
  }),
};

export const slideTransition = {
  type: "spring" as const,
  stiffness: 300,
  damping: 28,
};

// ── Micro-interaction presets ────────────────────────────────────────────────

/** Button press feedback */
export const tapScale = { whileTap: { scale: 0.97 }, transition: spring.snappy };

/** Smaller tap for icon buttons */
export const tapScaleSmall = { whileTap: { scale: 0.9 }, transition: spring.snappy };

/** Card hover lift effect */
export const cardHover = {
  whileHover: { y: -2, transition: spring.smooth },
  whileTap: { scale: 0.98, transition: spring.snappy },
};

/** Layout indicator spring (tabs, nav) */
export const layoutSpring = {
  type: "spring" as const,
  stiffness: 500,
  damping: 35,
};

/** Chevron rotation */
export const chevronRotate = (isOpen: boolean) => ({
  animate: { rotate: isOpen ? 180 : 0 },
  transition: spring.snappy,
});

/**
 * A progress bar's fill for `fraction` (0 to 1): the bar is full width (`w-full`) and slides in from the left, so only
 * transform moves. The track must clip it (`overflow-hidden`).
 */
export function barFill(fraction: number): { x: string } {
  const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  return { x: `${Math.round((f - 1) * 1000) / 10}%` };
}

// ── Toast animation ──────────────────────────────────────────────────────────

export const toastAnimation = {
  initial: { opacity: 0, y: -20, scale: 0.95 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -20, scale: 0.95 },
  transition: spring.bouncy,
};

// ── Overlay animation ────────────────────────────────────────────────────────

export const overlayFade = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.2 },
};

export const modalContent = {
  initial: { opacity: 0, scale: 0.93, y: 10 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.93, y: 10 },
  transition: spring.smooth,
};
