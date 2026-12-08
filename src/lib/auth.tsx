"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import type { User, Session } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "./supabase";
import { hydrateFromCloud, pushLocalDataToCloud } from "./sync";
import { useAppStore } from "./store";
import { getCloudOwner, setCloudOwner } from "./cloud-version";
import { discardOutbox, flushOutboxWithin } from "./outbox";
import { leaveLocalMode } from "./local-mode";

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signUp: (
    email: string,
    password: string,
    name: string,
    next?: string
  ) => Promise<{ error: string | null; needsConfirmation?: boolean }>;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signInWithMagicLink: (email: string, next?: string) => Promise<{ error: string | null }>;
  /** Email a password-reset link that lands on /auth?reset=1. */
  sendPasswordReset: (email: string) => Promise<{ error: string | null }>;
  /** Set a new password for the signed-in (or recovering) user. */
  updatePassword: (password: string) => Promise<{ error: string | null }>;
  /** True after opening a password-reset link, until a new password is saved. */
  recovering: boolean;
  signOut: () => Promise<void>;
}

/** Server auth errors in plain words. Unknown messages pass through unchanged. */
export function friendlyAuthError(message: string): string {
  if (/rate limit|too many|429/i.test(message)) return "Too many attempts. Wait a minute, then try again.";
  if (/signups not allowed for otp|user not found/i.test(message)) return "";
  if (/invalid login credentials/i.test(message)) return "That email and password don't match.";
  if (/user already registered/i.test(message)) return "An account with this email already exists. Sign in instead.";
  if (/password should be at least/i.test(message)) return "Use at least 6 characters.";
  return message;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function syncSessionOwner(userId: string | null) {
  if (getCloudOwner() === userId) return;
  const cached = useAppStore.getState();
  setCloudOwner(userId, cached.ownerId === userId ? cached.cloudEpoch : 0);
}

// Wait for the IndexedDB-backed persisted store to finish rehydrating, so reads of
// ownerId reflect this device's cached data rather than the default empty state.
function waitForPersist(): Promise<void> {
  if (useAppStore.persist.hasHydrated()) return Promise.resolve();
  return new Promise((resolve) => {
    const unsub = useAppStore.persist.onFinishHydration(() => {
      unsub();
      resolve();
    });
  });
}

// Reconcile local cache + cloud on sign-in. Coupled on purpose with the per-user
// cache so we never leak one user's data to the next, and never lose pre-signup
// onboarding data.
async function reconcileOnSignIn(userId: string) {
  await waitForPersist();
  if (getCloudOwner() !== userId) return;
  const store = useAppStore.getState();
  setCloudOwner(userId, store.ownerId === userId ? store.cloudEpoch : 0);
  const persistedOwner = store.ownerId;

  // A different user previously used this device: wipe their cached data first,
  // otherwise it would leak into this session.
  if (persistedOwner && persistedOwner !== userId) {
    store.clearUserData();
  }

  // Anonymous local data (e.g. a profile/mesocycle built during onboarding before
  // the account existed) should be claimed, but only if this account has no cloud
  // data yet, so we never clobber a returning user's cloud state.
  const s = useAppStore.getState();
  // This user's own cache is on the device: open the app from it now and let the cloud read land in the background
  // (the merge reads local state when it lands, so nothing logged meanwhile is lost). A fresh device still waits.
  if (persistedOwner === userId && (!!s.profile || s.mesocycles.length > 0)) useAppStore.setState({ hydrated: true });
  const hasAnonData =
    persistedOwner === null &&
    (!!s.profile || s.mesocycles.length > 0 || s.onboardingComplete);

  let cloudHadData = false;
  let cloudReadSucceeded = false;
  try {
    cloudHadData = await hydrateFromCloud(userId);
    cloudReadSucceeded = true;
  } catch (err) {
    console.error("Failed to hydrate from cloud:", err);
  }

  if (getCloudOwner() !== userId) return;

  if (hasAnonData && cloudReadSucceeded && !cloudHadData) {
    try {
      await pushLocalDataToCloud(userId);
    } catch (err) {
      console.error("Failed to claim local onboarding data:", err);
    }
  }

  if (getCloudOwner() === userId) useAppStore.getState().setOwner(userId);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  // A reset link signs the user in with a recovery session; keep them on the "set a new password" screen.
  const [recovering, setRecovering] = useState(
    () => typeof window !== "undefined" && /type=recovery/.test(window.location.hash)
  );
  // Which user we've already reconciled this session: SIGNED_IN re-fires on tab
  // refocus / token refresh, and re-hydrating then would clobber in-progress local
  // state (e.g. a workout being logged) with stale cloud data.
  const reconciledUidRef = useRef<string | null>(null);

  // On mount: check existing session + listen for auth changes
  useEffect(() => {
    if (!isSupabaseConfigured) {
      useAppStore.setState({ hydrated: true });
      return;
    }

    // Initial session. getSession() reads the locally-stored session without a
    // network call, so this resolves even offline (returning user stays signed in).
    supabase.auth
      .getSession()
      .then(({ data: { session: s } }) => {
        syncSessionOwner(s?.user.id ?? null);
        setSession(s);
        setUser(s?.user ?? null);
        if (s?.user) {
          reconciledUidRef.current = s.user.id;
          reconcileOnSignIn(s.user.id).catch(console.error);
        } else {
          useAppStore.setState({ hydrated: true });
        }
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
        useAppStore.setState({ hydrated: true });
      });

    // Listen for auth state changes. IMPORTANT: the callback must not await
    // Supabase calls: the client holds an internal auth lock while callbacks run,
    // and awaiting queries inside it deadlocks on tab/PWA refocus. Defer real work.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, s) => {
      // Invalidate in-flight snapshots before exposing a different user to
      // React. Cache reconciliation below intentionally runs outside the lock.
      syncSessionOwner(s?.user.id ?? null);
      setSession(s);
      setUser(s?.user ?? null);

      if (_event === "PASSWORD_RECOVERY") setRecovering(true);

      if ((_event === "SIGNED_IN" || _event === "PASSWORD_RECOVERY") && s?.user) {
        const uid = s.user.id;
        // An account now exists; local-only data is claimed by reconcileOnSignIn below.
        leaveLocalMode();
        // Token refresh / refocus re-emission for the same user: nothing to do.
        if (reconciledUidRef.current === uid) return;
        reconciledUidRef.current = uid;
        useAppStore.setState({ hydrated: false });
        setTimeout(() => {
          reconcileOnSignIn(uid).catch(console.error);
        }, 0);
      }

      if (_event === "SIGNED_OUT") {
        setCloudOwner(null);
        setUser(null);
        setSession(null);
        reconciledUidRef.current = null;
        // Clear the local cache so the previous user's data can't appear for the
        // next person on this device (persist writes the cleared state back to IDB).
        useAppStore.getState().clearUserData();
        useAppStore.setState({ hydrated: true });
        // Same for queued offline saves: drop them with the local cache.
        void discardOutbox();
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const signUp = useCallback(
    async (email: string, password: string, name: string, next?: string) => {
      try {
        const emailRedirectTo =
          typeof window !== "undefined"
            ? `${window.location.origin}/auth${next ? `?redirect=${encodeURIComponent(next)}` : ""}`
            : undefined;
        const { data, error } = await Promise.race([
          supabase.auth.signUp({
            email,
            password,
            options: { data: { name }, emailRedirectTo },
          }),
          new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new Error("Sign up timed out. Please check your connection and try again.")),
              15000
            )
          ),
        ]);
        if (error) return { error: friendlyAuthError(error.message) };

        // Email confirmation required → no session yet. The data is claimed on the
        // first SIGNED_IN after the user confirms (see reconcileOnSignIn).
        if (data.user && !data.session) {
          return { error: null, needsConfirmation: true };
        }

        // Immediate session (confirmation disabled): the SIGNED_IN listener handles
        // hydrate + claiming local data.
        return { error: null };
      } catch (err) {
        return { error: err instanceof Error ? err.message : "Sign up failed. Please try again." };
      }
    },
    []
  );

  const signIn = useCallback(async (email: string, password: string) => {
    try {
      const result = await Promise.race([
        supabase.auth.signInWithPassword({ email, password }),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error("Sign in timed out. Please check your connection and try again.")),
            15000
          )
        ),
      ]);
      if (result.error) return { error: friendlyAuthError(result.error.message) };
      return { error: null };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Sign in failed. Please try again." };
    }
  }, []);

  const signInWithMagicLink = useCallback(async (email: string, next?: string) => {
    try {
      const redirectTo =
        (typeof window !== "undefined" ? `${window.location.origin}/auth` : "https://myoquant.com/auth") +
        (next ? `?redirect=${encodeURIComponent(next)}` : "");
      const { error } = await Promise.race([
        // Never create an account from a sign-in link: a typo would leave a stray user behind.
        supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo, shouldCreateUser: false } }),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error("Request timed out. Please check your connection and try again.")),
            15000
          )
        ),
      ]);
      if (error) return { error: friendlyAuthError(error.message) };
      return { error: null };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Magic link request failed. Please try again." };
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    try {
      const redirectTo = `${typeof window !== "undefined" ? window.location.origin : "https://myoquant.com"}/auth?reset=1`;
      const { error } = await Promise.race([
        supabase.auth.resetPasswordForEmail(email, { redirectTo }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Request timed out. Please check your connection and try again.")), 15000)
        ),
      ]);
      return { error: error ? friendlyAuthError(error.message) : null };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Couldn't send the reset email. Please try again." };
    }
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) return { error: friendlyAuthError(error.message) };
      // A new password ends every other session, so anyone else signed in to this account is cut off.
      // Best effort: the password change itself already succeeded.
      try {
        await supabase.auth.signOut({ scope: "others" });
      } catch (err) {
        console.error("Could not sign out other sessions after a password change", err);
      }
      setRecovering(false);
      return { error: null };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Couldn't save your new password. Please try again." };
    }
  }, []);

  const signOut = useCallback(async () => {
    // Flush local data to cloud before signing out (best effort).
    if (user) {
      try {
        // Give queued offline saves one last chance while the session is valid.
        await pushLocalDataToCloud(user.id);
        await flushOutboxWithin(8000);
      } catch (err) {
        console.error("Failed to push data before sign out:", err);
      }
      // Nothing of this user's may stay on the device after sign-out.
      await discardOutbox(user.id);
    }
    // This device only: signing out on a phone shouldn't sign the user out everywhere.
    await supabase.auth.signOut({ scope: "local" });
  }, [user]);

  return (
    <AuthContext.Provider
      value={{ user, session, loading, signUp, signIn, signInWithMagicLink, sendPasswordReset, updatePassword, recovering, signOut }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
