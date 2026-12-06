"use client";

import { useState, useEffect, useCallback, createContext, useContext } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle, XCircle, X, Undo2 } from "lucide-react";
import { toastAnimation } from "@/lib/motion";
import { showOneToast, toastDuration } from "@/lib/ui-polish";

interface Toast {
  id: string;
  message: string;
  type: "success" | "error" | "undo";
  duration?: number;
  onUndo?: () => void;
}

interface ToastContextValue {
  showToast: (message: string, type: "success" | "error") => void;
  showUndoToast: (message: string, onUndo: () => void, duration?: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = useCallback((message: string, type: "success" | "error") => {
    const id = crypto.randomUUID();
    setToasts((prev) => showOneToast(prev, { id, message, type }));
  }, []);

  const showUndoToast = useCallback((message: string, onUndo: () => void, duration = 10000) => {
    const id = crypto.randomUUID();
    setToasts((prev) => showOneToast(prev, { id, message, type: "undo" as const, duration, onUndo }));
  }, []);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleUndo = useCallback((id: string) => {
    const toast = toasts.find((t) => t.id === id);
    if (toast?.onUndo) {
      toast.onUndo();
    }
    dismiss(id);
  }, [toasts, dismiss]);

  return (
    <ToastContext.Provider value={{ showToast, showUndoToast }}>
      {children}
      {/* Sits below the page header so it never covers the title. */}
      <div aria-live="polite" aria-atomic="false" className="fixed top-[calc(max(env(safe-area-inset-top),12px)_+_64px)] left-4 right-4 z-[calc(var(--z-banner)+1)] flex flex-col gap-2 pointer-events-none">
        <AnimatePresence>
          {toasts.map((toast) => (
            <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} onUndo={handleUndo} />
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

function ToastItem({
  toast,
  onDismiss,
  onUndo,
}: {
  toast: Toast;
  onDismiss: (id: string) => void;
  onUndo: (id: string) => void;
}) {
  const duration = toastDuration(toast.type, toast.duration);

  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), duration);
    return () => clearTimeout(timer);
  }, [toast.id, onDismiss, duration]);

  return (
    <motion.div
      {...toastAnimation}
      role={toast.type === "error" ? "alert" : "status"}
      className="pointer-events-auto glass-card rounded-sm p-3 flex items-center gap-3"
    >
      {toast.type === "success" && (
        <CheckCircle size={18} className="text-success shrink-0" />
      )}
      {toast.type === "error" && (
        <XCircle size={18} className="text-danger shrink-0" />
      )}
      {toast.type === "undo" && (
        <Undo2 size={18} className="text-warning shrink-0" />
      )}
      <span className="text-sm flex-1">{toast.message}</span>
      {toast.type === "undo" && toast.onUndo && (
        <button
          onClick={() => onUndo(toast.id)}
          className="shrink-0 inline-flex min-h-[44px] items-center rounded-sm bg-warning/20 px-3 text-xs font-bold text-warning"
        >
          Undo
        </button>
      )}
      <button
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss notification"
        className="shrink-0 inline-flex h-11 w-11 items-center justify-center rounded-sm text-text-muted transition-colors pointer-fine:hover:text-foreground"
      >
        <X size={16} />
      </button>
    </motion.div>
  );
}
