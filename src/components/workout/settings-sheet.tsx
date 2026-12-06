"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import type { WeightUnit } from "@/lib/store";
import { REP_BANDS, formatWeight, type RepRange } from "@/lib/training/engine/progression";
import { Button, IconButton, Segmented, Sheet } from "@/components/ui";
import {
  BAND_CHOICES,
  REP_RANGE_CEILING,
  REP_RANGE_FLOOR,
  WEIGHT_STEP_CHOICES,
  bandOfRange,
  constrainRepRange,
  stepChoice,
  type ExerciseOverride,
} from "./exercise-settings";

type Mode = "heavy" | "moderate" | "light" | "custom";

const MODE_OPTIONS: { value: Mode; label: string }[] = [...BAND_CHOICES, { value: "custom", label: "Custom" }];

/** A label with a 44px minus and plus either side of a value. */
function Stepper({
  label,
  value,
  onMinus,
  onPlus,
  minusOff,
  plusOff,
}: {
  label: string;
  value: string;
  onMinus: () => void;
  onPlus: () => void;
  minusOff?: boolean;
  plusOff?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm text-text-muted">{label}</span>
      <div className="flex items-center gap-1">
        <IconButton label={`Less ${label.toLowerCase()}`} onClick={onMinus} disabled={minusOff} className="disabled:opacity-30">
          <Minus size={16} aria-hidden="true" />
        </IconButton>
        <span className="min-w-[72px] text-center text-base font-semibold tabular-nums">{value}</span>
        <IconButton label={`More ${label.toLowerCase()}`} onClick={onPlus} disabled={plusOff} className="disabled:opacity-30">
          <Plus size={16} aria-hidden="true" />
        </IconButton>
      </div>
    </div>
  );
}

/**
 * Per-exercise rep range and weight step. Changes apply to the rest of the block (the caller writes the plan)
 * and to this session's targets; sets already logged stay as they are.
 */
export function ExerciseSettingsSheet({
  exerciseName,
  unit,
  currentRange,
  currentStep,
  defaultStep,
  onSave,
  onClose,
}: {
  exerciseName: string;
  unit: WeightUnit;
  /** The range in force now (the override, else the exercise's band). */
  currentRange: RepRange;
  /** The weight step override, or null when the default for the equipment applies. */
  currentStep: number | null;
  /** The default step for this equipment, 0 for bodyweight. */
  defaultStep: number;
  onSave: (override: ExerciseOverride) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<Mode>(bandOfRange(currentRange));
  const [custom, setCustom] = useState<RepRange>(currentRange);
  const [step, setStep] = useState<number | null>(currentStep);

  const range = mode === "custom" ? constrainRepRange(custom) : REP_BANDS[mode];
  const rangeChanged = range.min !== currentRange.min || range.max !== currentRange.max;
  const stepChanged = step !== currentStep;
  const choices = WEIGHT_STEP_CHOICES[unit];
  const shownStep = step ?? defaultStep;

  function pickMode(next: Mode) {
    // Custom starts from the range shown, so the steppers continue from it.
    if (next === "custom" && mode !== "custom") setCustom(range);
    setMode(next);
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Rep range and weight step"
      description={exerciseName}
      footer={
        <Button
          block
          disabled={!rangeChanged && !stepChanged}
          onClick={() =>
            onSave({
              ...(rangeChanged ? { repRange: range } : {}),
              ...(stepChanged ? { loadStep: step } : {}),
            })
          }
        >
          Save
        </Button>
      }
    >
      <div className="space-y-6 pb-1">
        <p className="hidden text-sm text-text-muted md:block">Change this if your gym&apos;s machines or dumbbells go up in different jumps.</p>

        <div className="space-y-3">
          <p className="text-sm font-semibold">Rep range</p>
          <Segmented id="rep-range" label="Rep range" value={mode} onChange={pickMode} options={MODE_OPTIONS} className="flex-wrap" />
          {mode === "custom" && (
            <div className="space-y-1">
              <Stepper
                label="Min reps"
                value={String(range.min)}
                onMinus={() => setCustom(constrainRepRange({ min: range.min - 1, max: range.max }))}
                onPlus={() => setCustom(constrainRepRange({ min: range.min + 1, max: range.max }))}
                minusOff={range.min <= REP_RANGE_FLOOR}
                plusOff={range.min + 1 >= range.max}
              />
              <Stepper
                label="Max reps"
                value={String(range.max)}
                onMinus={() => setCustom(constrainRepRange({ min: range.min, max: range.max - 1 }))}
                onPlus={() => setCustom(constrainRepRange({ min: range.min, max: range.max + 1 }))}
                minusOff={range.max - 1 <= range.min}
                plusOff={range.max >= REP_RANGE_CEILING}
              />
            </div>
          )}
        </div>

        {defaultStep > 0 && (
          <div className="space-y-3">
            <Stepper
              label="Weight step"
              value={formatWeight(shownStep, unit)}
              onMinus={() => setStep(stepChoice(choices, shownStep, -1))}
              onPlus={() => setStep(stepChoice(choices, shownStep, 1))}
              minusOff={shownStep <= choices[0]}
              plusOff={shownStep >= choices[choices.length - 1]}
            />
            <Button variant="secondary" block disabled={step === null} onClick={() => setStep(null)}>
              Use default ({formatWeight(defaultStep, unit)})
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
