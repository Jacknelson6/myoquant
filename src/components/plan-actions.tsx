"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Check, Copy, FileDown, FileText, Link2, Pencil, Share2, SkipForward, Trash2, CircleStop } from "lucide-react";
import { useAppStore, type Mesocycle } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase";
import { queueWrites } from "@/lib/outbox";
import { planShareUpsert } from "@/lib/cloud-rows";
import { getExerciseById } from "@/lib/exercises";
import { currentTrainingWeek, openWorkoutsForWeek } from "@/lib/training/weeks";
import { duplicatePlan, hasLoggedSessions, skipBlocker, skipThisWeek } from "@/lib/training/plan-menu";
import { newShareSlug, planMarkdown, planPrintHtml, planSnapshot } from "@/lib/plan-export";
import { Button, Sheet } from "@/components/ui";
import { useToast } from "@/components/toast";
import { cn } from "@/lib/utils";

type View = "menu" | "skip" | "end" | "delete" | "duplicate" | "rename" | "share";

/** One row in a menu sheet: icon and label, no subtext. */
function MenuRow({ icon, label, onClick, danger, disabled }: { icon: ReactNode; label: string; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex min-h-[52px] w-full items-center gap-3 px-1 text-left text-base transition-colors disabled:opacity-50",
        danger ? "text-danger" : "text-foreground",
        "pointer-fine:hover:bg-white/[0.04] rounded-[16px]",
      )}
    >
      <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center", danger ? "text-danger" : "text-text-muted")} aria-hidden="true">
        {icon}
      </span>
      {label}
    </button>
  );
}

const sameName = (typed: string, name: string) => typed.trim().toLowerCase() === name.trim().toLowerCase();

/**
 * The plan's "…" menu and its sheets: skip this week, rename, duplicate, share (link, PDF, Markdown), end and,
 * while nothing is logged, delete. Every change writes through the store (and so the outbox).
 */
export function PlanActions({
  meso,
  open,
  onClose,
  onOpenPlan,
  onDeleted,
}: {
  meso: Mesocycle;
  open: boolean;
  onClose: () => void;
  onOpenPlan?: (id: string) => void;
  onDeleted: () => void;
}) {
  const updateMesocycle = useAppStore((s) => s.updateMesocycle);
  const addMesocycle = useAppStore((s) => s.addMesocycle);
  const endMesocycle = useAppStore((s) => s.endMesocycle);
  const deleteMesocycle = useAppStore((s) => s.deleteMesocycle);
  const activeWorkout = useAppStore((s) => s.activeWorkout);
  const mesocycles = useAppStore((s) => s.mesocycles);
  const customExercises = useAppStore((s) => s.customExercises);
  const { user } = useAuth();
  const { showToast } = useToast();

  const [view, setView] = useState<View | null>(null);
  const [text, setText] = useState("");
  const [skipIds, setSkipIds] = useState<string[]>([]);
  const [shareUrl, setShareUrl] = useState<string | null>(null);

  const week = currentTrainingWeek(meso);
  const remaining = useMemo(() => openWorkoutsForWeek(meso, week), [meso, week]);
  // The plan menu's rules are shared with the AI connector (training/plan-menu). Skip stays in the menu while a
  // workout is in progress and says why on confirm.
  const menu = { activeWorkout, mesocycles };
  const skipRefusal = skipBlocker(meso, menu);
  const canSkip = !skipRefusal || skipRefusal.code === "workout_in_progress";
  const canDelete = !hasLoggedSessions(meso);

  const go = (next: View) => {
    onClose();
    if (next === "skip") setSkipIds(remaining.map((w) => w.id));
    if (next === "end" || next === "delete") setText("");
    if (next === "duplicate") setText(`${meso.name} copy`);
    if (next === "rename") setText(meso.name);
    setView(next);
  };
  const close = () => setView(null);

  const lookup = (id: string) => getExerciseById(id) ?? customExercises.find((c) => c.id === id);
  const snapshot = () => planSnapshot(meso, lookup);

  const confirmSkip = () => {
    const result = skipThisWeek(meso, menu, skipIds);
    if (!result.ok) {
      showToast(result.refusal.reason, "error");
      return;
    }
    updateMesocycle(meso.id, result.fields);
    close();
    showToast(skipIds.length === remaining.length ? `Week ${week} skipped` : "Workouts skipped", "success");
  };

  const confirmEnd = () => {
    const result = endMesocycle(meso.id);
    close();
    if (!result.ok) showToast(result.reason, "error");
  };

  const confirmDelete = () => {
    const result = deleteMesocycle(meso.id);
    close();
    if (!result.ok) {
      showToast(result.reason, "error");
      return;
    }
    onDeleted();
  };

  const confirmDuplicate = () => {
    const name = text.trim();
    if (!name) return;
    const copy = duplicatePlan(meso, name);
    addMesocycle(copy);
    // updateMesocycle queues the full row for the cloud, like every other plan edit.
    updateMesocycle(copy.id, { name });
    close();
    showToast("Plan duplicated", "success");
    onOpenPlan?.(copy.id);
  };

  const confirmRename = () => {
    const name = text.trim();
    if (!name || name === meso.name) return close();
    updateMesocycle(meso.id, { name });
    close();
  };

  const copyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(planMarkdown(snapshot()));
      showToast("Copied as markdown", "success");
      close();
    } catch {
      showToast("Could not copy the plan.", "error");
    }
  };

  const downloadPdf = () => {
    const win = window.open("", "_blank");
    if (!win) {
      showToast("Allow pop-ups to save the PDF.", "error");
      return;
    }
    win.document.open();
    win.document.write(planPrintHtml(snapshot()));
    win.document.close();
    win.focus();
    // Give the new page a frame to lay out, then open the print dialog (Save as PDF).
    setTimeout(() => win.print(), 250);
    close();
  };

  const shareLink = async () => {
    let url = shareUrl;
    if (!url) {
      const slug = newShareSlug();
      const snap = snapshot();
      await queueWrites((userId) => [planShareUpsert(userId, { slug, mesocycleId: meso.id, snapshot: snap })]);
      url = `${window.location.origin}/p?s=${slug}`;
      setShareUrl(url);
    }
    try {
      if (typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: meso.name, url });
      } else {
        await navigator.clipboard.writeText(url);
        showToast("Link copied", "success");
      }
      close();
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") showToast("Could not share the link.", "error");
    }
  };

  const signedIn = !!user && isSupabaseConfigured;

  return (
    <>
      {/* The menu */}
      <Sheet open={open} onClose={onClose} title={meso.name}>
        <div className="-mx-1 divide-y divide-white/[0.06]">
          {canSkip && <MenuRow icon={<SkipForward size={18} />} label="Skip this week" onClick={() => go("skip")} />}
          <MenuRow icon={<Pencil size={17} />} label="Rename plan" onClick={() => go("rename")} />
          <MenuRow icon={<Copy size={17} />} label="Duplicate plan" onClick={() => go("duplicate")} />
          <MenuRow icon={<Share2 size={17} />} label="Share plan" onClick={() => go("share")} />
          {meso.active && <MenuRow icon={<CircleStop size={18} />} label="End plan" danger onClick={() => go("end")} />}
          {canDelete && <MenuRow icon={<Trash2 size={17} />} label="Delete plan" danger onClick={() => go("delete")} />}
        </div>
      </Sheet>

      {/* Skip this week */}
      <Sheet
        open={view === "skip"}
        onClose={close}
        title={`Skip week ${week}`}
        footer={
          <Button block onClick={confirmSkip} disabled={skipIds.length === 0}>
            Skip {skipIds.length === 1 ? "1 workout" : `${skipIds.length} workouts`}
          </Button>
        }
      >
        <ul className="-mx-1 divide-y divide-white/[0.06]">
          {remaining.map((w) => {
            const on = skipIds.includes(w.id);
            return (
              <li key={w.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => setSkipIds((ids) => (on ? ids.filter((id) => id !== w.id) : [...ids, w.id]))}
                  className="flex min-h-[52px] w-full items-center gap-3 px-1 text-left text-base"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] border",
                      on ? "border-white/40 bg-white/[0.16] text-foreground" : "border-border-strong text-transparent",
                    )}
                  >
                    {on && <Check size={14} strokeWidth={3} />}
                  </span>
                  {w.name}
                </button>
              </li>
            );
          })}
        </ul>
      </Sheet>

      {/* End plan / Delete plan: type the name to confirm */}
      {(["end", "delete"] as const).map((kind) => (
        <Sheet
          key={kind}
          open={view === kind}
          onClose={close}
          title={kind === "end" ? "End plan?" : "Delete plan?"}
          footer={
            <Button variant="danger" block disabled={!sameName(text, meso.name)} onClick={kind === "end" ? confirmEnd : confirmDelete}>
              {kind === "end" ? "End plan" : "Delete plan"}
            </Button>
          }
        >
          <label className="block">
            <span className="mb-2 block text-sm text-text-muted">
              Type <span className="text-foreground">{meso.name}</span> to confirm.
            </span>
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-label="Plan name"
              className="rp-input min-h-[48px] w-full rounded-[16px] px-4 text-base"
            />
          </label>
        </Sheet>
      ))}

      {/* Duplicate / Rename: name it */}
      {(["duplicate", "rename"] as const).map((kind) => (
        <Sheet
          key={kind}
          open={view === kind}
          onClose={close}
          title={kind === "duplicate" ? "Duplicate plan" : "Rename plan"}
          footer={
            <Button block disabled={!text.trim()} onClick={kind === "duplicate" ? confirmDuplicate : confirmRename}>
              {kind === "duplicate" ? "Duplicate" : "Save"}
            </Button>
          }
        >
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && text.trim()) (kind === "duplicate" ? confirmDuplicate : confirmRename)();
            }}
            maxLength={80}
            aria-label="Plan name"
            className="rp-input min-h-[48px] w-full rounded-[16px] px-4 text-base"
          />
        </Sheet>
      ))}

      {/* Share */}
      <Sheet open={view === "share"} onClose={close} title="Share plan">
        <div className="-mx-1 divide-y divide-white/[0.06]">
          <MenuRow
            icon={<Link2 size={18} />}
            label={signedIn ? (shareUrl ? "Copy link again" : "Share link") : "Sign in to share links"}
            disabled={!signedIn}
            onClick={() => void shareLink()}
          />
          <MenuRow icon={<FileDown size={18} />} label="Download as PDF" onClick={downloadPdf} />
          <MenuRow icon={<FileText size={17} />} label="Copy as markdown" onClick={() => void copyMarkdown()} />
        </div>
      </Sheet>
    </>
  );
}
