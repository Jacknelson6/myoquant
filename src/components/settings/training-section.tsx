"use client";

import { useAppStore, type WeightUnit } from "@/lib/store";
import { autoProgressionOn } from "@/lib/training/types";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Segmented, Sheet } from "@/components/ui";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";
import { SettingsGroup, SettingsRow } from "./settings-row";

const UNITS: { value: WeightUnit; label: string }[] = [
  { value: "kg", label: "kg" },
  { value: "lbs", label: "lbs" },
];
type Mode = "on" | "off";
const MODES: { value: Mode; label: string }[] = [
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
];

/** Weight unit, automatic progression and the trainer: the switches that change how training looks. */
export function TrainingSection() {
  const unit = useAppStore((s) => s.profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT);
  const updateWeightUnit = useAppStore((s) => s.updateWeightUnit);
  const on = useAppStore((s) => autoProgressionOn(s.profile));
  const updateAutoProgression = useAppStore((s) => s.updateAutoProgression);
  const [pendingUnit, setPendingUnit] = useState<WeightUnit | null>(null);
  const tipsOn = useAppStore((s) => s.progressSeen.tips.on);
  const setTrainerTips = useAppStore((s) => s.setTrainerTips);
  const router = useRouter();
  return (
    <SettingsGroup
      title="Training"
      overlays={
        <Sheet
          open={pendingUnit !== null}
          onClose={() => setPendingUnit(null)}
          title={`Switch to ${pendingUnit ?? unit}?`}
          description="Your logged numbers stay as they are"
          footer={
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" onClick={() => setPendingUnit(null)}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  if (pendingUnit) updateWeightUnit(pendingUnit);
                  setPendingUnit(null);
                }}
              >
                Switch unit
              </Button>
            </div>
          }
        >
          <p className="text-sm text-text-muted">
            Past weights are not converted. A set logged as 100 will read as 100 {pendingUnit ?? unit}, not the same load in the new unit.
          </p>
        </Sheet>
      }
    >
      <SettingsRow label="Weight">
        <Segmented id="weight-unit" label="Weight unit" value={unit} onChange={(v) => v !== unit && setPendingUnit(v)} options={UNITS} className="w-28" />
      </SettingsRow>
      <SettingsRow
        label="Automatic progression"
        hint={on ? "Weights, reps and weekly sets adjust to how you're doing." : "Fixed numbers: each workout repeats your last weights and reps."}
      >
        <Segmented
          id="auto-progression"
          label="Automatic progression"
          value={on ? "on" : "off"}
          onChange={(mode: Mode) => updateAutoProgression(mode === "on")}
          options={MODES}
          className="w-28"
        />
      </SettingsRow>
      <SettingsRow
        label="Trainer tips"
        hint={tipsOn ? "The trainer teaches one thing at a time, when it first matters." : "No tips. Train in silence."}
      >
        <Segmented
          id="trainer-tips"
          label="Trainer tips"
          value={tipsOn ? "on" : "off"}
          onChange={(mode: Mode) => setTrainerTips(mode === "on")}
          options={MODES}
          className="w-28"
        />
      </SettingsRow>
      <SettingsRow label="Guidebook" hint="Every lesson the trainer has shown you" onClick={() => router.push("/guidebook")} />
    </SettingsGroup>
  );
}
