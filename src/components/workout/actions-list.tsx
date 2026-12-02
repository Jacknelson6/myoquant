"use client";

import { Plus, Minus, ChevronUp, ChevronDown, Trash2, SkipForward, Repeat, SlidersHorizontal } from "lucide-react";

// --- Exercise actions (swap leads; removing from the mesocycle sits behind a confirm) ---
// Each action closes the menu first, so an action that opens another overlay (swap, settings) wins.
export function ExerciseActionsList({
  exerciseIdx,
  totalExercises,
  canRemoveSet,
  onClose,
  onSwap,
  onSettings,
  onAddSet,
  onRemoveSet,
  onSkip,
  onMoveUp,
  onMoveDown,
  onDelete,
}: {
  exerciseIdx: number;
  totalExercises: number;
  canRemoveSet: boolean;
  onClose: () => void;
  onSwap: () => void;
  onSettings: () => void;
  onAddSet: () => void;
  onRemoveSet: () => void;
  onSkip: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}) {
  const items = [
    { label: "Swap exercise", hint: "For this session only", icon: <Repeat size={18} />, action: onSwap, disabled: false },
    { label: "Rep range and weight step", icon: <SlidersHorizontal size={18} />, action: onSettings, disabled: false },
    { label: "Add a set", icon: <Plus size={18} />, action: onAddSet, disabled: false },
    { label: "Remove a set", icon: <Minus size={18} />, action: onRemoveSet, disabled: !canRemoveSet },
    { label: "Skip exercise", icon: <SkipForward size={18} />, action: onSkip, disabled: false },
    { label: "Move up", icon: <ChevronUp size={18} />, action: onMoveUp, disabled: exerciseIdx <= 0 },
    { label: "Move down", icon: <ChevronDown size={18} />, action: onMoveDown, disabled: exerciseIdx >= totalExercises - 1 },
  ];

  return (
    <div className="-mx-2 pb-1">
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          disabled={item.disabled}
          onClick={() => {
            onClose();
            item.action();
          }}
          className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] text-foreground active:bg-white/[0.05] disabled:text-text-disabled"
        >
          <span className="text-text-muted" aria-hidden="true">{item.icon}</span>
          <span className="flex-1">{item.label}</span>
          {item.hint && <span className="text-xs text-text-muted">{item.hint}</span>}
        </button>
      ))}
      <div className="my-2 border-t border-border" />
      <button
        type="button"
        onClick={onDelete}
        className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] text-danger active:bg-white/[0.05]"
      >
        <Trash2 size={18} aria-hidden="true" />
        Remove from mesocycle
      </button>
    </div>
  );
}
