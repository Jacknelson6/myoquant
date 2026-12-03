"use client";

import { useAppStore } from "@/lib/store";
import { autoProgressionOn } from "@/lib/training/types";
import { Segmented } from "@/components/ui";
import { SettingsGroup, SettingsRow } from "./settings-row";

type Mode = "on" | "off";
const MODES: { value: Mode; label: string }[] = [
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
];

export function ProgressionSection() {
  const on = useAppStore((s) => autoProgressionOn(s.profile));
  const updateAutoProgression = useAppStore((s) => s.updateAutoProgression);
  return (
    <SettingsGroup title="Progression">
      <SettingsRow
        label="Automatic progression"
        hint={on
          ? "The app adjusts your weight, reps and weekly sets from how each workout went."
          : "Fixed numbers. Each workout repeats your last weight and reps, sets stay as planned, and there is no soreness check-in."}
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
