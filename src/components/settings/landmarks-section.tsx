"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { useAppStore, ALL_MUSCLE_GROUPS, type MuscleGroup, type VolumeLandmarks } from "@/lib/store";
import { VOLUME_DEFAULTS } from "@/lib/volume-defaults";
import { lifterOverrides } from "@/lib/training/landmarks";
import { useAutomaticLandmarks } from "@/components/use-landmarks";
import { useToast } from "@/components/toast";
import { Button, EmptyState, IconButton, Sheet } from "@/components/ui";
import { EmberIcon } from "@/components/rewards/ember-icon";
import { SettingsGroup, SettingsRow } from "./settings-row";

const LANDMARKS: { key: keyof VolumeLandmarks; label: string; full: string; shade: string }[] = [
  { key: "mv", label: "Keep", full: "Enough to keep the muscle you have", shade: "bg-white/25" },
  { key: "mev", label: "Grow", full: "The least that still builds muscle", shade: "bg-white/45" },
  { key: "mav", label: "Sweet spot", full: "Where most people grow best", shade: "bg-white/70" },
  { key: "mrv", label: "Limit", full: "The most you can recover from", shade: "bg-white" },
];

/**
 * Settings > Advanced > Volume landmarks: open by default on the Advanced page. Untouched muscles show the automatic numbers
 * (experience plus what training has shown); editing one makes it an override, which wins until it is reset.
 */
export function LandmarksSection() {
  const rawProfile = useAppStore((s) => s.profile);
  const updateVolumeLandmarks = useAppStore((s) => s.updateVolumeLandmarks);
  const resetToDefaults = useAppStore((s) => s.resetToDefaults);
  const { showToast } = useToast();
  const [editOpen, setEditOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const automatic = useAutomaticLandmarks();
  // The muscle stays set after the sheet closes so its content holds during the exit animation.
  const [muscle, setMuscle] = useState<MuscleGroup>(ALL_MUSCLE_GROUPS[0]);

  const trainingAge = rawProfile?.trainingAge ?? "intermediate";
  const overrides = rawProfile ? lifterOverrides(rawProfile) : {};
  const profile = rawProfile && automatic ? { ...rawProfile, volumeLandmarks: { ...automatic, ...overrides } } : null;
  const defaults = automatic ?? VOLUME_DEFAULTS[trainingAge];
  const isModified = (m: MuscleGroup) => !!overrides[m];
  const modifiedCount = ALL_MUSCLE_GROUPS.filter(isModified).length;
  const anyModified = modifiedCount > 0;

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
    showToast("Landmarks are automatic again", "success");
  };

  const lm = profile?.volumeLandmarks[muscle];
  const maxVal = lm ? Math.max(lm.mrv + 4, 30) : 30;

  return (
    <SettingsGroup
      title="Volume landmarks"
      icon="sweet-spot"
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
                  <Button variant="ghost" block onClick={() => updateVolumeLandmarks(muscle, { ...VOLUME_DEFAULTS[trainingAge][muscle] })}>
                    <RotateCcw size={14} aria-hidden="true" />
                    Make {muscle} automatic
                  </Button>
                )}
                <Button block onClick={() => setEditOpen(false)}>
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
                      <p className="text-base">{l.label}</p>
                      <p className="text-xs leading-snug text-text-muted">
                        {l.full}
                        {lm[l.key] !== defaults[muscle][l.key] && <span className="tabular-nums"> (auto {defaults[muscle][l.key]})</span>}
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
            title="Make all automatic"
            description="Removes your edits from every muscle"
            footer={
              <div className="grid grid-cols-2 gap-3">
                <Button variant="secondary" onClick={() => setResetOpen(false)}>
                  Cancel
                </Button>
                <Button onClick={resetAll}>
                  Reset all
                </Button>
              </div>
            }
          >
            <p className="text-sm text-text-muted">
              Every muscle goes back to numbers set by your experience and your training. Your edited values will be discarded.
            </p>
          </Sheet>
        </>
      }
    >
      <SettingsRow
        label="Volume landmarks"
        value={!profile ? undefined : anyModified ? `${modifiedCount} edited` : "Automatic"}
        onClick={() => setExpanded((e) => !e)}
        expanded={expanded}
      />
      {expanded && (profile ? (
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
                      <span className="text-3xs text-text-muted">{l.label}</span>
                    </span>
                  ))}
                </span>
              </SettingsRow>
            );
          })}
          {anyModified && (
            <SettingsRow label="Make all automatic" onClick={() => setResetOpen(true)} />
          )}
        </>
      ) : (
        <EmptyState bare art={<EmberIcon name="sweet-spot" size={36} />} title="Complete your profile first" body="Your volume landmarks come from your profile." />
      ))}
    </SettingsGroup>
  );
}
