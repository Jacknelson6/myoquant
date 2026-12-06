"use client";

import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { PageTransition, StaggerContainer, StaggerItem } from "@/components/page-transition";
import { AuthGuard } from "@/components/auth-guard";
import { LandmarksSection } from "@/components/settings/landmarks-section";
import { DataSection } from "@/components/settings/data-section";
import { AboutSection } from "@/components/settings/about-section";

const SECTIONS = [LandmarksSection, DataSection, AboutSection];

export default function AdvancedSettingsPage() {
  return (
    <AuthGuard>
      <PageTransition>
        <div className="px-4 pb-6 pt-6">
          <header className="mb-6 flex items-center gap-1">
            <Link href="/settings" aria-label="Back to Settings" className="-ml-2 flex h-11 w-11 items-center justify-center text-text-muted">
              <ChevronLeft size={22} aria-hidden="true" />
            </Link>
            <h1 className="text-title font-normal tracking-[-0.02em]">Advanced</h1>
          </header>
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
