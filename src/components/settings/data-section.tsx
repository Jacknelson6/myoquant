"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2 } from "lucide-react";
import { deleteMyData } from "@/lib/delete-data";
import { useAppStore } from "@/lib/store";
import { importBackup } from "@/lib/backup";
import { useToast } from "@/components/toast";
import { Button, Sheet } from "@/components/ui";
import { SettingsGroup, SettingsRow } from "./settings-row";

const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB cap on backup files

export function DataSection() {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingImport, setPendingImport] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const router = useRouter();
  const { showToast } = useToast();

  const handleExport = useCallback(() => {
    try {
      const state = useAppStore.getState();
      const data = {
        profile: state.profile,
        mesocycles: state.mesocycles,
        customExercises: state.customExercises,
        customSplits: state.customSplits,
        favoriteExercises: state.favoriteExercises,
        onboardingComplete: state.onboardingComplete,
        exportedAt: new Date().toISOString(),
        version: "0.2.0",
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `myoquant-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("Backup exported", "success");
    } catch {
      showToast("Couldn't export backup", "error");
    }
  }, [showToast]);

  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      // Reset file input early so the same file can be selected again.
      e.target.value = "";
      if (!file) return;
      if (file.size > MAX_IMPORT_BYTES) {
        showToast("That file is too large to be a backup", "error");
        return;
      }
      setImporting(true);
      const reader = new FileReader();
      reader.onload = (ev) => {
        const text = ev.target?.result as string;
        const check = importBackup(text, { dryRun: true });
        if (check.ok) {
          setPendingImport(text);
          setConfirmOpen(true);
        } else {
          showToast(check.error, "error");
        }
        setImporting(false);
      };
      reader.onerror = () => {
        showToast("Couldn't read that file", "error");
        setImporting(false);
      };
      reader.readAsText(file);
    },
    [showToast]
  );

  const close = () => {
    setConfirmOpen(false);
    setPendingImport(null);
  };

  const handleImportConfirm = () => {
    if (!pendingImport) return;
    const result = importBackup(pendingImport);
    showToast(result.ok ? "Backup imported" : result.error, result.ok ? "success" : "error");
    close();
  };

  const closeDelete = () => {
    if (deleting) return;
    setDeleteOpen(false);
    setTyped("");
    setDeleteError(null);
  };

  const handleDelete = async () => {
    if (deleting || typed.trim() !== "DELETE") return;
    setDeleting(true);
    setDeleteError(null);
    const result = await deleteMyData();
    setDeleting(false);
    if ("error" in result) {
      setDeleteError(result.error);
      return;
    }
    setDeleteOpen(false);
    setTyped("");
    showToast("Your data is deleted.", "success");
    router.push("/dashboard");
  };

  return (
    <SettingsGroup
      title="Data"
      intro="Save a copy of everything, restore one you saved earlier, or start over."
      overlays={
        <>
          <input ref={fileInputRef} type="file" accept=".json,application/json" onChange={handleFileSelect} className="hidden" />

          <Sheet
            open={confirmOpen}
            onClose={close}
            title="Replace your data?"
            description="Importing a backup overwrites what is here"
            footer={
              <div className="grid grid-cols-2 gap-3">
                <Button variant="secondary" onClick={close}>
                  Cancel
                </Button>
                <Button variant="danger" onClick={handleImportConfirm}>
                  Replace data
                </Button>
              </div>
            }
          >
            <div className="flex items-start gap-3">
              <AlertTriangle size={20} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
              <p className="text-sm text-text-muted">
                Your current profile, mesocycles, workout history, and custom exercises, splits, and favorites will be replaced with the contents of this backup. This can&rsquo;t be undone.
              </p>
            </div>
          </Sheet>

          <Sheet
            open={deleteOpen}
            onClose={closeDelete}
            title="Delete all your training data?"
            footer={
              <div className="grid grid-cols-2 gap-3">
                <Button variant="secondary" onClick={closeDelete} disabled={deleting}>
                  Cancel
                </Button>
                <Button variant="danger" onClick={handleDelete} disabled={deleting || typed.trim() !== "DELETE"}>
                  {deleting ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
                  {deleting ? "Deleting…" : "Delete everything"}
                </Button>
              </div>
            }
          >
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <AlertTriangle size={20} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
                <p className="text-sm text-text-muted">
                  This permanently deletes your mesocycles, workouts, progress and settings from this phone and the cloud. It can&rsquo;t be undone. Export a backup first if you might want it later.
                </p>
              </div>
              <Button variant="secondary" size="sm" block onClick={handleExport} disabled={deleting}>
                Export backup first
              </Button>
              <label className="block text-sm text-text-muted">
                Type DELETE to confirm
                <input
                  type="text"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  disabled={deleting}
                  autoCapitalize="characters"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  className="mt-1.5 block min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.04] px-3 text-base text-foreground outline-none focus:border-danger/60"
                />
              </label>
              {deleteError && (
                <p role="alert" className="text-sm text-danger">
                  {deleteError}
                </p>
              )}
            </div>
          </Sheet>
        </>
      }
    >
      <SettingsRow label="Export backup" value="JSON file" onClick={handleExport} />
      <SettingsRow
        label="Import backup"
        value={importing ? "Reading…" : undefined}
        onClick={() => fileInputRef.current?.click()}
        disabled={importing}
      />
      <SettingsRow label="Delete my data" tone="danger" onClick={() => setDeleteOpen(true)} />
    </SettingsGroup>
  );
}
