# Myoquant

Myoquant plans and coaches hypertrophy training in blocks, following Renaissance Periodization's published rules, and adapts each block to how the lifter recovers.

## Planning

**Mesocycle**:
A training block of several accumulation weeks followed by a **Deload** week, with a fixed set of **Workouts** repeated each week.
Lifters read it as **plan** (the user-facing name, "Plan complete", "End plan"); code and the connector's older names may say mesocycle.
_Avoid_: Block, routine, program, and "mesocycle" in anything a lifter reads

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
A muscle's weekly set thresholds: Keep (enough to maintain), Grow (the least that still builds muscle), Sweet spot (where most people grow best) and Limit (the most the lifter can recover from). They start from training experience; the Limit then adapts to how each muscle actually recovers (Sessions, Rest day check-ins and Yes answers to "Recovering well?"), the eating phase shifts the Sweet spot and Limit, and numbers the lifter sets by hand in Advanced win.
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

**Rest day check-in**:
The short card on Today on a day the lifter can skip (no **Session** yet, and the week's owed Sessions still fit in the days left): soreness for muscles trained in the last three days, sleep (Good, OK, Poor) and energy (Fresh, Okay, Run down). One per day, editable that day.
_Avoid_: Daily survey, rest log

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
How well the lifter recovered overnight: good, normal, low or very low. It comes from a connected wearable's daily summary, or, when the wearable has no reading for the day (or none is connected), from the sleep and energy answers of the **Rest day check-in**. Low or very low holds load; it never adds work.
_Avoid_: Readiness level (in the UI), recovery score, fatigue score

**Recovering well?**:
The question asked instead of a refusal whenever a change would put a muscle over its Limit (plan editor, week edit, a weekly review suggestion, or an AI change). Yes keeps the change and leaves a **Good-recovery mark**; No trims the extra sets back to the Limit with a one-line note. The lifter can dismiss it.
_Avoid_: Over-limit warning, over_limit refusal

**Good-recovery mark**:
The record a Yes to **Recovering well?** leaves on the plan for that muscle and week. The learned Limit reads it as evidence the muscle can take more.
_Avoid_: Override, exception

**Recovery session**:
A lighter **Session** for one muscle, with half the sets and reps, after it underperforms two sessions in a row.
_Avoid_: Recovery day (in code), light day

**Deload**:
The easy final week of a **Mesocycle**, or one brought forward by a **Proposal**, that clears fatigue before the next block.

## Progress

**Streak**:
The number of days the lifter has shown up since their last whole week off, shown as "12 day streak". Every day is a training day or a rest day. Once the lifter sets **Training days**, those weekdays are the training days and the rest are rest days; until then a day is a training day only when the week can't spare it (the days left in the week, Monday to Sunday, are too few for the **Sessions** still to do), and every other day can be a rest day. A day adds to the streak when the lifter trained (a **Bonus day** too) or, on a rest day, did the **Rest day check-in**. A check-in never stands in for a **Session** on a training day. A **Day off** neither adds nor breaks it, and without Training days each one asks for one Session fewer that week. A past training day with no Session and no Day off, or a past rest day with no check-in, is a missed day: a held **Pass** covers it and the day still adds, and with no Pass it holds the streak (no growth, no reset). The streak resets to 0 only after a whole calendar week (Monday to Sunday) with no Session, no check-in and no Day off. Today never counts against it. This daily rule started on 7 December 2026; before that, any rest day kept the streak, and that history still counts as it did.
_Avoid_: Chain, weekly streak

**Training day**:
The weekday a **Workout** is planned for (Monday to Sunday), set by the lifter on the plan's current week. Days with no Workout are rest days. Two Workouts share a day only when the lifter agrees.
_Avoid_: Schedule slot, gym day

**Day off**:
A training day the lifter skipped with a logged reason (Sore, Sick, Too tired, Busy or travel, Other), optionally moving its **Workout** to a free day later that week. It is offered only on a day the lifter is due to train; on a day they can skip, the **Rest day check-in** shows instead. It neither adds to the **Streak** nor breaks it. Sore starts those muscles at Sore in the next **Check-in**; Sick holds load and sets next **Session** (two Sick days in a week offer an early **Deload**); Too tired holds load; Busy changes nothing. "Just missed it" is logged but stays missed.
_Avoid_: Excused day, skip, rest day (in the UI); "excused" is the code name for the day's streak state

**Bonus day**:
A day the lifter trained that had no **Workout** planned. It counts toward the **Streak**.
_Avoid_: Extra day

**Pass**:
A missed day (a training day with no **Session** and no **Day off**, or a rest day with no **Rest day check-in**) covered automatically, so the day counts as saved rather than missed and still adds a streak day. One is earned for every 7 streak days, and a lifter holds at most 2. It is never bought.
_Avoid_: Streak freeze, shield, repair

**XP**:
Points derived from **Session** history: for each **Session**, hard set, personal best, perfect week, finished **Deload** and finished **Mesocycle**, plus a little for each **Rest day check-in** (once per day). Hard sets earn nothing beyond a muscle's planned sets for the week, and a redone **Session** never earns twice.
_Avoid_: Points, score, coins

**Level**:
A rank reached by total **XP**. Each **Level** needs a bit more **XP** than the one before. Levels never lock training features.
_Avoid_: Rank, tier (for levels)

**Estimated max**:
The most a lifter could likely lift for one rep, worked out from a logged set (the average of the Epley and Brzycki formulas), shown as "Est. max".
_Avoid_: 1RM, e1RM, one-rep max (in the UI)

**Strength standard**:
Where a lift's **Estimated max** sits among competitive raw lifters of the same sex, bodyweight class and age band, from OpenPowerlifting's public data, shown as a percentile and a band: Beginner, Novice, Intermediate, Advanced or Elite.
_Avoid_: Ranking, leaderboard, strength level

**Badge**:
A collectible award for a milestone, such as a first personal best or a finished **Mesocycle**, some with tiers.
_Avoid_: Achievement (in code names), trophy

**Trainer**:
Myo, Myoquant's original ember sprite character, who delivers **Lessons**, **Coach lines** and **Insights** perched on a card, never in a speech bubble.
_Avoid_: Mascot, avatar, assistant

**Insight**:
One data-driven line from the **Trainer** on Home or Progress, such as a new personal best or a muscle at its **Limit**. At most one per screen, shown once, hidden when nothing is worth saying.
_Avoid_: Tip, alert, notification

**Lesson**:
One training concept the **Trainer** teaches once, in one or two lines, when the lifter first meets it.
_Avoid_: Tip, tutorial, explainer

**Learn path**:
The units of short lessons under Progress (/progress/learn), each a few screens that explain one idea or check it, unlocked in order. A **Lesson** Ember has already shown marks its path lesson as recommended and opens it early; the shown ones are listed as Past tips. Each finished path lesson earns a little **XP** once.
_Avoid_: Guidebook, course, tutorial, help, FAQ (in the UI)
