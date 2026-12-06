# Product

## Register

product

## Users

Intermediate-to-advanced lifters who train for hypertrophy and want to apply
Renaissance Periodization (RP) principles without a spreadsheet. Two contexts:

- **In the gym, mid-workout** — on a phone, one-handed, glancing between sets,
  sometimes with chalky/sweaty hands, on a bright gym floor, occasionally on
  flaky wifi. They need to read their target and log a set in seconds.
- **At home, planning** — building or reviewing a mesocycle, adjusting volume,
  reviewing progress over a block.

The job: "tell me exactly what to do today, let me log it instantly, and show
me I'm progressing — using real volume/RIR science, not vibes."

## Product Purpose

Myoquant is a science-based hypertrophy training companion. It lets a lifter
plan a mesocycle (manually or auto-generated from muscle priorities), guides
them through each workout with per-set weight/rep/RIR targets and autoregulation,
and tracks weekly volume against RP landmarks (MEV/MAV/MRV) plus strength
progression. Success = a lifter runs a full mesocycle end-to-end on their phone —
plan → train → progress → next block — without friction or data loss.

## Brand Personality

Precise, science-driven, focused. The voice of a knowledgeable coach who
respects your time: confident and direct, never hype-y. Three words:
**clinical, confident, calm**. The interface should feel like a serious training
instrument: dark, dense where it counts, quiet everywhere else.

## Calm gamification

The owner asked for streaks, XP, badges and a trainer character, so
Myoquant rewards consistency, calmly:

- **Rewards follow training, never the other way round.** Streaks count days
  on plan (rest days keep them; only a missed planned training day breaks one); XP and
  badges come from finished sessions, hard sets and personal bests. Everything is
  derived from training history, so nothing can be farmed or bought.
- **Levels lock nothing.** No training feature is ever locked behind a level, and there are no cosmetic choices.
  Ember is the one reward accent.
- **The trainer teaches.** Myo explains one concept at a time, at the moment it
  matters, cheers finished work, and points out one real insight when there is
  one. One or two short lines, easy to dismiss, tips can be switched off.
- **Still no hype.** Celebrations are one screen each with one button and a skip,
  shown once. No countdowns, no loss-aversion nags, no leaderboards, no fake
  urgency, no purchases.

## Anti-references

- Hype-driven gamified fitness apps: guilt notifications, streak countdowns,
  leaderboards, loot boxes, rewards that can be bought, mascots that nag.
- Neon-gradient "bro" aesthetics and hero-metric dashboards.
- Cluttered all-in-one trackers (MyFitnessPal-style density without hierarchy).
- Social-feed fitness apps — no feed, no vanity, no comparison.
- Playful/cartoonish styling. This is an instrument, not a toy; the trainer is
  drawn calm and grounded, a coach rather than a cartoon.

Positive touchstones: **RP Hyper** (dark, dense, RIR week/day grid), **Whoop /
Oura** (calm, trustworthy data), **Linear** (crisp, fast, consistent product UI).

## Design Principles

1. **The gym is the constraint.** Oversized touch targets (≥44px), glanceable
   hierarchy, dark surfaces for OLED + glare, one-thumb reach. Every screen is
   designed for a distracted person between sets.
2. **Science visible at the decision point.** RIR targets, volume landmarks, and
   progression live where the choice is made — not buried in a stats tab.
3. **The tool disappears into the set.** Logging a set is one tap. Nothing
   competes with the LOG action mid-workout.
4. **Trust through precision.** Numbers are accurate and consistent across every
   screen. No mock data, no metric that disagrees with another.
5. **Earned familiarity.** Standard affordances, consistent component vocabulary
   screen to screen. Delight lives in moments (a completed block, a new PR), not
   on every page.

## Accessibility & Inclusion

- Target **WCAG 2.2 AA**. Body text ≥4.5:1; large/bold ≥3:1; placeholders 4.5:1.
- Touch targets ≥44×44px (Apple HIG / PRD MQ-102).
- Pinch-zoom enabled; never lock user scaling.
- Every animation has a `prefers-reduced-motion` alternative.
- Muscle-group color coding must not be the *only* signal (always pair with a
  label) — supports color-vision deficiency.
- Legible at default zoom on a 375px viewport (iPhone SE baseline).
