"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Copy, EllipsisVertical, MoreHorizontal, PlusSquare, Share, Star } from "lucide-react";
import { Button, Sheet } from "@/components/ui";
import { MyoquantTile } from "@/components/brand";
import { cn } from "@/lib/utils";
import {
  detectPlatform, isStandalone, promptInstall, useInstallPrompt, type InstallPlatform,
} from "@/lib/install";

const SEEN_KEY = "myoquant:install-guide";
const STEP_MS = 2400;

const STEPS: Record<Exclude<InstallPlatform, "desktop">, { title: string; hint?: string }[]> = {
  ios: [
    { title: "Tap Share", hint: "In Safari's toolbar. On newer iPhones it's inside the ⋯ menu." },
    { title: "Choose Add to Home Screen", hint: "Scroll the list if you don't see it." },
    { title: "Tap Add" },
    { title: "Open Myoquant from your Home Screen", hint: "Full screen, and it works offline in the gym." },
  ],
  android: [
    { title: "Open the browser menu", hint: "The ⋮ button in Chrome's toolbar." },
    { title: "Tap Install app", hint: "Some browsers call it Add to Home screen." },
    { title: "Tap Install" },
    { title: "Open Myoquant from your Home screen", hint: "Full screen, and it works offline in the gym." },
  ],
};

/* ───────────── mini phone demo ───────────── */

/** A pulsing tap marker. */
function Tap({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("pointer-events-none absolute h-9 w-9 -translate-x-1/2 -translate-y-1/2", className)}>
      <motion.span
        className="absolute inset-0 rounded-full bg-white/35"
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: [0.4, 1, 1.25], opacity: [0, 0.9, 0] }}
        transition={{ duration: 1.1, repeat: Infinity, repeatDelay: 0.3, ease: "easeOut" }}
      />
      <span className="absolute inset-[11px] rounded-full bg-white/90 shadow-[0_0_12px_rgba(255,255,255,0.6)]" />
    </span>
  );
}

function PageSkeleton() {
  return (
    <div className="flex flex-1 flex-col items-center gap-2 px-4 pt-8">
      <MyoquantTile size={34} />
      <div className="mt-2 h-2.5 w-28 rounded-full bg-white/70" />
      <div className="h-2.5 w-20 rounded-full bg-white/40" />
      <div className="mt-3 h-1.5 w-32 rounded-full bg-white/15" />
      <div className="h-1.5 w-28 rounded-full bg-white/15" />
      <div className="mt-3 h-6 w-24 rounded-full bg-white/85" />
    </div>
  );
}

function HomeScreen() {
  return (
    <div className="grid flex-1 grid-cols-4 content-start gap-x-3 gap-y-4 bg-[radial-gradient(120%_80%_at_30%_10%,#3a3d45,#121316)] px-4 pt-9">
      {Array.from({ length: 11 }).map((_, i) => (
        <span key={i} className="flex flex-col items-center gap-1">
          <span className="h-9 w-9 rounded-[10px] bg-white/[0.13]" />
          <span className="h-1 w-6 rounded-full bg-white/15" />
        </span>
      ))}
      <span className="flex flex-col items-center gap-1">
        <motion.span
          initial={{ scale: 0.2, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 380, damping: 18, delay: 0.25 }}
          className="relative"
        >
          <MyoquantTile size={36} />
          <motion.span
            className="absolute -inset-1.5 rounded-[12px] ring-2 ring-white/70"
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 0] }}
            transition={{ duration: 1.4, delay: 0.6, repeat: Infinity, repeatDelay: 0.4 }}
          />
        </motion.span>
        <span className="text-[7px] font-medium text-white/90">Myoquant</span>
      </span>
    </div>
  );
}

function Row({ icon: Icon, label, active }: { icon: typeof Share; label: string; active?: boolean }) {
  return (
    <div className={cn("relative flex items-center justify-between rounded-lg px-2.5 py-2 text-[9px]", active ? "bg-white/[0.16] text-white" : "text-white/55")}>
      <span>{label}</span>
      <Icon size={11} />
      {active && <Tap className="left-[70%] top-1/2" />}
    </div>
  );
}

function IosScreen({ stage }: { stage: number }) {
  if (stage === 3) return <HomeScreen />;
  return (
    <div className="relative flex flex-1 flex-col bg-[#131417]">
      <PageSkeleton />
      {/* Safari bottom toolbar */}
      <div className="flex items-center justify-between border-t border-white/10 bg-[#1c1d21] px-4 pb-4 pt-2 text-white/60">
        <span className="h-5 flex-1 rounded-full bg-white/10 px-2 text-[8px] leading-5 text-white/50">myoquant.com</span>
        <span className="relative ml-3"><Share size={13} className={stage === 0 ? "text-white" : ""} />{stage === 0 && <Tap className="left-1/2 top-1/2" />}</span>
        <MoreHorizontal size={13} className="ml-3" />
      </div>
      <AnimatePresence>
        {stage >= 1 && (
          <motion.div
            key="sheet"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ duration: 0.35, ease: [0.32, 0.72, 0, 1] }}
            className="absolute inset-x-0 bottom-0 rounded-t-2xl bg-[#26282d] p-2.5 pb-4 shadow-[0_-10px_30px_rgba(0,0,0,0.5)]"
          >
            {stage === 1 ? (
              <div className="space-y-1">
                <div className="mb-2 flex items-center gap-2 px-1">
                  <MyoquantTile size={20} />
                  <span className="text-[9px] text-white/80">Myoquant</span>
                </div>
                <Row icon={Copy} label="Copy" />
                <Row icon={Star} label="Add to Favorites" />
                <Row icon={PlusSquare} label="Add to Home Screen" active />
              </div>
            ) : (
              <div>
                <div className="mb-3 flex items-center justify-between gap-1 whitespace-nowrap px-1 text-[8px]">
                  <span className="text-white/55">Cancel</span>
                  <span className="font-semibold text-white/85">Add to Home Screen</span>
                  <span className="relative font-semibold text-white">Add<Tap className="left-1/2 top-1/2" /></span>
                </div>
                <div className="flex items-center gap-2.5 rounded-lg bg-white/[0.06] p-2">
                  <MyoquantTile size={28} />
                  <div className="space-y-1">
                    <div className="text-[9px] text-white">Myoquant</div>
                    <div className="text-[7px] text-white/45">myoquant.com</div>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function AndroidScreen({ stage }: { stage: number }) {
  if (stage === 3) return <HomeScreen />;
  return (
    <div className="relative flex flex-1 flex-col bg-[#131417]">
      {/* Chrome top toolbar */}
      <div className="flex items-center gap-2 bg-[#1c1d21] px-3 pb-2 pt-6 text-white/60">
        <span className="h-5 flex-1 rounded-full bg-white/10 px-2 text-[8px] leading-5 text-white/50">myoquant.com</span>
        <span className="relative"><EllipsisVertical size={13} className={stage === 0 ? "text-white" : ""} />{stage === 0 && <Tap className="left-1/2 top-1/2" />}</span>
      </div>
      <PageSkeleton />
      <AnimatePresence>
        {stage === 1 && (
          <motion.div
            key="menu"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            style={{ transformOrigin: "top right" }}
            className="absolute right-2 top-8 w-32 space-y-0.5 rounded-xl bg-[#2a2c31] p-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.5)]"
          >
            <Row icon={Star} label="Bookmarks" />
            <Row icon={Copy} label="Share" />
            <Row icon={PlusSquare} label="Install app" active />
          </motion.div>
        )}
        {stage === 2 && (
          <motion.div
            key="dialog"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex items-center justify-center bg-black/50 px-4"
          >
            <div className="w-full rounded-2xl bg-[#2a2c31] p-3">
              <div className="mb-1 text-[10px] font-semibold text-white">Install app?</div>
              <div className="mb-3 flex items-center gap-2">
                <MyoquantTile size={24} />
                <span className="text-[9px] text-white/80">Myoquant · myoquant.com</span>
              </div>
              <div className="flex justify-end gap-3 text-[9px]">
                <span className="text-white/55">Cancel</span>
                <span className="relative font-semibold text-white">Install<Tap className="left-1/2 top-1/2" /></span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Animated mini phone showing one stage of the walkthrough. */
function PhoneDemo({ platform, stage }: { platform: "ios" | "android"; stage: number }) {
  return (
    <div
      aria-hidden="true"
      className="relative mx-auto h-[330px] w-[168px] rounded-[30px] border border-white/15 bg-[#0b0c0e] p-[5px] shadow-[0_24px_60px_-18px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.2)]"
    >
      <div className="relative flex h-full flex-col overflow-hidden rounded-[25px]">
        <span className="absolute left-1/2 top-1.5 z-10 h-3.5 w-12 -translate-x-1/2 rounded-full bg-black" />
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={stage === 3 ? "home" : "browser"}
            className="flex flex-1 flex-col"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            {platform === "ios" ? <IosScreen stage={stage} /> : <AndroidScreen stage={stage} />}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

/* ───────────── sheet ───────────── */

const noopSubscribe = () => () => {};

export function InstallGuideSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const reduce = useReducedMotion();
  const platform = useSyncExternalStore(noopSubscribe, detectPlatform, () => "ios" as InstallPlatform);
  const prompt = useInstallPrompt();
  const [stage, setStage] = useState(0);
  const [paused, setPaused] = useState(false);
  const demo = platform === "desktop" ? "android" : platform;
  const steps = STEPS[demo];

  // Loop the walkthrough while open, unless reduced motion or the user picked a step.
  useEffect(() => {
    if (!open || reduce || paused) return;
    const id = window.setInterval(() => setStage((s) => (s + 1) % steps.length), STEP_MS);
    return () => window.clearInterval(id);
  }, [open, reduce, paused, steps.length]);

  async function install() {
    if (await promptInstall()) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add Myoquant to your Home Screen"
      description="It opens full screen like an app and works offline in the gym."
      footer={
        prompt ? (
          <div className="flex gap-3">
            <Button variant="secondary" block onClick={onClose}>Not now</Button>
            <Button block onClick={install}>Install app</Button>
          </div>
        ) : (
          <Button variant="secondary" block onClick={onClose}>Got it</Button>
        )
      }
    >
      {platform === "desktop" && (
        <p className="mb-4 text-sm leading-relaxed text-text-muted">
          On a computer, use the install icon in Chrome or Edge&apos;s address bar. On your phone, open myoquant.com and follow these steps.
        </p>
      )}
      {/* Drawn at 168x330, shown at 82% so the demo and all four steps fit an iPhone without scrolling. */}
      <div className="mx-auto h-[271px] w-[138px]">
        <div className="origin-top-left scale-[0.82]">
          <PhoneDemo platform={demo} stage={stage} />
        </div>
      </div>
      {/* One step at a time, synced to the animation, so the sheet fits a phone without scrolling. */}
      <div className="mt-4 min-h-[64px] text-center" aria-live="polite">
        <p className="text-[15px] text-foreground">
          <span className="text-text-muted">Step {stage + 1} of {steps.length}: </span>
          {steps[stage].title}
        </p>
        {steps[stage].hint && <p className="mx-auto mt-1 max-w-[30ch] text-xs leading-snug text-text-muted">{steps[stage].hint}</p>}
      </div>
      <div className="mt-1 flex justify-center gap-1">
        {steps.map((s, i) => (
          <button
            key={s.title}
            type="button"
            aria-label={`Step ${i + 1}: ${s.title}`}
            aria-current={stage === i ? "step" : undefined}
            onClick={() => {
              setStage(i);
              setPaused(true);
            }}
            className="flex h-11 w-11 items-center justify-center"
          >
            <span className={cn("h-1.5 rounded-full transition-all", stage === i ? "w-5 bg-foreground" : "w-1.5 bg-white/25")} />
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/* ───────────── first-run trigger ───────────── */

function readSeen(): boolean {
  try {
    return window.localStorage.getItem(SEEN_KEY) === "seen";
  } catch {
    return true; // storage blocked: never nag
  }
}

/**
 * Opens the walkthrough once, the first time someone reaches the app on a phone
 * browser. Never shows when already installed or on a computer.
 */
export function FirstRunInstallGuide() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (readSeen() || isStandalone() || detectPlatform() === "desktop") return;
    const id = window.setTimeout(() => setOpen(true), 1200);
    return () => window.clearTimeout(id);
  }, []);

  function close() {
    setOpen(false);
    try {
      window.localStorage.setItem(SEEN_KEY, "seen");
    } catch {
      // storage blocked: fine, it just may show again
    }
  }

  return <InstallGuideSheet open={open} onClose={close} />;
}

/** Hide install entry points when already running from the home screen. */
export function useIsStandalone() {
  return useSyncExternalStore(noopSubscribe, isStandalone, () => false);
}
