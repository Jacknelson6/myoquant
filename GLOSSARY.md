# Myoquant

Myoquant plans and coaches hypertrophy training in blocks, following Renaissance Periodization's published rules, and adapts each block to how the lifter recovers.

## Planning

**Mesocycle**:
A training block of several accumulation weeks followed by a **Deload** week, with a fixed set of **Workouts** repeated each week.
_Avoid_: Block, routine, program, plan

**Workout**:
One planned training day inside a **Mesocycle**, listing its **Exercises** and their sets. It repeats every week.
_Avoid_: Routine, day template

**Session**:
One performance of a **Workout** in a specific week, from **Check-in** to finish.
_Avoid_: Workout (for the performed instance), log, completed workout

**Muscle priority**:
How much a muscle is trained in a **Mesocycle**: Emphasize, Grow, Train, Maintain or Skip.
_Avoid_: Tier, focus level

**Rep range**:
The span of reps an **Exercise** is trained in for a whole **Mesocycle**, drawn from three loading bands: heavy 5 to 10, moderate 10 to 20, light 20 to 30.
_Avoid_: Rep target (for the range itself)

**Volume landmarks**:
A muscle's weekly set thresholds: Keep (enough to maintain), Grow (the least that still builds muscle), Sweet spot (where most people grow best) and Limit (the most the lifter can recover from).
_Avoid_: MV, MEV, MAV, MRV in anything a lifter reads

## Coaching

**Target**:
The weight and reps the coach plans for one set before it is lifted. It is kept apart from what the lifter logs.
_Avoid_: Suggestion, suggested weight, prescription

**Down set**:
A set given a lighter **Target** so its reps stay inside the **Rep range**.
_Avoid_: Drop set, back-off set

**First exposure**:
An **Exercise** with no usable history, where the lifter picks a starting weight from the **Rep range** and **Reps left** target.

**Reps left**:
How many more reps the lifter could have done when they stopped a set. The coach sets a target per week and the lifter reports it once per **Exercise**.
_Avoid_: RIR, reps in reserve, in the tank (in data and code names)

**Coach line**:
One plain-English sentence explaining why an **Exercise** has the **Targets** it has.
_Avoid_: Engine note, reason (in the UI)

## Adapting

**Check-in**:
The soreness question asked before a **Session** ("Any soreness?"), answered per muscle as Fresh, Okay or Sore.
_Avoid_: Recovery feedback, soreness survey

**Stimulus check**:
Two scores (challenge and pump) a lifter gives a muscle in week one, used to set the next week's sets.
_Avoid_: Pump rating (as a standalone question)

**Weekly set decision**:
The coach's choice to add, hold or reduce a muscle's weekly sets for the coming week, from its **Check-in** and performance.
_Avoid_: Fatigue score, autoregulation, push/back-off action

**Proposal**:
A change the coach suggests and the lifter accepts or dismisses, never applied automatically: a **Recovery session** or an early **Deload**.
_Avoid_: Recommendation, alert

**Recovery level**:
How well the lifter recovered overnight, from a connected wearable's daily summary: good, normal, low or very low. Low or very low holds load; it never adds work.
_Avoid_: Readiness level (in the UI), recovery score, fatigue score

**Recovery session**:
A lighter **Session** for one muscle, with half the sets and reps, after it underperforms two sessions in a row.
_Avoid_: Recovery day (in code), light day

**Deload**:
The easy final week of a **Mesocycle**, or one brought forward by a **Proposal**, that clears fatigue before the next block.

## Progress

**Streak**:
The number of calendar weeks (Monday to Sunday) in a row in which the lifter finished every **Session** planned for that week. Rest days never break it, a finished **Deload** week counts, and the week in progress never breaks it.
_Avoid_: Daily streak, chain

**Pass**:
A missed week forgiven automatically so the **Streak** survives. One is earned for every 4 perfect weeks, and a lifter holds at most 2. It is never bought.
_Avoid_: Streak freeze, shield, repair

**XP**:
Points derived from **Session** history: for each **Session**, hard set, personal best, perfect week, finished **Deload** and finished **Mesocycle**. Hard sets earn nothing beyond a muscle's planned sets for the week, and a redone **Session** never earns twice.
_Avoid_: Points, score, coins

**Level**:
A rank reached by total **XP**. Each **Level** needs a bit more **XP** than the one before. Levels never lock training features.
_Avoid_: Rank, tier (for levels)

**Badge**:
A collectible award for a milestone, such as a first personal best or a finished **Mesocycle**, some with tiers.
_Avoid_: Achievement (in code names), trophy

**Unlock**:
A cosmetic reward a **Level** opens, such as an accent theme, an app icon or a **Trainer** outfit. Never a training feature.
_Avoid_: Reward (alone), perk

**Trainer**:
Myoquant's original character, who delivers **Lessons** and **Coach lines** in a short bubble.
_Avoid_: Mascot, avatar, assistant

**Lesson**:
One training concept the **Trainer** teaches once, in one or two lines, when the lifter first meets it.
_Avoid_: Tip, tutorial, explainer

**Guidebook**:
The longer, always available write-up of every **Lesson**.
_Avoid_: Help, FAQ, glossary (in the UI)
