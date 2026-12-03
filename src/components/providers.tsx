"use client";

import { useEffect } from "react";
import { MotionConfig } from "framer-motion";
import { ToastProvider } from "@/components/toast";
import { AuthProvider } from "@/lib/auth";
import { useAppStore } from "@/lib/store";
import { registerCustomExerciseLookup } from "@/lib/exercises";
import { CloudChanges } from "@/components/cloud-changes";
import { startOutboxLoop } from "@/lib/outbox";
import { captureInstallPrompt } from "@/lib/install";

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
      // Pointer already released — safe to ignore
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
          <InstallPromptCapture />
          <CloudChanges />
          {children}
        </ToastProvider>
      </AuthProvider>
    </MotionConfig>
  );
}
