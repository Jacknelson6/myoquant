/**
 * Myoquant brand system — "The Ramp".
 *
 * The mark encodes the product's core object: a mesocycle. Four ascending
 * volume bars (week 1 → week 4, brightening toward peak) and a fifth short,
 * muted bar — the deload. Monochrome: white bars on a charcoal glass tile.
 *
 * Canonical geometry lives here; public/icon.svg and scripts/generate-icons.mjs
 * mirror it for the PWA icon set.
 */

const RAMP_BARS = [
  // x, height, fill  (viewBox 0 0 100 100, baseline y=88, bar width 12)
  { x: 8, h: 28, fill: "rgba(255,255,255,0.45)" },
  { x: 26, h: 44, fill: "rgba(255,255,255,0.62)" },
  { x: 44, h: 60, fill: "rgba(255,255,255,0.8)" },
  { x: 62, h: 76, fill: "#ffffff" },
  { x: 80, h: 22, fill: "#4a4b50" }, // deload — intentionally muted
];

export function MyoquantMark({ size = 32, title = "Myoquant" }: { size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
    >
      {RAMP_BARS.map((b, i) => (
        <rect key={i} x={b.x} y={88 - b.h} width={12} height={b.h} rx={3} fill={b.fill} />
      ))}
    </svg>
  );
}

/** Mark on the dark app tile — for splash-like contexts. */
export function MyoquantTile({ size = 64 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Myoquant"
    >
      <rect width="100" height="100" rx="22" fill="#0e0f11" />
      <g transform="translate(14,14) scale(0.72)">
        {RAMP_BARS.map((b, i) => (
          <rect key={i} x={b.x} y={88 - b.h} width={12} height={b.h} rx={3} fill={b.fill} />
        ))}
      </g>
    </svg>
  );
}

/** Full lockup: mark + wordmark. Uses the app font (Geist) for the wordmark. */
export function MyoquantLogo({
  markSize = 28,
  className = "",
  textClassName = "text-xl",
}: {
  markSize?: number;
  className?: string;
  textClassName?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <MyoquantMark size={markSize} />
      <span className={`tracking-tight ${textClassName}`}>
        <span className="font-medium text-foreground">myoquant</span>
      </span>
    </span>
  );
}
