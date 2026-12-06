"use client";

import { useState, useCallback } from "react";
import { motion } from "framer-motion";
import { ChevronLeft, Trash2 } from "lucide-react";
import { spring } from "@/lib/motion";
import { useAppStore, type MuscleGroup, ALL_MUSCLE_GROUPS } from "@/lib/store";
import { VOLUME_DEFAULTS } from "@/lib/volume-defaults";
import { calculateVolumeProgression } from "@/lib/volume-calc";
import { VolumeChart } from "./volume-chart";
import { Term, TrainerAvatar } from "./trainer/trainer";
import { VolumeEditor } from "./volume-editor";
import { MesocyclePath } from "./mesocycle-path";
import { Button, IconButton, Sheet, Segmented, StatusDot } from "@/components/ui";
import { useToast } from "@/components/toast";

type Tab = "path" | "chart" | "edit";

interface MesocycleDetailProps {
  mesocycleId: string;
  onBack: () => void;
}

export function MesocycleDetail({ mesocycleId, onBack }: MesocycleDetailProps) {
  const mesocycle = useAppStore((s) =>
    s.mesocycles.find((m) => m.id === mesocycleId)
  );
  const profile = useAppStore((s) => s.profile);
  const updateMesocycle = useAppStore((s) => s.updateMesocycle);
  const deleteMesocycle = useAppStore((s) => s.deleteMesocycle);
  const endMesocycle = useAppStore((s) => s.endMesocycle);
  const { showToast } = useToast();

  const [tab, setTab] = useState<Tab>("path");
  const [selectedMuscle, setSelectedMuscle] = useState<MuscleGroup>(
    ALL_MUSCLE_GROUPS[0]
  );
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showEndConfirm, setShowEndConfirm] = useState(false);

  const handleVolumeChange = useCallback(
    (muscle: MuscleGroup, newProgression: number[]) => {
      if (!mesocycle) return;
      updateMesocycle(mesocycleId, {
        volumeProgression: {
          ...mesocycle.volumeProgression,
          [muscle]: newProgression,
        },
      });
    },
    [mesocycle, mesocycleId, updateMesocycle]
  );

  const handleDelete = () => {
    const result = deleteMesocycle(mesocycleId);
    if (!result.ok) {
      setShowDeleteConfirm(false);
      showToast(result.reason, "error");
      return;
    }
    onBack();
  };

  const handleEndMesocycle = () => {
    const result = endMesocycle(mesocycleId);
    setShowEndConfirm(false);
    if (!result.ok) showToast(result.reason, "error");
  };

  if (!mesocycle || !profile) return null;

  // Cloud-hydrated profiles/mesos can arrive with missing muscle keys
  // (e.g. `volume_landmarks ?? {}` from a partial upsert). Merge defaults so
  // every muscle renders with sane, editable data instead of crashing.
  const landmarks = {
    ...VOLUME_DEFAULTS[profile.trainingAge ?? "intermediate"],
    ...(profile.volumeLandmarks ?? {}),
  };

  const progressionFor = (muscle: MuscleGroup): number[] =>
    mesocycle.volumeProgression?.[muscle] ??
    calculateVolumeProgression(
      landmarks[muscle],
      mesocycle.durationWeeks,
      mesocycle.musclePriorities?.[muscle] ?? "normal"
    );

  return (
    <motion.div
      initial={{ opacity: 0, x: 100 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 100 }}
      transition={spring.smooth}
      className="min-h-screen"
    >
      {/* Header: actions row, then the title on its own line so it never squeezes */}
      <div className="px-4 pt-5 pb-4">
        <div className="flex items-center justify-between gap-2">
          <IconButton label="Back" onClick={onBack}>
            <ChevronLeft size={20} />
          </IconButton>
          <div className="flex items-center gap-1">
            {mesocycle.active && (
              <Button variant="ghost" size="sm" onClick={() => setShowEndConfirm(true)}>
                End mesocycle
              </Button>
            )}
            <IconButton label="Delete mesocycle" tone="subtle" onClick={() => setShowDeleteConfirm(true)}>
              <Trash2 size={18} />
            </IconButton>
          </div>
        </div>
        <h1 className="mt-4 text-[28px] font-normal leading-tight tracking-[-0.02em] [overflow-wrap:anywhere]">{mesocycle.name}</h1>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-sm text-text-muted">
          {mesocycle.split} · {mesocycle.durationWeeks} weeks
          {mesocycle.active && <StatusDot tone="good">Active</StatusDot>}
        </p>
      </div>

      {/* Tab switcher */}
      <div className="px-4 mb-4">
        <Segmented
          id="meso-detail-tabs"
          label="Mesocycle view"
          value={tab}
          onChange={setTab}
          options={[
            { value: "path", label: "Path" },
            { value: "chart", label: "Charts" },
            { value: "edit", label: "Edit volume" },
          ]}
        />
      </div>

      <div className="px-4 pb-24">
        <div className="mb-4 flex items-center gap-2 text-sm text-text-muted">
          <TrainerAvatar pose="thinking" size={36} />
          <p className="min-w-0 flex-1 leading-relaxed">
            Tap to learn: <Term id="keep" />, <Term id="grow" />, <Term id="sweet-spot" />, <Term id="limit" />, <Term id="reps-left" />,{" "}
            <Term id="deload" />.
          </p>
        </div>
        {tab === "path" && <MesocyclePath meso={mesocycle} />}

        {tab === "chart" && (
          <div className="space-y-4">
            {/* Muscle selector (zone legend renders inside VolumeChart) */}
            <div className="flex gap-2 overflow-x-auto pb-2 -mx-4 pl-4 pr-16 no-scrollbar [mask-image:linear-gradient(to_right,black_85%,transparent)]">
              {ALL_MUSCLE_GROUPS.map((muscle) => (
                <button
                  key={muscle}
                  onClick={() => setSelectedMuscle(muscle)}
                  className={`min-h-[44px] px-3.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
                    selectedMuscle === muscle
                      ? "bg-accent text-background"
                      : "bg-white/[0.06] text-text-muted pointer-fine:hover:bg-white/[0.1]"
                  }`}
                >
                  {muscle}
                </button>
              ))}
            </div>

            {/* Selected muscle chart */}
            <VolumeChart
              muscle={selectedMuscle}
              progression={progressionFor(selectedMuscle)}
              landmarks={landmarks[selectedMuscle]}
            />

            {/* Week breakdown removed: info already shown in the volume chart above */}
          </div>
        )}

        {tab === "edit" && (
          <div className="space-y-3">
            <p className="text-xs text-text-muted mb-2">
              Tap a muscle to change how many sets it gets in week 1 and in the
              hardest week. The weeks in between fill in automatically.
            </p>
            {ALL_MUSCLE_GROUPS.map((muscle) => (
              <VolumeEditor
                key={muscle}
                muscle={muscle}
                progression={progressionFor(muscle)}
                landmarks={landmarks[muscle]}
                durationWeeks={mesocycle.durationWeeks}
                onChange={handleVolumeChange}
              />
            ))}
          </div>
        )}
      </div>

      {/* End mesocycle confirmation */}
      <Sheet
        open={showEndConfirm}
        onClose={() => setShowEndConfirm(false)}
        title="End mesocycle?"
        footer={
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={() => setShowEndConfirm(false)}>
              Cancel
            </Button>
            <Button className="flex-1" onClick={handleEndMesocycle}>
              End mesocycle
            </Button>
          </div>
        }
      >
        <p className="text-sm text-text-muted">
          This will deactivate &ldquo;{mesocycle.name}&rdquo;. Your data will be kept and you can start a new mesocycle.
        </p>
      </Sheet>

      {/* Delete confirmation */}
      <Sheet
        open={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        title="Delete mesocycle?"
        footer={
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={() => setShowDeleteConfirm(false)}>
              Cancel
            </Button>
            <Button variant="danger" className="flex-1" onClick={handleDelete}>
              Delete
            </Button>
          </div>
        }
      >
        <p className="text-sm text-text-muted">
          This will permanently delete &ldquo;{mesocycle.name}&rdquo; and all associated data. This can&rsquo;t be undone.
        </p>
      </Sheet>
    </motion.div>
  );
}
