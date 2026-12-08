"use client";

import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui";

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
      <div className="flex h-16 w-16 items-center justify-center rounded-[16px] bg-danger/10 mb-6">
        <AlertTriangle size={32} className="text-danger" />
      </div>
      <h1 className="text-xl font-bold mb-2">Something went wrong</h1>
      <p className="text-sm text-text-muted mb-6 max-w-xs">
        An unexpected error occurred. Your data is safe.
      </p>
      <Button onClick={reset} className="px-8">
        Try again
      </Button>
    </div>
  );
}
