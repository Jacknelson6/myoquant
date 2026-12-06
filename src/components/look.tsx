"use client";

import { useEffect } from "react";
import { useAppStore } from "@/lib/store";
import type { Level } from "@/lib/progress/engine";
import { lookFor } from "@/lib/progress/unlocks";
import { useProgress } from "@/components/use-progress";

/** The accent theme and trainer outfit to show: the lifter's choice when unlocked, else the defaults. */
export function useLook(): { theme: string; outfit: string; xp: Level } {
  const choice = useAppStore((s) => s.progressSeen.look);
  const { total, level, intoLevel, toNextLevel } = useProgress().xp;
  return { ...lookFor(choice, level), xp: { total, level, intoLevel, toNextLevel } };
}

/** Puts the chosen accent theme on <html> (see the accent themes in globals.css). Mono needs no attribute. */
export function AccentTheme() {
  const { theme } = useLook();
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "mono") delete root.dataset.accent;
    else root.dataset.accent = theme;
  }, [theme]);
  return null;
}
