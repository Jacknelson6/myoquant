"use client";

import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { useLocalMode } from "@/lib/local-mode";
import { isSupabaseConfigured } from "@/lib/supabase";
import { SettingsGroup, SettingsRow } from "./settings-row";

/** Shown only when using the app without an account: where the data lives, and how to add an account. */
export function AccountSection() {
  const { user } = useAuth();
  const local = useLocalMode();
  const router = useRouter();
  if (user || !local) return null;
  return (
    <SettingsGroup
      title="Account"
      intro="You're using Myoquant without an account. Your training is saved in this browser on this phone and is never sent anywhere."
    >
      <SettingsRow
        label="Your data"
        value="This phone only"
        hint="Clearing your browser's data deletes it. Export a backup now and then (Data, below)."
      />
      {isSupabaseConfigured && (
        <SettingsRow
          label="Create an account"
          hint="Backs up and syncs your training. What's on this phone moves into the new account."
          onClick={() => router.push("/auth?account=1")}
        />
      )}
    </SettingsGroup>
  );
}
