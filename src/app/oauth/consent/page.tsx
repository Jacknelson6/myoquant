"use client";
import { useEffect, useRef, useState } from "react";
import type { OAuthAuthorizationDetails } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { scopes, type Scope } from "@/lib/agents/schema";
import Link from "next/link";
import { MyoquantMark } from "@/components/brand";
import { Button } from "@/components/ui";

const LABELS: Record<Scope, string> = {
  "data:read": "Read your profile, mesocycles and workout history",
  "plans:write": "Create and edit mesocycles",
  "workouts:write": "Start, log and finish workouts",
  "settings:write": "Change your settings and volume landmarks",
  "library:write": "Manage custom exercises and splits",
  "data:export": "Export all your data",
};
const REQUIRED: Scope = "data:read";
const EXPIRED = "This request expired. Start the connection again from your app.";
function friendly(message: string | undefined): string {
  return !message || /expired|not.?found|invalid.*authorization|authorization.*(invalid|not)/i.test(message) ? EXPIRED : message;
}
// Read only by default; every write and export scope must be opted into.
const DEFAULT: Scope[] = [REQUIRED];

export default function OAuthConsentPage() {
  const [id, setId] = useState<string | null>(null);
  const [details, setDetails] = useState<OAuthAuthorizationDetails | null>(null);
  const [chosen, setChosen] = useState<Scope[]>(DEFAULT);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  const submitting = useRef(false);

  useEffect(() => {
    const authorizationId = new URLSearchParams(window.location.search).get("authorization_id");
    (async () => {
      if (!authorizationId) {
        setError("This link is missing its authorization request.");
        return;
      }
      setId(authorizationId);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        window.location.href = `/auth?redirect=${encodeURIComponent(`/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`)}`;
        return;
      }
      const { data, error: detailsError } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
      if (detailsError || !data) {
        setError(friendly(detailsError?.message));
        return;
      }
      if (!("authorization_id" in data)) {
        window.location.href = data.redirect_url;
        return;
      }
      setEmail(data.user?.email ?? user.email ?? null);
      setDetails(data);
    })();
  }, []);

  async function decide(approve: boolean) {
    if (!id || !details || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    const fail = (message: string) => {
      setError(message);
      setBusy(false);
      submitting.current = false;
    };
    let grantId: string | null = null;
    let hadActiveGrant = true;
    if (approve) {
      // Was this app already connected? If so, an approve failure must not cut off that existing connection.
      // If the list cannot be read, assume it was, so a failure never revokes a working connection.
      const { data: existing, error: listError } = await supabase.rpc("agent_list_keys");
      if (!listError) {
        hadActiveGrant = ((existing ?? []) as { oauthClientId: string | null; revokedAt: string | null; expiresAt: string }[])
          .some((g) => g.oauthClientId === details.client.id && !g.revokedAt && Date.parse(g.expiresAt) > Date.now());
      }
      // Record the grant first; never approve if it could not be stored.
      const { data: granted, error: grantError } = await supabase.rpc("agent_grant_oauth", {
        p_client_id: details.client.id,
        p_client_name: details.client.name,
        p_scopes: Array.from(new Set<Scope>([REQUIRED, ...chosen])),
      });
      if (grantError) return fail(grantError.message);
      grantId = typeof granted === "string" ? granted : null;
    }
    const { data, error: decideError } = approve
      ? await supabase.auth.oauth.approveAuthorization(id)
      : await supabase.auth.oauth.denyAuthorization(id);
    if (decideError || !data) {
      if (grantId && !hadActiveGrant) {
        // Do not leave an active grant behind for a request that was not approved.
        const { error: revokeError } = await supabase.rpc("agent_revoke_key", { p_id: grantId });
        if (revokeError) console.error("Could not revoke orphaned grant", revokeError.message);
        try {
          const { error: authError } = await supabase.auth.oauth.revokeGrant({ clientId: details.client.id });
          if (authError) console.error("Could not revoke the Supabase OAuth grant", authError.message);
        } catch (e) { console.error("Could not revoke the Supabase OAuth grant", e); }
      }
      return fail(friendly(decideError?.message));
    }
    window.location.href = data.redirect_url;
  }

  if (error)
    return (
      <main className="mx-auto flex max-w-md flex-col items-center px-4 pt-16 text-center">
        <MyoquantMark size={40} />
        <h1 className="mt-5 text-lg font-semibold text-foreground">Connection request failed</h1>
        <p className="mt-2 text-sm text-text-muted">{error}</p>
        <Link
          href="/"
          className="mt-6 inline-flex h-12 items-center justify-center rounded-xl bg-white/[0.06] px-6 text-sm font-semibold text-foreground border border-border"
        >
          Back to home
        </Link>
      </main>
    );
  if (!details)
    return (
      <main className="mx-auto max-w-md px-4 pt-16 text-sm text-text-muted">
        <h1 className="sr-only">Connect an app to Myoquant</h1>
        Loading
      </main>
    );
  return (
    <main className="mx-auto max-w-md px-4 pt-12 pb-10">
      <MyoquantMark size={32} />
      <h1 className="mt-3 text-lg font-semibold text-foreground">Connect {details.client.name} to Myoquant</h1>
      {email && <p className="mt-1 text-xs text-text-muted">Signed in as {email}</p>}
      <p className="mt-2 text-xs text-text-muted">It will act as you within the permissions below. Your AI app may apply changes without asking you first.</p>
      <ul className="mt-6 space-y-2">
        {scopes.map((s) => (
          <li key={s}>
            <label className="flex items-start gap-3 text-sm text-foreground">
              <input
                type="checkbox"
                className="mt-1"
                checked={chosen.includes(s)}
                disabled={s === REQUIRED || busy}
                onChange={(e) => setChosen((c) => (e.target.checked ? [...c, s] : c.filter((x) => x !== s)))}
              />
              <span>
                {LABELS[s]}
                {s === REQUIRED && <span className="text-text-muted"> (always included)</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-text-muted">Redirects to {details.redirect_uri}</p>
      <div className="mt-6 flex gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => decide(false)} className="flex-1">Deny</Button>
        <Button disabled={busy} onClick={() => decide(true)} className="flex-[2]">Allow</Button>
      </div>
    </main>
  );
}
