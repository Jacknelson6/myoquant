"use client";

import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { useRef, type RefObject } from "react";
import { ChevronRight, TriangleAlert } from "lucide-react";
import { ALL_MUSCLE_GROUPS, type MuscleGroup, type MusclePriority } from "@/lib/store";
import { Button, Segmented, Sheet } from "@/components/ui";
import { StepLayout } from "./step-layout";
import { TIERS, TRAINING_DAY_OPTIONS, plural } from "./labels";
import type { MesocycleDraftState } from "./use-mesocycle-draft";

const PRIORITIES = new Set<string>(TIERS.map((t) => t.priority));

function Tier({ priority, label, desc, dot, count, children }: {
  priority: MusclePriority; label: string; desc: string; dot: string; count: number; children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: priority });
  return (
    <section ref={setNodeRef} aria-label={`${label}: ${plural(count, "muscle")}`}>
      <div className="mb-2 flex items-center gap-2 px-1">
        <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden="true" />
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs tabular-nums text-text-muted">{count}</span>
      </div>
      <div
        className={`min-h-[52px] rounded-[16px] border p-1 transition-colors ${
          isOver ? "border-white/40 bg-white/[0.05]" : count === 0 ? "border-dashed border-white/[0.1]" : "border-white/[0.06] bg-white/[0.02]"
        }`}
      >
        {count === 0 ? <p className="hidden px-3 py-3 text-center text-xs text-text-muted md:block">{desc}</p> : children}
      </div>
    </section>
  );
}

function MuscleChip({ muscle, priority, dot, lastDrop, onTap }: {
  muscle: MuscleGroup; priority: MusclePriority; dot: string; lastDrop: RefObject<number>; onTap: () => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: muscle });
  const tierLabel = TIERS.find((t) => t.priority === priority)?.label;
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      // A drop can land on the chip it started from; that release must not also count as a tap.
      onClick={(e) => { if (e.timeStamp - lastDrop.current > 300) onTap(); }}
      aria-label={`${muscle}, ${tierLabel}. Tap to move up a tier.`}
      className={`flex min-h-[44px] touch-none select-none items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-[opacity,transform] duration-150 active:scale-[0.96] ${
        isDragging ? "opacity-30" : ""
      } ${priority === "none" ? "border-white/[0.08] bg-white/[0.03] text-text-muted" : "border-white/[0.14] bg-white/[0.07] text-foreground"}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
      {muscle}
    </button>
  );
}

/** Auto only: place each muscle on a tier (drag, or tap to move up one), then pick training days. */
export function PrioritiesStep({ h, onNext }: { h: MesocycleDraftState; onNext: () => void }) {
  const draft = h.draft!;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );

  const lastDrop = useRef(-Infinity);

  function onDragEnd(e: DragEndEvent) {
    lastDrop.current = performance.now();
    h.setDraggingMuscle(null);
    if (!e.over || !PRIORITIES.has(String(e.over.id))) return;
    h.placeMuscle(e.active.id as MuscleGroup, e.over.id as MusclePriority);
  }

  function next() {
    if (h.hasUnassigned) h.setConfirmUnassigned(true);
    else onNext();
  }

  const skipped = ALL_MUSCLE_GROUPS.filter((m) => draft.musclePriorities[m] === "none");

  return (
    <StepLayout
      title="What matters most?"
      subtitle="Drag each muscle to a tier, or tap it to move it up one. Skipped muscles are not trained."
      footer={
        <>
          {!h.hasAssigned && <p className="mb-2 hidden text-center text-xs text-text-muted md:block">Place at least one muscle to continue.</p>}
          <Button size="lg" block onClick={next} disabled={!h.hasAssigned}>
            Lay out my days
            <ChevronRight size={16} aria-hidden="true" />
          </Button>
        </>
      }
    >
      <DndContext
        sensors={sensors}
        onDragStart={(e) => h.setDraggingMuscle(e.active.id as MuscleGroup)}
        onDragCancel={() => h.setDraggingMuscle(null)}
        onDragEnd={onDragEnd}
      >
        <div className="space-y-4">
          {/* Skip first while it holds muscles: it is where every muscle starts. */}
          {[...TIERS.filter((t) => t.priority === "none" && skipped.length > 0), ...TIERS.filter((t) => t.priority !== "none" || skipped.length === 0)].map((tier) => {
            const muscles = ALL_MUSCLE_GROUPS.filter((m) => draft.musclePriorities[m] === tier.priority);
            return (
              <Tier key={tier.priority} {...tier} count={muscles.length}>
                <div className="flex flex-wrap gap-1.5">
                  {muscles.map((m) => (
                    <MuscleChip key={m} muscle={m} priority={tier.priority} dot={tier.dot} lastDrop={lastDrop} onTap={() => h.cyclePriority(m)} />
                  ))}
                </div>
              </Tier>
            );
          })}
        </div>
        <DragOverlay dropAnimation={null}>
          {h.draggingMuscle && (
            <div className="glass flex min-h-[44px] items-center gap-2 rounded-full px-3.5 text-sm font-medium">
              <span className="h-1.5 w-1.5 rounded-full bg-foreground" aria-hidden="true" />
              {h.draggingMuscle}
            </div>
          )}
        </DragOverlay>
      </DndContext>

      <div className="mt-8">
        <h3 className="mb-3 text-xl font-normal tracking-[-0.01em]">Days per week</h3>
        <Segmented
          id="training-days"
          label="Training days per week"
          value={String(draft.trainingDays)}
          onChange={(v) => h.setTrainingDays(Number(v))}
          options={TRAINING_DAY_OPTIONS.map((d) => ({ value: String(d), label: String(d) }))}
        />
      </div>

      <Sheet
        open={!!h.confirmSkip}
        onClose={() => h.setConfirmSkip(null)}
        title={h.confirmSkip ? `Skip ${h.confirmSkip.toLowerCase()}?` : undefined}
        footer={
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={() => h.setConfirmSkip(null)}>Keep training</Button>
            <Button variant="danger" className="flex-1" onClick={h.confirmSkipMuscle}>Skip it</Button>
          </div>
        }
      >
        <p className="flex items-start gap-3 text-sm text-text-muted">
          <TriangleAlert size={18} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
          {h.confirmSkip} will not be trained this block. No exercises are planned for it.
        </p>
      </Sheet>

      <Sheet
        open={h.confirmUnassigned}
        onClose={() => h.setConfirmUnassigned(false)}
        title="Some muscles are skipped"
        footer={
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={() => h.setConfirmUnassigned(false)}>Go back</Button>
            <Button className="flex-1" onClick={() => { h.setConfirmUnassigned(false); onNext(); }}>Continue anyway</Button>
          </div>
        }
      >
        <p className="mb-3 text-sm text-text-muted">These muscles will not be trained:</p>
        <div className="flex flex-wrap gap-1.5">
          {skipped.map((m) => (
            <span key={m} className="rounded-full bg-white/[0.06] px-2.5 py-1 text-xs text-text-muted">{m}</span>
          ))}
        </div>
      </Sheet>
    </StepLayout>
  );
}
