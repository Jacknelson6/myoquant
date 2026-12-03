"use client";

import { useSyncExternalStore } from "react";
import { isSupabaseConfigured } from "./supabase";

/**
 * Local-only mode: use the app without an account. Training data lives in this
 * browser's IndexedDB (the same persisted store signed-in users have), nothing is
 * sent anywhere, and the outbox stays empty because there is no user to write for.
 *
 * A build without Supabase settings (a free static self-host) is always local-only.
 * Creating an account later claims the local data (see reconcileOnSignIn in auth.tsx).
 */

const KEY = "myoquant:local-mode";
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function isLocalMode(): boolean {
  if (!isSupabaseConfigured) return true;
  try {
    return window.localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

export function enterLocalMode() {
  try {
    window.localStorage.setItem(KEY, "on");
  } catch {
    // Storage blocked: the app still works this visit, it just won't remember the choice.
  }
  // Ask the browser not to evict the data under storage pressure. Installed PWAs get this by default.
  void navigator.storage?.persist?.().catch(() => false);
  notify();
}

/** Called once an account exists: from then on the data is the account's. */
export function leaveLocalMode() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
  notify();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useLocalMode() {
  return useSyncExternalStore(subscribe, isLocalMode, () => false);
}
