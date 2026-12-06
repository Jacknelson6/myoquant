"use client";

import { useState } from "react";
import { InstallGuideSheet, useIsStandalone } from "@/components/install-guide";
import { SettingsGroup, SettingsRow } from "./settings-row";

const REPO_URL = "https://github.com/Jacknelson6/myoquant";

export function AboutSection() {
  const standalone = useIsStandalone();
  const [installOpen, setInstallOpen] = useState(false);
  return (
    <SettingsGroup
      title="About"
      overlays={<InstallGuideSheet open={installOpen} onClose={() => setInstallOpen(false)} />}
    >
      {!standalone && (
        <SettingsRow
          label="Add to Home Screen"
          hint="Open Myoquant like an app, full screen and offline."
          onClick={() => setInstallOpen(true)}
        />
      )}
      <SettingsRow label="Version" value="0.1.0" />
      <SettingsRow label="View source" value="GitHub" href={REPO_URL} />
      <SettingsRow label="Privacy policy" href="/privacy" />
      <SettingsRow label="Terms" href="/terms" />
    </SettingsGroup>
  );
}
