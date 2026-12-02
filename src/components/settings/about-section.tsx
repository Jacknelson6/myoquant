"use client";

import { SettingsGroup, SettingsRow } from "./settings-row";

const REPO_URL = "https://github.com/Jacknelson6/myoquant";

export function AboutSection() {
  return (
    <SettingsGroup title="About">
      <SettingsRow label="Version" value="0.1.0" />
      <SettingsRow label="View source" value="GitHub" href={REPO_URL} />
    </SettingsGroup>
  );
}
