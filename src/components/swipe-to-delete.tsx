"use client";

import { useState, useRef, useCallback } from "react";
import { motion, useMotionValue, useTransform, AnimatePresence } from "framer-motion";
import { Trash2 } from "lucide-react";

const DELETE_THRESHOLD = -80;

interface SwipeToDeleteProps {
  children: React.ReactNode;
  onDelete: () => void;
  disabled?: boolean;
}

export function SwipeToDelete({ children, onDelete, disabled }: SwipeToDeleteProps) {
  const [isDeleting, setIsDeleting] = useState(false);
  const x = useMotionValue(0);
  const deleteOpacity = useTransform(x, [-120, -60, 0], [1, 0.6, 0]);
  const bgOpacity = useTransform(x, [-24, 0], [1, 0]);
  const deleteScale = useTransform(x, [-120, -60, 0], [1, 0.8, 0.5]);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleDragEnd = useCallback(
    (_: unknown, info: { offset: { x: number } }) => {
      if (info.offset.x < DELETE_THRESHOLD && !disabled) {
        setIsDeleting(true);
        onDelete();
      }
    },
    [onDelete, disabled]
  );

  if (disabled) {
    return <>{children}</>;
  }

  return (
    <div ref={containerRef} className="relative overflow-hidden rounded-sm">
      {/* Delete background revealed on swipe */}
      <motion.div
        aria-hidden="true"
        style={{ opacity: bgOpacity }}
        className="pointer-events-none absolute inset-0 flex items-center justify-end bg-red-500/20 rounded-sm"
      >
        <motion.div
          className="flex items-center gap-2 pr-5"
          style={{ opacity: deleteOpacity, scale: deleteScale }}
        >
          <Trash2 size={20} className="text-red-400" />
          <span className="text-sm font-semibold text-red-400">Delete</span>
        </motion.div>
      </motion.div>

      {/* Swipeable content */}
      <AnimatePresence>
        {!isDeleting && (
          <motion.div
            style={{ x }}
            drag="x"
            dragConstraints={{ left: -140, right: 0 }}
            dragElastic={{ left: 0.3, right: 0 }}
            onDragEnd={handleDragEnd}
            exit={{ x: -400, opacity: 0, height: 0, marginBottom: 0 }}
            transition={{ duration: 0.3 }}
            className="relative z-10 touch-pan-y bg-background"
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
