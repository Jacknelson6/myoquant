/**
 * Myoquant brand system: "The Ramp".
 *
 * Three rounded bars lean forward and climb, the way load climbs across a
 * mesocycle. Monochrome: solid white bars, on a charcoal glass tile when the
 * mark needs a container.
 *
 * Canonical geometry lives here (512 grid); scripts/generate-icons.mjs and
 * scripts/generate-og.mjs mirror it for the PWA icon set and the share card.
 */

/** Bar outlines on the 512 grid. A round-join stroke of RAMP_STROKE gives the soft corners. */
export const RAMP_PATHS = [
  "M88 405 L139 405 L168 288 L117 299Z",
  "M194 405 L245 405 L291 224 L240 234Z",
  "M300 405 L351 405 L424 124 L373 135Z",
] as const;
export const RAMP_STROKE = 37;

function RampBars() {
  return (
    <g fill="#fff" stroke="#fff" strokeWidth={RAMP_STROKE} strokeLinejoin="round">
      {RAMP_PATHS.map((d) => (
        <path key={d} d={d} />
      ))}
    </g>
  );
}

export function MyoquantMark({ size = 32, title = "Myoquant" }: { size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="70 79 372 372"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
    >
      <RampBars />
    </svg>
  );
}

/** Mark on the dark app tile, for splash-like contexts. */
export function MyoquantTile({ size = 64 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Myoquant"
    >
      <rect width="512" height="512" rx="112" fill="#0e0f11" />
      <RampBars />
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
