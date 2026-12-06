"use client";

import { useRouter } from "next/navigation";
import { Card } from "@/components/ui";
import { SettingsRow } from "./settings-row";

/** The one row into Advanced: volume landmarks, data, about. */
export function AdvancedLink() {
  const router = useRouter();
  return (
    <Card className="overflow-hidden">
      <SettingsRow label="Advanced" onClick={() => router.push("/settings/advanced")} />
    </Card>
  );
}
