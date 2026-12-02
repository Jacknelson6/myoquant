"use client";

import { useState, useMemo, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Check,
  Sparkles,
  Dumbbell,
  Target,
  Plus,
  GripVertical,
  RefreshCw,
  AlertTriangle,
  Pencil,
} from "lucide-react";
import {
  useAppStore,
  type MuscleGroup,
  type MusclePriority,
  type Split,
  type Mesocycle,
  type Workout,
  type WorkoutExercise,
  type Exercise,
  ALL_MUSCLE_GROUPS,
} from "@/lib/store";
import { getExerciseById, getPrimaryExercisesForMuscle, getTopExercisesForMuscle } from "@/lib/exercises";
import { generateDaySplit, generateSplit, newMesocycle, workoutsFromDays, type GeneratedDay } from "@/lib/training/plan";
import { calculateAllVolumeProgressions } from "@/lib/volume-calc";
import { useToast } from "@/components/toast";
import { Button, Sheet } from "@/components/ui";

// ── Constants ────────────────────────────────────────────────────────────────

const SHORT_NAMES: Record<MuscleGroup, string> = {
  "Chest": "Chest",
  "Back": "Back",
  "Shoulders": "Shoulders",
  "Quads": "Quads",
  "Hamstrings": "Hamstrings",
  "Glutes": "Glutes",
  "Biceps": "Biceps",
  "Triceps": "Triceps",
  "Calves": "Calves",
  "Abs": "Abs",
};

const PRIORITY_ORDER: MusclePriority[] = ["none", "maintenance", "normal", "high", "top"];

const KANBAN_COLUMNS: { priority: MusclePriority; label: string; color: string; dotColor: string; desc: string }[] = [
  { priority: "top", label: "Emphasize", color: "text-foreground", dotColor: "bg-foreground", desc: "Most sets, trained most often" },
  { priority: "high", label: "Grow", color: "text-foreground", dotColor: "bg-foreground/75", desc: "Above-average sets" },
  { priority: "normal", label: "Train", color: "text-foreground", dotColor: "bg-foreground/50", desc: "Standard sets, still growing week to week" },
  { priority: "maintenance", label: "Maintain", color: "text-text-muted", dotColor: "bg-foreground/25", desc: "Just enough to keep what you have" },
];

const PRIORITY_CONFIG: Record<MusclePriority, { label: string; color: string; bg: string; border: string }> = {
  top: { label: "Emphasize", color: "text-foreground", bg: "bg-white/[0.14]", border: "border-white/30" },
  high: { label: "Grow", color: "text-foreground", bg: "bg-white/[0.1]", border: "border-white/20" },
  normal: { label: "Train", color: "text-foreground", bg: "bg-white/[0.07]", border: "border-white/15" },
  maintenance: { label: "Maintain", color: "text-text-muted", bg: "bg-white/[0.04]", border: "border-white/10" },
  none: { label: "Skip", color: "text-text-disabled", bg: "bg-white/[0.03]", border: "border-white/[0.08]" },
};


const EQUIPMENT_ICONS: Record<string, string> = {
  barbell: "BB",
  dumbbell: "DB",
  cable: "CB",
  machine: "MC",
  bodyweight: "BW",
};

import { spring, slideVariants, slideTransition } from "@/lib/motion";
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  useDroppable,
  useDraggable,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { SwipeToDelete } from "@/components/swipe-to-delete";

import { MUSCLE_COLORS as MUSCLE_COLORS_MAP } from "@/lib/muscle-colors";

// ── Sortable exercise item wrapper ───────────────────────────────────────────
function SortableExerciseItem({ id, children }: { id: string; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 10 : undefined,
  };
  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      {children}
    </div>
  );
}

// ── Types ────────────────────────────────────────────────────────────────────

interface MesoBuilderProps {
  onClose: () => void;
  onCreated: (id: string) => void;
}

interface CustomDay {
  name: string;
  muscles: MuscleGroup[];
  exercises: { exerciseId: string; muscle: MuscleGroup }[];
}

// ── Kanban DnD Components ─────────────────────────────────────────────────────

function KanbanDropZone({
  id,
  label,
  color,
  dotColor,
  count,
  children,
}: {
  id: string;
  label: string;
  color: string;
  dotColor: string;
  desc: string;
  count: number;
  isOver: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver: isOverZone } = useDroppable({ id });

  return (
    <div ref={setNodeRef}>
      {/* Column header */}
      <div className="flex items-center gap-2 mb-2">
        <div className={`w-2 h-2 rounded-full ${dotColor}`} />
        <span className={`text-sm font-medium ${color}`}>
          {label}
        </span>
        <span className="text-xs text-text-muted ml-1 tabular-nums">{count}</span>
      </div>

      {/* Drop zone */}
      <div
        className={`rounded-2xl border border-dashed min-h-[44px] transition-colors ${
          isOverZone
            ? "border-white/40 bg-white/[0.04]"
            : count === 0
            ? "border-border"
            : "border-transparent"
        }`}
      >
        {children}
      </div>
    </div>
  );
}

function DraggableMuscleChip({
  muscle,
  priority,
  dotColor,
  onTap,
  onRemove,
}: {
  muscle: MuscleGroup;
  priority: MusclePriority;
  dotColor: string;
  onTap: () => void;
  onRemove?: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    isDragging,
  } = useDraggable({
    id: muscle,
    data: { type: "muscle", priority },
  });

  const style: React.CSSProperties = {
    transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined,
    opacity: isDragging ? 0.3 : 1,
    zIndex: isDragging ? 50 : undefined,
  };

  const isAssigned = priority !== "none";

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={(e) => {
        if (!isDragging) {
          e.stopPropagation();
          onTap();
        }
      }}
      className={`min-h-[44px] px-3.5 rounded-full text-sm font-medium flex items-center gap-2 border cursor-grab active:cursor-grabbing touch-none select-none transition-colors ${
        !isAssigned
          ? "bg-white/[0.03] border-white/[0.08] text-text-muted"
          : "bg-white/[0.07] border-white/[0.14] text-foreground"
      }`}
    >
      <div className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
      {SHORT_NAMES[muscle]}
      {isAssigned && onRemove && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          aria-label={`Remove ${SHORT_NAMES[muscle]}`}
          className="relative ml-0.5 -mr-1 w-4 h-4 flex items-center justify-center rounded-full text-text-muted hover:text-foreground hover:bg-white/10 transition-colors before:absolute before:-inset-3.5 before:content-['']"
        >
          <X size={10} />
        </button>
      )}
    </div>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** What the generated days actually are, for display. */
function describeSplit(days: { name: string }[], fallbackDays: number): string {
  const names = days.map((d) => d.name.toLowerCase());
  if (names.length === 0) return determineSplitType(fallbackDays);
  const has = (w: string) => names.some((n) => n.includes(w));
  if (names.every((n) => n.includes("full"))) return "Full body";
  if (has("upper") || has("lower")) return has("full") || has("push") || has("pull") ? "Hybrid" : "Upper, lower";
  if (has("push") || has("pull") || has("legs")) return "Push, pull, legs";
  return "Custom";
}

function determineSplitType(totalDays: number): Split {
  if (totalDays <= 3) return "Full Body";
  if (totalDays === 4) return "Upper/Lower";
  return "PPL";
}

// ── Sub-Components ───────────────────────────────────────────────────────────

function ExercisePickerInline({
  muscle,
  onSelect,
  excludeIds,
}: {
  muscle: MuscleGroup;
  onSelect: (exerciseId: string) => void;
  excludeIds: string[];
}) {
  const exercises = getPrimaryExercisesForMuscle(muscle).filter(
    (e) => !excludeIds.includes(e.id)
  );

  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={spring.snappy}
      className="overflow-hidden"
    >
      <div className="mt-2 max-h-48 overflow-y-auto rounded-xl bg-background p-2 space-y-1">
        {exercises.map((ex) => (
          <button
            key={ex.id}
            onClick={() => onSelect(ex.id)}
            className="w-full flex items-center gap-2 px-3 py-2 min-h-[44px] rounded-xl text-left text-sm
                       text-foreground/80 hover:bg-white/5 active:scale-[0.97] transition-all"
          >
            <span className="text-xs">{EQUIPMENT_ICONS[ex.equipment] ?? "BB"}</span>
            <span className="flex-1 truncate">{ex.name}</span>
            <span className="text-[10px] text-text-muted">T{ex.tier}</span>
          </button>
        ))}
        {exercises.length === 0 && (
          <p className="text-center text-xs text-text-muted py-4">No more exercises available</p>
        )}
      </div>
    </motion.div>
  );
}

// ── Add Exercise Picker (multi-muscle, for adding new exercises to a day) ────
function AddExercisePickerInline({
  dayMuscles,
  excludeIds,
  onSelect,
}: {
  dayMuscles: MuscleGroup[];
  excludeIds: string[];
  onSelect: (exerciseId: string, muscle: MuscleGroup) => void;
}) {
  const [selectedMuscle, setSelectedMuscle] = useState<MuscleGroup>(dayMuscles[0] ?? "Chest");
  const customExercises = useAppStore((s) => s.customExercises);

  const allExercises = [
    ...getPrimaryExercisesForMuscle(selectedMuscle),
    ...customExercises.filter((e) => e.primaryMuscle === selectedMuscle),
  ].filter((e) => !excludeIds.includes(e.id));

  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={spring.snappy}
      className="overflow-hidden"
    >
      <div className="mt-2 rounded-xl bg-background border border-border p-2">
        {/* Muscle tabs */}
        <div className="flex gap-1 flex-wrap mb-2">
          {ALL_MUSCLE_GROUPS.map((muscle) => (
            <button
              key={muscle}
              onClick={() => setSelectedMuscle(muscle)}
              className={`min-h-[44px] px-3 rounded-full text-xs font-medium transition-colors ${
                selectedMuscle === muscle
                  ? "bg-accent text-background"
                  : "bg-white/[0.06] text-text-muted pointer-fine:hover:text-foreground/80"
              }`}
            >
              {SHORT_NAMES[muscle]}
            </button>
          ))}
        </div>

        {/* Exercise list */}
        <div className="max-h-48 overflow-y-auto space-y-1">
          {allExercises.map((ex) => (
            <button
              key={ex.id}
              onClick={() => onSelect(ex.id, selectedMuscle)}
              className="w-full flex items-center gap-2 px-3 py-2 min-h-[44px] rounded-xl text-left text-sm
                         text-foreground/80 hover:bg-white/5 active:scale-[0.97] transition-all"
            >
              <span className="text-xs text-text-muted">{EQUIPMENT_ICONS[ex.equipment] ?? "BB"}</span>
              <span className="flex-1 truncate">{ex.name}</span>
              <span className="text-[10px] text-text-muted">T{ex.tier}</span>
            </button>
          ))}
          {allExercises.length === 0 && (
            <p className="text-center text-xs text-text-muted py-4">No more exercises for {SHORT_NAMES[selectedMuscle]}</p>
          )}
        </div>
      </div>
    </motion.div>
  );
}

// ── Main Component ───────────────────────────────────────────────────────────

export function MesoBuilder({ onClose, onCreated }: MesoBuilderProps) {
  const profile = useAppStore((s) => s.profile);
  const createMesocycle = useAppStore((s) => s.createMesocycle);
  const allExercises = useAppStore((s) => s.exercises);
  const { showToast } = useToast();

  // Step management
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);

  // Mode toggle: "smart" (AI) or "custom" (manual)
  const [mode, setMode] = useState<"smart" | "custom">("smart");

  // Step 1 state
  const [priorities, setPriorities] = useState<Record<MuscleGroup, MusclePriority>>(() => {
    const initial: Record<string, MusclePriority> = {};
    ALL_MUSCLE_GROUPS.forEach((m) => (initial[m] = "none"));
    return initial as Record<MuscleGroup, MusclePriority>;
  });
  const [trainingDays, setTrainingDays] = useState(profile?.availableDays ?? 4);

  // Step 2 state (smart)
  const [generatedDays, setGeneratedDays] = useState<GeneratedDay[]>([]);
  const [expandedDay, setExpandedDay] = useState<number | null>(null);
  const [addingExerciseForDay, setAddingExerciseForDay] = useState<number | null>(null);
  const [swappingExercise, setSwappingExercise] = useState<{ dayIdx: number; exIdx: number } | null>(null);

  // Step 2 state (custom)
  const [customDays, setCustomDays] = useState<CustomDay[]>([]);
  const [customExpandedDay, setCustomExpandedDay] = useState<number | null>(null);
  const [customSwapping, setCustomSwapping] = useState<{ dayIdx: number; exIdx: number } | null>(null);
  const [customAddingMuscle, setCustomAddingMuscle] = useState<number | null>(null);

  // Step 3 state
  const [mesoName, setMesoName] = useState("Hypertrophy Block");
  const [duration, setDuration] = useState(5);

  // ── Priority cycling ────────────────────────────────────────────────────

  const [confirmNone, setConfirmNone] = useState<{ muscle: MuscleGroup } | null>(null);
  const [draggingMuscle, setDraggingMuscle] = useState<MuscleGroup | null>(null);

  // dnd-kit sensors: tuned for mobile touch (higher distance to avoid pointer capture errors)
  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } })
  );

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setDraggingMuscle(event.active.id as MuscleGroup);
  }, []);

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    setDraggingMuscle(null);
    const { active, over } = event;
    if (!over) return;

    const muscle = active.id as MuscleGroup;
    const targetPriority = over.id as MusclePriority;

    // If dropping into same column, do nothing
    if (priorities[muscle] === targetPriority) return;

    // If dropping into "none", show confirmation
    if (targetPriority === "none") {
      setConfirmNone({ muscle });
      return;
    }

    setPriorities((prev) => ({ ...prev, [muscle]: targetPriority }));
  }, [priorities]);

  const confirmNotTraining = useCallback(() => {
    if (confirmNone) {
      setPriorities((prev) => ({ ...prev, [confirmNone.muscle]: "none" as MusclePriority }));
      setConfirmNone(null);
    }
  }, [confirmNone]);

  const cyclePriority = useCallback((muscle: MuscleGroup) => {
    setPriorities((prev) => {
      const current = prev[muscle];
      const idx = PRIORITY_ORDER.indexOf(current);
      const next = PRIORITY_ORDER[(idx + 1) % PRIORITY_ORDER.length];
      if (next === "none") {
        setConfirmNone({ muscle });
        return prev;
      }
      return { ...prev, [muscle]: next };
    });
  }, []);

  // ── Build plan (smart mode) ─────────────────────────────────────────────

  const favoriteExercises = useAppStore((s) => s.favoriteExercises);

  // ── Step navigation ─────────────────────────────────────────────────────
  const [showUnassignedConfirm, setShowUnassignedConfirm] = useState(false);
  const maxStep = mode === "smart" ? 3 : 2;

  function generateDaySplitOnly() {
    // Days with muscles assigned from the priorities, but WITHOUT exercises
    setGeneratedDays(generateDaySplit(priorities, trainingDays));
    setExpandedDay(0);
  }

  function fillExercisesWithAI() {
    // Populate exercises for days that have muscles but empty exercises
    const days = generateSplit(priorities, trainingDays, favoriteExercises);
    // Merge: keep existing day names/muscles from generatedDays, but fill in exercises from generated
    setGeneratedDays((prev) => {
      return prev.map((day, idx) => {
        if (day.exercises.length > 0) return day; // already has exercises, skip
        const generated = days[idx];
        if (!generated) return day;
        return { ...day, exercises: generated.exercises };
      });
    });
  }

  function advanceFromStep1AI() {
    const unassigned = ALL_MUSCLE_GROUPS.filter((m) => priorities[m] === "none");
    if (unassigned.length > 0) {
      setShowUnassignedConfirm(true);
      return;
    }
    generateDaySplitOnly();
    setDirection(1);
    setStep(2);
  }

  function next() {
    setDirection(1);
    setStep((s) => Math.min(s + 1, maxStep));
  }

  function confirmAdvanceWithUnassigned() {
    setShowUnassignedConfirm(false);
    generateDaySplitOnly();
    setDirection(1);
    setStep(2);
  }

  function prev() {
    if (step === 1 && mode === "custom") {
      setDirection(-1);
      setMode("smart"); // reset mode
      setStep(0);
      return;
    }
    setDirection(-1);
    setStep((s) => Math.max(s - 1, 0));
  }

  function handleBuildPlan() {
    const days = generateSplit(priorities, trainingDays, favoriteExercises);
    setGeneratedDays(days);
    setExpandedDay(0);
  }

  // ── Build plan (custom mode) ────────────────────────────────────────────

  function initCustomDays() {
    const days: CustomDay[] = [];
    for (let i = 0; i < trainingDays; i++) {
      days.push({ name: `Day ${i + 1}`, muscles: [], exercises: [] });
    }
    setCustomDays(days);
    setCustomExpandedDay(0);
  }

  // ── Exercise swap (smart) ──────────────────────────────────────────────

  function handleSmartSwap(dayIdx: number, exIdx: number, newExerciseId: string) {
    setGeneratedDays((prev) => {
      const updated = [...prev];
      const day = { ...updated[dayIdx] };
      const exercises = [...day.exercises];
      exercises[exIdx] = { ...exercises[exIdx], exerciseId: newExerciseId };
      day.exercises = exercises;
      updated[dayIdx] = day;
      return updated;
    });
    setSwappingExercise(null);
  }

  function handleSmartRemove(dayIdx: number, exIdx: number) {
    setGeneratedDays((prev) => {
      const updated = [...prev];
      const day = { ...updated[dayIdx] };
      day.exercises = day.exercises.filter((_, i) => i !== exIdx);
      updated[dayIdx] = day;
      return updated;
    });
  }

  function handleSmartMoveUp(dayIdx: number, exIdx: number) {
    if (exIdx === 0) return;
    setGeneratedDays((prev) => {
      const updated = [...prev];
      const day = { ...updated[dayIdx] };
      const exercises = [...day.exercises];
      [exercises[exIdx - 1], exercises[exIdx]] = [exercises[exIdx], exercises[exIdx - 1]];
      day.exercises = exercises;
      updated[dayIdx] = day;
      return updated;
    });
  }

  function handleSmartMoveDown(dayIdx: number, exIdx: number) {
    setGeneratedDays((prev) => {
      const updated = [...prev];
      const day = { ...updated[dayIdx] };
      if (exIdx >= day.exercises.length - 1) return prev;
      const exercises = [...day.exercises];
      [exercises[exIdx], exercises[exIdx + 1]] = [exercises[exIdx + 1], exercises[exIdx]];
      day.exercises = exercises;
      updated[dayIdx] = day;
      return updated;
    });
  }

  function handleSmartReorder(dayIdx: number, oldIndex: number, newIndex: number) {
    setGeneratedDays((prev) => {
      const updated = [...prev];
      const day = { ...updated[dayIdx] };
      day.exercises = arrayMove(day.exercises, oldIndex, newIndex);
      updated[dayIdx] = day;
      return updated;
    });
  }

  function handleAddExerciseToDay(dayIdx: number, exerciseId: string, muscle: MuscleGroup) {
    setGeneratedDays((prev) => {
      const updated = [...prev];
      const day = { ...updated[dayIdx] };
      day.exercises = [...day.exercises, { exerciseId, muscle }];
      updated[dayIdx] = day;
      return updated;
    });
    setAddingExerciseForDay(null);
  }

  // Sensors for exercise reordering within a day
  const exerciseSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } })
  );

  // ── Custom mode handlers ───────────────────────────────────────────────

  function toggleCustomMuscle(dayIdx: number, muscle: MuscleGroup) {
    setCustomDays((prev) => {
      const updated = [...prev];
      const day = { ...updated[dayIdx] };
      if (day.muscles.includes(muscle)) {
        day.muscles = day.muscles.filter((m) => m !== muscle);
        day.exercises = day.exercises.filter((e) => e.muscle !== muscle);
      } else {
        day.muscles = [...day.muscles, muscle];
        // Auto-add top exercise
        const top = getTopExercisesForMuscle(muscle, 1);
        if (top.length > 0) {
          day.exercises = [...day.exercises, { exerciseId: top[0].id, muscle }];
        }
      }
      updated[dayIdx] = day;
      return updated;
    });
  }

  function handleCustomSwap(dayIdx: number, exIdx: number, newExerciseId: string) {
    setCustomDays((prev) => {
      const updated = [...prev];
      const day = { ...updated[dayIdx] };
      const exercises = [...day.exercises];
      exercises[exIdx] = { ...exercises[exIdx], exerciseId: newExerciseId };
      day.exercises = exercises;
      updated[dayIdx] = day;
      return updated;
    });
    setCustomSwapping(null);
  }

  function handleCustomRemove(dayIdx: number, exIdx: number) {
    setCustomDays((prev) => {
      const updated = [...prev];
      const day = { ...updated[dayIdx] };
      day.exercises = day.exercises.filter((_, i) => i !== exIdx);
      updated[dayIdx] = day;
      return updated;
    });
  }

  function handleCustomAddExercise(dayIdx: number, muscle: MuscleGroup, exerciseId: string) {
    setCustomDays((prev) => {
      const updated = [...prev];
      const day = { ...updated[dayIdx] };
      day.exercises = [...day.exercises, { exerciseId, muscle }];
      updated[dayIdx] = day;
      return updated;
    });
    setCustomAddingMuscle(null);
  }

  function updateCustomDayName(dayIdx: number, name: string) {
    setCustomDays((prev) => {
      const updated = [...prev];
      updated[dayIdx] = { ...updated[dayIdx], name };
      return updated;
    });
  }

  // ── Frequency count for custom mode ─────────────────────────────────────

  const muscleFrequency = useMemo(() => {
    const freq: Record<string, number> = {};
    ALL_MUSCLE_GROUPS.forEach((m) => (freq[m] = 0));
    const days = mode === "smart" ? generatedDays : customDays;
    for (const day of days) {
      const seen = new Set<string>();
      for (const ex of day.exercises) {
        if (!seen.has(ex.muscle)) {
          freq[ex.muscle] = (freq[ex.muscle] ?? 0) + 1;
          seen.add(ex.muscle);
        }
      }
    }
    return freq as Record<MuscleGroup, number>;
  }, [customDays, generatedDays, mode]);

  // ── Total exercise counts (gate the "Next"/"Create" buttons) ─────────────

  const smartTotalExercises = useMemo(
    () => generatedDays.reduce((sum, d) => sum + d.exercises.length, 0),
    [generatedDays]
  );
  const customTotalExercises = useMemo(
    () => customDays.reduce((sum, d) => sum + d.exercises.length, 0),
    [customDays]
  );

  // ── Effective priorities ────────────────────────────────────────────────
  // Custom mode never shows the kanban board, so `priorities` stays all-"none";
  // derive priorities from the muscles actually assigned to days instead.
  // In smart mode, upgrade any "none" muscle that nonetheless has exercises
  // (e.g. added manually after "Continue Anyway").

  const effectivePriorities = useMemo(() => {
    if (mode === "custom") {
      const derived = {} as Record<MuscleGroup, MusclePriority>;
      ALL_MUSCLE_GROUPS.forEach((m) => {
        derived[m] = customDays.some((d) => d.exercises.some((e) => e.muscle === m))
          ? "normal"
          : "none";
      });
      return derived;
    }
    const upgraded = { ...priorities };
    ALL_MUSCLE_GROUPS.forEach((m) => {
      if (
        upgraded[m] === "none" &&
        generatedDays.some((d) => d.exercises.some((e) => e.muscle === m))
      ) {
        upgraded[m] = "normal";
      }
    });
    return upgraded;
  }, [mode, customDays, generatedDays, priorities]);

  // ── Volume preview data ─────────────────────────────────────────────────

  const volumeProgression = useMemo(() => {
    if (!profile) return null;
    return calculateAllVolumeProgressions(profile.volumeLandmarks, duration, effectivePriorities);
  }, [profile, duration, effectivePriorities]);

  // ── Create mesocycle ────────────────────────────────────────────────────

  function handleCreate() {
    if (!profile) return;

    const activeDays = mode === "smart" ? generatedDays : customDays;
    const splitType: Split = mode === "custom" ? "Custom" : determineSplitType(trainingDays);

    const workouts = workoutsFromDays(activeDays);

    const volProg = volumeProgression ?? calculateAllVolumeProgressions(
      profile.volumeLandmarks,
      duration,
      effectivePriorities
    );

    const totalExercises = workouts.reduce((sum, w) => sum + w.exercises.length, 0);
    if (workouts.length === 0 || totalExercises === 0) {
      showToast("Add at least one exercise before creating a mesocycle.", "error");
      return;
    }

    const mesocycle = newMesocycle({
      name: mesoName,
      split: splitType,
      durationWeeks: duration,
      workouts,
      volumeProgression: volProg,
      musclePriorities: effectivePriorities,
    });

    createMesocycle(mesocycle);
    onCreated(mesocycle.id);
  }

  // ── Lookup helper ──────────────────────────────────────────────────────

  function getExerciseName(id: string): string {
    // getExerciseById also resolves custom exercises (registered via providers)
    return getExerciseById(id)?.name ?? id;
  }

  // ── Render ─────────────────────────────────────────────────────────────

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[var(--z-overlay)] bg-background flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),12px)] pb-2 border-b border-white/[0.08]">
        <button
          onClick={step === 0 ? onClose : prev}
          aria-label={step === 0 ? "Close" : "Back"}
          className="w-11 h-11 flex items-center justify-center rounded-full bg-white/[0.06] active:scale-[0.97] transition-transform"
        >
          {step === 0 ? <X size={20} className="text-text-muted" /> : <ChevronLeft size={20} className="text-text-muted" />}
        </button>
        <div className="flex items-center gap-2 flex-1 max-w-[180px] mx-3">
          {Array.from({ length: maxStep + 1 }, (_, s) => (
            <div
              key={s}
              className={`h-1 flex-1 rounded-full transition-all duration-300 ${
                s <= step ? "bg-foreground" : "bg-white/10"
              }`}
            />
          ))}
        </div>
        <div className="w-11 shrink-0" />
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden relative">
        <AnimatePresence mode="wait" custom={direction}>
          {step === 0 && (
            <motion.div
              key="step-0"
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={slideTransition}
              className="absolute inset-0 overflow-y-auto px-4 pt-8 pb-32"
            >
              <h2 className="text-[28px] font-normal tracking-[-0.02em] mb-2">Create mesocycle</h2>
              <p className="text-sm text-text-muted mb-8">How would you like to build your training program?</p>

              <div className="space-y-3">
                {/* Auto-build card */}
                <button onClick={() => { setMode("smart"); setDirection(1); setStep(1); }} className="card w-full p-5 text-left active:scale-[0.98] transition-transform">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-white/[0.06] flex items-center justify-center shrink-0">
                      <Sparkles size={20} className="text-foreground/80" />
                    </div>
                    <div>
                      <h3 className="text-[15px] font-medium mb-0.5">Auto-build</h3>
                      <p className="text-xs text-text-muted">Set your priorities and generate an optimized plan with science-based exercise selection</p>
                    </div>
                  </div>
                </button>

                {/* Build Manually card */}
                <button onClick={() => { setMode("custom"); initCustomDays(); setDirection(1); setStep(1); }} className="card w-full p-5 text-left active:scale-[0.98] transition-transform">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-white/[0.06] flex items-center justify-center shrink-0">
                      <Dumbbell size={20} className="text-foreground/80" />
                    </div>
                    <div>
                      <h3 className="text-[15px] font-medium mb-0.5">Build manually</h3>
                      <p className="text-xs text-text-muted">Full control: add days, assign muscles, and pick exercises yourself</p>
                    </div>
                  </div>
                </button>
              </div>
            </motion.div>
          )}

          {step === 1 && mode === "smart" && (
            <motion.div
              key="step-1-priorities"
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={slideTransition}
              className="absolute inset-0 overflow-y-auto px-4 pt-4 pb-[calc(9rem+env(safe-area-inset-bottom))]"
            >
              {/* Title */}
              <h2 className="text-[28px] font-normal tracking-[-0.02em] text-foreground mb-1">
                Set muscle priorities
              </h2>
              <p className="text-sm text-text-muted mb-4">
                Drag each muscle to its priority level. Muscles not given a priority level will not be programmed.
              </p>

              {/* Kanban Muscle Priority Board with Drag & Drop */}
              <DndContext
                sensors={dndSensors}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
              >
                <div className="space-y-4 mb-6">
                  {/* Unassigned muscles: tap to assign */}
                  {(() => {
                    const unassigned = ALL_MUSCLE_GROUPS.filter((m) => priorities[m] === "none");
                    if (unassigned.length === 0) return null;
                    return (
                      <div className="mb-2">
                        <div className="flex flex-wrap gap-1.5">
                          {unassigned.map((muscle) => (
                            <DraggableMuscleChip
                              key={muscle}
                              muscle={muscle}
                              priority="none"
                              dotColor="bg-text-disabled"
                              onTap={() => cyclePriority(muscle)}
                            />
                          ))}
                        </div>
                        <p className="text-xs text-text-muted mt-2">Tap to cycle (Maintain, Train, Grow, Emphasize), or drag onto a tier</p>
                      </div>
                    );
                  })()}

                  {/* Priority columns */}
                  {KANBAN_COLUMNS.map((col) => {
                    const musclesInColumn = ALL_MUSCLE_GROUPS.filter(
                      (m) => priorities[m] === col.priority
                    );
                    return (
                      <KanbanDropZone
                        key={col.priority}
                        id={col.priority}
                        label={col.label}
                        color={col.color}
                        dotColor={col.dotColor}
                        desc={col.desc}
                        count={musclesInColumn.length}
                        isOver={false}
                      >
                        {musclesInColumn.length === 0 ? (
                          <p className="text-xs text-text-muted py-3 text-center">{col.desc}</p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5 p-1">
                            {musclesInColumn.map((muscle) => (
                              <DraggableMuscleChip
                                key={muscle}
                                muscle={muscle}
                                priority={col.priority}
                                dotColor={col.dotColor}
                                onTap={() => cyclePriority(muscle)}
                                onRemove={() => setPriorities((prev) => ({ ...prev, [muscle]: "none" as MusclePriority }))}
                              />
                            ))}
                          </div>
                        )}
                      </KanbanDropZone>
                    );
                  })}
                </div>

                {/* Drag overlay: the floating chip while dragging */}
                <DragOverlay>
                  {draggingMuscle && (
                    <div className="glass min-h-[44px] px-3.5 rounded-full text-sm font-medium flex items-center gap-2 text-foreground">
                      <div className="w-1.5 h-1.5 rounded-full bg-foreground" />
                      {SHORT_NAMES[draggingMuscle]}
                    </div>
                  )}
                </DragOverlay>
              </DndContext>

              {/* Not Training confirmation */}
              <Sheet
                open={!!confirmNone}
                onClose={() => setConfirmNone(null)}
                title={confirmNone ? `Remove ${confirmNone.muscle}?` : undefined}
                footer={
                  <div className="flex gap-3">
                    <Button variant="secondary" className="flex-1" onClick={() => setConfirmNone(null)}>
                      Keep training
                    </Button>
                    <Button variant="danger" className="flex-1" onClick={confirmNotTraining}>
                      Remove
                    </Button>
                  </div>
                }
              >
                {confirmNone && (
                  <div className="flex items-start gap-3">
                    <AlertTriangle size={20} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
                    <p className="text-sm text-text-muted">
                      <strong>{confirmNone.muscle}</strong> will not be programmed in this mesocycle. No exercises will be included for this muscle group.
                    </p>
                  </div>
                )}
              </Sheet>

              {/* Unassigned muscles confirmation */}
              <Sheet
                open={showUnassignedConfirm}
                onClose={() => setShowUnassignedConfirm(false)}
                title="Unassigned muscles"
                footer={
                  <div className="flex gap-3">
                    <Button variant="secondary" className="flex-1" onClick={() => setShowUnassignedConfirm(false)}>
                      Go back
                    </Button>
                    {ALL_MUSCLE_GROUPS.some((m) => priorities[m] !== "none") && (
                      <Button className="flex-1" onClick={confirmAdvanceWithUnassigned}>
                        Continue anyway
                      </Button>
                    )}
                  </div>
                }
              >
                <div className="flex items-start gap-3">
                  <AlertTriangle size={20} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
                  <div>
                    <p className="text-sm text-text-muted mb-3">
                      {ALL_MUSCLE_GROUPS.some((m) => priorities[m] !== "none")
                        ? "These muscles have no priority yet and will not be trained:"
                        : "Pick at least one muscle to train before continuing."}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_MUSCLE_GROUPS.filter((m) => priorities[m] === "none").map((m) => (
                        <span key={m} className="px-2.5 py-1 rounded-full bg-white/[0.06] text-xs text-text-muted">
                          {SHORT_NAMES[m]}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </Sheet>

              {/* Training Days */}
              <div className="mb-6">
                <h3 className="text-xl font-normal tracking-[-0.01em] text-foreground mb-3">
                  Training days per week
                </h3>
                <div className="flex gap-2">
                  {[2, 3, 4, 5, 6, 7].map((d) => (
                    <button
                      key={d}
                      onClick={() => setTrainingDays(d)}
                      className={`flex-1 h-11 rounded-full text-sm font-semibold transition-all active:scale-[0.97] ${
                        trainingDays === d
                          ? "bg-accent text-background"
                          : "bg-white/[0.04] text-text-muted border border-white/[0.08]"
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

            </motion.div>
          )}

          {step === 2 && mode === "smart" && (
            <motion.div
              key="step-2-smart"
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={slideTransition}
              className="absolute inset-0 overflow-y-auto px-4 pt-4 pb-32"
            >
              <div className="flex items-center gap-2 mb-1">
                <Sparkles size={18} className="text-foreground/80" />
                <h2 className="text-[28px] font-normal tracking-[-0.02em] text-foreground">Your plan</h2>
              </div>
              <p className="text-sm text-text-muted mb-4">
                {generatedDays.length} training days with muscles assigned. Tap to review & customize.
              </p>

              {/* Auto-fill exercises button */}
              {generatedDays.some((d) => d.muscles.length > 0 && d.exercises.length === 0) && (
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  onClick={fillExercisesWithAI}
                  className="glass w-full mb-4 h-12 rounded-full text-foreground font-semibold text-sm
                             flex items-center justify-center gap-2
                             active:scale-[0.97] transition-transform"
                >
                  <Sparkles size={16} />
                  Auto-fill exercises
                </motion.button>
              )}

              <div className="space-y-3">
                {generatedDays.map((day, dayIdx) => {
                  const isExpanded = expandedDay === dayIdx;
                  return (
                    <motion.div
                      key={dayIdx}
                      layout
                      className="card overflow-hidden"
                    >
                      {/* Day header */}
                      <button
                        onClick={() => setExpandedDay(isExpanded ? null : dayIdx)}
                        className="w-full flex items-center justify-between px-4 py-3.5 active:scale-[0.99] transition-transform"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-white/[0.06] flex items-center justify-center">
                            <Dumbbell size={16} className="text-foreground/80" />
                          </div>
                          <div className="text-left">
                            <div className="flex items-center gap-1.5 w-36 border-b border-border focus-within:border-foreground/60 transition-colors">
                              <input
                                type="text"
                                value={day.name}
                                onChange={(e) => {
                                  e.stopPropagation();
                                  setGeneratedDays((prev) => {
                                    const updated = [...prev];
                                    updated[dayIdx] = { ...updated[dayIdx], name: e.target.value };
                                    return updated;
                                  });
                                }}
                                onClick={(e) => e.stopPropagation()}
                                className="text-[15px] font-medium text-foreground bg-transparent border-none flex-1 min-w-0 min-h-[44px]"
                                placeholder="Day name"
                                aria-label="Day name"
                              />
                              <Pencil size={11} className="text-text-muted shrink-0" aria-hidden="true" />
                            </div>
                            <p className="text-xs text-text-muted mt-0.5">
                              {day.exercises.length} exercise{day.exercises.length !== 1 ? "s" : ""}
                            </p>
                          </div>
                        </div>
                        <motion.div
                          animate={{ rotate: isExpanded ? 180 : 0 }}
                          transition={spring.snappy}
                        >
                          <ChevronDown size={16} className="text-text-muted" />
                        </motion.div>
                      </button>

                      {/* Expanded exercises */}
                      <AnimatePresence>
                        {isExpanded && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={spring.snappy}
                            className="overflow-hidden"
                          >
                            <div className="px-3 pb-3 space-y-1.5">
                              <DndContext
                                sensors={exerciseSensors}
                                onDragEnd={(event) => {
                                  const { active, over } = event;
                                  if (!over || active.id === over.id) return;
                                  const oldIndex = day.exercises.findIndex((_, i) => `${dayIdx}-${i}` === active.id);
                                  const newIndex = day.exercises.findIndex((_, i) => `${dayIdx}-${i}` === over.id);
                                  if (oldIndex !== -1 && newIndex !== -1) handleSmartReorder(dayIdx, oldIndex, newIndex);
                                }}
                              >
                                <SortableContext
                                  items={day.exercises.map((_, i) => `${dayIdx}-${i}`)}
                                  strategy={verticalListSortingStrategy}
                                >
                              {day.exercises.map((ex, exIdx) => {
                                const muscleColor = MUSCLE_COLORS_MAP[ex.muscle] ?? "#a3a6ad";
                                const priority = priorities[ex.muscle];
                                const priorityLabel = PRIORITY_CONFIG[priority]?.label ?? "";
                                return (
                                <SortableExerciseItem key={`${dayIdx}-${exIdx}`} id={`${dayIdx}-${exIdx}`}>
                                  <SwipeToDelete onDelete={() => handleSmartRemove(dayIdx, exIdx)}>
                                  <div className="card-flat flex items-center gap-3 py-2.5 px-3">
                                    {/* Drag handle */}
                                    <div className="shrink-0 touch-none cursor-grab active:cursor-grabbing text-text-disabled">
                                      <GripVertical size={16} />
                                    </div>

                                    {/* Muscle color indicator */}
                                    <div className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: muscleColor }} aria-hidden="true" />

                                    {/* Exercise info */}
                                    <div className="flex-1 min-w-0">
                                      <p className="text-sm font-medium text-foreground truncate">
                                        {getExerciseName(ex.exerciseId)}
                                      </p>
                                      <div className="flex items-center gap-2 mt-0.5">
                                        <span className="text-xs text-text-muted">
                                          {SHORT_NAMES[ex.muscle]}
                                        </span>
                                        <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full ${
                                          priority === "top"
                                            ? "bg-accent text-background"
                                            : priority === "high"
                                            ? "border border-white/30 text-foreground"
                                            : priority === "maintenance"
                                            ? "bg-elevated text-foreground/80"
                                            : priority === "none"
                                            ? "bg-white/[0.06] text-text-muted"
                                            : "bg-white/[0.04] text-text-light"
                                        }`}>
                                          {priority === "top" && <span aria-hidden="true" className="tabular-nums opacity-80">1</span>}
                                          {priority === "high" && <span aria-hidden="true" className="tabular-nums opacity-80">2</span>}
                                          {priorityLabel || "Normal"}
                                        </span>
                                      </div>
                                    </div>

                                    {/* Swap exercise */}
                                    <button
                                      onClick={() =>
                                        setSwappingExercise(
                                          swappingExercise?.dayIdx === dayIdx && swappingExercise?.exIdx === exIdx
                                            ? null
                                            : { dayIdx, exIdx }
                                        )
                                      }
                                      className="w-11 h-11 flex items-center justify-center rounded-full text-text-muted pointer-fine:hover:text-foreground pointer-fine:hover:bg-white/[0.06] active:scale-[0.9] transition-all"
                                      aria-label="Swap exercise"
                                    >
                                      <RefreshCw size={14} />
                                    </button>
                                  </div>
                                  </SwipeToDelete>

                                  {/* Inline exercise picker */}
                                  <AnimatePresence>
                                    {swappingExercise?.dayIdx === dayIdx &&
                                      swappingExercise?.exIdx === exIdx && (
                                        <ExercisePickerInline
                                          muscle={ex.muscle}
                                          onSelect={(id) => handleSmartSwap(dayIdx, exIdx, id)}
                                          excludeIds={day.exercises.map((e) => e.exerciseId)}
                                        />
                                      )}
                                  </AnimatePresence>
                                </SortableExerciseItem>
                                );
                              })}
                                </SortableContext>
                              </DndContext>

                              {/* Add Exercise button */}
                              <button
                                onClick={() => setAddingExerciseForDay(addingExerciseForDay === dayIdx ? null : dayIdx)}
                                className="w-full mt-2 min-h-[44px] rounded-full border border-dashed border-border text-xs font-medium text-text-muted flex items-center justify-center gap-1.5 pointer-fine:hover:border-white/30 pointer-fine:hover:text-foreground transition-colors active:scale-[0.98]"
                              >
                                <Plus size={14} />
                                Add exercise
                              </button>

                              {/* Inline exercise picker for adding */}
                              <AnimatePresence>
                                {addingExerciseForDay === dayIdx && (
                                  <AddExercisePickerInline
                                    dayMuscles={day.muscles}
                                    excludeIds={day.exercises.map((e) => e.exerciseId)}
                                    onSelect={(exerciseId, muscle) => handleAddExerciseToDay(dayIdx, exerciseId, muscle)}
                                  />
                                )}
                              </AnimatePresence>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.div>
                  );
                })}
              </div>
            </motion.div>
          )}

          {step === 1 && mode === "custom" && (
            <motion.div
              key="step-1-custom"
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={slideTransition}
              className="absolute inset-0 overflow-y-auto px-4 pt-4 pb-32"
            >
              <div className="flex items-center gap-2 mb-1">
                <Dumbbell size={18} className="text-foreground/80" />
                <h2 className="text-[28px] font-normal tracking-[-0.02em] text-foreground">Build your days</h2>
              </div>
              <p className="text-sm text-text-muted mb-4">
                Add muscles and exercises to each training day.
              </p>

              <div className="space-y-3">
                {customDays.map((day, dayIdx) => {
                  const isExpanded = customExpandedDay === dayIdx;
                  // Muscles not yet assigned to this day
                  const availableMuscles = ALL_MUSCLE_GROUPS.filter(
                    (m) => !day.muscles.includes(m)
                  );

                  return (
                    <motion.div
                      key={dayIdx}
                      layout
                      className="card overflow-hidden"
                    >
                      {/* Day header */}
                      <button
                        onClick={() => setCustomExpandedDay(isExpanded ? null : dayIdx)}
                        className="w-full flex items-center justify-between px-4 py-3.5 active:scale-[0.99] transition-transform"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-white/[0.06] flex items-center justify-center">
                            <Dumbbell size={16} className="text-foreground/80" />
                          </div>
                          <div className="text-left">
                            <div className="flex items-center gap-1.5 w-36 border-b border-border focus-within:border-foreground/60 transition-colors">
                              <input
                                type="text"
                                value={day.name}
                                onChange={(e) => {
                                  e.stopPropagation();
                                  updateCustomDayName(dayIdx, e.target.value);
                                }}
                                onClick={(e) => e.stopPropagation()}
                                className="text-[15px] font-medium text-foreground bg-transparent border-none flex-1 min-w-0 min-h-[44px]"
                                placeholder="Day name"
                                aria-label="Day name"
                              />
                              <Pencil size={11} className="text-text-muted shrink-0" aria-hidden="true" />
                            </div>
                            <p className="text-xs text-text-muted mt-0.5">
                              {day.muscles.length} muscle{day.muscles.length !== 1 ? "s" : ""} · {day.exercises.length} exercise{day.exercises.length !== 1 ? "s" : ""}
                            </p>
                          </div>
                        </div>
                        <motion.div
                          animate={{ rotate: isExpanded ? 180 : 0 }}
                          transition={spring.snappy}
                        >
                          <ChevronDown size={16} className="text-text-muted" />
                        </motion.div>
                      </button>

                      {/* Expanded content */}
                      <AnimatePresence>
                        {isExpanded && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={spring.snappy}
                            className="overflow-hidden"
                          >
                            <div className="px-3 pb-3">
                              {/* Muscle chips: tap to add/remove */}
                              <div className="mb-3">
                                <p className="text-sm text-text-muted mb-2 px-1">
                                  Muscles
                                </p>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {day.muscles.length === 0 && (
                                    <span className="text-xs text-text-muted py-1">
                                      No muscles assigned
                                    </span>
                                  )}
                                  {day.muscles.map((muscle) => {
                                    const muscleColor = MUSCLE_COLORS_MAP[muscle] ?? "#a3a6ad";
                                    return (
                                      <button
                                        key={muscle}
                                        onClick={() => toggleCustomMuscle(dayIdx, muscle)}
                                        className="min-h-[44px] px-3.5 rounded-full text-sm font-medium flex items-center gap-1.5
                                                   border border-white/[0.16] bg-white/[0.08] text-foreground
                                                   active:scale-[0.95] transition-transform"
                                      >
                                        <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: muscleColor }} />
                                        {SHORT_NAMES[muscle]}
                                        <X size={10} className="text-text-muted ml-0.5" />
                                      </button>
                                    );
                                  })}
                                  {/* Add muscle button */}
                                  {availableMuscles.length > 0 && (
                                    <button
                                      onClick={() => setCustomAddingMuscle(customAddingMuscle === dayIdx ? null : dayIdx)}
                                      className="min-h-[44px] px-3.5 rounded-full text-sm font-medium flex items-center gap-1.5
                                                 border border-dashed border-white/[0.15] text-text-muted
                                                 pointer-fine:hover:border-white/30 pointer-fine:hover:text-foreground
                                                 active:scale-[0.95] transition-all"
                                    >
                                      <Plus size={12} />
                                      Add
                                    </button>
                                  )}
                                </div>

                                {/* Available muscles dropdown */}
                                <AnimatePresence>
                                  {customAddingMuscle === dayIdx && (
                                    <motion.div
                                      initial={{ height: 0, opacity: 0 }}
                                      animate={{ height: "auto", opacity: 1 }}
                                      exit={{ height: 0, opacity: 0 }}
                                      transition={spring.snappy}
                                      className="overflow-hidden"
                                    >
                                      <div className="mt-2 flex flex-wrap gap-1.5 p-2 rounded-2xl bg-background border border-border">
                                        {availableMuscles.map((muscle) => {
                                          const muscleColor = MUSCLE_COLORS_MAP[muscle] ?? "#a3a6ad";
                                          return (
                                            <button
                                              key={muscle}
                                              onClick={() => {
                                                toggleCustomMuscle(dayIdx, muscle);
                                                setCustomAddingMuscle(null);
                                              }}
                                              className="min-h-[44px] px-3.5 rounded-full text-sm font-medium flex items-center gap-1.5
                                                         border border-white/[0.1] bg-white/[0.04] text-foreground/80
                                                         hover:bg-white/[0.08] active:scale-[0.95] transition-all"
                                            >
                                              <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: muscleColor }} />
                                              {SHORT_NAMES[muscle]}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </motion.div>
                                  )}
                                </AnimatePresence>
                              </div>

                              {/* Exercises */}
                              {day.exercises.length > 0 && (
                                <div className="space-y-1.5">
                                  <p className="text-sm text-text-muted mb-1 px-1">
                                    Exercises
                                  </p>
                                  {day.exercises.map((ex, exIdx) => {
                                    const muscleColor = MUSCLE_COLORS_MAP[ex.muscle] ?? "#a3a6ad";
                                    return (
                                      <div key={`${ex.exerciseId}-${exIdx}`}>
                                        <div className="card-flat flex items-center gap-3 py-2.5 px-3">
                                          <div className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: muscleColor }} aria-hidden="true" />
                                          <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium text-foreground truncate">
                                              {getExerciseName(ex.exerciseId)}
                                            </p>
                                            <span className="text-xs text-text-muted">
                                              {SHORT_NAMES[ex.muscle]}
                                            </span>
                                          </div>
                                          <button
                                            onClick={() =>
                                              setCustomSwapping(
                                                customSwapping?.dayIdx === dayIdx && customSwapping?.exIdx === exIdx
                                                  ? null
                                                  : { dayIdx, exIdx }
                                              )
                                            }
                                            aria-label="Swap exercise"
                                            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-text-muted pointer-fine:hover:text-foreground pointer-fine:hover:bg-white/[0.06] active:scale-[0.9] transition-all"
                                          >
                                            <RefreshCw size={16} />
                                          </button>
                                          <button
                                            onClick={() => handleCustomRemove(dayIdx, exIdx)}
                                            aria-label="Remove exercise"
                                            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-text-muted pointer-fine:hover:text-danger active:scale-[0.9] transition-all"
                                          >
                                            <X size={16} />
                                          </button>
                                        </div>

                                        {/* Inline swap picker */}
                                        <AnimatePresence>
                                          {customSwapping?.dayIdx === dayIdx &&
                                            customSwapping?.exIdx === exIdx && (
                                              <ExercisePickerInline
                                                muscle={ex.muscle}
                                                onSelect={(id) => handleCustomSwap(dayIdx, exIdx, id)}
                                                excludeIds={day.exercises.map((e) => e.exerciseId)}
                                              />
                                            )}
                                        </AnimatePresence>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {/* Add exercise for each muscle on this day */}
                              {day.muscles.map((muscle) => {
                                const muscleColor = MUSCLE_COLORS_MAP[muscle] ?? "#a3a6ad";
                                const existingIds = day.exercises
                                  .filter((e) => e.muscle === muscle)
                                  .map((e) => e.exerciseId);
                                const available = getPrimaryExercisesForMuscle(muscle).filter(
                                  (e) => !existingIds.includes(e.id)
                                );
                                if (available.length === 0) return null;

                                return (
                                  <button
                                    key={`add-${muscle}`}
                                    onClick={() => {
                                      handleCustomAddExercise(dayIdx, muscle, available[0].id);
                                    }}
                                    className="w-full mt-1.5 flex items-center gap-2 px-3.5 min-h-[44px] rounded-full
                                               border border-dashed border-white/[0.1] text-text-muted text-xs
                                               pointer-fine:hover:border-white/30 pointer-fine:hover:text-foreground active:scale-[0.98] transition-all"
                                  >
                                    <Plus size={12} />
                                    <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: muscleColor }} />
                                    Add {SHORT_NAMES[muscle]} exercise
                                  </button>
                                );
                              })}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.div>
                  );
                })}
              </div>
            </motion.div>
          )}

          {((mode === "smart" && step === 3) || (mode === "custom" && step === 2)) && (
            <motion.div
              key="step-finalize"
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={slideTransition}
              className="absolute inset-0 overflow-y-auto px-4 pt-4 pb-32"
            >
              <div className="flex items-center gap-2 mb-1">
                <Target size={18} className="text-foreground/80" />
                <h2 className="text-[28px] font-normal tracking-[-0.02em] text-foreground">Finalize</h2>
              </div>
              <p className="text-sm text-text-muted mb-5">
                Name your mesocycle and set the duration.
              </p>

              {/* Name */}
              <div className="mb-5">
                <label className="text-xs font-medium text-text-muted mb-2 block">
                  Mesocycle name
                </label>
                <input
                  type="text"
                  value={mesoName}
                  onChange={(e) => setMesoName(e.target.value)}
                  className="w-full h-12 px-4 rounded-xl bg-white/[0.04] border border-white/[0.08]
                             text-foreground text-sm placeholder-text-muted 
                             focus:border-white/30 transition-colors"
                  placeholder="e.g., Hypertrophy Block"
                />
              </div>

              {/* Duration */}
              <div className="mb-6">
                <label className="text-xs font-medium text-text-muted mb-2 block">
                  Duration (weeks)
                </label>
                <div className="flex gap-2">
                  {[4, 5, 6, 7, 8].map((w) => (
                    <button
                      key={w}
                      onClick={() => setDuration(w)}
                      className={`flex-1 h-11 rounded-full text-sm font-semibold transition-all active:scale-[0.97] ${
                        duration === w
                          ? "bg-accent text-background"
                          : "bg-white/[0.04] text-text-muted border border-white/[0.08]"
                      }`}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              </div>

              {/* Volume Preview */}
              {volumeProgression && profile && (
                <div className="mb-6">
                  <label className="text-xs font-medium text-text-muted mb-3 block">
                    Weekly volume preview (sets per muscle)
                  </label>
                  <div className="card p-4 space-y-2.5">
                    {ALL_MUSCLE_GROUPS.map((muscle) => {
                      const prog = volumeProgression[muscle];
                      if (!prog || prog.length === 0) return null;
                      const isNotTraining = effectivePriorities[muscle] === "none";
                      const maxSets = Math.max(...prog, 1);
                      const week1 = prog[0];
                      const peakWeek = prog[prog.length - 2] ?? prog[prog.length - 1];

                      return (
                        <div key={muscle} className="flex items-center gap-3">
                          <span className="text-xs w-20 shrink-0 truncate text-text-muted">
                            {SHORT_NAMES[muscle]}
                          </span>
                          {isNotTraining ? (
                            <span className="flex-1 text-xs text-text-muted">Skipped</span>
                          ) : (
                          <>
                          <div className="flex-1 flex items-center gap-1 h-4">
                            {prog.map((sets, wIdx) => {
                              const isDeload = wIdx === prog.length - 1;
                              const width = Math.max((sets / (maxSets || 1)) * 100, 8);
                              return (
                                <div
                                  key={wIdx}
                                  className={`h-full rounded-full transition-all ${
                                    isDeload ? "bg-white/20" : "bg-white/70"
                                  }`}
                                  style={{
                                    width: `${width}%`,
                                    minWidth: "4px",
                                  }}
                                  title={`W${wIdx + 1}: ${sets} sets`}
                                />
                              );
                            })}
                          </div>
                          <span className={`text-xs w-12 text-right shrink-0 text-text-muted`}>
                            {week1}→{peakWeek}
                          </span>
                          </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Per-day volume summary */}
              <div className="mb-6">
                <label className="text-xs font-medium text-text-muted mb-3 block">
                  Sets per session (peak week)
                </label>
                <div className="card p-4 space-y-2">
                  {(mode === "smart" ? generatedDays : customDays).map((day, idx) => {
                    const totalSets = day.exercises.length * 3; // 3 sets per exercise
                    const isHigh = totalSets > 25;
                    return (
                      <div key={idx} className="flex items-center justify-between">
                        <span className="text-sm text-foreground">{day.name}</span>
                        <span className={`inline-flex items-center gap-1.5 text-sm font-medium tabular-nums ${
                          isHigh ? "text-warning" : "text-foreground"
                        }`}>
                          {isHigh && <AlertTriangle size={13} aria-hidden="true" />}
                          {totalSets} sets
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Summary */}
              <div className="card p-4 mb-4">
                <div className="space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-text-muted">Split</span>
                    <span className="text-foreground font-medium">
                      {mode === "custom" ? "Custom" : describeSplit(generatedDays, trainingDays)}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-text-muted">Days per week</span>
                    <span className="text-foreground font-medium">{trainingDays}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-text-muted">Duration</span>
                    <span className="text-foreground font-medium">{duration} weeks</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-text-muted">Total workouts</span>
                    <span className="text-foreground font-medium">
                      {(mode === "smart" ? generatedDays : customDays).length * duration}
                    </span>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Bottom Action Bar */}
      <div className="absolute bottom-0 left-0 right-0 p-4 pb-10 bg-gradient-to-t from-background via-background/95 to-transparent safe-area-bottom">
        {/* Step 0: No buttons: cards ARE the actions */}

        {/* Helper text when no exercises are assigned yet */}
        {((step === 2 && mode === "smart" && smartTotalExercises === 0) ||
          (step === 1 && mode === "custom" && customTotalExercises === 0)) && (
          <p className="text-xs text-text-muted text-center mb-2">
            Add at least one exercise to continue.
          </p>
        )}

        {step === 1 && mode === "smart" && !ALL_MUSCLE_GROUPS.some((m) => priorities[m] !== "none") && (
          <p className="text-xs text-text-muted text-center mb-2">
            Assign at least one muscle to continue.
          </p>
        )}

        {/* Step 1 (AI): Next button: advances to step 2, generates day split */}
        {step === 1 && mode === "smart" && (
          <Button
            size="lg"
            pill
            block
            onClick={advanceFromStep1AI}
            disabled={!ALL_MUSCLE_GROUPS.some((m) => priorities[m] !== "none")}
          >
            Next
            <ChevronRight size={16} />
          </Button>
        )}

        {/* Step 1 (Manual/custom): Next button */}
        {step === 1 && mode === "custom" && (
          <Button
            size="lg"
            pill
            block
            onClick={next} disabled={customTotalExercises === 0}
          >
            Next
            <ChevronRight size={16} />
          </Button>
        )}

        {/* Step 2 (AI): Continue to finalize */}
        {step === 2 && mode === "smart" && (
          <Button
            size="lg"
            pill
            block
            onClick={next} disabled={smartTotalExercises === 0}
          >
            Next
            <ChevronRight size={16} />
          </Button>
        )}

        {/* Step 2 (Manual): Create Mesocycle */}
        {step === 2 && mode === "custom" && (
          <Button
            size="lg"
            pill
            block
            onClick={handleCreate} disabled={!mesoName.trim()}
          >
            <Check size={16} />
            Create mesocycle
          </Button>
        )}

        {/* Step 3 (AI): Create Mesocycle */}
        {step === 3 && mode === "smart" && (
          <Button
            size="lg"
            pill
            block
            onClick={handleCreate} disabled={!mesoName.trim()}
          >
            <Check size={16} />
            Create mesocycle
          </Button>
        )}
      </div>
    </motion.div>
  );
}
