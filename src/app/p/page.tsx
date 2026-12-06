"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import { parsePlanSnapshot, type PlanSnapshot } from "@/lib/plan-export";
import { staggerContainer, staggerItem } from "@/lib/motion";
import { PageSkeleton } from "@/components/ui";

type State = { kind: "loading" } | { kind: "missing" } | { kind: "ready"; plan: PlanSnapshot };

/** Public, read-only view of a shared plan snapshot (see plan_shares). The app is a static export, so the slug rides in ?s=. */
export default function SharedPlanPage() {
  return (
    <Suspense fallback={<PageSkeleton title="w-48" blocks={["h-32", "h-32"]} />}>
      <SharedPlan />
    </Suspense>
  );
}

function SharedPlan() {
  const slug = useSearchParams().get("s") ?? "";
  const reduce = useReducedMotion();
  const valid = isSupabaseConfigured && /^[A-Za-z0-9]{10,32}$/.test(slug ?? "");
  const [fetched, setState] = useState<State>({ kind: "loading" });
  const state: State = valid ? fetched : { kind: "missing" };

  useEffect(() => {
    if (!valid) return;
    let alive = true;
    void supabase.rpc("get_plan_share", { p_slug: slug }).then(({ data, error }) => {
      if (!alive) return;
      const plan = error ? null : parsePlanSnapshot((data as { snapshot?: unknown } | null)?.snapshot);
      setState(plan ? { kind: "ready", plan } : { kind: "missing" });
    });
    return () => { alive = false; };
  }, [slug, valid]);

  if (state.kind === "loading") return <PageSkeleton title="w-48" blocks={["h-32", "h-32"]} />;

  if (state.kind === "missing") {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-2xl font-normal">This link is gone</h1>
        <Link href="/" className="text-sm text-text-muted underline underline-offset-4">Go to Myoquant</Link>
      </div>
    );
  }

  const plan = state.plan;
  const cols = plan.volume.length > 0 ? Math.max(...plan.volume.map((v) => v.sets.length)) : 0;
  return (
    <motion.div
      className="mx-auto max-w-[640px] px-4 pb-16 pt-8"
      variants={staggerContainer(0.05, 0.05)}
      initial={reduce ? false : "hidden"}
      animate="visible"
    >
      <motion.header variants={staggerItem} className="mb-6">
        <h1 className="text-title font-normal leading-tight tracking-[-0.02em] [overflow-wrap:anywhere]">{plan.name}</h1>
        <p className="mt-1.5 text-sm text-text-muted">{plan.split} · {plan.weeks} weeks</p>
      </motion.header>

      <div className="space-y-2.5">
        {plan.workouts.map((w, i) => (
          <motion.section key={i} variants={staggerItem} className="card overflow-hidden" aria-label={w.name}>
            <h2 className="px-4 pt-4 pb-2 text-base font-medium">{w.name}</h2>
            <ul className="divide-y divide-white/[0.07] border-t border-white/[0.07]">
              {w.exercises.map((e, j) => (
                <li key={j} className="flex min-h-[48px] items-center gap-3 px-4 text-base">
                  <span className="min-w-0 flex-1 truncate">{e.name}</span>
                  <span className="shrink-0 tabular-nums text-text-muted">{e.sets} × {e.reps}</span>
                </li>
              ))}
            </ul>
          </motion.section>
        ))}
      </div>

      {cols > 0 && (
        <motion.section variants={staggerItem} className="card mt-6 overflow-x-auto p-4" aria-label="Weekly sets per muscle">
          <h2 className="mb-2 text-base font-medium">Weekly sets</h2>
          <table className="w-full text-sm tabular-nums">
            <thead>
              <tr className="text-text-muted">
                <th className="py-1.5 text-left font-normal">Muscle</th>
                {Array.from({ length: cols }, (_, i) => (
                  <th key={i} className="py-1.5 text-right font-normal">{i === cols - 1 ? "DL" : `W${i + 1}`}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {plan.volume.map((v) => (
                <tr key={v.muscle} className="border-t border-white/[0.07]">
                  <td className="py-1.5">{v.muscle}</td>
                  {Array.from({ length: cols }, (_, i) => (
                    <td key={i} className="py-1.5 text-right">{v.sets[i] ?? ""}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </motion.section>
      )}

      <motion.p variants={staggerItem} className="mt-8 text-center text-sm text-text-muted">
        Made with <Link href="/" className="text-foreground underline underline-offset-4">Myoquant</Link>
      </motion.p>
    </motion.div>
  );
}
