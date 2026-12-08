# Design

Visual system for Myoquant. Source of truth: `src/app/globals.css` (@theme tokens),
`src/lib/motion.ts` (motion),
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

Dark-only training instrument. Mono charcoal three-tier surface system so cards
and inputs read as depth, not boxes. The brand accent is monochrome (white light,
not a hue), reserved for primary action and active state. There are no accent
themes or user cosmetic options. Semantic colors for set state and volume zones only.

## Color

OKLCH-friendly hex tokens (CSS custom properties under `@theme inline`).

### Surfaces (three-tier: deepest → elevated)
- `--color-background` `#0e0f11`: page bg, input bg (deepest, mono charcoal)
- `--color-surface` `#1b1c1f`: cards, content areas
- `--color-elevated` `#4a4b50`: elevated panels, focused inputs
- `--color-surface-hover` `#26272b`

### Text (on dark)
- `--color-foreground` `#f4f6f8`: primary (near-white)
- `--color-text-muted` `#9a9aa3`: secondary, at least 4.5:1 on background and cards
- `--color-text-light` `rgba(244,246,248,.55)`: tertiary
- `--color-text-disabled` `rgba(244,246,248,.2)`

### Brand accent (monochrome)
- `--color-accent` `#f2f3f5`: thin marks only (progress lines, dots). Never a button fill: no button is white.
- `--color-accent-text` `#eceef1`: emphasis text or icons on a dark surface
- `--color-accent-hover` `#ffffff`
- `--color-accent-muted` `rgba(255,255,255,.08)`

One monochrome accent app-wide for UI chrome. Rewards use ember (see Rewards),
never a theme.

### Semantic
- success `#22c55e` · warning `#f59e0b` · danger `#ef4444` · info `#3b82f6`: status meaning only

### Ember (the one reward accent)
- `--color-ember` `#ff6a1f`: fire orange, 6.9:1 on background. Streak, XP, level rings, badges, path progress, "Your weeks" cells, New tags, celebration glow.
- `--color-ember-deep` `#c2410c`: deeper coal shade for gradients and pressed fills.
- `--color-ember-glow` `rgba(255,106,31,.35)`: soft heat glow.

### Volume zones (charts)
- under-MEV / MEV→MAV (green) → MAV→MRV (orange) → over-MRV (red); deload gray.

### Borders
- `--color-border` `rgba(244,246,248,.1)` · `--color-border-strong` `rgba(244,246,248,.2)`

## Typography

- **One family: Geist** (`--font-geist-sans`), with Geist Mono for numerals where useful.
  Product register → single well-tuned sans, no display pairing.
- **Fixed rem scale** (not fluid), the only font sizes in the app (enforced by `tests/design-rules.test.ts`;
  the install guide's miniature phone is exempt):
  3xs 10px · 2xs 11px (mono eyebrows, chips) · xs 12 · sm 13 · base 15 (body, rows) · md 17 (row and card titles) ·
  lg 18 · xl 21 · 2xl 23 · 3xl 26 · title 28 (page titles) · 4xl 34 (h1, timers) · display 44 · display-lg 52 ·
  display-xl 60 (marketing h1 on desktop) · hero 88 (the streak count). No `text-[Npx]`, no Tailwind 5xl to 9xl.
  `cn()` knows the custom names so tailwind-merge never drops one as a colour.
- Headings: page and card titles are regular weight (`font-normal`, 400), set large with tight tracking
  (-0.02em on titles); `font-semibold` only for small row and section labels. The base h1 to h5 rule in
  `globals.css` (700) is a fallback a heading without a weight class gets. Line-height 1.1–1.3.
- Body 15px / 1.5. Tabular-nums for all weights, reps, timers, set counts.
- Prose capped 65–75ch; data/labels may run denser.

## Components

- **Corners** (enforced by `tests/design-rules.test.ts`): `rounded-[16px]` for buttons, inputs and rows;
  `rounded-[20px]` for cards (`.card`); `rounded-[24px]` for sheets and the nav bar; `rounded-full` for pills and
  dots; `rounded-[4px]` for small marks inside a chart or a checkbox. Nothing else.
- **rp-input**: 16px corners, deepest bg, border lightens on focus, no glow.
- **Primary CTA**: `<Button>` (`.btn-ember`): dark glass lit with ember, white label. Never a white button.
- **Selected chip**: `bg-white/[0.12] text-foreground` (the Segmented thumb look), never a white fill.
- **Empty state**: `<EmptyState>` only. Ember (`<Myo>`) or the section's ember icon, a short headline, at most one
  ember `<Button>` (16px corners). An optional body line is `hidden md:block`; phones get no paragraph.
- **Phone copy**: phones show headlines, CTAs and at most one reassurance line. Sub copy (step subtitles, settings
  intros, explainer paragraphs) is `hidden md:block`. Warnings in confirm sheets stay. Sentence case.
- **Loading**: `.skeleton` blocks (`SkeletonBlock`, `PageSkeleton`). Never `animate-pulse`.
- **Drawers**: `<Sheet>`. On phones no bottom corners and no close X (swipe the handle, tap outside).
- **Set row**: weight / reps(or RIR) / LOG checkbox (success `--color-success` square, ≥44px).
- **Bottom tab nav** (mobile) + **side nav** (desktop ≥868px). App routes only.
- **Week/day grid**: weeks as columns (1–4, DL) with RIR below; days as rows.
- Required interactive states everywhere: default · hover · focus · active · disabled · loading · error.

## Layout

- **Mobile-first.** Base targets 375px; `desktop` variant at ≥868px.
- Mobile: full-width, fixed bottom nav (`has-bottom-nav` reserves space + safe-area).
- Desktop: left side nav + centered content column (`max-w-[640px]`).
- Safe-area insets honored top and bottom (`safe-area-top`, env() padding).
- Active workout: phones are full screen apart from the tab bar; desktop keeps the side nav and the same 640px column.
  Header is the page pattern (muted "Week 2 · Day 1" eyebrow, title-size workout name) over a 2px ember progress line
  with a mono "3 / 8 sets". Each exercise is a `.card`: mono muscle eyebrow, regular-weight name (tap opens the how-to),
  muted target line, at most three icons (coach note, history, more), mono SET / unit / REPS column labels. The set to
  do next carries an ember hairline ring; logged sets keep the success tick. Rest timer: glass panel, 2px ember
  progress, mono clock, -15s / +15s keys on 16px corners.

## Motion

Framer Motion, spring-based (`src/lib/motion.ts`). Springs over duration easing.

- Springs: `snappy` (buttons), `smooth` (cards/modals: workhorse), `gentle` (pages), `bouncy` (toasts/celebrations).
- Presets: fadeRise, fadeSlide, scaleFade, staggerContainer/Item, expandCollapse, slideVariants (wizard), tapScale, cardHover, layoutSpring (tab/nav indicator), progressFill, toastAnimation, modalContent, timerPulse.
- Product timing target 150–250ms; motion conveys state, not decoration.
- **Every animation needs a `prefers-reduced-motion` fallback** (currently missing in places: see audit).

## Surfaces and kit (current)

- **Card surfaces**: `--color-card` `#17181b` base with `--color-card-top` `#2a2c31` as the soft top-left gradient highlight. Use `.card` (gradient, hairline border, 20px radius) or `.card-flat` (16px).
- **Numerals**: `.num-display` for big light-weight numbers with small muted units. Status labels use `.status-label` with a colored dot.
- **Kit** (`src/components/ui`, import from `@/components/ui`): `Button` (priority, primary, secondary, outline, ghost, danger, glass; 44px minimum), `LinkButton` (a link with exactly Button's look; both share `buttonClasses`), `IconButton` (label required), `Sheet` (the one overlay: bottom sheet on phones, panel on desktop), `Segmented` (tabs and segmented choices), `Card`, `Stat`, `BigNumber`, `StatusDot`, `SectionTitle`, `InsightCard`.
- **Z-index tokens**: `--z-sticky` 10 (sticky headers inside content), `--z-nav` 40, `--z-overlay` 60, `--z-modal` 80, `--z-banner` 95, `--z-splash` 100. Never use arbitrary z values.
- **Copy rules**: sentence case, no em dashes, "Sign in", "mesocycle", priority tiers Emphasize / Grow / Maintain / Skip.

## Rewards

Every reward image is rendered like the streak flame: one simple, iconic object
made of soft, glossy, slightly translucent ember that glows from inside, with a
white-hot core and a warm orange bloom, floating on the dark background. No
coins, rims, bezels, shields, domes, metal, chrome, glass, pedestals or frames.

- **One accent: ember** (`--color-ember`, `#ff6a1f`, with `--color-ember-deep`
  and `--color-ember-glow`). It is the only colour in any reward asset or
  reward UI; no teal, blue, green or other hues. `REWARD_ACCENT` in
  `src/lib/progress/art.ts` is the single source; glows use `tint()`
  (`color-mix` toward transparent). Success and danger stay for status only.
- **Tiers escalate through heat, not hue or material.** Bronze is dim
  cooling coal red (it must still read as earned; a locked badge is a dim
  desaturated CSS silhouette), silver is warm ember orange, gold is bright
  orange with a white-hot core, gem is white-hot with the widest bloom. The
  badge symbol itself is the ember object (an upward arrow for personal bests,
  a check for perfect weeks, a flame for the streak, a dumbbell, a flag, a
  cube, a bolt, a flexed arm, a return arrow) and reads at 48px. Levels are an
  ember flame crest that gains tongues and heat per band (the file names keep
  `shield-*` for the mapping); its calm darker centre carries the level number,
  drawn in code. XP is an ember spark and the pass an ember ticket. UI glow strength follows the tier
  (`TIER_GLOW`, `BAND_GLOW`).
- **Art.** Codex image generation, one object per image on a transparent
  background, 512px webp under 60KB, same file names so `art.ts` keeps mapping
  them. One hue family (coal red to ember to white-hot), no text, no rays, no
  sparkles.
- **Streak flame is an icon, not art.** `StreakFlame` is a crisp vector flame:
  filled ember with a warm white core while a streak runs, a grey outline when
  it is out. It is used on Home, `/streak`, the streak celebration and chips.
- **Day streak.** The streak counts days ("12 day streak", big mono number).
  `WeekRow` shows this week the same way on the celebration and `/streak`:
  M to S letters, a "This week" caption, trained days filled ember, a
  checked-in rest day an ember check on a soft ember disc, planned days
  outlined, rest days a short dash, a missed day a dim x, a day a pass
  covered an ember ring, and today ringed.
- **No user cosmetic options.** No accent themes, no outfits, no picker.
  Levels unlock nothing cosmetic.
- **Metrics.** Level progress is a real bar (`LevelBar`): an ember fill on a
  visible track with the exact numbers under it in Geist Mono ("250 / 500
  XP"), on Home and on the summary and level celebrations. Numerals are Geist Mono, light, tabular; captions are
  small mono labels. Tier bars are 2px ember on a hairline track.
- **Motion is measured.** A calm heat bloom, numbers counting up, the ring
  sweeping, a brief flame brightening and one short haptic, all on a long ease
  out (no springs that bounce, no confetti). Reward screens use few words; the
  Myo stays as celebrant. Reduced motion shows the finished state.
- **Celebration layout.** Every screen shares one rhythm: art centered in the
  upper half, a tight title group (eyebrow, title, one line, earned date or
  bar), a reserved Myo slot, and one CTA pinned at the bottom. No Skip;
  Escape and the back gesture act as the CTA.
- **Glass CTA.** Reward CTAs use `<Button variant="glass">` (`.btn-glass`):
  frosted surface, hairline border, white label, a soft ember inner glow on
  press. Radius follows the Button default.
- **"New" tag.** An ember pill with a soft heat glow and a slow, faint light sweep.

## Myo (the trainer)

- **Who.** A soft ember flame drop on a graphite coal base, glowing eyes, a
  small smile. Ember is his only colour, the same `--color-ember` as rewards.
  Art lives in `public/myo/`, made with Codex image generation, 512px webp.
- **Built in layers.** `body`, `tip` (the flame tip, pivots at its base) and six
  `face-*` states share one canvas; `<Myo>` (`src/components/myo/myo.tsx`)
  stacks them so he breathes, flickers and blinks, and reacts by pose:
  cheering bounces, proud puffs up, thinking tilts, sleepy droops and dims,
  concerned leans back. Six `pose-*` composites are the reduced-motion art,
  which only crossfades. Loops pause off screen. Sizes 32 to 120px.
- **No speech bubbles.** Myo perches on the top edge of a card (`MyoCard`) and
  his line is the card's own body text. On celebrations he sits in the
  reserved slot and his line slides in beside him.
- **Says one thing or nothing.** Home and Progress each show at most one Myo
  insight (`myo-insights.ts`), never one already seen, and hide when nothing
  is worth saying. Home covers the plan, the body and the habit; Progress
  covers the lifts.
- **One voice file.** Every line Myo says is in `src/lib/progress/myo-voice.ts`:
  short, warm, a little playful, sentence case, glossary terms only, no em
  dashes. Heat words ("still warm", "lit") sparingly.
- **Demos.** In the exercise library (`/exercises`) Myo demos each movement
  pattern (`src/lib/exercise-library.ts`): two key frames per pattern in
  `public/myo/demo/<pattern>-start.webp` and `-end.webp`, same character and
  lighting, props drawn in the same glowing ember. `MyoDemo` crossfades them at
  a calm rep tempo (about 1.2s up, a short hold, 1.6s down) with a slight
  squash and stretch, pauses off screen, and shows both frames side by side
  with reduced motion. Form cues are per pattern, in `formCues` in the voice
  file, so they stay true for every exercise in the pattern.
- **Muscle map.** `MuscleMap` is an abstract front and back figure drawn in
  code (`src/lib/muscle-map.ts`, no anatomy assets): primary muscles ember with
  a soft glow, secondary a dimmer ember, the rest graphite.
