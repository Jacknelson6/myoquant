# Design

Visual system for Myoquant. Source of truth: `src/app/globals.css` (@theme tokens),
`src/lib/motion.ts` (motion), `src/lib/muscle-colors.ts` (muscle palette),
`src/components/brand.tsx` (logo system). Dark-only, mobile-first, RP-Hyper-derived.

## Brand

**Mark: "The Ramp".** Three rounded bars that lean forward and climb, the way
load climbs across a mesocycle. Solid white on a charcoal liquid-glass tile
(`#2c2e33 → #0e0f11`, soft top-left glow, hairline rim). Canonical geometry
(512 grid) in `src/components/brand.tsx` (`RAMP_PATHS`, `MyoquantMark`,
`MyoquantTile`, `MyoquantLogo`); mirrored in `scripts/generate-icons.mjs` (run
it to regenerate `public/icon.svg`, the PNG icon set and the favicon) and
`scripts/generate-og.mjs`.

**Wordmark.** `myoquant`, lowercase, Geist medium, tight tracking, set beside
the mark.

**Tagline.** "Hypertrophy, quantified."

**Brand banner.** One source, `scripts/brand/banner.html`: real app screens on
three iPhones beside the mark and tagline. `scripts/render-brand.mjs` renders it
to `.github/readme-banner.png` (README) and `public/og.png` (1200×630 share
card). No stock or generated photography.

## Theme

Dark-only training instrument. Near-black three-tier surface system so cards and
inputs read as depth, not boxes. Single purple brand accent reserved for primary
action / active state. Semantic colors for set state and volume zones only.

## Color

OKLCH-friendly hex tokens (CSS custom properties under `@theme inline`).

### Surfaces (three-tier: deepest → elevated)
- `--color-background` `#131417`: page bg, input bg (deepest)
- `--color-surface` `#22252b`: cards, content areas (cool slate)
- `--color-elevated` `#4a4b50`: elevated panels, focused inputs
- `--color-surface-hover` `#2f3033`

### Text (on dark)
- `--color-foreground` `#f4f6f8`: primary (near-white)
- `--color-text-muted` `#9a9aa3`: secondary, at least 4.5:1 on background and cards
- `--color-text-light` `rgba(244,246,248,.55)`: tertiary
- `--color-text-disabled` `rgba(244,246,248,.2)`

### Brand
- `--color-accent` `#534AB7` (purple): fills only (primary buttons, active pills) with white text
- `--color-accent-text` `#a99ff5`: any purple text or icon on a dark surface (7:1 on background)
- `--color-accent-hover` `#6358c7`
- `--color-accent-muted` `rgba(83,74,183,.15)`

### Semantic
- success `#22c55e` · warning `#f59e0b` · danger `#ef4444` · info `#3b82f6` · teal `#14B8A6` (set-complete check)

### Volume zones (charts)
- under-MEV / MEV→MAV (green) → MAV→MRV (orange) → over-MRV (red); deload gray.

### Muscle palette (purple family, `muscle-colors.ts`)
All ten muscles are shades of the brand purple (#4338A0 deepest → #A099E0 lightest)
for on-brand differentiation. NOTE: shades are close; never rely on hue alone:
always pair with a muscle label.

### Borders
- `--color-border` `rgba(244,246,248,.1)` · `--color-border-strong` `rgba(244,246,248,.2)`

## Typography

- **One family: Geist** (`--font-geist-sans`), with Geist Mono for numerals where useful.
  Product register → single well-tuned sans, no display pairing.
- **Fixed rem scale** (not fluid): consistent across sidebar/main:
  xxs .66 · xs .75 · sm .8125 · base .9375 (15px) · lg 1.125 · xl 1.3125 · 2xl 1.4375 · 3xl 1.625 · 4xl 2.125rem (34px h1)
- Headings 700 weight, line-height 1.1–1.3, letter-spacing -0.02em (h1) → 0.
- Body 15px / 1.5. Tabular-nums for all weights, reps, timers, set counts.
- Prose capped 65–75ch; data/labels may run denser.

## Components

- **glass-card**: `--color-surface` + 1px hairline border. The standard panel.
  (Despite the name it is NOT glassmorphism: flat surface, no blur.)
- **rp-input**: sharp 4px corners, deepest bg, border lightens on focus, no glow.
- **rp-btn**: sharp 4px corners, 600 weight, no uppercase.
- **Primary CTA**: full-width, accent purple, white text, pinned bottom; gray when disabled.
- **Set row**: weight / reps(or RIR) / LOG checkbox (teal `#14B8A6` square, ≥44px).
- **Bottom tab nav** (mobile) + **side nav** (desktop ≥868px). App routes only.
- **Week/day grid**: weeks as columns (1–4, DL) with RIR below; days as rows.
- Required interactive states everywhere: default · hover · focus · active · disabled · loading · error.

## Layout

- **Mobile-first.** Base targets 375px; `desktop` variant at ≥868px.
- Mobile: full-width, fixed bottom nav (`has-bottom-nav` reserves space + safe-area).
- Desktop: left side nav + centered content column (`max-w-[640px]`).
- Safe-area insets honored top and bottom (`safe-area-top`, env() padding).
- Active workout = full screen, no chrome competing with logging.

## Motion

Framer Motion, spring-based (`src/lib/motion.ts`). Springs over duration easing.

- Springs: `snappy` (buttons), `smooth` (cards/modals: workhorse), `gentle` (pages), `bouncy` (toasts/celebrations).
- Presets: fadeRise, fadeSlide, scaleFade, staggerContainer/Item, expandCollapse, slideVariants (wizard), tapScale, cardHover, layoutSpring (tab/nav indicator), progressFill, toastAnimation, modalContent, timerPulse.
- Product timing target 150–250ms; motion conveys state, not decoration.
- View transitions for nav slides (`::view-transition` nav-in/out-slide).
- **Every animation needs a `prefers-reduced-motion` fallback** (currently missing in places: see audit).

## Surfaces and kit (current)

- **Card surfaces**: `--color-card` `#1c1f25` base with `--color-card-top` `#2b323d` as the soft top-left gradient highlight. Use `.card` (gradient, hairline border, 16 to 18px radius) or `.card-flat`. `glass-card` is legacy.
- **Numerals**: `.num-display` for big light-weight numbers with small muted units. Status labels use `.status-label` with a colored dot.
- **Kit** (`src/components/ui`, import from `@/components/ui`): `Button` (primary, secondary, outline, ghost, danger; 44px minimum), `IconButton` (label required), `Sheet` (the one overlay: bottom sheet on phones, panel on desktop), `Segmented` (tabs and segmented choices), `Card`, `Stat`, `BigNumber`, `StatusDot`, `SectionTitle`, `InsightCard`.
- **Z-index tokens**: `--z-nav` 40, `--z-overlay` 60, `--z-modal` 80, `--z-toast` 90, `--z-banner` 95, `--z-splash` 100. Never use arbitrary z values.
- **Copy rules**: sentence case, no em dashes, "Sign in", "mesocycle", priority tiers Emphasize / Grow / Maintain / Skip.
