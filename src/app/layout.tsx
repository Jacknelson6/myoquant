import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import { BottomNav } from "@/components/bottom-nav";
import { SideNav } from "@/components/side-nav";
import { Providers } from "@/components/providers";
import { MainContent } from "@/components/main-content";
import { BackendBanner } from "@/components/backend-banner";
import { NoZoom } from "@/components/no-zoom";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://myoquant.com"),
  title: "Myoquant",
  description:
    "Myoquant: your personal hypertrophy coach. Intelligent training with mesocycle planning, workouts, and progress tracking",
  openGraph: {
    title: "Myoquant: your personal hypertrophy coach",
    description: "Science-based mesocycle planning with automatic volume progression, exercise selection, and real-time autoregulation.",
    siteName: "Myoquant",
    type: "website",
    images: [{ url: "/og.png?v=3", width: 1200, height: 630, alt: "Myoquant, the open-source hypertrophy coach, shown on three iPhones" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Myoquant: your personal hypertrophy coach",
    description: "Science-based mesocycle planning with automatic volume progression and autoregulation.",
    images: ["/og.png?v=3"],
  },
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icon.svg?v=2", type: "image/svg+xml" },
      { url: "/icon-192x192.png?v=2", sizes: "192x192", type: "image/png" },
      { url: "/icon-512x512.png?v=2", sizes: "512x512", type: "image/png" },
    ],
    // iOS add-to-homescreen icon: opaque, full-bleed 180x180 (iOS applies its own mask).
    apple: { url: "/apple-touch-icon.png?v=2", sizes: "180x180", type: "image/png" },
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Myoquant",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Native-app feel (owner decision 2026-11-16): no pinch zoom, no auto-zoom when a number field is focused.
  // Text size still follows the system Dynamic Type setting in standalone mode.
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#0e0f11",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className={`${geistSans.variable} antialiased`}>
        <Providers>
          <NoZoom />
          <BackendBanner />
          <SideNav />
          <MainContent>{children}</MainContent>
          <BottomNav />
        </Providers>
      </body>
    </html>
  );
}
