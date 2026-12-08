"use client";

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, GripVertical, Minus, Plus, X } from "lucide-react";
import { ALL_MUSCLE_GROUPS } from "@/lib/store";
import { Chip, IconButton, Segmented } from "@/components/ui";
import { getExerciseById } from "@/lib/exercises";
import { MINUTES_PER_SET, MIN_SETS, setsRoom, type DayDraft, type ExerciseDraft } from "@/lib/training/draft";
import { WEEKDAY_LONG, WEEKDAY_SHORT } from "@/lib/training/day-schedule";
import { expandCollapse } from "@/lib/motion";
import { plural } from "./labels";
import type { MesocycleDraftState } from "./use-mesocycle-draft";

const exerciseName = (id: string) => getExerciseById(id)?.name ?? "Unknown exercise";

/** One exercise in a day: drag to reorder, sets right on the row, tap the name for how-to, swap and remove. */
function ExerciseRow({ ex, room, onOpen, onSets }: { ex: ExerciseDraft; room: number; onOpen: () => void; onSets: (sets: number) => void }) {
  const reduce = useReducedMotion();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: ex.key });
  const name = exerciseName(ex.exerciseId);
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition: reduce ? undefined : transition }}
      className={`card-flat flex items-center gap-1 pr-1 ${isDragging ? "relative z-10 opacity-80 shadow-lg" : ""}`}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Reorder ${name}`}
        className="flex h-11 w-10 shrink-0 cursor-grab touch-none items-center justify-center text-text-disabled active:cursor-grabbing"
      >
        <GripVertical size={16} aria-hidden="true" />
      </button>
      <button type="button" onClick={onOpen} aria-haspopup="dialog" className="min-h-[52px] min-w-0 flex-1 py-2 text-left">
        <span className="line-clamp-2 text-sm font-medium leading-snug">{name}</span>
        <span className="block text-xs text-text-muted">{ex.muscle}</span>
      </button>
      <div className="flex shrink-0 items-center" role="group" aria-label={`${name} sets`}>
        <IconButton label="One set fewer" disabled={ex.sets <= MIN_SETS} onClick={() => onSets(ex.sets - 1)} className="h-11 w-11 disabled:opacity-30">
          <Minus size={14} aria-hidden="true" />
        </IconButton>
        <span className="w-11 text-center text-sm tabular-nums" aria-live="polite">{plural(ex.sets, "set")}</span>
        <IconButton label="One set more" disabled={ex.sets >= room} onClick={() => onSets(ex.sets + 1)} className="h-11 w-11 disabled:opacity-30">
          <Plus size={14} aria-hidden="true" />
        </IconButton>
      </div>
    </li>
  );
}

const WEEKDAY_OPTIONS = WEEKDAY_SHORT.map((d, i) => ({ value: String(i), label: d.slice(0, 1), ariaLabel: WEEKDAY_LONG[i] }));

interface DayCardProps {
  h: MesocycleDraftState;
  day: DayDraft;
  /** Its Training day, 0 = Monday (picked, or the default spread). */
  weekday: number;
  canRemove: boolean;
}

/** One Workout in the draft: its weekday, name, muscles and exercises. The same card for every way of starting. */
export function DayCard({ h, day, weekday, canRemove }: DayCardProps) {
  const reduce = useReducedMotion();
  const expanded = h.expandedDayId === day.id;
  const [addingMuscle, setAddingMuscle] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const sets = day.exercises.reduce((sum, e) => sum + e.sets, 0);
  const peak = h.summary?.days.find((d) => d.id === day.id)?.peakSets ?? sets;
  const label = day.name.trim() || WEEKDAY_LONG[weekday];
  const otherMuscles = ALL_MUSCLE_GROUPS.filter((m) => !day.muscles.includes(m));
  const bodyId = `day-body-${day.id}`;

  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const to = day.exercises.findIndex((x) => x.key === e.over!.id);
    if (to >= 0) h.moveExercise(day.id, String(e.active.id), to);
  }

  return (
    <div className="card overflow-hidden">
      <button
        type="button"
        onClick={() => h.setExpandedDayId(expanded ? null : day.id)}
        aria-expanded={expanded}
        aria-controls={bodyId}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-xs font-medium uppercase tracking-[0.06em]" aria-label={WEEKDAY_LONG[weekday]}>
          {WEEKDAY_SHORT[weekday]}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-medium">{label}</span>
          <span className="block truncate text-xs text-text-muted">
            {day.exercises.length === 0 ? (
              <>
                {day.muscles.length > 0 && `${day.muscles.join(", ")} · `}
                No exercises yet
              </>
            ) : (
              `${plural(day.exercises.length, "exercise")} · ${plural(sets, "set")} · ${peak > sets ? `${sets * MINUTES_PER_SET} to ${peak * MINUTES_PER_SET}` : `about ${sets * MINUTES_PER_SET}`} min`
            )}
          </span>
        </span>
        <ChevronDown size={18} className={`shrink-0 text-text-muted transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            id={bodyId}
            {...(reduce ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.12 } } : expandCollapse)}
            className="overflow-hidden"
          >
            <div className="space-y-5 px-4 pb-4 pt-1">
              <div>
                <p className="mb-1.5 text-xs text-text-muted">Day</p>
                <Segmented id={`day-weekday-${day.id}`} label={`${label} is on`} options={WEEKDAY_OPTIONS}
                  value={String(weekday)} onChange={(v) => h.setDayWeekday(day.id, Number(v))} />
              </div>
              <label className="block">
                <span className="mb-1.5 block text-xs text-text-muted">Day name</span>
                <input
                  type="text"
                  value={day.name}
                  onChange={(e) => h.renameDay(day.id, e.target.value)}
                  placeholder={WEEKDAY_LONG[weekday]}
                  className="h-11 w-full rounded-[16px] border border-white/[0.1] bg-white/[0.04] px-3.5 text-base text-foreground placeholder:text-text-muted focus:border-white/30"
                />
              </label>

              <div>
                <p className="mb-2 text-xs text-text-muted">Muscles</p>
                <div className="flex flex-wrap gap-1.5">
                  {day.muscles.map((m) => (
                    <Chip
                      key={m}
                      selected
                      onClick={() => h.toggleMuscle(day.id, m)}
                      aria-label={`Remove ${m} and its exercises from ${label}`}
                      className="gap-1.5 font-medium"
                    >
                      {m}
                      <X size={12} className="text-text-muted" aria-hidden="true" />
                    </Chip>
                  ))}
                  {otherMuscles.length > 0 && (
                    <Chip
                      onClick={() => setAddingMuscle((o) => !o)}
                      aria-expanded={addingMuscle}
                      className="gap-1.5 border border-dashed border-white/[0.18] bg-transparent font-normal"
                    >
                      <Plus size={13} aria-hidden="true" />
                      {day.muscles.length === 0 ? "Add a muscle" : "Add"}
                    </Chip>
                  )}
                </div>
                {addingMuscle && otherMuscles.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5 rounded-[16px] border border-white/[0.08] bg-black/20 p-2">
                    {otherMuscles.map((m) => (
                      <Chip key={m} onClick={() => { h.toggleMuscle(day.id, m); setAddingMuscle(false); }} className="font-normal">
                        {m}
                      </Chip>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <p className="mb-2 text-xs text-text-muted">Exercises</p>
                {day.exercises.length === 0 ? (
                  <p className="rounded-[16px] border border-dashed border-white/[0.1] px-3 py-4 text-center text-xs text-text-muted">
                    <span className="md:hidden">No exercises yet</span>
                    <span className="hidden md:inline">
                      Add a muscle or an exercise. Every day needs at least one exercise.
                    </span>
                  </p>
                ) : (
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                    <SortableContext items={day.exercises.map((e) => e.key)} strategy={verticalListSortingStrategy}>
                      <ul className="space-y-1.5" aria-label={`${label} exercises`}>
                        {day.exercises.map((ex) => (
                          <ExerciseRow key={ex.key} ex={ex} room={setsRoom(day, ex.key)} onOpen={() => h.setExerciseMenu({ dayId: day.id, exerciseKey: ex.key })}
                            onSets={(n) => h.setSets(day.id, ex.key, n)} />
                        ))}
                      </ul>
                    </SortableContext>
                  </DndContext>
                )}
                <button
                  type="button"
                  onClick={() => h.setPicker({ mode: "add", dayId: day.id })}
                  className="mt-2 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[16px] border border-dashed border-white/[0.18] text-sm text-text-muted active:scale-[0.98] pointer-fine:hover:text-foreground"
                >
                  <Plus size={14} aria-hidden="true" />
                  Add exercise
                </button>
              </div>

              {canRemove && (
                <button
                  type="button"
                  onClick={() => h.removeDay(day.id)}
                  className="flex min-h-[44px] w-full items-center justify-center text-sm text-text-muted pointer-fine:hover:text-danger"
                >
                  Remove {label}
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
