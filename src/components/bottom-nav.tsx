"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Calendar, Dumbbell, BarChart3, Settings } from "lucide-react";
import { cn } from "@/lib/utils";

const tabs = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/mesocycle", label: "Mesocycle", icon: Calendar },
  { href: "/workout", label: "Workout", icon: Dumbbell },
  { href: "/progress", label: "Progress", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function BottomNav() {
  const pathname = usePathname();
  // Always shown on app routes, including during a live workout (the workout dock sits just above it).
  // It stays put while scrolling, like a native tab bar: hiding it on scroll fought iOS momentum scrolling.
  const showOnRoutes = ["/dashboard", "/mesocycle", "/workout", "/progress", "/settings"];
  const isAppRoute = showOnRoutes.some((r) => pathname?.startsWith(r));
  if (!isAppRoute) return null;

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
      <div className="pointer-events-auto mx-auto flex h-16 max-w-md items-stretch gap-1 glass rounded-[24px] p-1.5">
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
