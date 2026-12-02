"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Calendar, Dumbbell, BarChart3, User } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { MyoquantMark } from "@/components/brand";
import { cn } from "@/lib/utils";

// Same order as the phone tab bar.
const mainTabs = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/mesocycle", label: "Mesocycles", icon: Calendar },
  { href: "/workout", label: "Workout", icon: Dumbbell },
  { href: "/progress", label: "Progress", icon: BarChart3 },
];

const bottomTabs = [
  { href: "/settings", label: "Settings", icon: User },
];

function itemClass(isActive: boolean) {
  return cn(
    "flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors",
    isActive
      ? "bg-white/[0.1] text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
      : "text-text-muted hover:bg-white/[0.05] hover:text-foreground"
  );
}

export function SideNav() {
  const pathname = usePathname();
  const activeWorkout = useAppStore((s) => s.activeWorkout);

  const showOnRoutes = ["/dashboard", "/mesocycle", "/workout", "/progress", "/settings"];
  const isAppRoute = showOnRoutes.some((r) => pathname?.startsWith(r));
  if (!isAppRoute) return null;

  // Prefix-aware so nested routes (e.g. /mesocycle/[id]) keep their item active.
  const isTabActive = (href: string) =>
    pathname === href || pathname?.startsWith(`${href}/`);

  return (
    <aside className={cn(
      "hidden desktop:flex fixed left-0 top-0 bottom-0 w-60 flex-col border-r border-white/[0.06] bg-[#111214] z-[var(--z-nav)]",
      activeWorkout && pathname?.startsWith("/workout") && "opacity-0 pointer-events-none"
    )}>
      {/* Logo */}
      <div className="px-5 pt-6 pb-8">
        <div className="flex items-center gap-2.5">
          <MyoquantMark size={24} />
          <span className="text-[15px] tracking-tight">
            <span className="font-medium text-foreground">myoquant</span>
          </span>
        </div>
      </div>

      {/* Main navigation */}
      <nav className="flex-1 px-3 space-y-0.5">
        {mainTabs.map((tab) => {
          const isActive = isTabActive(tab.href);
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={isActive ? "page" : undefined}
              className={itemClass(isActive)}
            >
              <Icon size={18} strokeWidth={isActive ? 2 : 1.5} className={cn(isActive && "text-foreground")} />
              {tab.label}
            </Link>
          );
        })}
      </nav>

      {/* Bottom section */}
      <div className="px-3 pb-6 space-y-0.5 border-t border-white/[0.06] pt-4 mt-4">
        {bottomTabs.map((tab) => {
          const isActive = isTabActive(tab.href);
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={isActive ? "page" : undefined}
              className={itemClass(isActive)}
            >
              <Icon size={18} strokeWidth={isActive ? 2 : 1.5} className={cn(isActive && "text-foreground")} />
              {tab.label}
            </Link>
          );
        })}
        <p className="text-xs text-text-muted px-3 pt-3">Myoquant v0.1</p>
      </div>
    </aside>
  );
}
