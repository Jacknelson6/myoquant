"use client";

import { useMemo, useState } from "react";
import { useAppStore, type TrainingAge, type UserProfile } from "@/lib/store";
import { Button, Segmented, Sheet } from "@/components/ui";
import { useToast } from "@/components/toast";
import { nameSaveResult } from "@/lib/settings-logic";
import { PROFILE_NOTES_MAX, workoutNotes } from "@/lib/training/notes";
import { GOAL_LABELS, goalsOf } from "@/lib/training/goals";
import { SettingsGroup, SettingsRow } from "./settings-row";
import { GoalsEditor } from "./goals-editor";
import { ComparisonProfileForm, SEX_OPTIONS } from "@/components/lifts/comparison-profile-form";

type Field = "name" | "trainingAge" | "goal" | "dietPhase" | "days" | "notes" | "compare";
type Diet = UserProfile["dietPhase"];

const AGE: { value: TrainingAge; label: string }[] = [
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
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
  trainingAge: { title: "Training experience" },
  goal: { title: "Goals", description: "Most important first" },
  dietPhase: { title: "Eating phase" },
  days: { title: "Training days" },
  notes: { title: "Notes" },
  compare: { title: "Body and age", description: "Only used to compare your lifts with lifters like you" },
};

export function ProfileSection() {
  const profile = useAppStore((s) => s.profile);
  const updateProfile = useAppStore((s) => s.updateProfile);
  const updateDietPhase = useAppStore((s) => s.updateDietPhase);
  const updateProfileNotes = useAppStore((s) => s.updateProfileNotes);
  const updateGoals = useAppStore((s) => s.updateGoals);
  const goals = goalsOf(profile);
  const mesocycles = useAppStore((s) => s.mesocycles);
  const pastNotes = useMemo(() => workoutNotes(mesocycles), [mesocycles]);
  const [notesDraft, setNotesDraft] = useState("");
  const [open, setOpen] = useState(false);
  const [field, setField] = useState<Field>("name");
  const [nameDraft, setNameDraft] = useState("");
  const { showToast } = useToast();

  const show = (f: Field) => {
    if (f === "name") setNameDraft(profile?.name ?? "");
    if (f === "notes") setNotesDraft(profile?.notes ?? "");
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
  const saveNotes = () => {
    updateProfileNotes(notesDraft);
    close();
  };

  const meta = SHEETS[field];
  return (
    <SettingsGroup
      title="Profile"
      icon="notes"
      overlays={
        <Sheet
          open={open}
          onClose={close}
          title={meta.title}
          description={meta.description}
          footer={
            field === "name" || field === "notes" ? (
              <Button block onClick={field === "name" ? saveName : saveNotes}>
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
              className="rp-input min-h-[48px] w-full rounded-[16px] px-4 text-base"
            />
          )}
          {field === "trainingAge" && (
            <Segmented id="age" label="Training experience" value={profile?.trainingAge ?? "intermediate"} options={AGE} onChange={(v) => pick(() => updateProfile({ trainingAge: v }))} />
          )}
          {field === "goal" && (
            <GoalsEditor goals={goals} onChange={updateGoals} />
          )}
          {field === "dietPhase" && (
            <Segmented id="diet" label="Eating phase" value={profile?.dietPhase ?? "maintenance"} options={DIET} onChange={(v) => pick(() => updateDietPhase(v))} />
          )}
          {field === "days" && (
            <Segmented id="days" label="Training days" value={String(profile?.availableDays ?? 4)} options={DAYS} onChange={(v) => pick(() => updateProfile({ availableDays: Number(v) }))} />
          )}
          {field === "notes" && (
            <div className="space-y-5">
              <textarea
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                aria-label="About me"
                maxLength={PROFILE_NOTES_MAX}
                rows={5}
                placeholder="Injuries, preferences, equipment, schedule"
                className="rp-input w-full resize-none rounded-[16px] px-4 py-3 text-base leading-relaxed"
              />
              {pastNotes.length > 0 && (
                <section aria-labelledby="past-notes">
                  <h3 id="past-notes" className="mb-1 text-sm text-text-muted">
                    Workout notes
                  </h3>
                  <ul className="divide-y divide-white/[0.08]">
                    {pastNotes.map((note) => (
                      <li key={`${note.mesocycleId}:${note.at}`} className="py-3">
                        <div className="mb-1 flex items-baseline justify-between gap-2">
                          <span className="line-clamp-1 text-sm" title={note.dayName}>{note.dayName}</span>
                          <span className="shrink-0 text-xs text-text-muted">
                            {new Date(note.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                          </span>
                        </div>
                        <p className="whitespace-pre-line text-sm text-text-muted">{note.notes}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
          {field === "compare" && open && <ComparisonProfileForm year={new Date().getFullYear()} onSaved={close} />}
        </Sheet>
      }
    >
      <SettingsRow label="Name" value={profile?.name || "Not set"} onClick={() => show("name")} />
      <SettingsRow label="Training experience" value={labelOf(AGE, profile?.trainingAge)} onClick={() => show("trainingAge")} />
      <SettingsRow label="Goals" value={profile ? `${GOAL_LABELS[goals[0]]}${goals.length > 1 ? ` +${goals.length - 1}` : ""}` : "Not set"} onClick={() => show("goal")} />
      <SettingsRow label="Eating phase" value={labelOf(DIET, profile?.dietPhase)} onClick={() => show("dietPhase")} />
      <SettingsRow label="Training days" value={profile ? `${profile.availableDays} a week` : "Not set"} onClick={() => show("days")} />
      <SettingsRow label="Bodyweight" value={profile?.bodyweight ? `${profile.bodyweight} ${profile.weightUnit}` : "Not set"} onClick={() => show("compare")} />
      <SettingsRow label="Sex" value={labelOf(SEX_OPTIONS, profile?.sex)} onClick={() => show("compare")} />
      <SettingsRow label="Birth year" value={profile?.birthYear ? String(profile.birthYear) : "Not set"} onClick={() => show("compare")} />
      <SettingsRow label="Notes" value={profile?.notes ? "Added" : "None"} onClick={() => show("notes")} />
    </SettingsGroup>
  );
}
