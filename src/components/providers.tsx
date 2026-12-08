"use client";

import { useEffect } from "react";
import dynamic from "next/dynamic";
import { MotionConfig } from "framer-motion";
import { ToastProvider } from "@/components/toast";
import { AuthProvider } from "@/lib/auth";
import { flushPendingWorkoutSync, useAppStore } from "@/lib/store";
import { registerCustomExerciseLookup } from "@/lib/exercises";
import { CloudChanges } from "@/components/cloud-changes";
import { RecoverySync } from "@/components/recovery-sync";
import { startOutboxLoop } from "@/lib/outbox";
import { captureInstallPrompt } from "@/lib/install";

// Shown only after a session or for a lesson, so they load after the first paint instead of with every page.
const CelebrationChain = dynamic(() => import("@/components/celebrations/celebration-chain").then((m) => m.CelebrationChain), { ssr: false });
const LessonDrawerHost = dynamic(() => import("@/components/learn/lesson-drawer").then((m) => m.LessonDrawerHost), { ssr: false });

function CustomExerciseBridge() {
  const customExercises = useAppStore((s) => s.customExercises);

  useEffect(() => {
    registerCustomExerciseLookup((id) =>
      customExercises.find((e) => e.id === id)
    );
  }, [customExercises]);

  return null;
}

// Sends queued cloud writes on boot, when the browser is back online, and when
// the app becomes visible again.
function OutboxLoop() {
  useEffect(() => startOutboxLoop(), []);
  return null;
}

// A set logged right before the phone locks or the app is closed must not wait
// out the save debounce: queue it as soon as the page is hidden.
function WorkoutSyncFlush() {
  useEffect(() => {
    const onHidden = () => { if (document.visibilityState === "hidden") flushPendingWorkoutSync(); };
    window.addEventListener("pagehide", flushPendingWorkoutSync);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", flushPendingWorkoutSync);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, []);
  return null;
}

// Holds Chrome's install prompt for the home-screen walkthrough.
function InstallPromptCapture() {
  useEffect(() => captureInstallPrompt(), []);
  return null;
}

// Suppress harmless @dnd-kit pointer capture error
if (typeof window !== "undefined") {
  const origRelease = Element.prototype.releasePointerCapture;
  Element.prototype.releasePointerCapture = function (pointerId: number) {
    try {
      origRelease.call(this, pointerId);
    } catch {
      // Pointer already released: safe to ignore
    }
  };
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <ToastProvider>
          <CustomExerciseBridge />
          <OutboxLoop />
          <WorkoutSyncFlush />
          <InstallPromptCapture />
          <CloudChanges />
          <RecoverySync />
          {children}
          <CelebrationChain />
          <LessonDrawerHost />
        </ToastProvider>
      </AuthProvider>
    </MotionConfig>
  );
}
