"use client";

import { PageTransition, StaggerContainer, StaggerItem } from "@/components/page-transition";
import { AuthGuard } from "@/components/auth-guard";
import { AgentConnections } from "@/components/agent-connections";
import { AccountSection } from "@/components/settings/account-section";
import { ProfileSection } from "@/components/settings/profile-section";
import { TrainingSection } from "@/components/settings/training-section";
import { LookSection } from "@/components/settings/look-section";
import { RecoverySection } from "@/components/settings/recovery-section";
import { LandmarksSection } from "@/components/settings/landmarks-section";
import { DataSection } from "@/components/settings/data-section";
import { AboutSection } from "@/components/settings/about-section";
import { SignOutSection } from "@/components/settings/sign-out-section";

// Most-used first: where your data lives, your AI, then training, then the rarely touched.
const SECTIONS = [AccountSection, AgentConnections, TrainingSection, RecoverySection, LookSection, ProfileSection, LandmarksSection, DataSection, AboutSection, SignOutSection];

export default function SettingsPage() {
  return (
    <AuthGuard>
      <PageTransition>
        <div className="px-4 pb-6 pt-6">
          <h1 className="mb-6 text-[28px] font-normal tracking-[-0.02em]">Settings</h1>
          <StaggerContainer className="space-y-8">
            {SECTIONS.map((Section, i) => (
              <StaggerItem key={i}>
                <Section />
              </StaggerItem>
            ))}
          </StaggerContainer>
        </div>
      </PageTransition>
    </AuthGuard>
  );
}
