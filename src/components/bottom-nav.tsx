"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { EmberIcon } from "@/components/rewards/ember-icon";
import type { IconName } from "@/lib/progress/icons";
import { cn } from "@/lib/utils";

const tabs: { href: string; label: string; icon: IconName }[] = [
  { href: "/dashboard", label: "Home", icon: "home" },
  { href: "/mesocycle", label: "Plan", icon: "plan" },
  { href: "/workout", label: "Workout", icon: "workout" },
  { href: "/progress", label: "Progress", icon: "progress" },
  { href: "/settings", label: "Settings", icon: "settings" },
];

export function BottomNav() {
  const pathname = usePathname();
  const reduce = useReducedMotion();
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
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "relative flex min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center gap-1 rounded-[16px]",
                "text-xs font-medium transition-[color,transform] duration-150 active:scale-[0.94]",
                isActive ? "text-foreground" : "text-text-muted pointer-fine:hover:text-foreground/80",
              )}
            >
              {/* One glass lens that slides between tabs, like the iOS tab bar. */}
              {isActive && (
                <motion.span
                  layoutId="nav-lens"
                  aria-hidden="true"
                  className="nav-lens absolute inset-0 rounded-[16px]"
                  transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38, mass: 0.9 }}
                />
              )}
              {/* Ember art: lit on the current tab, dimmed on the rest. */}
              <EmberIcon name={tab.icon} size={24} dim={!isActive} className="relative transition-[filter,opacity] duration-200" />
              <span className="relative">{tab.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
