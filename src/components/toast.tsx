"use client";

import { useState, useEffect, useCallback, createContext, useContext } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Check, XCircle, X, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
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
      <div aria-live="polite" aria-atomic="false" className="fixed top-[calc(max(env(safe-area-inset-top),12px)_+_64px)] left-4 right-4 z-[calc(var(--z-banner)+1)] flex flex-col items-center gap-2 pointer-events-none">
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
      onClick={toast.type === "undo" ? undefined : () => onDismiss(toast.id)}
      className="card pointer-events-auto mx-auto flex max-w-full items-center gap-2.5 !rounded-full py-1.5 pl-2 pr-4 desktop:pr-1.5"
    >
      {/* Glass pill: tap to dismiss on phones, X only on desktop. */}
      <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
        toast.type === "error" ? "bg-danger/15 text-danger" : toast.type === "undo" ? "bg-white/[0.08] text-foreground" : "bg-ember/15 text-ember")} aria-hidden="true">
        {toast.type === "error" ? <XCircle size={16} /> : toast.type === "undo" ? <Undo2 size={15} /> : <Check size={16} strokeWidth={2.5} />}
      </span>
      <span className="min-w-0 truncate py-1.5 text-sm">{toast.message}</span>
      {toast.type === "undo" && toast.onUndo && (
        <button
          onClick={() => onUndo(toast.id)}
          className="-mr-2.5 shrink-0 inline-flex min-h-[36px] items-center rounded-full bg-white/[0.1] px-3.5 text-sm font-medium text-foreground desktop:mr-0"
        >
          Undo
        </button>
      )}
      <button
        onClick={(e) => { e.stopPropagation(); onDismiss(toast.id); }}
        aria-label="Dismiss notification"
        className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full text-text-muted transition-colors pointer-fine:hover:text-foreground desktop:inline-flex"
      >
        <X size={16} />
      </button>
    </motion.div>
  );
}
