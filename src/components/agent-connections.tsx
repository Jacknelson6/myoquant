"use client";

import { useCallback, useEffect, useState } from "react";
import { Plug, Copy, RefreshCw } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/toast";
import { IconButton } from "@/components/ui";

type Grant = { id: string; name: string; scopes: string[]; createdAt: string; expiresAt: string; revokedAt: string | null; lastUsedAt: string | null; oauthClientId: string | null; oauthClientName: string | null };
const scopeLabels: Record<string, string> = {
  "plans:write": "Build and edit mesocycles",
  "workouts:write": "Log workouts",
  "settings:write": "Edit training settings",
  "library:write": "Manage exercise library",
  "data:export": "Export training data",
};
const button = "min-h-11 rounded-sm px-3 text-sm font-semibold border border-border hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text disabled:opacity-50 disabled:cursor-not-allowed";
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const isInactive = (g: Grant) => !!g.revokedAt || Date.parse(g.expiresAt) <= Date.now();

export function AgentConnections() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [grants, setGrants] = useState<Grant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const endpoint = process.env.NEXT_PUBLIC_SUPABASE_URL ? "https://myoquant.com/mcp" : "";

  const refresh = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    setLoading(true); setError("");
    try {
      const { data, error } = await supabase.rpc("agent_list_keys");
      if (error) throw error;
      const rows = ((data ?? []) as Grant[]).filter(g => !!g.oauthClientId);
      setGrants(rows.sort((a, b) => Number(isInactive(a)) - Number(isInactive(b))));
    } catch (error) {
      const missingBackend = !!error && typeof error === "object" && "code" in error && error.code === "PGRST202";
      setError(missingBackend ? "Connected apps need a backend update before they can be used." : "Couldn't load connected apps. Check your connection and try again.");
    }
    finally { setLoading(false); }
  }, [user]);
  useEffect(() => { void refresh(); }, [refresh]);

  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); showToast("Copied", "success"); }
    catch { showToast("Couldn't copy. Select the text and copy it manually.", "error"); }
  };
  const revoke = async (grant: Grant) => {
    setBusy(true); setError("");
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
    } catch { setError("Couldn't revoke this app. Try again."); }
    finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="agent-connections-title" className="glass-card rounded-sm p-5 mb-4">
      <div className="flex items-center gap-3 mb-3">
        <Plug size={18} className="text-accent-text" aria-hidden="true" />
        <h2 id="agent-connections-title" className="text-xl font-normal tracking-[-0.01em]">Connected apps</h2>
      </div>
      <p className="text-sm text-text-light leading-relaxed mb-5">In Claude or ChatGPT, add a custom connector with the URL https://myoquant.com/mcp. You&apos;ll sign in here and choose what it can do. Completed sessions and your deload stay protected.</p>
      {!user ? <p className="text-sm">Sign in to manage connected apps.</p> : <>
        <label htmlFor="agent-endpoint" className="block text-sm font-medium mb-2">Connector URL</label>
        <div className="flex gap-2 mb-6">
          <input id="agent-endpoint" readOnly value={endpoint} className="rp-input min-h-11 px-3 py-2 min-w-0 flex-1 text-xs" />
          <IconButton label="Copy connector URL" onClick={() => void copy(endpoint)}><Copy size={16} /></IconButton>
        </div>

        {error && <div role="alert" className="text-sm text-warning mb-4">{error} <button type="button" onClick={() => void refresh()} className={`${button} mt-2`}>Try again</button></div>}
        <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Your connected apps</h3>
          <IconButton label="Refresh connected apps" onClick={() => void refresh()} disabled={loading || busy}><RefreshCw size={16} /></IconButton>
        </div>
        {loading ? <p role="status" className="text-sm text-text-light py-3">Loading apps...</p> : grants.length === 0 ? (error ? null : <p className="text-sm text-text-light py-3">No apps connected yet.</p>) : <ul className="divide-y divide-border">
          {grants.map(grant => {
            const expired = !grant.revokedAt && Date.parse(grant.expiresAt) <= Date.now();
            const inactive = isInactive(grant);
            const appName = grant.oauthClientName || grant.name;
            return <li key={grant.id} className={`py-4 ${inactive ? "opacity-60" : ""}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><p className="text-sm font-semibold break-words">{appName}</p>
                  <p className="text-xs text-text-light mt-1">{grant.revokedAt ? "Revoked" : expired ? "Expired" : `Connected ${fmtDate(grant.createdAt)}`}</p>
                  <p className="text-xs text-text-light mt-1">{grant.scopes.filter(s => s !== "data:read").map(s => scopeLabels[s] ?? s).join(" · ") || "Read data only"}</p>
                  {grant.lastUsedAt && <p className="text-xs text-text-light mt-1">Last used {fmtDate(grant.lastUsedAt)}</p>}
                </div>
                {!inactive && <button type="button" disabled={busy} className={button} onClick={() => setConfirmRevoke(grant.id)}>Revoke</button>}
              </div>
              {confirmRevoke === grant.id && <div className="mt-3 space-y-2"><p className="text-sm">Revoke access for {appName}? Myoquant will reject its next request, and it will need your approval to connect again.</p><div className="flex gap-2"><button type="button" disabled={busy} onClick={() => void revoke(grant)} className={`${button} text-warning`}>Revoke access</button><button type="button" className={button} onClick={() => setConfirmRevoke(null)}>Cancel</button></div></div>}
            </li>;
          })}
        </ul>}
      </>}
    </section>
  );
}
