"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { useRouter } from "next/navigation";
import { ArrowLeft, AlertCircle, CheckCircle, Eye, EyeOff, Mail, Lock } from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { MyoquantMark } from "@/components/brand";
import { Button } from "@/components/ui";
import { enterLocalMode, isLocalMode } from "@/lib/local-mode";

type AuthView = "welcome" | "signup" | "signin" | "magic-link-sent" | "confirm-email" | "forgot" | "reset-sent" | "new-password";

/* ── View transition variants ──────────────────────────────────── */
const viewVariants = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0, transition: { type: "spring" as const, stiffness: 300, damping: 30 } },
  exit: { opacity: 0, y: -8, transition: { duration: 0.15 } },
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Common misspellings of the big mail domains, so "jo@gmial.com" gets a one-tap fix before the account exists. */
const DOMAIN_FIXES: Record<string, string> = {
  "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmal.com": "gmail.com", "gmail.co": "gmail.com", "gmail.con": "gmail.com",
  "gnail.com": "gmail.com", "gamil.com": "gmail.com", "hotmial.com": "hotmail.com", "hotmail.co": "hotmail.com",
  "yahooo.com": "yahoo.com", "yaho.com": "yahoo.com", "outlok.com": "outlook.com", "iclod.com": "icloud.com", "icloud.co": "icloud.com",
};
function emailFix(email: string): string | null {
  const at = email.trim().lastIndexOf("@");
  if (at < 1) return null;
  const fix = DOMAIN_FIXES[email.trim().slice(at + 1).toLowerCase()];
  return fix ? `${email.trim().slice(0, at)}@${fix}` : null;
}

/** ?view=signup or ?view=signin opens that form straight away (the landing page links to both). */
function viewFromUrl(): "signup" | "signin" | null {
  if (typeof window === "undefined") return null;
  const v = new URLSearchParams(window.location.search).get("view");
  return v === "signup" || v === "signin" ? v : null;
}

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
  const { user, loading, signUp, signIn, signInWithMagicLink, sendPasswordReset, updatePassword, recovering } = useAuth();

  const [view, setView] = useState<AuthView>(() =>
    typeof window !== "undefined" && /error_code=|error=access_denied/.test(window.location.hash)
      ? (new URLSearchParams(window.location.search).has("reset") ? "forgot" : "signin")
      : viewFromUrl() ?? "welcome"
  );
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  // A reset or sign-in link that was used, expired or tampered with comes back with #error=...
  const [linkError] = useState(() => {
    if (typeof window === "undefined" || !/error_code=|error=access_denied/.test(window.location.hash)) return null;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    return "That link has expired or was already used. Request a new one below.";
  });
  const [error, setError] = useState<string | null>(linkError);
  const [submitting, setSubmitting] = useState(false);
  const [sendingLink, setSendingLink] = useState(false);
  const [showSplash, setShowSplash] = useState(false);

  // On success, show the branded splash. The effect below owns navigation.
  const goToDashboard = () => setShowSplash(true);

  // Single navigation owner: once signed in, replace() to the dashboard so
  // /auth never lingers in history. Fresh sign-ins hold ~700ms on the branded
  // splash; reduced-motion and already-signed-in visits navigate immediately.
  useEffect(() => {
    if (loading || !user || recovering) return;
    if (!showSplash || reduceMotion) {
      router.replace(safeRedirect());
      return;
    }
    const t = setTimeout(() => router.replace(safeRedirect()), 700);
    return () => clearTimeout(t);
  }, [user, loading, showSplash, reduceMotion, router, recovering]);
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
        <p className="mt-4 text-sm text-text-muted">Checking session...</p>
      </div>
    );
  }

  // Signed in (or sign-in just succeeded): hold on a splash while the
  // effect above performs the single replace() to the dashboard.
  if ((user && !recovering) || showSplash) {
    if (!showSplash) {
      // Already-signed-in visit: plain redirect screen, no celebration.
      return (
        <div className="fixed inset-0 z-[var(--z-overlay)] overflow-x-hidden flex flex-col items-center justify-center bg-background">
          <MyoquantMark size={64} />
          <p className="mt-4 text-sm text-text-muted">Redirecting...</p>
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
          <p className="mt-1 hidden text-sm text-text-muted md:block">Your personal hypertrophy coach</p>
        </motion.div>
        <motion.div
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ delay: 0.2, duration: 0.4, ease: "easeInOut" }}
          className="mt-4 h-0.5 w-[100px] origin-left rounded-full bg-accent"
        />
      </motion.div>
    );
  }

  // Switching auth views (e.g. tapping "Back") must NOT discard typed
  // credentials, only stale validation errors. Fields are cleared only on a
  // successful sign-in/up, when this page unmounts on navigation to /dashboard.
  const resetError = () => setError(null);

  const handleSignUp = async () => {
    if (!email.trim() || !password.trim()) {
      setError(!email.trim() ? "Enter your email address" : "Choose a password");
      return;
    }
    if (!EMAIL_RE.test(email.trim())) {
      setError("Enter a valid email address");
      return;
    }
    if (password.length < 8) {
      setError("Use at least 8 characters");
      return;
    }
    setSubmitting(true);
    setError(null);
    // Name is asked once, in profile setup, so sign-up is just email and password.
    const result = await signUp(email.trim(), password, "", nextForEmail());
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

  const handleSendReset = async () => {
    const value = email.trim();
    if (!EMAIL_RE.test(value)) {
      setError("Enter the email you signed up with");
      return;
    }
    setSendingLink(true);
    setError(null);
    const result = await sendPasswordReset(value);
    setSendingLink(false);
    // Rate limits and network errors are worth showing; "no such account" is never revealed.
    if (result.error && /rate|limit|timed out|network|fetch/i.test(result.error)) {
      setError(/rate|limit/i.test(result.error) ? "Too many requests. Wait a minute, then try again." : result.error);
      return;
    }
    setSentEmail(value);
    setView("reset-sent");
  };

  const handleNewPassword = async () => {
    if (password.length < 8) {
      setError("Use at least 8 characters");
      return;
    }
    if (password !== confirmPassword) {
      setError("The two passwords don't match");
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await updatePassword(password);
    setSubmitting(false);
    if (result.error) setError(/same|different/i.test(result.error) ? "Pick a password you haven't used here before" : result.error);
    else goToDashboard();
  };

  const handleMagicLink = async () => {
    if (!EMAIL_RE.test(email.trim())) {
      setError("Enter the email you signed up with");
      return;
    }
    setSendingLink(true);
    setError(null);
    const result = await signInWithMagicLink(email.trim(), nextForEmail());
    setSendingLink(false);
    // An empty message means "no such account": show the same screen so the form can't reveal who has one.
    if (result.error) {
      setError(result.error);
    } else {
      setSentEmail(email.trim());
      setView("magic-link-sent");
    }
  };

  // Opened a password-reset link: the only screen is "set a new password".
  const shownView: AuthView = recovering ? "new-password" : view;

  return (
    <div className="fixed inset-0 z-[var(--z-overlay)] overflow-x-hidden flex flex-col bg-background">
      <div className="flex flex-1 flex-col items-center justify-center px-6">
        <AnimatePresence mode="wait">
          {/* ── Welcome ───────────────────────────────────────── */}
          {shownView === "welcome" && (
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
                <h1 className="text-title font-normal tracking-[-0.02em]">
                  <span className="font-normal text-foreground">myoquant</span>
                </h1>
                <p className="mt-1.5 text-sm text-text-muted">The muscle-building app that plans every set.</p>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3, type: "spring", stiffness: 200, damping: 25 }}
                className="mt-12 flex w-full flex-col gap-3"
              >
                <Button variant="priority" size="lg" block onClick={() => { resetError(); setView("signup"); }}>
                  Create free account
                </Button>
                {addingAccount ? (
                  <p className="text-center text-xs leading-relaxed text-text-muted">
                    A new account takes the training on this phone with it. Signing in to an account that already has
                    training replaces what&apos;s on this phone, so export a backup first.
                  </p>
                ) : (
                  <>
                    <Button size="lg" block variant="secondary" onClick={continueWithoutAccount}>
                      Try it without an account
                    </Button>
                    <p className="-mt-1 text-center text-xs leading-relaxed text-text-muted">
                      Free, all of it. No card.
                    </p>
                  </>
                )}
                <button
                  onClick={() => { resetError(); setView("signin"); }}
                  className="mt-3 flex min-h-[44px] items-center justify-center text-sm text-text-muted transition-colors active:text-foreground"
                >
                  Already have an account?&nbsp;<span className="font-medium text-foreground">Sign in</span>
                </button>
              </motion.div>
            </motion.div>
          )}

          {/* ── Sign Up ───────────────────────────────────────── */}
          {shownView === "signup" && (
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

              <h1 className="text-title font-normal tracking-[-0.02em] mb-8 md:mb-2">Create your free account</h1>
              <p className="hidden text-sm text-text-muted mb-8 md:block">Your plan, sets and progress back up and sync to every device.</p>

              <div className="space-y-4">
                <div>
                  <label htmlFor="signup-email" className="mb-1.5 block text-sm font-medium text-foreground">Email address</label>
                  <div className="relative">
                    <Mail size={18} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
                    <input
                      id="signup-email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      enterKeyHint="next"
                      autoFocus
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && document.getElementById("signup-password")?.focus()}
                      aria-invalid={!!error}
                      aria-describedby={error ? "signup-error" : undefined}
                      className="w-full min-h-[48px] rounded-[16px] bg-surface border border-border pl-11 pr-4 text-sm text-foreground placeholder:text-text-muted focus:border-accent transition-colors"
                    />
                  </div>
                  {emailFix(email) && (
                    <button
                      type="button"
                      onClick={() => setEmail(emailFix(email) ?? email)}
                      className="mt-1.5 flex min-h-[44px] items-center text-sm text-text-muted"
                    >
                      Did you mean&nbsp;<span className="font-medium text-foreground">{emailFix(email)}</span>?
                    </button>
                  )}
                </div>
                <div>
                  <label htmlFor="signup-password" className="mb-1.5 block text-sm font-medium text-foreground">Password <span className="font-normal text-text-muted">(at least 8 characters)</span></label>
                  <div className="relative">
                    <Lock size={18} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
                    <input
                      id="signup-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      enterKeyHint="go"
                      placeholder="Create a password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleSignUp()}
                      aria-invalid={!!error}
                      aria-describedby={error ? "signup-error" : undefined}
                      className="w-full min-h-[48px] rounded-[16px] bg-surface border border-border pl-11 pr-12 text-sm text-foreground placeholder:text-text-muted focus:border-accent transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-text-muted transition-colors active:text-foreground"
                    >
                      {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                    </button>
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

              <Button variant="priority" size="lg" block onClick={handleSignUp} disabled={submitting || sendingLink} className="mt-6">
                {submitting ? "Creating..." : "Create free account"}
              </Button>
              <p className="mt-3 text-center text-xs leading-relaxed text-text-muted">
                Free, all of it. No card. By continuing you agree to the{" "}
                <Link href="/terms" className="underline underline-offset-2">Terms</Link> and{" "}
                <Link href="/privacy" className="underline underline-offset-2">Privacy policy</Link>.
              </p>

              <button
                onClick={handleMagicLink}
                disabled={submitting || sendingLink}
                className="mt-4 flex min-h-[44px] w-full items-center justify-center text-sm text-accent-text active:opacity-70 transition-colors disabled:opacity-50"
              >
                {sendingLink ? "Sending…" : "Email me a link instead, no password"}
              </button>
            </motion.div>
          )}

          {/* ── Sign In ───────────────────────────────────────── */}
          {shownView === "signin" && (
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

              <h1 className="text-title font-normal tracking-[-0.02em] mb-8 md:mb-2">Welcome back</h1>
              <p className="hidden text-sm text-text-muted mb-8 md:block">Sign in to your account</p>
              {addingAccount && (
                <p className="-mt-4 mb-6 rounded-[16px] bg-warning/10 px-3 py-2.5 text-xs leading-relaxed text-warning">
                  Signing in replaces the training on this phone with this account&apos;s. Export a backup first if you want to keep it.
                </p>
              )}

              <div className="space-y-4">
                <div>
                  <label htmlFor="signin-email" className="mb-1.5 block text-sm font-medium text-foreground">Email address</label>
                  <div className="relative">
                    <Mail size={18} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
                    <input
                      id="signin-email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      autoFocus
                      placeholder="Email address"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      aria-invalid={!!error}
                      aria-describedby={error ? "signin-error" : undefined}
                      className="w-full min-h-[48px] rounded-[16px] bg-surface border border-border pl-11 pr-4 text-sm text-foreground placeholder:text-text-muted focus:border-accent transition-colors"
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
                      className="w-full min-h-[48px] rounded-[16px] bg-surface border border-border pl-11 pr-4 text-sm text-foreground placeholder:text-text-muted focus:border-accent transition-colors"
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
                  onClick={() => { resetError(); setView("forgot"); }}
                  disabled={submitting || sendingLink}
                  className="flex min-h-[44px] items-center justify-center px-4 text-sm text-text-muted active:text-foreground transition-colors disabled:opacity-50"
                >
                  Forgot password?
                </button>
              </div>
            </motion.div>
          )}

          {/* ── Magic Link Sent ───────────────────────────────── */}
          {shownView === "magic-link-sent" && (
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

              <h1 className="mt-6 text-title font-normal tracking-[-0.02em]">Check your email</h1>
              <p className="mt-3 text-sm text-text-muted leading-relaxed">
                We sent a magic link to{" "}
                <span className="font-medium text-foreground">{sentEmail}</span>.
                <br />
                Click the link in the email to sign in.
              </p>

              <button
                onClick={() => { resetError(); setView("signin"); }}
                className="mt-10 flex h-12 w-full items-center justify-center rounded-[16px] border border-border text-sm font-medium text-foreground transition-colors active:bg-surface"
              >
                Back to sign in
              </button>
            </motion.div>
          )}

          {/* ── Confirm Email (after sign-up) ─────────────────── */}
          {shownView === "confirm-email" && (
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

              <h1 className="mt-6 text-title font-normal tracking-[-0.02em]">Confirm your email</h1>
              <p className="mt-3 text-sm text-text-muted leading-relaxed">
                Your account is almost ready. We sent a confirmation link to{" "}
                <span className="font-medium text-foreground">{sentEmail}</span>.
                <br />
                Tap it to verify, then sign in. Nothing there after a minute? Check spam or promotions.
              </p>
              <button
                onClick={() => { resetError(); setView("signup"); }}
                className="mt-4 flex min-h-[44px] items-center justify-center px-4 text-sm text-text-muted active:text-foreground"
              >
                Wrong email? Change it
              </button>

              <button
                onClick={() => { resetError(); setView("signin"); }}
                className="mt-10 flex h-12 w-full items-center justify-center rounded-[16px] border border-border text-sm font-medium text-foreground transition-colors active:bg-surface"
              >
                Back to sign in
              </button>
            </motion.div>
          )}

          {/* ── Forgot password ───────────────────────────────── */}
          {shownView === "forgot" && (
            <motion.div key="forgot" variants={viewVariants} initial="initial" animate="animate" exit="exit" className="w-full max-w-sm">
              <button
                onClick={() => { resetError(); setView("signin"); }}
                className="-ml-3 mb-8 flex min-h-[44px] min-w-[44px] items-center gap-2 px-3 text-sm text-text-muted active:text-foreground transition-colors"
              >
                <ArrowLeft size={18} />
                Back
              </button>
              <h1 className="text-title font-normal tracking-[-0.02em] mb-2">Reset your password</h1>
              <p className="text-sm text-text-muted mb-8">We&apos;ll email you a link to set a new one.</p>
              <label htmlFor="forgot-email" className="mb-1.5 block text-sm font-medium text-foreground">Email address</label>
              <div className="relative">
                <Mail size={18} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
                <input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  placeholder="Email address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSendReset()}
                  aria-invalid={!!error}
                  aria-describedby={error ? "forgot-error" : undefined}
                  className="w-full min-h-[48px] rounded-[16px] bg-surface border border-border pl-11 pr-4 text-sm text-foreground placeholder:text-text-muted focus:border-accent transition-colors"
                />
              </div>
              {error && (
                <motion.p
                  id="forgot-error"
                  role="alert"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-3 flex items-center gap-1.5 text-sm text-danger"
                >
                  <AlertCircle size={16} aria-hidden="true" className="shrink-0" />
                  {error}
                </motion.p>
              )}
              <Button size="lg" block onClick={handleSendReset} disabled={sendingLink} className="mt-6">
                {sendingLink ? "Sending…" : "Send reset link"}
              </Button>
              <button
                onClick={handleMagicLink}
                disabled={sendingLink}
                className="mt-3 flex min-h-[44px] w-full items-center justify-center text-sm text-accent-text active:opacity-70 disabled:opacity-50"
              >
                Email me a sign-in link instead
              </button>
            </motion.div>
          )}

          {/* ── Reset email sent ──────────────────────────────── */}
          {shownView === "reset-sent" && (
            <motion.div key="reset-sent" variants={viewVariants} initial="initial" animate="animate" exit="exit" className="flex w-full max-w-sm flex-col items-center text-center">
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-accent/20">
                <Mail size={36} className="text-accent-text" />
              </div>
              <h1 className="mt-6 text-title font-normal tracking-[-0.02em]">Check your email</h1>
              <p className="mt-3 text-sm text-text-muted leading-relaxed">
                If <span className="font-medium text-foreground">{sentEmail}</span> has an account, a reset link is on its way. It works once and expires in an hour.
              </p>
              <button
                onClick={() => { resetError(); setView("signin"); }}
                className="mt-10 flex h-12 w-full items-center justify-center rounded-[16px] border border-border text-sm font-medium text-foreground transition-colors active:bg-surface"
              >
                Back to sign in
              </button>
            </motion.div>
          )}

          {/* ── New password (after opening a reset link) ─────── */}
          {shownView === "new-password" && (
            <motion.div key="new-password" variants={viewVariants} initial="initial" animate="animate" exit="exit" className="w-full max-w-sm">
              <h1 className="text-title font-normal tracking-[-0.02em] mb-2">Set a new password</h1>
              <p className="text-sm text-text-muted mb-8">At least 8 characters.</p>
              <div className="space-y-4">
                <div>
                  <label htmlFor="new-password" className="mb-1.5 block text-sm font-medium text-foreground">New password</label>
                  <div className="relative">
                    <Lock size={18} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
                    <input id="new-password" type="password" autoComplete="new-password" placeholder="New password" value={password}
                      onChange={(e) => setPassword(e.target.value)} aria-invalid={!!error} aria-describedby={error ? "newpw-error" : undefined}
                      className="w-full min-h-[48px] rounded-[16px] bg-surface border border-border pl-11 pr-4 text-sm text-foreground placeholder:text-text-muted focus:border-accent transition-colors" />
                  </div>
                </div>
                <div>
                  <label htmlFor="confirm-password" className="mb-1.5 block text-sm font-medium text-foreground">Confirm new password</label>
                  <div className="relative">
                    <Lock size={18} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
                    <input id="confirm-password" type="password" autoComplete="new-password" placeholder="Confirm new password" value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleNewPassword()}
                      aria-invalid={!!error} aria-describedby={error ? "newpw-error" : undefined}
                      className="w-full min-h-[48px] rounded-[16px] bg-surface border border-border pl-11 pr-4 text-sm text-foreground placeholder:text-text-muted focus:border-accent transition-colors" />
                  </div>
                </div>
              </div>
              {error && (
                <motion.p
                  id="newpw-error"
                  role="alert"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-3 flex items-center gap-1.5 text-sm text-danger"
                >
                  <AlertCircle size={16} aria-hidden="true" className="shrink-0" />
                  {error}
                </motion.p>
              )}
              <Button size="lg" block onClick={handleNewPassword} disabled={submitting} className="mt-6">
                {submitting ? "Saving…" : "Save new password"}
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
