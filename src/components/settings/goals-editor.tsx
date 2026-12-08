"use client";

import { useReducedMotion } from "framer-motion";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowUp, GripVertical, Plus, X } from "lucide-react";
import type { TrainingGoal } from "@/lib/store";
import { Button, IconButton } from "@/components/ui";
import { GOAL_LABELS, GOAL_OPTIONS } from "@/lib/training/goals";

function RankedGoal({ goal, rank, canRemove, onRemove, onRaise }: { goal: TrainingGoal; rank: number; canRemove: boolean; onRemove: () => void; onRaise?: () => void }) {
  const reduce = useReducedMotion();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: goal });
  const label = GOAL_LABELS[goal];
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition: reduce ? undefined : transition }}
      className={`card-flat flex min-h-[52px] items-center gap-1 pr-1 ${isDragging ? "relative z-10 opacity-80 shadow-lg" : ""}`}
    >
      <IconButton
        ref={setActivatorNodeRef}
        tone="subtle"
        {...attributes}
        {...listeners}
        label={`Reorder ${label}`}
        className="cursor-grab touch-none text-text-disabled active:cursor-grabbing"
      >
        <GripVertical size={16} aria-hidden="true" />
      </IconButton>
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-xs font-semibold tabular-nums" aria-hidden="true">
        {rank}
      </span>
      <span className="min-w-0 flex-1 truncate pl-2 text-sm font-medium">
        <span className="sr-only">{`${rank}. `}</span>
        {label}
      </span>
      {onRaise && (
        <IconButton tone="subtle" onClick={onRaise} label={`Move ${label} up`}>
          <ArrowUp size={16} aria-hidden="true" />
        </IconButton>
      )}
      {canRemove && (
        <IconButton tone="subtle" onClick={onRemove} label={`Remove ${label}`}>
          <X size={16} aria-hidden="true" />
        </IconButton>
      )}
    </li>
  );
}

/** Ranked goals: drag (or the up arrow) to reorder, tap to add or remove. Always keeps at least one. */
export function GoalsEditor({ goals, onChange }: { goals: TrainingGoal[]; onChange: (goals: TrainingGoal[]) => void }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const others = GOAL_OPTIONS.filter((g) => !goals.includes(g));

  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const from = goals.indexOf(e.active.id as TrainingGoal);
    const to = goals.indexOf(e.over.id as TrainingGoal);
    if (from < 0 || to < 0) return;
    onChange(arrayMove(goals, from, to));
  }

  return (
    <div className="space-y-4">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={goals} strategy={verticalListSortingStrategy}>
          <ol className="space-y-1.5" aria-label="Your goals, most important first">
            {goals.map((g, i) => (
              <RankedGoal key={g} goal={g} rank={i + 1} canRemove={goals.length > 1} onRemove={() => onChange(goals.filter((x) => x !== g))}
                onRaise={i > 0 ? () => onChange(arrayMove(goals, i, i - 1)) : undefined} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      {others.length > 0 && (
        <ul className="space-y-1.5" aria-label="Add a goal">
          {others.map((g) => (
            <li key={g}>
              <Button
                variant="ghost"
                block
                onClick={() => onChange([...goals, g])}
                className="min-h-[52px] justify-start gap-3 px-3 text-left font-normal"
              >
                <Plus size={16} aria-hidden="true" />
                <span className="sr-only">Add </span>
                {GOAL_LABELS[g]}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Reusable name for onboarding and other surfaces. */
export const GoalsPicker = GoalsEditor;
