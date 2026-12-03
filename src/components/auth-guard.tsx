"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { isLocalMode, useLocalMode } from "@/lib/local-mode";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const local = useLocalMode();
  const router = useRouter();

  // Auth always resolves `loading` (getSession reads the local session even offline,
  // so a returning user stays signed in). Only redirect once it's definitively settled
  // with no user and no local-only choice. isLocalMode() is read here, not `local`, because
  // the first client render still carries the server snapshot (false).
  useEffect(() => {
    if (!loading && !user && !isLocalMode()) {
      router.replace("/auth");
    }
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user && !local) return null;

  return <>{children}</>;
}
