"use client";

import { useState, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Search, Plus } from "lucide-react";
import { EXERCISE_DATABASE } from "@/lib/exercises";
import { useAppStore } from "@/lib/store";
import type { Exercise, MuscleGroup } from "@/lib/store";
import { cn } from "@/lib/utils";
import { spring } from "@/lib/motion";

const EQUIPMENT_TYPES = ["barbell", "dumbbell", "cable", "machine", "bodyweight"] as const;

const MUSCLE_GROUPS: MuscleGroup[] = [
  "Chest", "Back", "Shoulders", "Quads", "Hamstrings",
  "Glutes", "Biceps", "Triceps", "Calves", "Abs",
];

const TIER_CONFIG: Record<number, { label: string; bg: string; text: string }> = {
  1: { label: "Top pick", bg: "bg-accent", text: "text-background" },
  2: { label: "Great", bg: "bg-white/[0.1]", text: "text-accent-text" },
  // Tiers 3 and 4 show no badge.
};

interface ExercisePickerProps {
  open: boolean;
  onClose: () => void;
  onSelect: (exercise: Exercise) => void;
  /** Muscle chip selected when the picker opens (the lifter can still change it). */
  filterMuscle?: MuscleGroup;
  /** Exercises to leave out, e.g. the ones already in the day. */
  excludeIds?: string[];
  /** Sets the title: "Add exercise" or "Swap exercise". Leave out for the plain "Exercises". */
  mode?: "add" | "swap";
}

const TITLES = { add: "Add exercise", swap: "Swap exercise" } as const;

function CreateCustomExerciseForm({
  onCreated,
  onCancel,
  defaultMuscle,
}: {
  onCreated: (exercise: Exercise) => void;
  onCancel: () => void;
  defaultMuscle?: MuscleGroup;
}) {
  const addCustomExercise = useAppStore((s) => s.addCustomExercise);
  const [name, setName] = useState("");
  const [muscle, setMuscle] = useState<MuscleGroup>(defaultMuscle ?? "Chest");
  const [equipment, setEquipment] = useState("machine");

  function handleCreate() {
    if (!name.trim()) return;
    const exercise: Exercise = {
      id: `custom-${crypto.randomUUID()}`,
      name: name.trim(),
      primaryMuscle: muscle,
      secondaryMuscles: [],
      equipment,
      difficulty: "intermediate",
      cues: [],
      tier: 3,
      mechanicalTension: "medium",
      stretchPosition: false,
      stabilityDemand: "medium",
      fatigueRatio: "medium",
      recommendedRepRange: { min: 8, max: 12 },
      recommendedRIR: 2,
      notes: "Custom exercise",
    };
    addCustomExercise(exercise);
    onCreated(exercise);
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 20 }}
      transition={spring.smooth}
      className="p-4 space-y-4"
    >
      <h3 className="text-lg font-bold">Create custom exercise</h3>

      <div>
        <label className="mb-1.5 block text-sm text-text-muted">Exercise name</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g., Smith Machine Incline Press"
          autoFocus
          className="w-full h-11 rounded-sm bg-surface border border-border px-4 text-sm text-foreground placeholder:text-text-muted  focus:border-accent"
        />
      </div>

      <div>
        <label className="mb-1.5 block text-sm text-text-muted">Muscle group</label>
        <div className="flex flex-wrap gap-1.5">
          {MUSCLE_GROUPS.map((m) => {
            return (
              <button
                key={m}
                onClick={() => setMuscle(m)}
                className={cn(
                  "h-11 px-3.5 rounded-full text-sm font-medium transition-colors",
                  muscle === m
                    ? "bg-accent text-background"
                    : "bg-white/[0.06] text-text-muted"
                )}
                
              >
                {m}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label className="mb-1.5 block text-sm text-text-muted">Equipment</label>
        <div className="flex gap-1.5">
          {EQUIPMENT_TYPES.map((equip) => (
            <button
              key={equip}
              onClick={() => setEquipment(equip)}
              className={cn(
                "flex-1 h-11 rounded-full text-sm font-medium transition-colors capitalize",
                equipment === equip
                  ? "bg-accent text-background"
                  : "bg-white/[0.06] text-text-muted"
              )}
            >
              {equip}
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-3 pt-2">
        <button
          onClick={onCancel}
          className="flex-1 h-11 rounded-sm bg-surface border border-border text-sm font-medium"
        >
          Cancel
        </button>
        <motion.button
          whileTap={{ scale: 0.97 }}
          onClick={handleCreate}
          disabled={!name.trim()}
          className={cn(
            "flex-1 h-11 min-h-[44px] rounded-sm text-sm font-bold transition-colors flex items-center justify-center gap-2",
            name.trim()
              ? "bg-accent text-background"
              : "bg-surface border border-border text-text-muted"
          )}
        >
          <Plus size={16} />
          Create
        </motion.button>
      </div>
    </motion.div>
  );
}

export function ExercisePicker({
  open,
  onClose,
  onSelect,
  filterMuscle,
  excludeIds,
  mode,
}: ExercisePickerProps) {
  const [search, setSearch] = useState("");
  const [selectedMuscle, setSelectedMuscle] = useState<MuscleGroup | null>(
    filterMuscle ?? null
  );
  const [selectedEquipment, setSelectedEquipment] = useState<string | null>(
    null
  );
  const [infoExercise, setInfoExercise] = useState<Exercise | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const customExercises = useAppStore((s) => s.customExercises);

  const allExercises = useMemo(() => {
    return [...EXERCISE_DATABASE, ...customExercises];
  }, [customExercises]);

  const filteredExercises = useMemo(() => {
    let exercises = allExercises;

    if (excludeIds && excludeIds.length > 0) {
      const excluded = new Set(excludeIds);
      exercises = exercises.filter((e) => !excluded.has(e.id));
    }

    if (selectedMuscle) {
      exercises = exercises.filter((e) => e.primaryMuscle === selectedMuscle);
    }

    if (selectedEquipment) {
      exercises = exercises.filter((e) => e.equipment === selectedEquipment);
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      exercises = exercises.filter(
        (e) =>
          e.name.toLowerCase().includes(q) ||
          e.primaryMuscle.toLowerCase().includes(q) ||
          e.equipment.toLowerCase().includes(q)
      );
    }

    // Sort by tier (S first)
    exercises = [...exercises].sort((a, b) => a.tier - b.tier);

    return exercises;
  }, [search, selectedMuscle, selectedEquipment, allExercises, excludeIds]);

  function handleSelect(exercise: Exercise) {
    onSelect(exercise);
    setSearch("");
    setSelectedMuscle(filterMuscle ?? null);
    setSelectedEquipment(null);
    setShowCreateForm(false);
    onClose();
  }

  if (!open) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 20 }}
        transition={spring.smooth}
        className="fixed inset-0 z-[var(--z-modal)] bg-background flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),24px)] pb-3">
          <h2 className="text-xl font-semibold">{mode ? TITLES[mode] : "Exercises"}</h2>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowCreateForm(!showCreateForm)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-accent-text"
              title="Create custom exercise"
              aria-label="Create custom exercise"
            >
              <Plus size={22} />
            </button>
            <button
              onClick={onClose}
              aria-label="Close"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-text-muted hover:text-foreground"
            >
              <X size={22} />
            </button>
          </div>
        </div>

        {/* Create custom exercise form */}
        <AnimatePresence>
          {showCreateForm && (
            <CreateCustomExerciseForm
              onCreated={(exercise) => {
                setShowCreateForm(false);
                handleSelect(exercise);
              }}
              onCancel={() => setShowCreateForm(false)}
              defaultMuscle={selectedMuscle ?? undefined}
            />
          )}
        </AnimatePresence>

        {!showCreateForm && (
          <>
            {/* Search */}
            <div className="px-4 mb-3">
              <div className="relative flex gap-2">
                <div className="relative flex-1">
                  <Search
                    size={18}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
                  />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search exercises..."
                    className="w-full h-11 rounded-sm bg-surface border border-border pl-10 pr-4 text-sm text-foreground placeholder:text-text-muted  focus:border-accent"
                  />
                </div>
              </div>
            </div>

            {/* Muscle filter chips */}
            <div className="px-4 mb-2">
              <div className="flex gap-1.5 overflow-x-auto pb-2 no-scrollbar">
                <button
                  onClick={() => setSelectedMuscle(null)}
                  className={cn(
                    "shrink-0 h-11 px-3.5 rounded-full text-sm font-medium transition-colors",
                    !selectedMuscle
                      ? "bg-accent text-background"
                      : "bg-white/[0.06] text-text-muted"
                  )}
                >
                  All
                </button>
                {MUSCLE_GROUPS.map((muscle) => {
                  return (
                    <button
                      key={muscle}
                      onClick={() =>
                        setSelectedMuscle(selectedMuscle === muscle ? null : muscle)
                      }
                      className={cn(
                        "shrink-0 h-11 px-3.5 rounded-full text-sm font-medium transition-colors flex items-center gap-1.5",
                        selectedMuscle === muscle
                          ? "bg-accent text-background"
                          : "bg-white/[0.06] text-text-muted"
                      )}
                      
                    >
                      {muscle}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Equipment filter chips */}
            <div className="px-4 mb-3">
              <div className="flex gap-1.5 overflow-x-auto pb-2 no-scrollbar">
                <button
                  onClick={() => setSelectedEquipment(null)}
                  className={cn(
                    "shrink-0 h-11 px-3.5 rounded-full text-sm font-medium transition-colors",
                    !selectedEquipment
                      ? "bg-white/[0.1] text-foreground"
                      : "bg-white/[0.06] text-text-muted"
                  )}
                >
                  All Equip
                </button>
                {EQUIPMENT_TYPES.map((equip) => (
                  <button
                    key={equip}
                    onClick={() =>
                      setSelectedEquipment(
                        selectedEquipment === equip ? null : equip
                      )
                    }
                    className={cn(
                      "shrink-0 h-11 px-3.5 rounded-full text-sm font-medium transition-colors capitalize",
                      selectedEquipment === equip
                        ? "bg-white/[0.1] text-foreground"
                        : "bg-white/[0.06] text-text-muted"
                    )}
                  >
                    {equip}
                  </button>
                ))}
              </div>
            </div>

            {/* Results count + create custom */}
            <div className="px-4 mb-2 flex items-center justify-between">
              <p className="text-xs text-text-muted">
                {filteredExercises.length} exercise
                {filteredExercises.length !== 1 ? "s" : ""}
              </p>
              <button
                onClick={() => setShowCreateForm(true)}
                className="flex items-center gap-1 text-xs text-accent-text font-medium"
              >
                <Plus size={14} />
                Create custom
              </button>
            </div>

            {/* Exercise list */}
            <div className="flex-1 overflow-y-auto px-4 pb-8">
              <div className="space-y-2">
                {filteredExercises.map((exercise) => {
                  const isCustom = exercise.id.startsWith("custom-");
                  return (
                    <button
                      key={exercise.id}
                      onClick={() => handleSelect(exercise)}
                      className="w-full card p-3 text-left active:scale-[0.98] transition-transform"
                    >
                      <div className="flex items-start gap-3">
                        {/* Radio button (RP style) */}
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center">
                          <div className="w-5 h-5 rounded-full border-2 border-border-strong" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-medium truncate">
                              {exercise.name}
                            </p>
                            {isCustom && (
                              <span className="text-xs bg-white/[0.1] text-foreground px-1.5 py-0.5 rounded-full">Custom</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-xs text-text-muted">
                              {exercise.primaryMuscle}
                            </span>
                            <span className="text-text-muted text-xs">&bull;</span>
                            <span className="text-xs text-text-muted capitalize">
                              {exercise.equipment}
                            </span>
                          </div>
                        </div>
                        {/* Tier badge */}
                        {(() => {
                          const tier = TIER_CONFIG[exercise.tier];
                          if (!tier) return null;
                          return (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setInfoExercise(exercise);
                              }}
                              className={cn(
                                "flex shrink-0 items-center justify-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium",
                                tier.bg, tier.text
                              )}
                            >
                              {tier.label}
                            </button>
                          );
                        })()}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* Tier info sheet */}
        <AnimatePresence>
        {infoExercise && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[var(--z-modal)] flex items-end justify-center bg-black/60"
            onClick={() => setInfoExercise(null)}
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={spring.smooth}
              className="w-full max-w-md bg-background rounded-t-sm p-6 pb-[max(env(safe-area-inset-bottom),2rem)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 mb-4">
                {(() => {
                  const tier = TIER_CONFIG[infoExercise.tier];
                  return tier ? (
                    <div className={cn("flex shrink-0 items-center justify-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium", tier.bg, tier.text)}>
                      {tier.label}
                    </div>
                  ) : null;
                })()}
                <div>
                  <h3 className="text-lg font-bold">{infoExercise.name}</h3>
                  <p className="text-xs text-text-muted">{infoExercise.primaryMuscle}</p>
                </div>
              </div>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-text-muted">Stretch position</span>
                  <span className="text-xs font-medium">{infoExercise.stretchPosition ? "Yes" : "No"}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-text-muted">Mechanical tension</span>
                  <span className="text-xs font-medium capitalize">{infoExercise.mechanicalTension}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-text-muted">Fatigue ratio</span>
                  <span className="text-xs font-medium capitalize">{infoExercise.fatigueRatio}</span>
                </div>
                {infoExercise.notes && (
                  <div className="pt-2 border-t border-border">
                    <p className="text-xs text-text-muted leading-relaxed">{infoExercise.notes}</p>
                  </div>
                )}
              </div>
              <motion.button
                whileTap={{ scale: 0.98 }}
                transition={spring.snappy}
                onClick={() => setInfoExercise(null)}
                className="w-full h-11 mt-4 rounded-sm bg-surface border border-border text-sm font-medium"
              >
                Close
              </motion.button>
            </motion.div>
          </motion.div>
        )}
        </AnimatePresence>
      </motion.div>
    </AnimatePresence>
  );
}
