"use client";

import { Check, Lock } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { UNLOCKS, unlockLabel, unlocksFor, type ThemeKey, type Unlock } from "@/lib/progress/unlocks";
import { useLook } from "@/components/look";
import { TrainerAvatar } from "@/components/trainer/trainer";
import { UnlockChest } from "@/components/rewards/reward-art";
import { cn } from "@/lib/utils";
import { SettingsGroup } from "./settings-row";

/** Swatch colours for the theme picker. Kept in step with the accent themes in globals.css. */
const SWATCH: Record<ThemeKey, string> = { mono: "#f2f3f5", teal: "#5eead4", amber: "#fcd34d", violet: "#c4b5fd", rose: "#fda4af" };

/** Cosmetic unlocks: accent themes and trainer outfits that levels open up, and the next one to earn. */
export function LookSection() {
  const { theme, outfit, xp } = useLook();
  const setLook = useAppStore((s) => s.setLook);
  const { next } = unlocksFor(xp);
  const pct = next ? Math.round(next.fraction * 100) : 100;
  return (
    <SettingsGroup
      id="look-title"
      title="Look"
      intro="Levels unlock accent themes and trainer outfits. They change how the app looks, never what you can train."
    >
      <div className="px-4 py-3.5">
        {next ? (
          <div className="flex items-center gap-3">
            <UnlockChest size={56} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="text-foreground">Next: {unlockLabel(next.unlock)}, level {next.unlock.level}</span>
                <span className="shrink-0 text-xs tabular-nums text-text-muted">{next.xpToGo} XP to go</span>
              </div>
              <div role="progressbar" aria-label={`Progress to the ${unlockLabel(next.unlock)}`} aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={pct} className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/[0.08]">
                <div className="h-full rounded-full bg-gradient-to-r from-[#a855f7] to-[#f5c542]" style={{ width: `${pct}%` }} />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <UnlockChest open size={56} />
            <p className="text-sm text-text-muted">Everything is unlocked.</p>
          </div>
        )}
      </div>
      <Picker label="Accent" kind="theme" level={xp.level} chosen={theme} onPick={(key) => setLook({ theme: key })}
        render={(u) => <span aria-hidden="true" className="h-8 w-8 rounded-full border border-white/20" style={{ background: SWATCH[u.key as ThemeKey] }} />} />
      <Picker label="Trainer outfit" kind="outfit" level={xp.level} chosen={outfit} onPick={(key) => setLook({ outfit: key })}
        render={(u) => <TrainerAvatar size={44} outfit={u.key} />} />
    </SettingsGroup>
  );
}

function Picker({ label, kind, level, chosen, onPick, render }: {
  label: string; kind: Unlock["kind"]; level: number; chosen: string;
  onPick: (key: string) => void; render: (u: Unlock) => React.ReactNode;
}) {
  return (
    <fieldset className="px-4 py-3.5">
      <legend className="float-left mb-3 text-[15px] text-foreground">{label}</legend>
      <div className="clear-both flex flex-wrap gap-2">
        {UNLOCKS.filter((u) => u.kind === kind).map((u) => {
          const open = u.level <= level, on = open && u.key === chosen;
          return (
            <button
              key={u.id}
              type="button"
              disabled={!open}
              aria-pressed={on}
              aria-label={open ? u.name : `${u.name}, unlocks at level ${u.level}`}
              onClick={() => onPick(u.key)}
              className={cn(
                "card-flat relative flex w-[76px] flex-col items-center gap-1.5 px-1 py-2.5 text-xs transition-colors",
                on ? "ring-2 ring-accent" : "pointer-fine:hover:bg-white/[0.04]",
                !open && "opacity-60",
              )}
            >
              <span className={cn("flex h-11 items-center justify-center", !open && "grayscale")}>{render(u)}</span>
              <span className={cn("truncate", on ? "text-foreground" : "text-text-muted")}>{open ? u.name : `Level ${u.level}`}</span>
              {on && <Check aria-hidden="true" size={12} className="absolute right-1.5 top-1.5 text-accent" />}
              {!open && <Lock aria-hidden="true" size={12} className="absolute right-1.5 top-1.5 text-text-muted" />}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
