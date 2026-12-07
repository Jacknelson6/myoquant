// Myo's voice: every line Myo says lives here, so the tone stays one voice. Rules: short, warm, a little playful,
// sentence case, no em dashes, glossary terms only (Keep, Grow, Sweet spot, Limit, Reps left, Down set, Deload,
// Target, Mesocycle), never MEV, MRV, MAV or RIR. Heat words are Myo's flavor; use them sparingly.

import type { MovementPattern } from "../exercise-library.ts";

/** Myo's art and motion states. Each has a full pose image under public/myo/. */
export type MyoPose = "idle" | "cheering" | "thinking" | "sleepy" | "concerned" | "proud";

export const MYO_NAME = "Ember";

/** A stable pick from a few variants, so a line does not change between renders of the same moment. */
export function pickLine(lines: readonly string[], seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return lines[Math.abs(h) % lines.length];
}

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
/** "Eight", "Twelve", then digits. */
const count = (n: number) => (n >= 0 && n < WORDS.length ? WORDS[n] : String(n));
const moreSets = (n: number) => `${count(n)} more ${n === 1 ? "set" : "sets"}`;

/** "80 kg", "62.5 lbs". */
export function weightText(weight: number, unit: string): string {
  return `${Math.round(weight * 10) / 10} ${unit}`;
}

/** "80 kg for 8", or "12 reps" with no added load. */
export function setText(weight: number, reps: number, unit: string): string {
  return weight > 0 ? `${weightText(weight, unit)} for ${reps}` : `${reps} reps`;
}

/** Muscles read as a group: "Quads are", "Back is". */
const isAre = (muscle: string) => (plural(muscle) ? "are" : "is");
const plural = (muscle: string) => /s$/.test(muscle);
const itThem = (muscle: string) => (plural(muscle) ? "them" : "it");
const itsTheir = (muscle: string) => (plural(muscle) ? "their" : "its");

// ---- Insights (Home and Progress cards) ---------------------------------------------------------------------------

export const insightLines = {
  jointPain: (exercise: string) => `Your joints grumbled on ${exercise}, so I froze its weight. A swap might feel better.`,
  atLimit: (muscle: string) => `${muscle} ${isAre(muscle)} at ${itsTheir(muscle)} Limit this week. Recovery is the job now.`,
  stillSore: (muscle: string) => `${muscle} ${isAre(muscle)} still sore two check-ins running. I'm going easy on ${itThem(muscle)}.`,
  deloadNext: () => "Deload next week. Lighter weights, same habit. Your joints say thanks.",
  deloadNow: () => "Deload week. Not lazy, strategic. Lighter weights, half the sets.",
  personalBest: (exercise: string, set: string) => `New best on ${exercise}: ${set}. I see you.`,
  stalled: (exercise: string, set: string) => `${exercise} has sat at ${set} for three sessions. Chase one more rep before adding weight.`,
  runningLight: (muscle: string, workout: string | null) => workout
    ? `${muscle} ${isAre(muscle)} running light this week. Don't skip sets on ${workout}.`
    : `${muscle} ${isAre(muscle)} running light this week. A set or two next session sorts it.`,
  sweetSpot: (muscle: string) => `${muscle} sat in ${itsTheir(muscle)} Sweet spot all week and got stronger. Don't touch a thing.`,
  stepUp: (muscle: string, added: number) => `${muscle} felt fresh, so ${plural(muscle) ? "they get" : "it gets"} ${moreSets(added)} this week.`,
  repsLeftDrift: () => "You're leaving a lot in the tank. Next session, push a little closer to your Reps left target.",
  liftsUp: (up: number, compared: number) => {
    if (up === compared) {
      if (compared === 1) return "Up on the lift you repeated this week. Still warm, keep going.";
      if (compared === 2) return "Up on both lifts you repeated this week. Fired up.";
      return `Up on all ${compared} lifts you repeated this week. Fired up.`;
    }
    return `Up on ${up} of ${compared} lifts you repeated this week. The rest will catch up.`;
  },
  streak: (days: number) => `${days} days in a row. That's a habit now, not a phase.`,
  comeback: () => "Welcome back. I kept your spot warm. Ease in, same weights.",
  blockWrap: (exercise: string | null, gain: string | null) => exercise && gain
    ? `Plan done. ${exercise} went up ${gain}. Ready to plan the next one?`
    : "Plan done, every session logged. Ready to plan the next one?",
};

// ---- Lessons (first time a concept matters; the Guidebook keeps the long version) ---------------------------------

export const lessonLines = {
  "pain-pause": "Your joint grumbled last time, so I paused this lift. Swap it if it still feels off.",
  soreness: "Quick check-in: how sore are you? Sore muscles get fewer sets, fresh ones get more.",
  "picking-weight": "New lift, your pick. Choose a weight you could lift a few more times than the target.",
  "reps-left": "How many more reps could you have done? Be honest, I can't see you.",
  stimulus: "Week 1, I ask how hard each muscle worked and how good the pump was. It sets week 2.",
  overload: "Your target went up. A little more each week is how muscle grows.",
  "down-sets": "The arrow means a lighter set. It keeps your reps in range as you tire.",
  keep: "Keep is enough sets to hold what you've built. Handy when a muscle needs a breather.",
  grow: "Grow is the fewest weekly sets that still build muscle. Plans start here and climb.",
  "sweet-spot": "This muscle found its Sweet spot, where most people grow best. Let's stay a while.",
  limit: "This muscle is at its Limit, the most you can recover from. More would backfire.",
  deload: "Deload next week: fewer, easier sets. Not lazy, strategic.",
  "mesocycle-planning": "Plan done. Keep the lifts that grew you, swap the rest, and set up the next plan.",
} as const;

// ---- Learn (the lesson path under Progress) ------------------------------------------------------------------------

export const learnLines = {
  right: ["Nice.", "Spot on.", "That's it.", "Exactly."],
  wrong: ["Not quite.", "Close.", "Almost."],
  retry: (n: number) => `${n === 1 ? "One" : WORDS[n] ? WORDS[n][0].toUpperCase() + WORDS[n].slice(1) : n} to try again.`,
  finish: ["Lesson done. That one sticks.", "Done. Your next session makes more sense now.", "Lesson done. Proud of you."],
  quit: "Quit this lesson?",
};

// ---- Moments (celebrations, rest, onboarding) ---------------------------------------------------------------------

export const momentLines = {
  sessionSaved: [
    "Saved. Those hard sets are already working on you.",
    "Logged. That one counts.",
    "Done and dusted. I'm proud of that one.",
  ],
  streak: (days: number) => (days <= 1 ? "Day one. Let's keep this lit." : `${days} days lit. I'm basically glowing.`),
  badge: ["New badge. I'm pinning this one up.", "Badge earned. Shiny."],
  levelUp: "Level up. Boring consistency, wildly good results.",
  restDay: ["Rest day. I'm recharging too.", "Rest day. Muscles grow on the couch."],
  blockDone: "Whole plan done. Take a bow.",
};

/** First run: one question per screen, Ember asking, then the payoff. Headlines only; the tiles carry the rest. */
export const onboardingLines = {
  name: "Hi, I'm Ember. What should I call you?",
  reassure: "About a minute. You can change any of it later.",
  experience: "How long have you been lifting?",
  goal: "What are you training for?",
  eating: "How are you eating right now?",
  days: "How many days a week can you train?",
  units: "Kilograms or pounds?",
  done: (name: string) => (name ? `You're all set, ${name}.` : "You're all set."),
  doneLine: "Build your first plan and I'll take it from there.",
  next: ["I build your plan", "You lift, I adjust each week", "Your streak starts on day one"],
};

// ---- Form cues (exercise library) ---------------------------------------------------------------------------------
// One set per movement pattern, not per exercise, so every cue holds for every exercise in the pattern. Standard,
// safe coaching cues only: setup, the rep, one common mistake. No medical claims.

export const formCues: Record<MovementPattern, { setup: string; rep: string; mistake: string }> = {
  "horizontal-push": {
    setup: "Shoulder blades pinned back and down, feet planted. Make a solid base.",
    rep: "Lower with control to your chest, then press up and slightly back.",
    mistake: "Elbows flared straight out. Tuck them a little and your shoulders stay happy.",
  },
  "chest-fly": {
    setup: "Soft bend in the elbows, chest up. Lock that bend in for the whole set.",
    rep: "Open wide until your chest stretches, then hug the weight back together.",
    mistake: "Bending the elbows to press it. Keep it a hug, not a push.",
  },
  "vertical-push": {
    setup: "Brace your belly and squeeze your glutes. Hands just outside your shoulders.",
    rep: "Press straight up, head through at the top, then lower under control.",
    mistake: "Leaning way back to finish the rep. Stay stacked over your hips.",
  },
  "lateral-raise": {
    setup: "Light weight, slight lean forward, a soft bend in the elbows.",
    rep: "Lead with your elbows out to the sides, stop at shoulder height, lower slowly.",
    mistake: "Swinging it up with your body. If you have to swing, go lighter.",
  },
  "horizontal-pull": {
    setup: "Chest tall, shoulders down, a long reach to start every rep.",
    rep: "Drive your elbows back, squeeze your shoulder blades, then let it stretch.",
    mistake: "Yanking with your lower back. Your torso stays still, your arms do the work.",
  },
  "vertical-pull": {
    setup: "Full stretch at the top, chest up, shoulders away from your ears.",
    rep: "Pull your elbows down to your sides until the bar or chin reaches your chest.",
    mistake: "Cutting the stretch short. Go all the way up every rep.",
  },
  shrug: {
    setup: "Stand tall, arms long, a strong grip and a braced belly.",
    rep: "Lift your shoulders straight up to your ears, pause, then lower all the way.",
    mistake: "Rolling your shoulders in circles. Straight up, straight down.",
  },
  squat: {
    setup: "Feet about shoulder width, toes slightly out, big breath and brace.",
    rep: "Sit down between your heels, knees track over toes, then drive the floor away.",
    mistake: "Heels lifting off the floor. Keep your whole foot planted.",
  },
  lunge: {
    setup: "A long enough stance that your front foot stays flat. Torso tall.",
    rep: "Drop the back knee straight down, then push up through the front foot.",
    mistake: "Front knee caving in. Keep it in line with your toes.",
  },
  hinge: {
    setup: "Soft knees, flat back, the weight close to your legs.",
    rep: "Push your hips back until your hamstrings stretch, then drive them forward.",
    mistake: "Rounding your back to reach lower. Stop where your back stays flat.",
  },
  "hip-thrust": {
    setup: "Upper back set, feet flat, chin tucked. Ribs down.",
    rep: "Drive through your heels and squeeze your glutes hard at the top. Pause.",
    mistake: "Arching your lower back to finish. Lock out with your glutes, not your spine.",
  },
  "leg-curl": {
    setup: "Line your knee up with the pivot and keep your hips pinned down.",
    rep: "Curl your heels toward you, squeeze, then lower slowly to a full stretch.",
    mistake: "Hips popping up to help. Lighter weight, hips stay down.",
  },
  "leg-extension": {
    setup: "Knee lined up with the pivot, pad just above your ankles, sit back.",
    rep: "Straighten your legs, squeeze your quads at the top, lower with control.",
    mistake: "Kicking the weight up fast. Smooth up, slower down.",
  },
  curl: {
    setup: "Elbows by your sides, wrists straight, stand tall.",
    rep: "Curl up without moving your elbows, squeeze, then lower all the way down.",
    mistake: "Swinging your body to lift it. Your elbows stay parked.",
  },
  triceps: {
    setup: "Elbows set in one spot and kept there. Shoulders down.",
    rep: "Straighten your arms fully, squeeze, then bend back to a deep stretch.",
    mistake: "Elbows drifting around. Only your forearms should move.",
  },
  "calf-raise": {
    setup: "Balls of your feet on the edge, knees soft, weight centred.",
    rep: "Sink into a deep stretch, pause, then rise as high as you can.",
    mistake: "Bouncing at the bottom. Pause in the stretch every rep.",
  },
  core: {
    setup: "Ribs down, belly braced, breathe out as you work.",
    rep: "Curl your ribs toward your hips, squeeze, then return under control.",
    mistake: "Pulling with your arms or hips. Let your abs do the moving.",
  },
};

/** Myo's lines in the exercise library. */
export const libraryLines = {
  empty: "Nothing matches that. Try another word.",
};

// ---- Days off (Home day-off sheet and the "What happened?" ask) ---------------------------------------------------

/** One line per reason after a Day off is logged, then the ask about a missed day nobody explained. */
export const dayOffLines = {
  sore: "Sore is useful data. I'll start those muscles at Sore on your next check-in.",
  sick: "Rest up. Next session keeps the same weights and sets, no jumps.",
  tired: "Smart call. Next session repeats last time's numbers.",
  busy: "Life happens. Your plan stays exactly the same.",
  other: "Noted. Your streak is safe.",
  missed: "Fair enough. We go again next session.",
  moved: (day: string) => `Moved to ${day}. See you then.`,
  ask: (day: string) => `What happened ${day}?`,
} as const;
