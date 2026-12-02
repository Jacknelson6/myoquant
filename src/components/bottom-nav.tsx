"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Calendar, Dumbbell, BarChart3, Settings } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/lib/store";

const tabs = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/mesocycle", label: "Mesocycle", icon: Calendar },
  { href: "/workout", label: "Workout", icon: Dumbbell },
  { href: "/progress", label: "Progress", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings },
];

/**
 * Tuck the tab bar away while the user scrolls down through content, and
 * bring it back on any upward scroll, when scrolling pauses, or near the top
 * and bottom of the page. Trybe / iOS Safari style.
 */
function useScrollTuck(enabled: boolean) {
  const [tucked, setTucked] = useState(false);
  const last = useRef(0);
  const idle = useRef<number | undefined>(undefined);
  const frame = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!enabled) return;
    last.current = window.scrollY;
    const update = () => {
      frame.current = undefined;
      const y = window.scrollY;
      const dy = y - last.current;
      const nearTop = y < 48;
      const nearBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 24;
      if (nearTop || nearBottom || dy < -6) setTucked(false);
      else if (dy > 6) setTucked(true);
      if (Math.abs(dy) > 6) last.current = y;
      window.clearTimeout(idle.current);
      idle.current = window.setTimeout(() => setTucked(false), 1100);
    };
    const onScroll = () => {
      if (frame.current === undefined) frame.current = window.requestAnimationFrame(update);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(idle.current);
      if (frame.current !== undefined) window.cancelAnimationFrame(frame.current);
    };
  }, [enabled]);

  return enabled && tucked;
}

export function BottomNav() {
  const pathname = usePathname();
  // The live workout is a full-screen tool: no tab bar competing with Log.
  const inLiveWorkout = useAppStore((s) => !!s.activeWorkout) && pathname?.startsWith("/workout");

  const showOnRoutes = ["/dashboard", "/mesocycle", "/workout", "/progress", "/settings"];
  const isAppRoute = showOnRoutes.some((r) => pathname?.startsWith(r));
  const tucked = useScrollTuck(isAppRoute && !inLiveWorkout);
  if (!isAppRoute || inLiveWorkout) return null;

  // Highlight the tab whose route prefixes the current path so nested routes
  // (e.g. /mesocycle/[id]) keep their tab active. Guard "/" so it never
  // matches everything.
  const isTabActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname?.startsWith(`${href}/`);

  return (
    <nav
      aria-label="Main"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[var(--z-nav)] px-3 pb-[max(env(safe-area-inset-bottom),12px)] desktop:hidden"
    >
      <div
        className={cn(
          "mx-auto flex h-16 max-w-md items-stretch gap-1 glass rounded-[24px] p-1.5",
          "transition-[transform,opacity] duration-[420ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-opacity",
          tucked
            ? "pointer-events-none translate-y-[calc(100%+24px)] scale-[0.94] opacity-0 motion-reduce:translate-y-0 motion-reduce:scale-100"
            : "pointer-events-auto translate-y-0 scale-100 opacity-100"
        )}
      >
        {tabs.map((tab) => {
          const isActive = isTabActive(tab.href);
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "relative flex min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center gap-1 rounded-2xl",
                "text-xs font-medium transition-colors",
                isActive
                  ? "bg-white/[0.08] text-foreground"
                  : "text-text-muted pointer-fine:hover:text-foreground/80",
              )}
            >
              <Icon size={20} strokeWidth={isActive ? 2 : 1.6} className={cn(isActive && "text-accent-text")} />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
