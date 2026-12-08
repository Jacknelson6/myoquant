"use client";

import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import { selectRestCheckin, useAppStore } from "@/lib/store";
import { getExerciseById } from "@/lib/exercises";
import { restEligibility, XP_TABLE } from "@/lib/progress/engine";
import { storeSnapshot } from "@/lib/review/snapshot";
import { ENERGY_LABELS, musclesForRestCheckin, SLEEP_LABELS, SORENESS_LABELS, type RestCheckinInput } from "@/lib/training/rest-checkin";
import { localDay } from "@/lib/training/recovery";
import type { EnergyRating, MuscleGroup, RecoveryCheckIn, SleepRating, Soreness } from "@/lib/training/types";
import { useNow } from "@/lib/use-now";
import { Button, Card, Segmented } from "@/components/ui";

const options = <T extends string | number>(labels: Record<T, string>) =>
  (Object.entries(labels) as [string, string][]).map(([value, label]) => ({ value, label }));
const SORENESS = options(SORENESS_LABELS), SLEEP = options(SLEEP_LABELS), ENERGY = options(ENERGY_LABELS);

/** One question as the kit's Segmented choice. Tapping the selected answer again clears it: every answer is optional. */
function Choice({ id, label, options, value, onChange }: {
  id: string; label: string; options: { value: string; label: string }[]; value: string | undefined; onChange: (v: string | undefined) => void;
}) {
  return (
    <div>
      <p className="mb-1.5 text-sm text-foreground/85">{label}</p>
      <Segmented id={`rest-${id}`} label={label} options={options} value={value} onChange={(v) => onChange(v === value ? undefined : v)} />
    </div>
  );
}

/**
 * The Rest day check-in on Today (spec #81): soreness for muscles trained in the last three days, sleep and energy,
 * one Save. Shown only on a rest-eligible day (restEligibility); on a must-train day only the workout shows.
 */
export function RestDayCard() {
  const now = useNow();
  const day = localDay(now);
  const profile = useAppStore((s) => s.profile);
  const mesocycles = useAppStore((s) => s.mesocycles);
  const customExercises = useAppStore((s) => s.customExercises);
  const saved = useAppStore(selectRestCheckin(day));
  const save = useAppStore((s) => s.saveRestCheckin);
  const time = now.getTime();
  const daySchedule = useAppStore((s) => s.daySchedule);
  // With Training days set, every unscheduled day is a rest day; without them, any day the week can spare.
  const today = useMemo(() => restEligibility(storeSnapshot({ profile, mesocycles, customExercises,
    favoriteExercises: [], customSplits: [], onboardingComplete: true, activeWorkout: null, daySchedule }), time),
  // Re-derived when Sessions or Training days change or the day rolls over, not on every clock tick.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [profile, mesocycles, customExercises, daySchedule, day]);
  const muscles = useMemo(() => musclesForRestCheckin(mesocycles, time, getExerciseById),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mesocycles, day]);

  const [editing, setEditing] = useState(false);
  const [resting, setResting] = useState(false);
  const [draft, setDraft] = useState<RestCheckinInput | null>(null);
  // A rest day, a skipped day (it still counts as recovery), or a saved check-in. On a flexible day the workout leads
  // and the check-in waits behind one quiet "Resting today?" row, so a training day never opens with rest questions.
  const eligible = (today.restEligible && !today.flexible) || today.dayOffToday || resting;
  if (!saved && today.flexible && !resting) {
    return (
      <Card as="section" className="flex items-center justify-between gap-3 p-4">
        <p className="text-sm text-text-muted">Resting today?</p>
        <Button size="sm" variant="secondary" onClick={() => setResting(true)}>Check in</Button>
      </Card>
    );
  }
  if (!eligible && !saved) return null;

  if (saved && !editing) {
    return (
      <Card as="section" className="flex items-center justify-between gap-3 p-4">
        <p className="flex items-center gap-2 text-sm">
          <Check size={16} className="text-success" aria-hidden="true" />
          Rest day checked in
          <span className="font-mono text-xs tabular-nums text-ember">+{XP_TABLE.restCheckin} XP</span>
        </p>
        <Button size="sm" variant="ghost" onClick={() => { setDraft({ day, soreness: { ...saved.soreness }, sleep: saved.sleep, energy: saved.energy }); setEditing(true); }}>
          Edit
        </Button>
      </Card>
    );
  }

  const current: RestCheckinInput = draft?.day === day ? draft : { day, soreness: {} };
  const update = (patch: Partial<RestCheckinInput>) => setDraft({ ...current, ...patch });
  const setSoreness = (m: MuscleGroup, v: Soreness | undefined) => {
    const soreness: RecoveryCheckIn = { ...current.soreness };
    if (v === undefined) delete soreness[m]; else soreness[m] = v;
    update({ soreness });
  };

  return (
    <Card as="section" className="p-5">
      <h2 className="text-base font-medium">Rest day check-in</h2>
      <div className="mt-4 space-y-3">
        {muscles.map((m) => (
          <Choice key={m} id={m} label={m} options={SORENESS} value={current.soreness[m]?.toString()}
            onChange={(v) => setSoreness(m, v === undefined ? undefined : Number(v) as Soreness)} />
        ))}
        <Choice id="sleep" label="Sleep" options={SLEEP} value={current.sleep} onChange={(v) => update({ sleep: v as SleepRating | undefined })} />
        <Choice id="energy" label="Energy" options={ENERGY} value={current.energy} onChange={(v) => update({ energy: v as EnergyRating | undefined })} />
      </div>
      <Button block className="mt-5" onClick={() => {
        // Only muscles still in the three-day window keep an answer.
        save({ ...current, soreness: Object.fromEntries(Object.entries(current.soreness).filter(([m]) => muscles.includes(m as MuscleGroup))) });
        setEditing(false); setDraft(null);
      }}>
        Save
      </Button>
    </Card>
  );
}
