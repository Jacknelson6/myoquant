"use client";

import { useCallback, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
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

  return (
    <SettingsGroup
      title="Data"
      intro="Save a copy of everything, or restore one you saved earlier."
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
    </SettingsGroup>
  );
}
