"use client";

import { useState } from "react";
import { useAppStore, type Goal, type TrainingAge, type UserProfile } from "@/lib/store";
import { Button, Segmented, Sheet } from "@/components/ui";
import { useToast } from "@/components/toast";
import { nameSaveResult } from "@/lib/settings-logic";
import { SettingsGroup, SettingsRow } from "./settings-row";

type Field = "name" | "trainingAge" | "goal" | "dietPhase" | "days";
type Diet = UserProfile["dietPhase"];

const AGE: { value: TrainingAge; label: string }[] = [
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
];
const GOAL: { value: Goal; label: string }[] = [
  { value: "hypertrophy", label: "Build muscle" },
  { value: "strength", label: "Get stronger" },
  { value: "maintenance", label: "Maintain" },
];
const DIET: { value: Diet; label: string }[] = [
  { value: "hypocaloric", label: "Cutting" },
  { value: "maintenance", label: "Maintaining" },
  { value: "hypercaloric", label: "Gaining" },
];
const DAYS = ["2", "3", "4", "5", "6"].map((d) => ({ value: d, label: d }));

const labelOf = <T extends string>(opts: { value: T; label: string }[], v: T | undefined) =>
  opts.find((o) => o.value === v)?.label ?? "Not set";

const SHEETS: Record<Field, { title: string; description?: string }> = {
  name: { title: "Name" },
  trainingAge: { title: "Training experience", description: "How long you have trained with real structure" },
  goal: { title: "Goal", description: "What your training is built around" },
  dietPhase: { title: "Eating phase", description: "Where your calories are right now" },
  days: { title: "Training days", description: "Days a week you can train" },
};

export function ProfileSection() {
  const profile = useAppStore((s) => s.profile);
  const updateProfile = useAppStore((s) => s.updateProfile);
  const updateDietPhase = useAppStore((s) => s.updateDietPhase);
  const [open, setOpen] = useState(false);
  const [field, setField] = useState<Field>("name");
  const [nameDraft, setNameDraft] = useState("");
  const { showToast } = useToast();

  const show = (f: Field) => {
    if (f === "name") setNameDraft(profile?.name ?? "");
    setField(f);
    setOpen(true);
  };
  const close = () => setOpen(false);
  const pick = (apply: () => void) => {
    apply();
    close();
  };
  const saveName = () => {
    const result = nameSaveResult(nameDraft);
    if (!result.ok) {
      showToast(result.error, "error");
      return;
    }
    updateProfile({ name: result.name });
    close();
  };

  const meta = SHEETS[field];
  return (
    <SettingsGroup
      title="Profile"
      overlays={
        <Sheet
          open={open}
          onClose={close}
          title={meta.title}
          description={meta.description}
          footer={
            field === "name" ? (
              <Button block onClick={saveName}>
                Save
              </Button>
            ) : undefined
          }
        >
          {field === "name" && (
            <input
              autoFocus
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && saveName()}
              aria-label="Your name"
              maxLength={60}
              placeholder="Your name"
              className="rp-input min-h-[48px] w-full rounded-xl px-4 text-base"
            />
          )}
          {field === "trainingAge" && (
            <Segmented id="age" label="Training experience" value={profile?.trainingAge ?? "intermediate"} options={AGE} onChange={(v) => pick(() => updateProfile({ trainingAge: v }))} />
          )}
          {field === "goal" && (
            <Segmented id="goal" label="Goal" value={profile?.goal ?? "hypertrophy"} options={GOAL} onChange={(v) => pick(() => updateProfile({ goal: v }))} />
          )}
          {field === "dietPhase" && (
            <Segmented id="diet" label="Eating phase" value={profile?.dietPhase ?? "maintenance"} options={DIET} onChange={(v) => pick(() => updateDietPhase(v))} />
          )}
          {field === "days" && (
            <Segmented id="days" label="Training days" value={String(profile?.availableDays ?? 4)} options={DAYS} onChange={(v) => pick(() => updateProfile({ availableDays: Number(v) }))} />
          )}
        </Sheet>
      }
    >
      <SettingsRow label="Name" value={profile?.name || "Not set"} onClick={() => show("name")} />
      <SettingsRow label="Training experience" value={labelOf(AGE, profile?.trainingAge)} onClick={() => show("trainingAge")} />
      <SettingsRow label="Goal" value={labelOf(GOAL, profile?.goal)} onClick={() => show("goal")} />
      <SettingsRow label="Eating phase" value={labelOf(DIET, profile?.dietPhase)} onClick={() => show("dietPhase")} />
      <SettingsRow label="Training days" value={profile ? `${profile.availableDays} a week` : "Not set"} onClick={() => show("days")} />
    </SettingsGroup>
  );
}
