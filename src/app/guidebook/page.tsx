"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** The Guidebook became the lesson path under Progress; old links land there. */
export default function GuidebookRedirect() {
  const router = useRouter();
  useEffect(() => router.replace("/progress/learn"), [router]);
  return null;
}
