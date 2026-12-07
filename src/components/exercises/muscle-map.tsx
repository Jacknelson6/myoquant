"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";
import { MAP_BODY, MAP_HEIGHT, MAP_SPINE, MAP_WIDTH, MUSCLE_MAP_REGIONS, type MapShape, type MapView } from "@/lib/muscle-map";
import type { MuscleGroup } from "@/lib/training/types";

const MIRROR = `translate(${MAP_WIDTH} 0) scale(-1 1)`;
const BODY_FILL = "#141518";
const IDLE_FILL = "#2a2c31";
const EDGE = "rgba(244,246,248,0.07)";

function Shape({ shape, fill, opacity, filter }: { shape: MapShape; fill: string; opacity?: number; filter?: string }) {
  const p = { d: shape.d, fill, fillOpacity: opacity, stroke: EDGE, strokeWidth: 0.4, filter };
  return (
    <>
      <path {...p} />
      {shape.mirror && <path {...p} transform={MIRROR} />}
    </>
  );
}

function Figure({ view, primary, secondary, glowId }: { view: MapView; primary: MuscleGroup[]; secondary: MuscleGroup[]; glowId: string }) {
  return (
    <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} className="h-full w-auto" aria-hidden="true">
      <defs>
        <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="1.6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {MAP_BODY.filter((s) => s.view === view).map((s, i) => (
        <Shape key={`b${i}`} shape={s} fill={BODY_FILL} />
      ))}
      {MUSCLE_MAP_REGIONS.filter((r) => r.view === view).map((r, i) =>
        primary.includes(r.muscle) ? (
          <Shape key={`m${i}`} shape={r} fill="var(--color-ember)" filter={`url(#${glowId})`} />
        ) : secondary.includes(r.muscle) ? (
          <Shape key={`m${i}`} shape={r} fill="var(--color-ember)" opacity={0.38} />
        ) : (
          <Shape key={`m${i}`} shape={r} fill={IDLE_FILL} />
        )
      )}
      {view === "back" && <path d={MAP_SPINE} stroke="rgba(14,15,17,0.7)" strokeWidth={0.8} strokeLinecap="round" />}
    </svg>
  );
}

/** Front and back figure: primary muscles lit ember, secondary a dimmer ember, the rest graphite. */
export function MuscleMap({ primary, secondary, className }: { primary: MuscleGroup[]; secondary: MuscleGroup[]; className?: string }) {
  const id = useId().replace(/:/g, "");
  const label = `Works ${primary.join(", ")}${secondary.length ? `, plus ${secondary.join(", ")}` : ""}`;
  return (
    <div role="img" aria-label={label} className={cn("flex h-48 items-center justify-center gap-6", className)}>
      <Figure view="front" primary={primary} secondary={secondary} glowId={`${id}f`} />
      <Figure view="back" primary={primary} secondary={secondary} glowId={`${id}b`} />
    </div>
  );
}
