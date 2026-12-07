# Strength standards table

`openpowerlifting.json` powers "How you compare" in a lift's detail on the Progress page.

## Source and license

- **Source:** the OpenPowerlifting project, https://www.openpowerlifting.org, bulk CSV
  (`openpowerlifting-latest.zip` from https://openpowerlifting.gitlab.io/opl-csv/bulk-csv.html),
  snapshot dated 2026-12-05 (4,086,070 entries).
- **License:** the competition data is contributed to the public domain
  (https://openpowerlifting.gitlab.io/opl-csv/introduction.html). Attribution is requested, not required;
  we give it here and in the app ("Data: OpenPowerlifting").
- Only derived percentiles are stored here. The CSV is never committed.

## How it was derived

`node --max-old-space-size=6144 scripts/derive-strength-standards.mjs <csv> <snapshot-date>`

1. Keep entries with `Equipment = Raw` (sleeves only, the closest match to gym lifting), sex M or F, a weigh-in,
   and no DQ, doping DQ or no-show. Full-power and single-lift events both count.
2. For each of squat, bench and deadlift, take the best of three successful attempts (`Best3*Kg > 0`).
3. Group by sex, IPF bodyweight class (men 59/66/74/83/93/105/120/120+, women 47/52/57/63/69/76/84/84+ kg,
   binned by actual weigh-in) and age band (under 24, 24 to 39, 40 to 49, 50 to 59, 60+, from `Age`).
   Every class also has an `all` ages group, which includes entries with no recorded age.
4. One value per lifter per group: their best result there, so frequent competitors are not counted many times.
5. Store the 5th, 10th, 20th ... 90th and 95th percentiles (kg, rounded to 0.5) for groups of at least 50 lifters.

## How the app reads it (`src/lib/lifts/standards.ts`)

- Only meet-style lifts map to a standard: Barbell Back Squat, Barbell Bench Press, Conventional and Sumo Deadlift.
  Every other lift says "No comparison data for this lift yet" and shows only the lifter's own history.
- The lifter's best estimated max (the app's Epley and Brzycki average) is converted to kg and placed on the
  percentile curve by linear interpolation. Outside the 5th to 95th range it says "fewer than 5%" or "more than 95%".
- If the age band has fewer than 50 lifters the all-ages group is used, and the app says so.
- **Bands are our own convention**, cut on that competitive percentile: Beginner under 5, Novice 5 to 20,
  Intermediate 20 to 50, Advanced 50 to 80, Elite 80 and up. The next band's target is the weight at its floor,
  rounded up to 2.5 kg or 5 lb.
- Training experience never moves the percentile. It only sets the band usually reached: beginner Beginner to
  Novice, intermediate Novice to Intermediate, advanced Intermediate to Advanced.

## Caveat

These are people who entered a powerlifting meet, so the data skews strong: a typical gym lifter sits lower here
than among all lifters. The app says "Compared with competitive raw lifters" every time it shows a percentile.
