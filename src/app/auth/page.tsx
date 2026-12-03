"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { useRouter } from "next/navigation";
import { ArrowLeft, AlertCircle, CheckCircle, Mail, Lock, User } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { MyoquantMark } from "@/components/brand";
import { Button } from "@/components/ui";
import { enterLocalMode, isLocalMode } from "@/lib/local-mode";

type AuthView = "welcome" | "signup" | "signin" | "magic-link-sent" | "confirm-email";

/* ── View transition variants ──────────────────────────────────── */
const viewVariants = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0, transition: { type: "spring" as const, stiffness: 300, damping: 30 } },
  exit: { opacity: 0, y: -8, transition: { duration: 0.15 } },
};

/* Post-login target from ?redirect=, validated as same-origin. */
function safeRedirect(): string {
  if (typeof window === "undefined") return "/dashboard";
  return safeRedirectPath(new URLSearchParams(window.location.search).get("redirect"), window.location.origin);
}

/* Redirect to carry through email links, or undefined for the default. */
function nextForEmail(): string | undefined {
  const r = safeRedirect();
  return r === "/dashboard" ? undefined : r;
}

/* ── Auth Page ─────────────────────────────────────────────────── */
export default function AuthPage() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const { user, loading, signUp, signIn, signInWithMagicLink } = useAuth();

  const [view, setView] = useState<AuthView>("welcome");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sendingLink, setSendingLink] = useState(false);
  const [showSplash, setShowSplash] = useState(false);

  // On success, show the branded splash. The effect below owns navigation.
  const goToDashboard = () => setShowSplash(true);

  // Single navigation owner: once signed in, replace() to the dashboard so
  // /auth never lingers in history. Fresh sign-ins hold ~700ms on the branded
  // splash; reduced-motion and already-signed-in visits navigate immediately.
  useEffect(() => {
    if (loading || !user) return;
    if (!showSplash || reduceMotion) {
      router.replace(safeRedirect());
      return;
    }
    const t = setTimeout(() => router.replace(safeRedirect()), 700);
    return () => clearTimeout(t);
  }, [user, loading, showSplash, reduceMotion, router]);
  const [sentEmail, setSentEmail] = useState("");

  // Already using the app without an account: go straight in, unless they came here to add one.
  useEffect(() => {
    if (loading || user) return;
    if (isLocalMode() && !new URLSearchParams(window.location.search).has("account")) router.replace("/dashboard");
  }, [user, loading, router]);

  // Came from Settings in local mode to add an account (the welcome view then explains what happens to the data).
  const [addingAccount] = useState(
    () => typeof window !== "undefined" && isLocalMode() && new URLSearchParams(window.location.search).has("account")
  );

  function continueWithoutAccount() {
    enterLocalMode();
    router.replace("/dashboard");
  }

  // Show loading state while checking auth. Prevents user from trying to sign in when already authenticated
  if (loading) {
    return (
      <div className="fixed inset-0 z-[var(--z-overlay)] overflow-x-hidden flex flex-col items-center justify-center bg-background">
        <MyoquantMark size={64} />
        <p className="mt-4 text-sm text-text-muted animate-pulse">Checking session...</p>
      </div>
    );
  }

  // Signed in (or sign-in just succeeded): hold on a splash while the
  // effect above performs the single replace() to the dashboard.
  if (user || showSplash) {
    if (!showSplash) {
      // Already-signed-in visit: plain redirect screen, no celebration.
      return (
        <div className="fixed inset-0 z-[var(--z-overlay)] overflow-x-hidden flex flex-col items-center justify-center bg-background">
          <MyoquantMark size={64} />
          <p className="mt-4 text-sm text-text-muted animate-pulse">Redirecting...</p>
        </div>
      );
    }
    return (
      <motion.div
        key="login-splash"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="fixed inset-0 z-[var(--z-splash)] flex flex-col items-center justify-center bg-background"
      >
        <motion.div
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 260, damping: 20 }}
        >
          <MyoquantMark size={80} />
        </motion.div>
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 200, damping: 25, delay: 0.1 }}
          className="mt-4 flex flex-col items-center"
        >
          <p className="text-2xl tracking-tight">
            <span className="font-medium text-foreground">myoquant</span>
          </p>
          <p className="mt-1 text-sm text-text-muted">Your personal hypertrophy coach</p>
        </motion.div>
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: 100 }}
          transition={{ delay: 0.2, duration: 0.4, ease: "easeInOut" }}
          className="mt-4 h-0.5 rounded-full bg-accent"
        />
      </motion.div>
    );
  }

  // Switching auth views (e.g. tapping "Back") must NOT discard typed
  // credentials, only stale validation errors. Fields are cleared only on a
  // successful sign-in/up, when this page unmounts on navigation to /dashboard.
  const resetError = () => setError(null);

  const handleSignUp = async () => {
    if (!name.trim() || !email.trim() || !password.trim()) {
      setError("Please fill in all fields");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await signUp(email.trim(), password, name.trim(), nextForEmail());
    setSubmitting(false);
    if (result.error) {
      setError(result.error);
    } else if (result.needsConfirmation) {
      setSentEmail(email.trim());
      setView("confirm-email");
    } else {
      goToDashboard();
    }
  };

  const handleSignIn = async () => {
    if (!email.trim() || !password.trim()) {
      setError("Please fill in all fields");
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await signIn(email.trim(), password);
    setSubmitting(false);
    if (result.error) {
      setError(result.error);
    } else {
      goToDashboard();
    }
  };

  const handleMagicLink = async () => {
    if (!email.trim()) {
      setError("Please enter your email");
      return;
    }
    setSendingLink(true);
    setError(null);
    const result = await signInWithMagicLink(email.trim(), nextForEmail());
    setSendingLink(false);
    if (result.error) {
      setError(result.error);
    } else {
      setSentEmail(email.trim());
      setView("magic-link-sent");
    }
  };

  return (
    <div className="fixed inset-0 z-[var(--z-overlay)] overflow-x-hidden flex flex-col bg-background">
      <div className="flex flex-1 flex-col items-center justify-center px-6">
        <AnimatePresence mode="wait">
          {/* ── Welcome ───────────────────────────────────────── */}
          {view === "welcome" && (
            <motion.div
              key="welcome"
              variants={viewVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="flex w-full max-w-sm flex-col items-center"
            >
              <motion.div
                initial={{ scale: 0.7, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 260, damping: 20 }}
              >
                <MyoquantMark size={96} />
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15, type: "spring", stiffness: 200, damping: 25 }}
                className="mt-5 flex flex-col items-center"
              >
                <h1 className="text-[28px] font-normal tracking-[-0.02em]">
                  <span className="font-normal text-foreground">myoquant</span>
                </h1>
                <p className="mt-1.5 text-sm text-accent-text">Train smarter</p>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3, type: "spring", stiffness: 200, damping: 25 }}
                className="mt-12 flex w-full flex-col gap-3"
              >
                <Button size="lg" block onClick={() => { resetError(); setView("signup"); }}>
                  Create account
                </Button>
                <Button size="lg" block variant="secondary" onClick={() => { resetError(); setView("signin"); }}>
                  I already have an account
                </Button>
                {addingAccount ? (
                  <p className="text-center text-xs leading-relaxed text-text-muted">
                    A new account takes the training on this phone with it. Signing in to an account that already has
                    training replaces what&apos;s on this phone, so export a backup first.
                  </p>
                ) : (
                  <>
                    <Button size="lg" block variant="ghost" onClick={continueWithoutAccount}>
                      Use without an account
                    </Button>
                    <p className="-mt-1 text-center text-xs leading-relaxed text-text-muted">
                      Your training stays on this phone. Add an account any time to back it up and sync.
                    </p>
                  </>
                )}
              </motion.div>
            </motion.div>
          )}

          {/* ── Sign Up ───────────────────────────────────────── */}
          {view === "signup" && (
            <motion.div
              key="signup"
              variants={viewVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="w-full max-w-sm"
            >
              <button
                onClick={() => { resetError(); setView("welcome"); }}
                className="-ml-3 mb-8 flex min-h-[44px] min-w-[44px] items-center gap-2 px-3 text-sm text-text-muted active:text-foreground transition-colors"
              >
                <ArrowLeft size={18} />
                Back
              </button>

              <h1 className="text-[28px] font-normal tracking-[-0.02em] mb-2">Create account</h1>
              <p className="text-sm text-text-muted mb-8">Set up your profile to start training</p>

              <div className="space-y-4">
                <div>
                  <label htmlFor="signup-name" className="mb-1.5 block text-sm font-medium text-foreground">Your name</label>
                  <div className="relative">
                    <User size={18} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
                    <input
                      id="signup-name"
                      type="text"
                      autoComplete="name"
                      placeholder="Alex"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      aria-invalid={!!error}
                      aria-describedby={error ? "signup-error" : undefined}
                      className="w-full min-h-[48px] rounded-xl bg-surface border border-border pl-11 pr-4 text-sm text-foreground placeholder:text-text-muted focus:border-accent transition-colors"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="signup-email" className="mb-1.5 block text-sm font-medium text-foreground">Email address</label>
                  <div className="relative">
                    <Mail size={18} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
                    <input
                      id="signup-email"
                      type="email"
                      autoComplete="email"
                      placeholder="Email address"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      aria-invalid={!!error}
                      aria-describedby={error ? "signup-error" : undefined}
                      className="w-full min-h-[48px] rounded-xl bg-surface border border-border pl-11 pr-4 text-sm text-foreground placeholder:text-text-muted focus:border-accent transition-colors"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="signup-password" className="mb-1.5 block text-sm font-medium text-foreground">Password <span className="font-normal text-text-muted">(at least 6 characters)</span></label>
                  <div className="relative">
                    <Lock size={18} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
                    <input
                      id="signup-password"
                      type="password"
                      autoComplete="new-password"
                      placeholder="Create a password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleSignUp()}
                      aria-invalid={!!error}
                      aria-describedby={error ? "signup-error" : undefined}
                      className="w-full min-h-[48px] rounded-xl bg-surface border border-border pl-11 pr-4 text-sm text-foreground placeholder:text-text-muted focus:border-accent transition-colors"
                    />
                  </div>
                </div>
              </div>

              {error && (
                <motion.p
                  id="signup-error"
                  role="alert"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-3 flex items-center gap-1.5 text-sm text-danger"
                >
                  <AlertCircle size={16} aria-hidden="true" className="shrink-0" />
                  {error}
                </motion.p>
              )}

              <Button size="lg" block onClick={handleSignUp} disabled={submitting || sendingLink} className="mt-6">
                {submitting ? "Creating..." : "Create account"}
              </Button>

              <button
                onClick={handleMagicLink}
                disabled={submitting || sendingLink}
                className="mt-4 flex min-h-[44px] w-full items-center justify-center text-sm text-accent-text active:opacity-70 transition-colors disabled:opacity-50"
              >
                {sendingLink ? "Sending…" : "Or use a magic link"}
              </button>
            </motion.div>
          )}

          {/* ── Sign In ───────────────────────────────────────── */}
          {view === "signin" && (
            <motion.div
              key="signin"
              variants={viewVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="w-full max-w-sm"
            >
              <button
                onClick={() => { resetError(); setView("welcome"); }}
                className="-ml-3 mb-8 flex min-h-[44px] min-w-[44px] items-center gap-2 px-3 text-sm text-text-muted active:text-foreground transition-colors"
              >
                <ArrowLeft size={18} />
                Back
              </button>

              <h1 className="text-[28px] font-normal tracking-[-0.02em] mb-2">Welcome back</h1>
              <p className="text-sm text-text-muted mb-8">Sign in to your account</p>

              <div className="space-y-4">
                <div>
                  <label htmlFor="signin-email" className="mb-1.5 block text-sm font-medium text-foreground">Email address</label>
                  <div className="relative">
                    <Mail size={18} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
                    <input
                      id="signin-email"
                      type="email"
                      autoComplete="email"
                      placeholder="Email address"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      aria-invalid={!!error}
                      aria-describedby={error ? "signin-error" : undefined}
                      className="w-full min-h-[48px] rounded-xl bg-surface border border-border pl-11 pr-4 text-sm text-foreground placeholder:text-text-muted focus:border-accent transition-colors"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="signin-password" className="mb-1.5 block text-sm font-medium text-foreground">Password</label>
                  <div className="relative">
                    <Lock size={18} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
                    <input
                      id="signin-password"
                      type="password"
                      autoComplete="current-password"
                      placeholder="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleSignIn()}
                      aria-invalid={!!error}
                      aria-describedby={error ? "signin-error" : undefined}
                      className="w-full min-h-[48px] rounded-xl bg-surface border border-border pl-11 pr-4 text-sm text-foreground placeholder:text-text-muted focus:border-accent transition-colors"
                    />
                  </div>
                </div>
              </div>

              {error && (
                <motion.p
                  id="signin-error"
                  role="alert"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-3 flex items-center gap-1.5 text-sm text-danger"
                >
                  <AlertCircle size={16} aria-hidden="true" className="shrink-0" />
                  {error}
                </motion.p>
              )}

              <Button size="lg" block onClick={handleSignIn} disabled={submitting || sendingLink} className="mt-6">
                {submitting ? "Signing in..." : "Sign in"}
              </Button>

              <div className="mt-4 flex flex-col items-center gap-1">
                <button
                  onClick={handleMagicLink}
                  disabled={submitting || sendingLink}
                  className="flex min-h-[44px] items-center justify-center px-4 text-sm text-accent-text active:opacity-70 transition-colors disabled:opacity-50"
                >
                  {sendingLink ? "Sending…" : "Email me a sign-in link"}
                </button>
                <button
                  onClick={handleMagicLink}
                  disabled={submitting || sendingLink}
                  className="flex min-h-[44px] items-center justify-center px-4 text-sm text-text-muted active:text-foreground transition-colors disabled:opacity-50"
                >
                  Forgot password? Send a sign-in link
                </button>
              </div>
            </motion.div>
          )}

          {/* ── Magic Link Sent ───────────────────────────────── */}
          {view === "magic-link-sent" && (
            <motion.div
              key="magic-link-sent"
              variants={viewVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="flex w-full max-w-sm flex-col items-center text-center"
            >
              <motion.div
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 260, damping: 20 }}
                className="flex h-20 w-20 items-center justify-center rounded-full bg-accent/20"
              >
                <CheckCircle size={40} className="text-accent-text" />
              </motion.div>

              <h1 className="mt-6 text-[28px] font-normal tracking-[-0.02em]">Check your email</h1>
              <p className="mt-3 text-sm text-text-muted leading-relaxed">
                We sent a magic link to{" "}
                <span className="font-medium text-foreground">{sentEmail}</span>.
                <br />
                Click the link in the email to sign in.
              </p>

              <button
                onClick={() => { resetError(); setView("signin"); }}
                className="mt-10 flex h-12 w-full items-center justify-center rounded-xl border border-border text-sm font-medium text-foreground transition-colors active:bg-surface"
              >
                Back to sign in
              </button>
            </motion.div>
          )}

          {/* ── Confirm Email (after sign-up) ─────────────────── */}
          {view === "confirm-email" && (
            <motion.div
              key="confirm-email"
              variants={viewVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="flex w-full max-w-sm flex-col items-center text-center"
            >
              <motion.div
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 260, damping: 20 }}
                className="flex h-20 w-20 items-center justify-center rounded-full bg-accent/20"
              >
                <Mail size={36} className="text-accent-text" />
              </motion.div>

              <h1 className="mt-6 text-[28px] font-normal tracking-[-0.02em]">Confirm your email</h1>
              <p className="mt-3 text-sm text-text-muted leading-relaxed">
                Your account is almost ready. We sent a confirmation link to{" "}
                <span className="font-medium text-foreground">{sentEmail}</span>.
                <br />
                Tap it to verify, then sign in.
              </p>

              <button
                onClick={() => { resetError(); setView("signin"); }}
                className="mt-10 flex h-12 w-full items-center justify-center rounded-xl border border-border text-sm font-medium text-foreground transition-colors active:bg-surface"
              >
                Back to sign in
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
