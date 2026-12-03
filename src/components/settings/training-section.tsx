"use client";

import { useAppStore, type WeightUnit } from "@/lib/store";
import { autoProgressionOn } from "@/lib/training/types";
import { Segmented } from "@/components/ui";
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

/** Weight unit and automatic progression: the two switches that change how training looks. */
export function TrainingSection() {
  const unit = useAppStore((s) => s.profile?.weightUnit ?? "kg");
  const updateWeightUnit = useAppStore((s) => s.updateWeightUnit);
  const on = useAppStore((s) => autoProgressionOn(s.profile));
  const updateAutoProgression = useAppStore((s) => s.updateAutoProgression);
  return (
    <SettingsGroup title="Training">
      <SettingsRow label="Weight">
        <Segmented id="weight-unit" label="Weight unit" value={unit} onChange={updateWeightUnit} options={UNITS} className="w-28" />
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
    </SettingsGroup>
  );
}
