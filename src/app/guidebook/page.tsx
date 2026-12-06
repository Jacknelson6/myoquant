"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { CURRICULUM, type ConceptId } from "@/lib/progress/curriculum";
import { AuthGuard } from "@/components/auth-guard";
import { PageTransition } from "@/components/page-transition";
import { Card } from "@/components/ui";
import { LessonSheet, TrainerAvatar, TrainerSays } from "@/components/trainer/trainer";

export default function GuidebookPage() {
  return (
    <AuthGuard>
      <GuidebookContent />
    </AuthGuard>
  );
}

/** Every Lesson the trainer has shown, to reread; the rest wait, with how they unlock. */
function GuidebookContent() {
  const seen = useAppStore((s) => s.progressSeen);
  const [open, setOpen] = useState<ConceptId | null>(null);
  const learned = CURRICULUM.filter((c) => seen.lessons.includes(c.id));
  const locked = CURRICULUM.filter((c) => !seen.lessons.includes(c.id));

  return (
    <PageTransition>
      <div className="px-4 pb-24 pt-6">
        <header className="mb-4 flex items-center gap-1">
          <Link href="/settings" aria-label="Back to Settings" className="-ml-2 flex h-11 w-11 items-center justify-center text-text-muted">
            <ChevronLeft size={22} aria-hidden="true" />
          </Link>
          <h1 className="text-[28px] font-normal tracking-[-0.02em]">Guidebook</h1>
        </header>

        <TrainerSays pose={learned.length > 0 ? "cheering" : "neutral"} size={72} className="mb-6">
          <p>
            {learned.length > 0
              ? `${learned.length} of ${CURRICULUM.length} lessons so far. Tap one to read it again.`
              : "I teach one thing at a time, when it first matters. Every lesson lands here."}
          </p>
        </TrainerSays>

        {learned.length > 0 && (
          <Card className="mb-6 divide-y divide-white/[0.08] overflow-hidden">
            {learned.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setOpen(c.id)}
                className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors pointer-fine:hover:bg-white/[0.03]"
              >
                <TrainerAvatar pose={c.pose} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] text-foreground">{c.title}</span>
                  <span className="line-clamp-1 block text-xs text-text-muted">{c.bubble}</span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
              </button>
            ))}
          </Card>
        )}

        {locked.length > 0 && (
          <section aria-label="Lessons still to come">
            <h2 className="mb-2 text-sm text-text-muted">Still to come</h2>
            <ul className="card-flat divide-y divide-white/[0.06] overflow-hidden">
              {locked.map((c) => (
                <li key={c.id} className="flex min-h-[56px] items-center gap-3 px-4 py-2.5">
                  <Lock size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] text-foreground/60">{c.title}</span>
                    <span className="block text-xs text-text-muted">{c.unlock}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <LessonSheet id={open} onClose={() => setOpen(null)} />
    </PageTransition>
  );
}
