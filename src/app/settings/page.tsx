"use client";

import { PageTransition, StaggerContainer, StaggerItem } from "@/components/page-transition";
import { AuthGuard } from "@/components/auth-guard";
import { AgentConnections } from "@/components/agent-connections";
import { AccountSection } from "@/components/settings/account-section";
import { ProfileSection } from "@/components/settings/profile-section";
import { TrainingSection } from "@/components/settings/training-section";
import { RecoverySection } from "@/components/settings/recovery-section";
import { AdvancedLink } from "@/components/settings/advanced-link";
import { SignOutSection } from "@/components/settings/sign-out-section";
import { EmberIcon } from "@/components/rewards/ember-icon";

// Most-used first: where your data lives, your AI, then training. Volume landmarks, data and about live under Advanced.
const SECTIONS = [AccountSection, AgentConnections, TrainingSection, RecoverySection, ProfileSection, AdvancedLink, SignOutSection];

export default function SettingsPage() {
  return (
    <AuthGuard>
      <PageTransition>
        <div className="px-4 pb-6 pt-6">
          <h1 className="mb-6 flex items-center gap-2 text-title font-normal tracking-[-0.02em]"><EmberIcon name="settings" size={30} />Settings</h1>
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
