"use client";

import { usePathname } from "next/navigation";
import { useAppStore } from "@/lib/store";

const APP_ROUTES = ["/dashboard", "/mesocycle", "/workout", "/progress", "/settings"];

export function MainContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const activeWorkout = useAppStore((s) => s.activeWorkout);

  const isAppRoute = APP_ROUTES.some((r) => pathname?.startsWith(r));
  const isActiveWorkoutPage = activeWorkout && pathname?.startsWith("/workout");

  // Non-app routes (landing, auth, pricing) render full-width
  if (!isAppRoute) {
    return (
      <main className="safe-area-top min-h-screen">
        {children}
      </main>
    );
  }

  // Active workout: full screen on phones; on desktop it keeps the side nav and the same centred column as every page.
  if (isActiveWorkoutPage) {
    return (
      <main className="min-h-screen desktop:ml-60">
        <div className="desktop:mx-auto desktop:max-w-[640px]">{children}</div>
      </main>
    );
  }

  // App routes: mobile = full width, desktop = sidebar + centered card
  return (
    <main className="safe-area-top min-h-screen has-bottom-nav desktop:ml-60">
      {/* Desktop: centered content card with max-width */}
      <div className="desktop:max-w-[640px] desktop:mx-auto">
        {children}
      </div>
    </main>
  );
}
