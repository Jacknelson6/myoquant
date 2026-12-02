"use client";

import { useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown, ChevronRight, LayoutGrid, PencilRuler, Sparkles } from "lucide-react";
import { SPLIT_TEMPLATES, type SplitTemplate } from "@/lib/split-templates";
import { spring } from "@/lib/motion";
import { StepLayout } from "./step-layout";
import { PRIORITY_LABEL, plural } from "./labels";
import type { MesocycleDraftState } from "./use-mesocycle-draft";

interface StartStepProps {
  h: MesocycleDraftState;
  initialTemplatesOpen: boolean;
  onAuto: () => void;
  onManual: () => void;
  onTemplate: (template: SplitTemplate) => void;
}

function Choice({
  icon,
  title,
  desc,
  onClick,
  open,
  controls,
}: {
  icon: ReactNode;
  title: string;
  desc: string;
  onClick: () => void;
  /** Set for the expanding template choice. */
  open?: boolean;
  controls?: string;
}) {
  const expands = open !== undefined;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={expands ? open : undefined}
      aria-controls={controls}
      className="card flex w-full items-center gap-4 p-4 text-left transition-transform duration-150 active:scale-[0.98]"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.07]" aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-medium">{title}</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-text-muted">{desc}</span>
      </span>
      {expands ? (
        <ChevronDown
          size={18}
          className={`shrink-0 text-text-muted transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      ) : (
        <ChevronRight size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
      )}
    </button>
  );
}

function TemplateCard({ template, fits, onPick }: { template: SplitTemplate; fits: boolean; onPick: () => void }) {
  const focus = (Object.entries(template.suggestedPriorities) as [string, string][])
    .filter(([, p]) => p === "top" || p === "high")
    .sort(([, a], [, b]) => (a === "top" ? 0 : 1) - (b === "top" ? 0 : 1))
    .slice(0, 3);
  return (
    <button
      type="button"
      onClick={onPick}
      className="card-flat flex w-full items-center gap-3 px-3.5 py-3 text-left transition-transform duration-150 active:scale-[0.98]"
    >
      <span
        className="num-display flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-full bg-white/[0.07] text-lg"
        aria-hidden="true"
      >
        {template.daysPerWeek}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">{template.name}</span>
          {fits && (
            <span className="shrink-0 rounded-full bg-white/[0.1] px-2 py-0.5 text-[11px] text-foreground">Fits your week</span>
          )}
        </span>
        <span className="mt-0.5 block truncate text-xs text-text-muted">{template.subtitle}</span>
        {focus.length > 0 && (
          <span className="mt-1 block truncate text-xs text-foreground/75">
            {focus.map(([m, p]) => `${m} ${PRIORITY_LABEL[p as "top" | "high"].toLowerCase()}`).join(", ")}
          </span>
        )}
      </span>
      <ChevronRight size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
    </button>
  );
}

/** Step one: build it for me, start from a template (list shown inline), or build it myself. */
export function StartStep({ h, initialTemplatesOpen, onAuto, onManual, onTemplate }: StartStepProps) {
  const reduce = useReducedMotion();
  const [templatesOpen, setTemplatesOpen] = useState(initialTemplatesOpen);

  const auto = (
    <Choice
      key="auto"
      icon={<Sparkles size={20} className="text-foreground/85" />}
      title="Build it for me"
      desc="Choose which muscles matter most and how many days you train. The coach lays out the rest."
      onClick={onAuto}
    />
  );
  const templates = (
    <div key="templates" className="space-y-3">
      <Choice
        icon={<LayoutGrid size={20} className="text-foreground/85" />}
        title="Start from a template"
        desc="A ready-made split you can still edit."
        onClick={() => setTemplatesOpen((o) => !o)}
        open={templatesOpen}
        controls="template-list"
      />
      <AnimatePresence initial={false}>
        {templatesOpen && (
          <motion.div
            id="template-list"
            initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={reduce ? { opacity: 1 } : { height: "auto", opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={reduce ? { duration: 0.12 } : spring.smooth}
            className="overflow-hidden"
          >
            <ul className="space-y-2 pb-1" aria-label="Templates">
              {SPLIT_TEMPLATES.map((t) => (
                <li key={t.id}>
                  <TemplateCard template={t} fits={t.daysPerWeek === h.availableDays} onPick={() => onTemplate(t)} />
                </li>
              ))}
            </ul>
            <p className="px-1 pt-1 text-xs text-text-muted">
              {plural(SPLIT_TEMPLATES.length, "template")}. You can change days and exercises next.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
  const manual = (
    <Choice
      key="manual"
      icon={<PencilRuler size={20} className="text-foreground/85" />}
      title="Build it myself"
      desc="Name your days and pick every exercise."
      onClick={onManual}
    />
  );

  return (
    <StepLayout title="New mesocycle" subtitle="How do you want to build it?">
      {/* Opened from "Use a template": the template list comes first. */}
      <div className="space-y-3">{initialTemplatesOpen ? [templates, auto, manual] : [auto, templates, manual]}</div>
    </StepLayout>
  );
}
