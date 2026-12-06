"use client";

import { create } from "zustand";
import type { Celebration } from "@/lib/progress/celebrations";
import { onUserDataCleared } from "@/lib/store";

/** The chain waiting to be shown. Not persisted: claimed ids are what keep a celebration from showing twice. */
export const useCelebrationQueue = create<{ chain: Celebration[]; clear: () => void }>()((set) => ({
  chain: [],
  clear: () => set({ chain: [] }),
}));

export function showCelebrations(chain: Celebration[]) {
  useCelebrationQueue.setState({ chain });
}

// Signing out or deleting data drops any chain on screen, so its claims never land in another account.
onUserDataCleared(() => useCelebrationQueue.setState({ chain: [] }));
