"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { useProgress } from "@/components/use-progress";
import { badgeSeenId } from "@/lib/progress/badges";
import { BadgeArt } from "./badge-art";

/** Progress page entry to the badge grid: the three most advanced badges, the count earned and any New. */
export function BadgesLink() {
  const opened = useAppStore((s) => s.progressSeen.opened);
  const { badges } = useProgress();
  const earned = badges.filter((b) => b.tier > 0);
  const fresh = earned.filter((b) => !opened.includes(badgeSeenId(b.id, b.tier))).length;
  const shown = [...badges].sort((a, b) => b.tier - a.tier || b.toNext - a.toNext).slice(0, 3);
  return (
    <Link href="/progress/badges" className="card flex items-center gap-3 px-4 py-3.5"
      aria-label={`Badges and records, ${earned.length} of ${badges.length} earned${fresh > 0 ? `, ${fresh} new` : ""}`}>
      {/* Stacked like a hand of tokens: each badge on its own dark disc, the best one on top. */}
      <span className="flex shrink-0 -space-x-4">
        {shown.map((b, i) => (
          <span
            key={b.id}
            style={{ zIndex: shown.length - i }}
            className="relative flex h-12 w-12 items-center justify-center rounded-full bg-[#1d1e22] ring-2 ring-[#141518]"
          >
            <BadgeArt id={b.id} tier={b.tier} size={40} />
          </span>
        ))}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-foreground">Badges and records</span>
        <span className="mt-0.5 block text-xs text-text-muted">{earned.length} of {badges.length} earned</span>
      </span>
      {fresh > 0 && <span className="new-tag">New</span>}
      <ChevronRight size={18} aria-hidden="true" className="text-text-muted" />
    </Link>
  );
}
