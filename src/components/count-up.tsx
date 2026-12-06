"use client";

import { useEffect } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "framer-motion";

/**
 * A whole number that springs to its value: counts up from 0 on mount and
 * glides between values after. Reduced motion renders the plain number.
 */
export function CountUp({ value, className, from = 0 }: { value: number; className?: string; from?: number }) {
  const reduce = useReducedMotion();
  const raw = useMotionValue(reduce ? value : from);
  const sprung = useSpring(raw, { stiffness: 260, damping: 32, restDelta: 0.4 });
  const text = useTransform(sprung, (v) => String(Math.round(v)));

  useEffect(() => {
    raw.set(value);
  }, [raw, value]);

  if (reduce) return <span className={className}>{value}</span>;
  return <motion.span className={className}>{text}</motion.span>;
}
