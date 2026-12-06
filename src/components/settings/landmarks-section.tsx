"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { useAppStore, ALL_MUSCLE_GROUPS, type MuscleGroup, type VolumeLandmarks } from "@/lib/store";
import { VOLUME_DEFAULTS } from "@/lib/volume-defaults";
import { landmarksWithDefaults } from "@/lib/settings-logic";
import { useToast } from "@/components/toast";
import { Button, IconButton, Sheet } from "@/components/ui";
import { SettingsGroup, SettingsRow } from "./settings-row";
import { Term } from "@/components/trainer/trainer";
import type { ConceptId } from "@/lib/progress/curriculum";

const LANDMARKS: { key: keyof VolumeLandmarks; label: string; concept: ConceptId; full: string; shade: string }[] = [
  { key: "mv", label: "Keep", concept: "keep", full: "Enough to keep the muscle you have", shade: "bg-white/25" },
  { key: "mev", label: "Grow", concept: "grow", full: "The least that still builds muscle", shade: "bg-white/45" },
  { key: "mav", label: "Sweet spot", concept: "sweet-spot", full: "Where most people grow best", shade: "bg-white/70" },
  { key: "mrv", label: "Limit", concept: "limit", full: "The most you can recover from", shade: "bg-white" },
];

const same = (a: VolumeLandmarks, b: VolumeLandmarks) => a.mv === b.mv && a.mev === b.mev && a.mav === b.mav && a.mrv === b.mrv;

export function LandmarksSection() {
  const rawProfile = useAppStore((s) => s.profile);
  const updateVolumeLandmarks = useAppStore((s) => s.updateVolumeLandmarks);
  const resetToDefaults = useAppStore((s) => s.resetToDefaults);
  const { showToast } = useToast();
  const [editOpen, setEditOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  // The muscle stays set after the sheet closes so its content holds during the exit animation.
  const [muscle, setMuscle] = useState<MuscleGroup>(ALL_MUSCLE_GROUPS[0]);

  const trainingAge = rawProfile?.trainingAge ?? "intermediate";
  const profile = rawProfile ? { ...rawProfile, volumeLandmarks: landmarksWithDefaults(trainingAge, rawProfile.volumeLandmarks) } : null;
  const defaults = VOLUME_DEFAULTS[trainingAge];
  const isModified = (m: MuscleGroup) => !!profile && !same(profile.volumeLandmarks[m], defaults[m]);
  const anyModified = ALL_MUSCLE_GROUPS.some(isModified);

  const change = (key: keyof VolumeLandmarks, delta: number) => {
    if (!profile) return;
    const current = profile.volumeLandmarks[muscle];
    // Each number stays between its neighbours (Keep <= Grow <= Sweet spot <= Limit).
    // Out-of-order numbers would break the weekly set targets in a new training block.
    const lower = { mv: 0, mev: current.mv, mav: current.mev, mrv: current.mav };
    const upper = { mv: current.mev, mev: current.mav, mav: current.mrv, mrv: 40 };
    const next = Math.max(lower[key], Math.min(upper[key], current[key] + delta));
    updateVolumeLandmarks(muscle, { ...current, [key]: next });
  };

  const resetAll = () => {
    resetToDefaults();
    setResetOpen(false);
    showToast("Landmarks reset to defaults", "success");
  };

  const lm = profile?.volumeLandmarks[muscle];
  const maxVal = lm ? Math.max(lm.mrv + 4, 30) : 30;

  return (
    <SettingsGroup
      title="Volume landmarks"
      intro="Weekly sets per muscle. Adjust if you recover faster or slower than most."
      overlays={
        <>
          <Sheet
            open={editOpen && !!lm}
            onClose={() => setEditOpen(false)}
            title={muscle}
            description="Weekly sets"
            footer={
              <div className="space-y-2">
                {isModified(muscle) && (
                  <Button variant="ghost" block onClick={() => updateVolumeLandmarks(muscle, { ...defaults[muscle] })}>
                    <RotateCcw size={14} aria-hidden="true" />
                    Reset {muscle} to default
                  </Button>
                )}
                <Button block pill onClick={() => setEditOpen(false)}>
                  Done
                </Button>
              </div>
            }
          >
            {lm && (
              <div className="space-y-4">
                <div className="relative h-2 overflow-hidden rounded-full bg-white/[0.08]" aria-hidden="true">
                  {LANDMARKS.map((l, i) => {
                    const next = LANDMARKS[i + 1];
                    if (!next) return null;
                    return (
                      <div
                        key={l.key}
                        className={`absolute top-0 h-full ${l.shade} opacity-60`}
                        style={{ left: `${(lm[l.key] / maxVal) * 100}%`, width: `${((lm[next.key] - lm[l.key]) / maxVal) * 100}%` }}
                      />
                    );
                  })}
                </div>
                {LANDMARKS.map((l) => (
                  <div key={l.key} className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[15px]"><Term id={l.concept}>{l.label}</Term></p>
                      <p className="text-xs leading-snug text-text-muted">
                        {l.full}
                        {lm[l.key] !== defaults[muscle][l.key] && <span className="tabular-nums"> (default {defaults[muscle][l.key]})</span>}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <IconButton label={`Decrease ${l.label}`} onClick={() => change(l.key, -1)} className="text-lg">
                        −
                      </IconButton>
                      <span className="num-display w-9 text-center text-xl">{lm[l.key]}</span>
                      <IconButton label={`Increase ${l.label}`} onClick={() => change(l.key, 1)} className="text-lg">
                        +
                      </IconButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Sheet>

          <Sheet
            open={resetOpen}
            onClose={() => setResetOpen(false)}
            title="Reset all landmarks"
            description="Restores the defaults for your training experience"
            footer={
              <div className="grid grid-cols-2 gap-3">
                <Button variant="secondary" onClick={() => setResetOpen(false)}>
                  Cancel
                </Button>
                <Button pill onClick={resetAll}>
                  Reset all
                </Button>
              </div>
            }
          >
            <p className="text-sm text-text-muted">
              Every muscle&rsquo;s weekly set numbers return to the default for {trainingAge}. Your custom values will be discarded.
            </p>
          </Sheet>
        </>
      }
    >
      {profile ? (
        <>
          {ALL_MUSCLE_GROUPS.map((m) => {
            const v = profile.volumeLandmarks[m];
            return (
              <SettingsRow
                key={m}
                label={m}
                hint={isModified(m) ? "Edited" : undefined}
                onClick={() => {
                  setMuscle(m);
                  setEditOpen(true);
                }}
              >
                <span className="flex gap-2.5 tabular-nums">
                  {LANDMARKS.map((l) => (
                    <span key={l.key} className="flex flex-col items-center leading-tight">
                      <span className="text-sm text-foreground">{v[l.key]}</span>
                      <span className="text-[10px] text-text-muted">{l.label}</span>
                    </span>
                  ))}
                </span>
              </SettingsRow>
            );
          })}
          {anyModified && (
            <SettingsRow label="Reset all to defaults" onClick={() => setResetOpen(true)} />
          )}
        </>
      ) : (
        <p className="px-4 py-6 text-center text-sm text-text-muted">Complete your profile to set volume landmarks.</p>
      )}
    </SettingsGroup>
  );
}
