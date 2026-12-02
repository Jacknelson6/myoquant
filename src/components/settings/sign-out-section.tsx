"use client";

import { useCallback, useState } from "react";
import { LogOut } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/toast";
import { Button, Sheet } from "@/components/ui";

export function SignOutSection() {
  const { user, signOut } = useAuth();
  const { showToast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = useCallback(async () => {
    setSigningOut(true);
    try {
      await signOut();
      setConfirming(false);
      showToast("Signed out", "success");
    } catch {
      showToast("Couldn't sign out", "error");
    }
    setSigningOut(false);
  }, [signOut, showToast]);

  if (!user) return null;
  return (
    <section>
      <Button variant="secondary" block onClick={() => setConfirming(true)} disabled={signingOut}>
        <LogOut size={16} aria-hidden="true" />
        Sign out
      </Button>
      <p className="mt-3 text-center text-xs text-text-muted">Signed in as {user.email}</p>

      <Sheet
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Sign out"
        description={user.email}
        footer={
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Stay
            </Button>
            <Button variant="danger" onClick={handleSignOut} disabled={signingOut}>
              {signingOut ? "Signing out…" : "Sign out"}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-text-muted">
          You&rsquo;ll need to sign back in to sync. Data already saved to the cloud stays safe.
        </p>
      </Sheet>
    </section>
  );
}
