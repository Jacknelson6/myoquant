import type { NextConfig } from "next";
import withPWA from "@ducanh2912/next-pwa";

const nextConfig: NextConfig = {
  output: "export",
  turbopack: {},
};

export default withPWA({
  dest: "public",
  cacheOnFrontEndNav: true,
  aggressiveFrontEndNavCaching: true,
  // No full reload when the connection comes back: gym wifi flaps, and a reload mid-workout is a glitch. The outbox
  // already resends queued saves when the app is back online.
  reloadOnOnline: false,
  // Ember art: only the small copies (64 and 128px, what icons and most art show at) are precached on install.
  // The 256px copies and 512px masters, for the few large pictures, load on first view and then live in the
  // "images" runtime cache below.
  publicExcludes: ["!noprecache/**/*", "!{art/icons,badges,levels,xp,myo}/*[a-z].webp", "!{art/icons,badges,levels,xp,myo}/*.256.webp"],
  disable: process.env.NODE_ENV === "development",
  workboxOptions: {
    runtimeCaching: [
      {
        urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
        handler: "CacheFirst",
        options: {
          cacheName: "google-fonts",
          expiration: {
            maxEntries: 10,
            maxAgeSeconds: 365 * 24 * 60 * 60, // 1 year
          },
        },
      },
      {
        urlPattern: /\.(?:js|css)$/i,
        handler: "StaleWhileRevalidate",
        options: {
          cacheName: "static-resources",
          expiration: {
            maxEntries: 64,
            maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
          },
        },
      },
      {
        urlPattern: /\.(?:png|jpg|jpeg|svg|gif|ico|webp)$/i,
        handler: "CacheFirst",
        options: {
          cacheName: "images",
          expiration: {
            maxEntries: 160,
            maxAgeSeconds: 30 * 24 * 60 * 60,
          },
        },
      },
      {
        urlPattern: /\/_next\/data\/.+\/.+\.json$/i,
        handler: "NetworkFirst",
        options: {
          cacheName: "next-data",
          expiration: {
            maxEntries: 32,
            maxAgeSeconds: 24 * 60 * 60,
          },
        },
      },
      {
        urlPattern: /^https?:\/\/[^/]+\/(?:(?:dashboard|mesocycle|workout|progress|settings|exercises|streak)(?:\/[a-z-]+)?)?\/?(?:\?.*)?$/i,
        handler: "NetworkFirst",
        options: {
          cacheName: "pages",
          expiration: {
            maxEntries: 16,
            maxAgeSeconds: 24 * 60 * 60,
          },
          // A slow network falls back to the cached page quickly; HTML stays network-first so a deploy never
          // serves a page whose script chunks are gone.
          networkTimeoutSeconds: 1.5,
        },
      },
    ],
  },
})(nextConfig);
