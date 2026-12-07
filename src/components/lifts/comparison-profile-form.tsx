"use client";

import { useState } from "react";
import { useAppStore, type ProfileSex } from "@/lib/store";
import { DEFAULT_WEIGHT_UNIT, birthYearSaveResult, bodyweightSaveResult } from "@/lib/settings-logic";
import { Button, Segmented } from "@/components/ui";

export const SEX_OPTIONS: { value: ProfileSex; label: string }[] = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "unspecified", label: "Prefer not to say" },
];

/**
 * Bodyweight, sex and birth year, used only to compare lifts with others. Shared by the lift detail prompt and
 * Settings, so both save the same way (one outbox write through `updateComparisonProfile`).
 */
export function ComparisonProfileForm({ onSaved, year }: { onSaved?: () => void; year: number }) {
  const profile = useAppStore((s) => s.profile);
  const update = useAppStore((s) => s.updateComparisonProfile);
  const unit = profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT;
  const [bodyweight, setBodyweight] = useState(profile?.bodyweight ? String(profile.bodyweight) : "");
  const [sex, setSex] = useState<ProfileSex | undefined>(profile?.sex);
  const [birthYear, setBirthYear] = useState(profile?.birthYear ? String(profile.birthYear) : "");
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    const bw = bodyweightSaveResult(bodyweight, unit);
    if (!bw.ok) return setError(bw.error);
    const by = birthYearSaveResult(birthYear, year);
    if (!by.ok) return setError(by.error);
    setError(null);
    update({ bodyweight: bw.value, sex, birthYear: by.value });
    onSaved?.();
  };

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="mb-1.5 block text-xs text-text-muted">Bodyweight</span>
        <span className="relative block">
          <input
            type="text"
            inputMode="decimal"
            enterKeyHint="next"
            value={bodyweight}
            onChange={(e) => setBodyweight(e.target.value)}
            placeholder={unit === "lbs" ? "180" : "80"}
            className="rp-input min-h-[48px] w-full rounded-[16px] px-4 pr-12 text-base tabular-nums"
          />
          <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-text-muted">{unit}</span>
        </span>
      </label>
      <div>
        <span className="mb-1.5 block text-xs text-text-muted">Sex, for strength standards only</span>
        <Segmented id="compare-sex" label="Sex" value={sex ?? ("" as ProfileSex)} options={SEX_OPTIONS} onChange={setSex} />
      </div>
      <label className="block">
        <span className="mb-1.5 block text-xs text-text-muted">Birth year</span>
        <input
          type="text"
          inputMode="numeric"
          enterKeyHint="done"
          maxLength={4}
          value={birthYear}
          onChange={(e) => setBirthYear(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
          placeholder="1995"
          className="rp-input min-h-[48px] w-full rounded-[16px] px-4 text-base tabular-nums"
        />
      </label>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Button block onClick={save}>Save</Button>
    </div>
  );
}
