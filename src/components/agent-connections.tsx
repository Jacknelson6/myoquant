"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/toast";
import { Button, IconButton, Sheet } from "@/components/ui";
import { SettingsGroup } from "@/components/settings/settings-row";

type Grant = { id: string; name: string; scopes: string[]; createdAt: string; expiresAt: string; revokedAt: string | null; lastUsedAt: string | null; oauthClientId: string | null; oauthClientName: string | null };
const scopeLabels: Record<string, string> = {
  "plans:write": "Build and edit mesocycles",
  "workouts:write": "Log workouts",
  "settings:write": "Edit training settings",
  "library:write": "Manage exercise library",
  "data:export": "Export training data",
};
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const isInactive = (g: Grant) => !!g.revokedAt || Date.parse(g.expiresAt) <= Date.now();
const NOTE = "px-4 py-3 text-sm text-text-muted";

export function AgentConnections() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [grants, setGrants] = useState<Grant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState<Grant | null>(null);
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

  const appName = (g: Grant) => g.oauthClientName || g.name;

  return (
    <SettingsGroup
      id="agent-connections-title"
      title="Connected apps"
      intro="In Claude or ChatGPT, add a custom connector with the URL below. Connected AI can read your training and make changes you approve. Completed sessions and your deload stay protected."
      overlays={
        <Sheet
          open={!!confirmRevoke}
          onClose={() => setConfirmRevoke(null)}
          title="Revoke access?"
          description={confirmRevoke ? appName(confirmRevoke) : undefined}
          footer={
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" onClick={() => setConfirmRevoke(null)}>Cancel</Button>
              <Button variant="danger" disabled={busy} onClick={() => confirmRevoke && void revoke(confirmRevoke)}>Revoke access</Button>
            </div>
          }
        >
          <p className="text-sm text-text-muted">Myoquant will reject its next request, and it will need your approval to connect again.</p>
        </Sheet>
      }
    >
      {!user ? <p className={NOTE}>Sign in to manage connected apps.</p> : <>
        <div className="px-4 py-3">
          <label htmlFor="agent-endpoint" className="mb-2 block text-xs text-text-muted">Connector URL</label>
          <div className="flex gap-2">
            <input id="agent-endpoint" readOnly value={endpoint} className="rp-input min-h-11 min-w-0 flex-1 rounded-xl px-3 py-2 text-xs" />
            <IconButton label="Copy connector URL" onClick={() => void copy(endpoint)}><Copy size={16} /></IconButton>
          </div>
        </div>

        {error && (
          <div role="alert" className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-warning">
            <span>{error}</span>
            <Button variant="secondary" size="sm" onClick={() => void refresh()}>Try again</Button>
          </div>
        )}
        <div className="flex min-h-[52px] items-center justify-between gap-3 px-4">
          <h3 className="text-[15px]">Your connected apps</h3>
          <IconButton tone="subtle" label="Refresh connected apps" onClick={() => void refresh()} disabled={loading || busy}><RefreshCw size={16} /></IconButton>
        </div>
        {loading ? <p role="status" className={NOTE}>Loading apps...</p> : grants.length === 0 ? (error ? null : <p className={NOTE}>No apps connected yet.</p>) : grants.map(grant => {
          const expired = !grant.revokedAt && Date.parse(grant.expiresAt) <= Date.now();
          const inactive = isInactive(grant);
          const status = grant.revokedAt ? "Revoked" : expired ? "Expired" : `Connected ${fmtDate(grant.createdAt)}`;
          const scopes = grant.scopes.filter(s => s !== "data:read").map(s => scopeLabels[s] ?? s).join(" · ") || "Read data only";
          return (
            <div key={grant.id} className={`flex items-start justify-between gap-3 px-4 py-3 ${inactive ? "opacity-60" : ""}`}>
              <div className="min-w-0 space-y-1">
                <p className="break-words text-[15px]">{appName(grant)}</p>
                <p className="text-xs text-text-muted">{status}</p>
                <p className="text-xs text-text-muted">{scopes}</p>
                {grant.lastUsedAt && <p className="text-xs text-text-muted">Last used {fmtDate(grant.lastUsedAt)}</p>}
              </div>
              {!inactive && <Button variant="secondary" size="sm" disabled={busy} onClick={() => setConfirmRevoke(grant)}>Revoke</Button>}
            </div>
          );
        })}
      </>}
    </SettingsGroup>
  );
}
