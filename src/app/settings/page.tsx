"use client";

import { useState, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  User,
  Target,
  Scale,
  Download,
  Upload,
  Info,
  ChevronDown,
  RotateCcw,
  AlertTriangle,
  LogOut,
  Pencil,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import {
  useAppStore,
  ALL_MUSCLE_GROUPS,
  type MuscleGroup,
  type VolumeLandmarks,
  type WeightUnit,
} from "@/lib/store";
import { VOLUME_DEFAULTS } from "@/lib/volume-defaults";
import { importBackup } from "@/lib/backup";
import { useToast } from "@/components/toast";
import { PageTransition } from "@/components/page-transition";
import { AuthGuard } from "@/components/auth-guard";
import { AgentConnections } from "@/components/agent-connections";
import { Button, Sheet } from "@/components/ui";
import { spring } from "@/lib/motion";

const landmarkLabels: { key: keyof VolumeLandmarks; label: string; full: string; color: string }[] = [
  { key: "mv", label: "Keep", full: "Enough to keep the muscle you have", color: "#71717a" },
  { key: "mev", label: "Grow", full: "The least that still builds muscle", color: "#f59e0b" },
  { key: "mav", label: "Sweet spot", full: "Where most people grow best", color: "#22c55e" },
  { key: "mrv", label: "Limit", full: "The most you can recover from", color: "#ef4444" },
];

const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB cap on backup files

export default function SettingsPage() {
  return (
    <AuthGuard>
      <SettingsContent />
    </AuthGuard>
  );
}

function SettingsContent() {
  const profile = useAppStore((s) => s.profile);
  const updateWeightUnit = useAppStore((s) => s.updateWeightUnit);
  const updateVolumeLandmarks = useAppStore((s) => s.updateVolumeLandmarks);
  const resetToDefaults = useAppStore((s) => s.resetToDefaults);
  const [landmarksOpen, setLandmarksOpen] = useState(false);
  const [expandedMuscle, setExpandedMuscle] = useState<MuscleGroup | null>(null);
  const [showImportConfirm, setShowImportConfirm] = useState(false);
  const [pendingImport, setPendingImport] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [editingField, setEditingField] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const updateProfile = useAppStore((s) => s.updateProfile);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { showToast } = useToast();
  const { user, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = useCallback(async () => {
    setSigningOut(true);
    try {
      await signOut();
      setShowSignOutConfirm(false);
      showToast("Signed out", "success");
    } catch {
      showToast("Couldn't sign out", "error");
    }
    setSigningOut(false);
  }, [signOut, showToast]);

  const trainingAge = profile?.trainingAge ?? "intermediate";
  const defaults = VOLUME_DEFAULTS[trainingAge];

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
          setShowImportConfirm(true);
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

  const handleImportConfirm = useCallback(() => {
    if (!pendingImport) return;
    const result = importBackup(pendingImport);
    showToast(result.ok ? "Backup imported" : result.error, result.ok ? "success" : "error");
    setPendingImport(null);
    setShowImportConfirm(false);
  }, [pendingImport, showToast]);

  const handleLandmarkChange = (muscle: MuscleGroup, key: keyof VolumeLandmarks, delta: number) => {
    if (!profile) return;
    const current = profile.volumeLandmarks[muscle];
    // Enforce RP landmark ordering (mv <= mev <= mav <= mrv) by clamping each
    // value between its neighbours. Inverted landmarks would corrupt the volume
    // progression math that mesocycle creation depends on.
    const lower: Record<keyof VolumeLandmarks, number> = {
      mv: 0,
      mev: current.mv,
      mav: current.mev,
      mrv: current.mav,
    };
    const upper: Record<keyof VolumeLandmarks, number> = {
      mv: current.mev,
      mev: current.mav,
      mav: current.mrv,
      mrv: 40,
    };
    const newVal = Math.max(lower[key], Math.min(upper[key], current[key] + delta));
    updateVolumeLandmarks(muscle, { ...current, [key]: newVal });
  };

  const isModified = (muscle: MuscleGroup): boolean => {
    if (!profile) return false;
    const current = profile.volumeLandmarks[muscle];
    const def = defaults[muscle];
    return current.mv !== def.mv || current.mev !== def.mev || current.mav !== def.mav || current.mrv !== def.mrv;
  };

  const handleResetMuscle = (muscle: MuscleGroup) => {
    if (!profile) return;
    const def = defaults[muscle];
    updateVolumeLandmarks(muscle, { ...def });
  };

  const handleResetAll = useCallback(() => {
    resetToDefaults();
    setShowResetConfirm(false);
    showToast("Landmarks reset to defaults", "success");
  }, [resetToDefaults, showToast]);

  const anyModified = profile
    ? ALL_MUSCLE_GROUPS.some((m) => isModified(m))
    : false;

  return (
    <>
    <PageTransition>
    <div className="px-4 pb-4 pt-6">
      <h1 className="text-[28px] font-normal tracking-[-0.02em] mb-6">Settings</h1>

      {/* Profile Section */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...spring.smooth, delay: 0.05 }}
        className="glass-card rounded-sm p-5 mb-4"
      >
        <div className="flex items-center gap-3 mb-4">
          <User size={18} className="text-accent-text" />
          <h2 className="text-xl font-normal tracking-[-0.01em]">Profile</h2>
        </div>
        <div className="space-y-1">
          {/* Name */}
          <button
            onClick={() => {
              setEditingField(editingField === "name" ? null : "name");
              setNameDraft(profile?.name ?? "");
            }}
            className="w-full flex min-h-[44px] items-center justify-between py-2.5 border-b border-border active:bg-surface-hover/50 transition-colors rounded-md px-1"
          >
            <span className="text-sm text-text-muted">Name</span>
            <span className="text-sm font-medium flex items-center gap-2">{profile?.name || "Not set"} <Pencil size={12} className="text-text-muted" /></span>
          </button>
          <AnimatePresence>
            {editingField === "name" && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={spring.snappy}
                className="overflow-hidden"
              >
                <div className="py-2 px-1">
                  <input
                    autoFocus
                    type="text"
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        updateProfile({ name: nameDraft.trim() || profile?.name || "" });
                        setEditingField(null);
                      }
                    }}
                    onBlur={() => {
                      updateProfile({ name: nameDraft.trim() || profile?.name || "" });
                      setEditingField(null);
                    }}
                    placeholder="Your name"
                    className="w-full min-h-[44px] rounded-sm bg-surface px-3 text-sm font-medium ring-1 ring-border-strong focus:ring-accent-text transition-all"
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Training Age */}
          <button
            onClick={() => setEditingField(editingField === "trainingAge" ? null : "trainingAge")}
            className="w-full flex min-h-[44px] items-center justify-between py-2.5 border-b border-border active:bg-surface-hover/50 transition-colors rounded-md px-1"
          >
            <span className="text-sm text-text-muted">Training age</span>
            <span className="text-sm font-medium flex items-center gap-2">{capitalize(profile?.trainingAge ?? "Not set")} <Pencil size={12} className="text-text-muted" /></span>
          </button>
          <AnimatePresence>
            {editingField === "trainingAge" && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={spring.snappy}
                className="overflow-hidden"
              >
                <div className="flex gap-2 py-2 px-1">
                  {(["beginner", "intermediate", "advanced"] as const).map((opt) => (
                    <button
                      key={opt}
                      onClick={() => {
                        updateProfile({ trainingAge: opt });
                        setEditingField(null);
                      }}
                      className={`flex-1 min-h-[44px] rounded-sm text-sm font-medium transition-all active:scale-[0.97] ${
                        profile?.trainingAge === opt
                          ? "bg-accent text-background"
                          : "bg-surface text-text-muted hover:bg-surface-hover"
                      }`}
                    >
                      {capitalize(opt)}
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Goal */}
          <button
            onClick={() => setEditingField(editingField === "goal" ? null : "goal")}
            className="w-full flex min-h-[44px] items-center justify-between py-2.5 active:bg-surface-hover/50 transition-colors rounded-md px-1"
          >
            <span className="text-sm text-text-muted">Goal</span>
            <span className="text-sm font-medium flex items-center gap-2">{capitalize(profile?.goal ?? "Not set")} <Pencil size={12} className="text-text-muted" /></span>
          </button>
          <AnimatePresence>
            {editingField === "goal" && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={spring.snappy}
                className="overflow-hidden"
              >
                <div className="flex gap-2 py-2 px-1">
                  {(["hypertrophy", "strength", "maintenance"] as const).map((opt) => (
                    <button
                      key={opt}
                      onClick={() => {
                        updateProfile({ goal: opt });
                        setEditingField(null);
                      }}
                      className={`flex-1 min-h-[44px] rounded-sm text-sm font-medium transition-all active:scale-[0.97] ${
                        profile?.goal === opt
                          ? "bg-accent text-background"
                          : "bg-surface text-text-muted hover:bg-surface-hover"
                      }`}
                    >
                      {capitalize(opt)}
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>

      {/* Units */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...spring.smooth, delay: 0.2 }}
        className="glass-card rounded-sm p-5 mb-4"
      >
        <div className="flex items-center gap-3 mb-4">
          <Scale size={18} className="text-accent-text" />
          <h2 className="text-xl font-normal tracking-[-0.01em]">Units</h2>
        </div>
        <div className="flex items-center justify-between py-1">
          <span className="text-sm text-text-muted">Weight unit</span>
          <div className="flex bg-surface rounded-sm p-0.5">
            {(["kg", "lbs"] as WeightUnit[]).map((unit) => {
              const active = (profile?.weightUnit ?? "kg") === unit;
              return (
                <button
                  key={unit}
                  onClick={() => updateWeightUnit(unit)}
                  aria-pressed={active}
                  className={`relative min-h-[44px] px-4 py-1.5 rounded-md text-sm transition-colors ${
                    active ? "font-semibold text-background" : "font-medium text-text-muted"
                  }`}
                >
                  {active && (
                    <motion.div
                      layoutId="weight-unit-indicator"
                      className="absolute inset-0 bg-accent rounded-md"
                      transition={spring.snappy}
                    />
                  )}
                  <span className="relative z-10 uppercase">{unit}</span>
                </button>
              );
            })}
          </div>
        </div>
      </motion.div>

      {/* Volume Landmarks */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...spring.smooth, delay: 0.22 }}
        className="glass-card rounded-sm p-5 mb-4"
      >
        <div className="flex items-center gap-3 mb-1">
          <Target size={18} className="text-accent-text" />
          <h2 className="text-xl font-normal tracking-[-0.01em]">Volume landmarks</h2>
        </div>
        <p className="text-sm text-text-muted mb-4">
          How many sets a week each muscle needs to hold steady, start growing, grow best, and when it becomes too much. Change these if you recover faster or slower than most people.
        </p>

        {/* Column legend so the readout numbers are never color-only */}
        <div className="mb-3 flex items-center justify-end gap-3 pr-1 text-xxs text-text-muted">
          {landmarkLabels.map((l) => (
            <span key={l.key} className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: l.color }} />
              {l.label}
            </span>
          ))}
        </div>

        <div className="space-y-2">
          {profile ? (
            ALL_MUSCLE_GROUPS.map((muscle) => (
              <MuscleGroupLandmark
                key={muscle}
                muscle={muscle}
                landmarks={profile.volumeLandmarks[muscle]}
                defaults={defaults[muscle]}
                isExpanded={expandedMuscle === muscle}
                isModified={isModified(muscle)}
                onToggle={() => setExpandedMuscle(expandedMuscle === muscle ? null : muscle)}
                onChange={(key, delta) => handleLandmarkChange(muscle, key, delta)}
                onReset={() => handleResetMuscle(muscle)}
              />
            ))
          ) : (
            <p className="rounded-sm bg-surface/60 px-3 py-6 text-center text-sm text-text-muted">
              Complete your profile to set volume landmarks.
            </p>
          )}
        </div>

        {anyModified && (
          <button
            onClick={() => setShowResetConfirm(true)}
            className="mt-4 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-sm bg-surface text-sm font-medium text-text-muted transition-colors active:bg-surface-hover"
          >
            <RotateCcw size={14} />
            Reset all to defaults
          </button>
        )}
      </motion.div>

      {/* Data Export/Import */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...spring.smooth, delay: 0.25 }}
        className="glass-card rounded-sm p-5 mb-4"
      >
        <div className="flex items-center gap-3 mb-4">
          <Download size={18} className="text-accent-text" />
          <h2 className="text-xl font-normal tracking-[-0.01em]">Data</h2>
        </div>
        <p className="text-sm text-text-muted mb-3">
          Export all your data as JSON or import a backup.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={handleExport}
            className="flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-surface text-sm font-medium active:bg-surface-hover transition-colors"
          >
            <Download size={16} />
            Export
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            aria-busy={importing}
            className="flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-surface text-sm font-medium active:bg-surface-hover transition-colors disabled:opacity-50"
          >
            <Upload size={16} />
            {importing ? "Reading…" : "Import"}
          </motion.button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleFileSelect}
          className="hidden"
        />
      </motion.div>

      <AgentConnections />

      {/* About */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...spring.smooth, delay: 0.3 }}
        className="glass-card rounded-sm p-5"
      >
        <div className="flex items-center gap-3 mb-3">
          <Info size={18} className="text-accent-text" />
          <h2 className="text-xl font-normal tracking-[-0.01em]">About</h2>
        </div>
        <p className="text-sm text-text-muted">
          Myoquant v0.1.0. Intelligent hypertrophy training based on Renaissance
          Periodization&rsquo;s training research.
        </p>
      </motion.div>

      {/* Sign Out */}
      {user && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...spring.smooth, delay: 0.35 }}
          className="mt-4"
        >
          <p className="text-xs text-text-muted mb-3 text-center">
            Signed in as {user.email}
          </p>
          <Button
            variant="secondary"
            size="lg"
            block
            onClick={() => setShowSignOutConfirm(true)}
            disabled={signingOut}
          >
            <LogOut size={16} />
            Sign out
          </Button>
        </motion.div>
      )}

      </div>
      </PageTransition>

      <Sheet
        open={showImportConfirm}
        onClose={() => {
          setShowImportConfirm(false);
          setPendingImport(null);
        }}
        title="Import backup"
        description="This replaces your current data"
        footer={
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="secondary"
              onClick={() => {
                setShowImportConfirm(false);
                setPendingImport(null);
              }}
            >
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
        open={showResetConfirm}
        onClose={() => setShowResetConfirm(false)}
        title="Reset all landmarks"
        description="Restores RP defaults for your training age"
        footer={
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={() => setShowResetConfirm(false)}>
              Cancel
            </Button>
            <Button onClick={handleResetAll}>Reset all</Button>
          </div>
        }
      >
        <p className="text-sm text-text-muted">
          Every muscle&rsquo;s weekly set numbers return to the default for {capitalize(trainingAge)}. Your custom values will be discarded.
        </p>
      </Sheet>

      <Sheet
        open={showSignOutConfirm}
        onClose={() => setShowSignOutConfirm(false)}
        title="Sign out"
        description={user?.email}
        footer={
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={() => setShowSignOutConfirm(false)}>
              Stay
            </Button>
            <Button variant="danger" onClick={handleSignOut} disabled={signingOut}>
              {signingOut ? "Signing out…" : "Sign out"}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-text-muted">
          You&rsquo;ll need to sign back in to sync. Data already saved to the cloud stays safe.
        </p>
      </Sheet>
    </>
  );
}

function MuscleGroupLandmark({
  muscle,
  landmarks,
  defaults,
  isExpanded,
  isModified,
  onToggle,
  onChange,
  onReset,
}: {
  muscle: MuscleGroup;
  landmarks: VolumeLandmarks;
  defaults: VolumeLandmarks;
  isExpanded: boolean;
  isModified: boolean;
  onToggle: () => void;
  onChange: (key: keyof VolumeLandmarks, delta: number) => void;
  onReset: () => void;
}) {
  const maxVal = Math.max(landmarks.mrv + 4, 30);

  return (
    <div className="rounded-sm bg-surface/60 overflow-hidden">
      <button
        onClick={onToggle}
        aria-expanded={isExpanded}
        className="w-full flex min-h-[44px] items-center justify-between p-3 active:bg-surface-hover transition-colors"
      >
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">{muscle}</span>
          {isModified && (
            <span className="flex items-center gap-1 rounded-sm bg-accent-muted px-1.5 py-0.5 text-xxs font-medium text-accent-text">
              <Pencil size={9} />
              Modified
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <div className="flex gap-2.5 text-xs tabular-nums text-text-muted">
            {landmarkLabels.map((l) => (
              <span key={l.key} className="flex flex-col items-center leading-tight">
                <span className="text-foreground/80">{landmarks[l.key]}</span>
                <span className="text-[10px] text-text-muted">{l.label}</span>
              </span>
            ))}
          </div>
          <motion.div animate={{ rotate: isExpanded ? 180 : 0 }} transition={spring.snappy}>
            <ChevronDown size={14} className="text-text-muted" />
          </motion.div>
        </div>
      </button>

      <AnimatePresence>
        {isExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={spring.smooth}
            className="overflow-hidden"
          >
            <div className="px-3 pb-3 space-y-3">
              {/* Visual bar showing landmark positions */}
              <div className="relative h-6 rounded-full bg-background overflow-hidden">
                {/* MV to MEV zone (maintenance to minimum effective) */}
                <div
                  className="absolute top-0 h-full opacity-40"
                  style={{
                    left: `${(landmarks.mv / maxVal) * 100}%`,
                    width: `${((landmarks.mev - landmarks.mv) / maxVal) * 100}%`,
                    background: "#f59e0b",
                  }}
                />
                {/* MEV to MAV zone (green - optimal) */}
                <div
                  className="absolute top-0 h-full opacity-40"
                  style={{
                    left: `${(landmarks.mev / maxVal) * 100}%`,
                    width: `${((landmarks.mav - landmarks.mev) / maxVal) * 100}%`,
                    background: "#22c55e",
                  }}
                />
                {/* MAV to MRV zone (orange) */}
                <div
                  className="absolute top-0 h-full opacity-40"
                  style={{
                    left: `${(landmarks.mav / maxVal) * 100}%`,
                    width: `${((landmarks.mrv - landmarks.mav) / maxVal) * 100}%`,
                    background: "#f97316",
                  }}
                />
                {/* Landmark markers */}
                {landmarkLabels.map((l) => (
                  <div
                    key={l.key}
                    className="absolute top-0 h-full w-0.5"
                    style={{
                      left: `${(landmarks[l.key] / maxVal) * 100}%`,
                      background: l.color,
                    }}
                  />
                ))}
              </div>

              {/* Controls: each marker is labelled inline, color is never the only signal */}
              {landmarkLabels.map((l) => (
                <LandmarkStepper
                  key={l.key}
                  label={l.label}
                  full={l.full}
                  color={l.color}
                  value={landmarks[l.key]}
                  defaultValue={defaults[l.key]}
                  onDecrement={() => onChange(l.key, -1)}
                  onIncrement={() => onChange(l.key, 1)}
                />
              ))}

              {/* Per-muscle reset */}
              {isModified && (
                <button
                  onClick={onReset}
                  className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-sm text-xs text-text-muted active:bg-surface-hover active:text-foreground transition-colors"
                >
                  <RotateCcw size={12} />
                  Reset {muscle} to default
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function LandmarkStepper({
  label,
  full,
  color,
  value,
  defaultValue,
  onDecrement,
  onIncrement,
}: {
  label: string;
  full: string;
  color: string;
  value: number;
  defaultValue: number;
  onDecrement: () => void;
  onIncrement: () => void;
}) {
  const isCustom = value !== defaultValue;
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2">
        <span className="h-2 w-2 rounded-full" style={{ background: color }} />
        <span className="text-xs font-medium text-foreground">{label}</span>
        <span className="text-xxs text-text-light">{full}</span>
        {isCustom && (
          <span className="text-xxs text-text-muted tabular-nums">(def {defaultValue})</span>
        )}
      </div>
      <div className="flex items-center gap-1">
        <motion.button
          whileTap={{ scale: 0.9 }}
          onClick={onDecrement}
          aria-label={`Decrease ${label}`}
          className="flex h-11 w-11 items-center justify-center rounded-sm bg-background text-base font-bold leading-none active:bg-surface-hover transition-colors"
        >
          −
        </motion.button>
        <span className="w-7 text-center text-sm font-semibold tabular-nums">{value}</span>
        <motion.button
          whileTap={{ scale: 0.9 }}
          onClick={onIncrement}
          aria-label={`Increase ${label}`}
          className="flex h-11 w-11 items-center justify-center rounded-sm bg-background text-base font-bold leading-none active:bg-surface-hover transition-colors"
        >
          +
        </motion.button>
      </div>
    </div>
  );
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
