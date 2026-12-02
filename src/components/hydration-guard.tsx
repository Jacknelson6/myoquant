"use client";

import { type ReactNode } from "react";
import { useAppStore } from "@/lib/store";

interface HydrationGuardProps {
  children: ReactNode;
  fallback?: ReactNode;
}

export function HydrationGuard({ children, fallback }: HydrationGuardProps) {
  const hydrated = useAppStore((s) => s.hydrated);

  if (!hydrated) {
    return (
      fallback ?? (
        <div className="flex items-center justify-center min-h-[50vh]">
          <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" />
        </div>
      )
    );
  }

  return <>{children}</>;
}
