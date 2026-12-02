"use client";

import { useAppStore, type WeightUnit } from "@/lib/store";
import { Segmented } from "@/components/ui";
import { SettingsGroup, SettingsRow } from "./settings-row";

const UNITS: { value: WeightUnit; label: string }[] = [
  { value: "kg", label: "kg" },
  { value: "lbs", label: "lbs" },
];

export function UnitsSection() {
  const unit = useAppStore((s) => s.profile?.weightUnit ?? "kg");
  const updateWeightUnit = useAppStore((s) => s.updateWeightUnit);
  return (
    <SettingsGroup title="Units">
      <SettingsRow label="Weight">
        <Segmented id="weight-unit" label="Weight unit" value={unit} onChange={updateWeightUnit} options={UNITS} className="w-36" />
      </SettingsRow>
    </SettingsGroup>
  );
}
