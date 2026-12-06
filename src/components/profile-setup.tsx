"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { Target, CheckCircle, Check, ChevronRight, ChevronLeft, Dumbbell } from "lucide-react";
import { useAppStore, type TrainingAge, type Goal, type UserProfile, type WeightUnit } from "@/lib/store";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";
import { useAuth } from "@/lib/auth";
import { VOLUME_DEFAULTS } from "@/lib/volume-defaults";
import { spring, slideVariants, slideTransition } from "@/lib/motion";
import { Button, IconButton } from "@/components/ui";
import { TrainerSays } from "@/components/trainer/trainer";

const TRAINING_AGES: { value: TrainingAge; label: string; desc: string }[] = [
  { value: "beginner", label: "Beginner", desc: "< 1 year training" },
  { value: "intermediate", label: "Intermediate", desc: "1-3 years training" },
  { value: "advanced", label: "Advanced", desc: "3+ years training" },
];

const GOALS: { value: Goal; label: string; desc: string }[] = [
  { value: "hypertrophy", label: "Hypertrophy", desc: "Maximize muscle growth" },
  { value: "strength", label: "Strength", desc: "Build max strength" },
  { value: "maintenance", label: "Maintenance", desc: "Maintain current physique" },
];

const UNITS: { value: WeightUnit; label: string; desc: string }[] = [
  { value: "kg", label: "Kilograms", desc: "kg" },
  { value: "lbs", label: "Pounds", desc: "lbs" },
];

export function ProfileSetup({ onComplete }: { onComplete: () => void }) {
  const router = useRouter();
  const { user } = useAuth();
  const setProfile = useAppStore((s) => s.setProfile);
  const setOnboardingComplete = useAppStore((s) => s.setOnboardingComplete);

  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  // Prefill the name captured at sign-up (stored in Supabase auth metadata) so
  // the user doesn't have to type it a second time.
  const [name, setName] = useState<string>(() => {
    const metaName = user?.user_metadata?.name;
    return typeof metaName === "string" ? metaName : "";
  });
  const [trainingAge, setTrainingAge] = useState<TrainingAge>("intermediate");
  const [goal, setGoal] = useState<Goal>("hypertrophy");
  const [unit, setUnit] = useState<WeightUnit>(DEFAULT_WEIGHT_UNIT);

  function next() {
    setDirection(1);
    setStep((s) => Math.min(s + 1, 2));
  }

  function prev() {
    setDirection(-1);
    setStep((s) => Math.max(s - 1, 0));
  }

  function saveProfile() {
    const profile: UserProfile = {
      name: name.trim(),
      trainingAge,
      goal,
      availableDays: 4,
      dietPhase: "maintenance",
      weightUnit: unit,
      volumeLandmarks: VOLUME_DEFAULTS[trainingAge],
    };
    setProfile(profile);
    setOnboardingComplete(true);
  }

  function handleCreateMeso() {
    saveProfile();
    router.push("/mesocycle");
  }

  function handleExplore() {
    saveProfile();
    onComplete();
  }

  function skip() {
    const profile: UserProfile = {
      name: "",
      trainingAge: "intermediate",
      goal: "hypertrophy",
      availableDays: 4,
      dietPhase: "maintenance",
      weightUnit: DEFAULT_WEIGHT_UNIT,
      volumeLandmarks: VOLUME_DEFAULTS["intermediate"],
    };
    setProfile(profile);
    setOnboardingComplete(true);
    onComplete();
  }

  return (
    <div className="fixed inset-0 z-[var(--z-overlay)] bg-background flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),24px)] pb-4">
        <h1 className="text-xl font-bold">Set up your profile</h1>
        <button
          onClick={skip}
          className="text-sm text-text-muted hover:text-foreground min-h-[44px] min-w-[44px] flex items-center justify-center"
        >
          Skip
        </button>
      </div>

      {/* Step indicators */}
      <div className="flex gap-2 px-4 mb-6">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="h-1 flex-1 rounded-full overflow-hidden bg-border"
          >
            <motion.div
              className="h-full rounded-full bg-accent"
              initial={{ width: i <= step ? "100%" : "0%" }}
              animate={{ width: i <= step ? "100%" : "0%" }}
              transition={spring.smooth}
            />
          </div>
        ))}
      </div>

      {/* Steps */}
      <div className="flex-1 overflow-y-auto overscroll-contain relative px-4 pb-4">
        <AnimatePresence mode="wait" custom={direction}>
          {step === 0 && (
            <motion.div
              key="step0"
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={slideTransition}
              className="w-full"
            >
              <TrainerSays pose="cheering" size={64} className="mb-5">
                <p>Hi, I&apos;m Myo, your trainer. A few quick questions and your first plan is ready.</p>
              </TrainerSays>
              <h2 className="text-2xl font-bold mb-2">About you</h2>
              <p className="text-sm text-text-muted mb-6">
                Tell us about your training experience so we can personalize your volume recommendations.
              </p>

              <label htmlFor="profile-name" className="block text-sm font-medium mb-2">Name</label>
              <input
                id="profile-name"
                maxLength={60}
                type="text"
                autoComplete="name"
                enterKeyHint="next"
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); next(); } }}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                className="w-full h-12 rounded-sm bg-surface border border-border px-4 text-foreground placeholder:text-text-muted mb-6 focus:border-accent-text"
              />

              <div className="block text-sm font-medium mb-3" id="training-age-label">Training experience</div>
              <div role="radiogroup" aria-labelledby="training-age-label" className="space-y-2">
                {TRAINING_AGES.map((ta) => {
                  const selected = trainingAge === ta.value;
                  return (
                    <button
                      key={ta.value}
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setTrainingAge(ta.value)}
                      className={`flex w-full min-h-[56px] items-center justify-between gap-3 rounded-sm px-4 py-3 text-left transition-colors ${
                        selected
                          ? "bg-accent/15 border-2 border-accent"
                          : "bg-surface border-2 border-transparent ring-1 ring-inset ring-border"
                      }`}
                    >
                      <span>
                        <span className="block font-medium text-sm">{ta.label}</span>
                        <span className="block text-xs text-text-muted">{ta.desc}</span>
                      </span>
                      {selected && <Check size={18} aria-hidden="true" className="shrink-0 text-accent-text" />}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}

          {step === 1 && (
            <motion.div
              key="step1"
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={slideTransition}
              className="w-full"
            >
              <div aria-hidden="true" className="flex h-14 w-14 items-center justify-center rounded-sm bg-accent/10 mb-4">
                <Target size={28} className="text-accent-text" />
              </div>
              <h2 className="text-2xl font-bold mb-2">Your goals</h2>
              <p className="text-sm text-text-muted mb-6">
                What are you training for? This helps us tailor your experience.
              </p>

              <div className="block text-sm font-medium mb-3" id="goal-label">Training goal</div>
              <div role="radiogroup" aria-labelledby="goal-label" className="space-y-2 mb-6">
                {GOALS.map((g) => {
                  const selected = goal === g.value;
                  return (
                    <button
                      key={g.value}
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setGoal(g.value)}
                      className={`flex w-full min-h-[56px] items-center justify-between gap-3 rounded-sm px-4 py-3 text-left transition-colors ${
                        selected
                          ? "bg-accent/15 border-2 border-accent"
                          : "bg-surface border-2 border-transparent ring-1 ring-inset ring-border"
                      }`}
                    >
                      <span>
                        <span className="block font-medium text-sm">{g.label}</span>
                        <span className="block text-xs text-text-muted">{g.desc}</span>
                      </span>
                      {selected && <Check size={18} aria-hidden="true" className="shrink-0 text-accent-text" />}
                    </button>
                  );
                })}
              </div>

              <div className="block text-sm font-medium mb-3" id="unit-label">Weight unit</div>
              <div role="radiogroup" aria-labelledby="unit-label" className="grid grid-cols-2 gap-2">
                {UNITS.map((u) => {
                  const selected = unit === u.value;
                  return (
                    <button
                      key={u.value}
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setUnit(u.value)}
                      className={`flex min-h-[56px] items-center justify-between gap-3 rounded-sm px-4 py-3 text-left transition-colors ${
                        selected ? "bg-accent/15 border-2 border-accent" : "bg-surface border-2 border-transparent ring-1 ring-inset ring-border"
                      }`}
                    >
                      <span className="block font-medium text-sm">{u.label}</span>
                      {selected && <Check size={18} aria-hidden="true" className="shrink-0 text-accent-text" />}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div
              key="step2"
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={slideTransition}
              className="w-full"
            >
              <div aria-hidden="true" className="flex h-14 w-14 items-center justify-center rounded-sm bg-accent/10 mb-4">
                <CheckCircle size={28} className="text-accent-text" />
              </div>
              <h2 className="text-2xl font-bold mb-2">Profile ready</h2>
              <p className="text-sm text-text-muted mb-8">
                Your volume landmarks are configured{name.trim() ? `, ${name.trim()}` : ""}. Create your first mesocycle to start training, or explore the app first.
              </p>

              <div className="space-y-3">
                <Button size="lg" block onClick={handleCreateMeso}>
                  <Dumbbell size={20} />
                  Create your first mesocycle
                </Button>

                <Button size="lg" block variant="secondary" onClick={handleExplore}>
                  Explore the app
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Navigation */}
      <div className="px-4 pt-2 pb-[max(env(safe-area-inset-bottom),24px)] flex gap-3">
        {step > 0 && (
          <IconButton label="Back" onClick={prev} className="h-12 w-12">
            <ChevronLeft size={20} />
          </IconButton>
        )}
        {step < 2 && (
          <Button block className="flex-1" onClick={next}>
            Continue
            <ChevronRight size={18} />
          </Button>
        )}
      </div>
    </div>
  );
}
