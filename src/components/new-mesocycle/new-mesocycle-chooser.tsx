"use client";

import type { ComponentType } from "react";
import { ChevronRight, Copy, LayoutGrid, PencilRuler, Sparkles } from "lucide-react";
import { Sheet } from "@/components/ui";

export type NewMesocycleChoice = "auto" | "templates" | "manual" | "copy" | "ai";

const CHOICES: { id: NewMesocycleChoice; icon: ComponentType<{ size?: number; className?: string }>; title: string; desc: string }[] = [
  { id: "auto", icon: Sparkles, title: "Ember builds it", desc: "Pick the muscles that matter. Ember lays out the rest." },
  { id: "templates", icon: LayoutGrid, title: "Use a template", desc: "A ready-made split you can still edit." },
  { id: "manual", icon: PencilRuler, title: "Build it yourself", desc: "Name your days and pick every exercise." },
  { id: "copy", icon: Copy, title: "Copy a previous plan", desc: "Run it again with heavier targets." },
  { id: "ai", icon: Sparkles, title: "Build it with your AI", desc: "Hand it to Claude or ChatGPT with a ready prompt." },
];

/** "New plan": the five ways to start one. Myo builds it comes first and is recommended. */
export function NewMesocycleChooser({
  open,
  onClose,
  canCopy,
  onChoose,
}: {
  open: boolean;
  onClose: () => void;
  /** False when there is no previous mesocycle to copy. */
  canCopy: boolean;
  onChoose: (choice: NewMesocycleChoice) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="New plan">
      <ul className="space-y-2">
        {CHOICES.map(({ id, icon: Icon, title }) => {
          const disabled = id === "copy" && !canCopy;
          return (
            <li key={id}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChoose(id)}
                className="card-flat flex w-full items-center gap-3 px-3.5 py-3 text-left transition-transform duration-150 active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100"
              >
                {id === "ai" ? <AiLogoStack /> : (
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.07]" aria-hidden="true">
                    <Icon size={18} className="text-foreground/85" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-base font-medium">{title}</span>
                    {id === "auto" && (
                      <span className="shrink-0 rounded-full bg-white/[0.1] px-2 py-0.5 text-2xs text-foreground">Recommended</span>
                    )}
                  </span>
                  {disabled && <span className="mt-0.5 block truncate text-xs text-text-muted">No previous plan yet</span>}
                </span>
                {!disabled && <ChevronRight size={16} className="shrink-0 text-text-muted" aria-hidden="true" />}
              </button>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

const AI_LOGOS = ["/landing/logos/claude.svg", "/landing/logos/openai.svg", "/landing/logos/modelcontextprotocol.svg"];

/** Claude, ChatGPT and MCP, stacked like tokens in the same 40px slot as the other rows' icons. */
function AiLogoStack() {
  return (
    <span className="flex h-10 w-10 shrink-0 items-center -space-x-3" aria-hidden="true">
      {AI_LOGOS.map((src, i) => (
        <span key={src} style={{ zIndex: AI_LOGOS.length - i }}
          className="relative flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-[#1d1e22] ring-[1.5px] ring-[#141518]">
          {/* eslint-disable-next-line @next/next/no-img-element -- tiny static logo */}
          <img src={src} alt="" width={13} height={13} className="h-[13px] w-[13px]" draggable={false} />
        </span>
      ))}
    </span>
  );
}
