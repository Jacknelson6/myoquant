"use client";

import { useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown, ChevronRight, LayoutGrid, PencilRuler, Sparkles } from "lucide-react";
import { SPLIT_TEMPLATES, type SplitTemplate } from "@/lib/split-templates";
import { expandCollapse } from "@/lib/motion";
import { StepLayout } from "./step-layout";
import type { MesocycleDraftState } from "./use-mesocycle-draft";

interface StartStepProps {
  h: MesocycleDraftState;
  initialTemplatesOpen: boolean;
  /** Opened from the page's "Use a template" choice: show only the template list. */
  templatesOnly?: boolean;
  onAuto: () => void;
  onManual: () => void;
  onTemplate: (template: SplitTemplate) => void;
}

/** One row in the grouped choice list: icon and title only. */
function Choice({
  icon,
  title,
  badge,
  onClick,
  open,
  controls,
}: {
  icon: ReactNode;
  title: string;
  badge?: string;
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
      className="flex min-h-[64px] w-full items-center gap-4 px-4 text-left transition-colors active:bg-white/[0.04]"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.07]" aria-hidden="true">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <span className="truncate text-md font-medium">{title}</span>
        {badge && <span className="shrink-0 rounded-full bg-white/[0.1] px-2 py-0.5 text-2xs text-foreground">{badge}</span>}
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
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <span className="truncate text-base font-medium">{template.name}</span>
        {fits && (
          <span className="shrink-0 rounded-full bg-white/[0.1] px-2 py-0.5 text-2xs text-foreground">Fits your week</span>
        )}
      </span>
      <ChevronRight size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
    </button>
  );
}

/** Step one: Myo builds it, start from a template (list shown inline), or build it myself. */
export function StartStep({ h, initialTemplatesOpen, templatesOnly, onAuto, onManual, onTemplate }: StartStepProps) {
  const reduce = useReducedMotion();
  const [templatesOpen, setTemplatesOpen] = useState(initialTemplatesOpen);

  const templateList = (
    <>
      <ul className="space-y-2 px-3 pb-3" aria-label="Templates">
        {SPLIT_TEMPLATES.map((t) => (
          <li key={t.id}>
            <TemplateCard template={t} fits={t.daysPerWeek === h.availableDays} onPick={() => onTemplate(t)} />
          </li>
        ))}
      </ul>
    </>
  );

  if (templatesOnly) {
    return (
      <StepLayout title="Use a template">
        {templateList}
      </StepLayout>
    );
  }

  const auto = (
    <Choice
      key="auto"
      icon={<Sparkles size={20} className="text-foreground/85" />}
      title="Ember builds it"
      badge="Recommended"
      onClick={onAuto}
    />
  );
  const templates = (
    <div key="templates">
      <Choice
        icon={<LayoutGrid size={20} className="text-foreground/85" />}
        title="Use a template"
        onClick={() => setTemplatesOpen((o) => !o)}
        open={templatesOpen}
        controls="template-list"
      />
      <AnimatePresence initial={false}>
        {templatesOpen && (
          <motion.div
            id="template-list"
            {...(reduce ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.12 } } : expandCollapse)}
            className="overflow-hidden"
          >
            {templateList}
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
      onClick={onManual}
    />
  );

  return (
    <StepLayout title="New plan">
      {/* One grouped list. Opened from "Use a template": the template list comes first. */}
      <div className="card divide-y divide-white/[0.08] overflow-hidden p-0">{initialTemplatesOpen ? [templates, auto, manual] : [auto, templates, manual]}</div>
    </StepLayout>
  );
}
