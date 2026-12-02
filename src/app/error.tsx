"use client";

import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("App error:", error);
  }, [error]);

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] px-6 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-danger/10 mb-6">
        <AlertTriangle size={32} className="text-danger" />
      </div>
      <h1 className="text-xl font-bold mb-2">Something went wrong</h1>
      <p className="text-sm text-text-muted mb-6 max-w-xs">
        An unexpected error occurred. Your data is safe.
      </p>
      <button
        onClick={reset}
        className="h-12 px-8 rounded-xl bg-accent text-background font-semibold text-sm active:scale-[0.98] transition-transform"
      >
        Try again
      </button>
    </div>
  );
}
