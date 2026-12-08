"use client";

import { SubPage } from "@/components/ui";

import { StaggerContainer, StaggerItem } from "@/components/page-transition";
import { AuthGuard } from "@/components/auth-guard";
import { LandmarksSection } from "@/components/settings/landmarks-section";
import { DataSection } from "@/components/settings/data-section";
import { AboutSection } from "@/components/settings/about-section";

const SECTIONS = [LandmarksSection, DataSection, AboutSection];

export default function AdvancedSettingsPage() {
  return (
    <AuthGuard>
      <SubPage title="Advanced" backHref="/settings">
        <div className="px-4 pb-6">
          <StaggerContainer className="space-y-8">
            {SECTIONS.map((Section, i) => (
              <StaggerItem key={i}>
                <Section />
              </StaggerItem>
            ))}
          </StaggerContainer>
        </div>
      </SubPage>
    </AuthGuard>
  );
}
