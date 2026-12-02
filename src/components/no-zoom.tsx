"use client";

import { useEffect } from "react";

/** Blocks Safari's pinch-zoom gesture, which iOS can honor even with user-scalable=no. */
export function NoZoom() {
  useEffect(() => {
    const block = (e: Event) => e.preventDefault();
    const opts = { passive: false } as const;
    document.addEventListener("gesturestart", block, opts);
    document.addEventListener("gesturechange", block, opts);
    const multiTouch = (e: TouchEvent) => { if (e.touches.length > 1) e.preventDefault(); };
    document.addEventListener("touchmove", multiTouch, opts);
    return () => {
      document.removeEventListener("gesturestart", block);
      document.removeEventListener("gesturechange", block);
      document.removeEventListener("touchmove", multiTouch);
    };
  }, []);
  return null;
}
