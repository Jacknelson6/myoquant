"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, Sparkles } from "lucide-react";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/toast";
import { Button, Segmented, Sheet } from "@/components/ui";
import { SettingsGroup, SettingsRow } from "@/components/settings/settings-row";

type Grant = { id: string; name: string; scopes: string[]; createdAt: string; expiresAt: string; revokedAt: string | null; lastUsedAt: string | null; oauthClientId: string | null; oauthClientName: string | null };
const scopeLabels: Record<string, string> = {
  "plans:write": "plans",
  "workouts:write": "workouts",
  "settings:write": "settings",
  "library:write": "exercises",
  "data:export": "export",
};
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const isInactive = (g: Grant) => !!g.revokedAt || Date.parse(g.expiresAt) <= Date.now();

type App = "claude" | "chatgpt" | "other";
const APPS: { value: App; label: string }[] = [
  { value: "claude", label: "Claude" },
  { value: "chatgpt", label: "ChatGPT" },
  { value: "other", label: "Other" },
];
const GUIDES: Record<App, { steps: string[]; open?: { label: string; href: string } }> = {
  claude: {
    steps: [
      "Copy the link below.",
      "In Claude, open Settings > Connectors and tap Add custom connector.",
      "Paste the link, tap Add, then Connect and approve in Myoquant.",
    ],
    open: { label: "Open Claude connectors", href: "https://claude.ai/settings/connectors" },
  },
  chatgpt: {
    steps: [
      "Copy the link below.",
      "In ChatGPT, open Settings > Apps & Connectors. Under Advanced, turn on Developer mode, then tap Create.",
      "Name it Myoquant, paste the link, choose OAuth, and approve in Myoquant.",
    ],
    open: { label: "Open ChatGPT", href: "https://chatgpt.com" },
  },
  other: {
    steps: [
      "Copy the link below.",
      "In your AI app, add a remote MCP server (sometimes called a custom connector) with this link.",
      "Sign in when it asks, and approve in Myoquant.",
    ],
  },
};

const noopSubscribe = () => () => {};
/** This copy's own address, so self-hosted copies hand out their own link. */
const useEndpoint = () => useSyncExternalStore(noopSubscribe, () => `${window.location.origin}/mcp`, () => "");

/**
 * Connect Claude, ChatGPT or any MCP app. One button opens a short guide for the
 * app you use; connected apps are listed below with a revoke button each.
 */
export function AgentConnections() {
  const { user } = useAuth();
  const router = useRouter();
  const { showToast } = useToast();
  const endpoint = useEndpoint();
  const [grants, setGrants] = useState<Grant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [app, setApp] = useState<App>("claude");
  const [copied, setCopied] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState<Grant | null>(null);
  const [revokeError, setRevokeError] = useState("");

  const refresh = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    setLoading(true); setError("");
    try {
      const { data, error } = await supabase.rpc("agent_list_keys");
      if (error) throw error;
      const rows = ((data ?? []) as Grant[]).filter(g => !!g.oauthClientId && !isInactive(g));
      setGrants(rows);
    } catch (error) {
      const missingBackend = !!error && typeof error === "object" && "code" in error && error.code === "PGRST202";
      setError(missingBackend ? "Connecting AI apps needs a backend update first." : "Couldn't load connected apps. Check your connection.");
    }
    finally { setLoading(false); }
  }, [user]);
  useEffect(() => { void refresh(); }, [refresh]);
  // Grants change in other apps; refresh when the user comes back to this one.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(endpoint);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { showToast("Couldn't copy. Press and hold the link to copy it.", "error"); }
  };
  const revoke = async (grant: Grant) => {
    setBusy(true); setError(""); setRevokeError("");
    try {
      const { data, error } = await supabase.rpc("agent_revoke_key", { p_id: grant.id });
      if (error || !data) throw error ?? new Error("Grant not found");
      // Also revoke the Supabase Auth grant so the app's sessions and refresh tokens end. Never blocks the local revoke.
      if (grant.oauthClientId) {
        try {
          const { error: authError } = await supabase.auth.oauth.revokeGrant({ clientId: grant.oauthClientId });
          if (authError) console.error("Could not revoke the Supabase OAuth grant", authError.message);
        } catch (e) { console.error("Could not revoke the Supabase OAuth grant", e); }
      }
      setConfirmRevoke(null); await refresh(); showToast("Access revoked", "success");
    } catch { setRevokeError("Couldn't revoke this app. Check your connection and try again."); }
    finally { setBusy(false); }
  };

  const appName = (g: Grant) => g.oauthClientName || g.name;
  const guide = GUIDES[app];

  return (
    <SettingsGroup
      id="agent-connections-title"
      title="AI assistants"
      intro="Let Claude or ChatGPT read your training and make changes you approve."
      overlays={<>
        <Sheet
          open={guideOpen}
          onClose={() => setGuideOpen(false)}
          title="Connect your AI"
          footer={guide.open ? (
            <a
              href={guide.open.href}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-white/[0.08] text-sm font-medium text-foreground transition-transform duration-150 ease-out active:scale-[0.97]"
            >
              {guide.open.label} <ExternalLink size={15} aria-hidden="true" />
            </a>
          ) : undefined}
        >
          <Segmented id="ai-app" label="Your AI app" value={app} onChange={setApp} options={APPS} className="mb-5" />
          <ol className="space-y-3">
            {guide.steps.map((step, i) => (
              <li key={step} className="flex gap-3 text-sm leading-relaxed">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-xs tabular-nums text-text-muted">{i + 1}</span>
                <span className="pt-0.5 text-foreground/90">{step}</span>
              </li>
            ))}
          </ol>
          <button
            type="button"
            onClick={() => void copy()}
            aria-label={`Copy ${endpoint}`}
            className="mt-5 flex min-h-12 w-full items-center gap-3 rounded-2xl bg-white/[0.06] px-4 py-3 text-left transition-transform duration-150 ease-out active:scale-[0.98]"
          >
            <span className="min-w-0 flex-1 truncate font-mono text-sm">{endpoint}</span>
            <span className="flex shrink-0 items-center gap-1.5 text-sm font-medium text-accent-text">
              {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              {copied ? "Copied" : "Copy"}
            </span>
          </button>
          <p className="mt-4 text-xs leading-relaxed text-text-muted">
            You choose what it may do when you approve. Finished workouts and your deload stay protected, and you can revoke it here any time.
          </p>
        </Sheet>
        <Sheet
          open={!!confirmRevoke}
          onClose={() => { setConfirmRevoke(null); setRevokeError(""); }}
          title="Revoke access?"
          description={confirmRevoke ? appName(confirmRevoke) : undefined}
          footer={
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" onClick={() => { setConfirmRevoke(null); setRevokeError(""); }}>Cancel</Button>
              <Button variant="danger" disabled={busy} onClick={() => confirmRevoke && void revoke(confirmRevoke)}>Revoke access</Button>
            </div>
          }
        >
          <p className="text-sm text-text-muted">Its next request will be rejected, and it will need your approval to connect again.</p>
          {revokeError && <p role="alert" className="mt-3 text-sm text-danger">{revokeError}</p>}
        </Sheet>
      </>}
    >
      {!isSupabaseConfigured ? (
        <SettingsRow label="Needs a backend" hint="Connecting an AI needs accounts. See the self-hosting guide to add your own." />
      ) : !user ? (
        <SettingsRow
          label="Create an account to connect"
          hint="AI apps sign in to your account, so this needs one."
          onClick={() => router.push("/auth?account=1")}
        />
      ) : <>
        <div className="p-3">
          <Button block size="lg" onClick={() => setGuideOpen(true)}>
            <Sparkles size={18} aria-hidden="true" /> Connect Claude or ChatGPT
          </Button>
        </div>
        {error && (
          <div role="alert" className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-warning">
            <span>{error}</span>
            <Button variant="secondary" size="sm" onClick={() => void refresh()}>Try again</Button>
          </div>
        )}
        {!loading && grants.map(grant => {
          const scopes = grant.scopes.filter(s => s !== "data:read").map(s => scopeLabels[s] ?? s);
          return (
            <SettingsRow
              key={grant.id}
              label={appName(grant)}
              hint={`Connected ${fmtDate(grant.createdAt)} · ${scopes.length ? `can edit ${scopes.join(", ")}` : "read only"}`}
            >
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => { setRevokeError(""); setConfirmRevoke(grant); }}>Revoke</Button>
            </SettingsRow>
          );
        })}
      </>}
    </SettingsGroup>
  );
}
