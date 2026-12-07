// The learning path: units of short lessons, each a few screens that explain one idea or check it. Pure data and
// logic, no React. Every fact here follows the training engine (src/lib/training, rir.ts, volume-calc.ts); tests in
// tests/learn.test.ts hold the examples to it. Finished lessons live in progressSeen.learned; event tips Myo has
// already shown (progressSeen.lessons, by concept) mark their matching lesson as recommended and open it early.
import type { Mesocycle, MuscleGroup, UserProfile, VolumeLandmarks } from "../training/types.ts";
import type { ConceptId } from "./curriculum.ts";
import type { MyoPose } from "./myo-voice.ts";
import { landmarksFor, plannedSetsFor } from "../training/engine/volume.ts";
import { currentTrainingWeek } from "../training/weeks.ts";
import { DELOAD_RIR } from "../rir.ts";

// ---- Landmark zones --------------------------------------------------------------------------------------------------

/** Where a muscle's weekly sets land: under Keep, from Keep, from Grow, from the Sweet spot, at or past the Limit. */
export type LandmarkZone = "below" | "keep" | "grow" | "sweet-spot" | "limit";
export const ZONES: readonly LandmarkZone[] = ["below", "keep", "grow", "sweet-spot", "limit"];
export const ZONE_LABEL: Record<LandmarkZone, string> = { below: "Too little", keep: "Keep", grow: "Grow", "sweet-spot": "Sweet spot", limit: "Limit" };

export function zoneFor(sets: number, lm: VolumeLandmarks): LandmarkZone {
  if (sets >= lm.mrv) return "limit";
  if (sets >= lm.mav) return "sweet-spot";
  if (sets >= lm.mev) return "grow";
  if (sets >= lm.mv) return "keep";
  return "below";
}

// ---- Example numbers ---------------------------------------------------------------------------------------------------

/** The app's intermediate chest defaults: Keep 4, Grow 8, Sweet spot 16, Limit 20. */
export const EXAMPLE_LANDMARKS: VolumeLandmarks = { mv: 4, mev: 8, mav: 16, mrv: 20 };

export interface BlockWeek { week: number; sets: number; weight: number; reps: number; repsLeft: number; deload: boolean }

/**
 * One heavy lift (5 to 10 reps, 2.5 kg steps) across a 5-week block, built by the engine's rules: sets ramp from
 * Grow to the Sweet spot, reps left counts 4, 3, 1, 0, reps climb by the drop in reps left, and the weight steps up
 * once reps would pass 10 (80 kg for 11 is about 82.5 kg for 9). Week 5 is the deload.
 */
export const BLOCK_EXAMPLE: readonly BlockWeek[] = [
  { week: 1, sets: 8, weight: 80, reps: 8, repsLeft: 4, deload: false },
  { week: 2, sets: 11, weight: 80, reps: 9, repsLeft: 3, deload: false },
  { week: 3, sets: 13, weight: 82.5, reps: 9, repsLeft: 1, deload: false },
  { week: 4, sets: 16, weight: 82.5, reps: 10, repsLeft: 0, deload: false },
  { week: 5, sets: 4, weight: 82.5, reps: 0, repsLeft: DELOAD_RIR, deload: true },
];

export interface ExampleMuscle {
  muscle: MuscleGroup;
  /** Diet-adjusted landmarks, as the engine uses them. */
  landmarks: VolumeLandmarks;
  /** Planned weekly sets for each week of the block. */
  ramp: number[];
  /** The block week the lifter is in (1 for the example). */
  week: number;
  /** True when these are the lifter's own numbers. */
  real: boolean;
}

/**
 * A muscle to draw the landmark bar with: the lifter's most trained muscle in their current block (its own
 * landmarks and planned sets), else the example chest.
 */
export function exampleMuscle(profile: Pick<UserProfile, "volumeLandmarks" | "dietPhase"> | null | undefined, mesocycles: readonly Mesocycle[]): ExampleMuscle {
  const fallback: ExampleMuscle = { muscle: "Chest", landmarks: { ...EXAMPLE_LANDMARKS }, ramp: BLOCK_EXAMPLE.map(w => w.sets), week: 1, real: false };
  const meso = mesocycles.find(m => m.active) ?? mesocycles.at(-1);
  if (!profile?.volumeLandmarks || !meso || meso.durationWeeks < 2) return fallback;
  const week = Math.min(meso.durationWeeks, Math.max(1, currentTrainingWeek(meso)));
  let best: ExampleMuscle | null = null;
  for (const muscle of Object.keys(meso.volumeProgression ?? {}) as MuscleGroup[]) {
    const base = profile.volumeLandmarks[muscle];
    if (!base) continue;
    const ramp = Array.from({ length: meso.durationWeeks }, (_, i) => plannedSetsFor(meso, muscle, i + 1));
    if (!best || ramp[week - 1] > best.ramp[best.week - 1]) {
      best = { muscle, landmarks: landmarksFor(base, profile.dietPhase), ramp, week, real: true };
    }
  }
  return best && best.ramp[week - 1] > 0 ? best : fallback;
}

// ---- Screens and lessons -------------------------------------------------------------------------------------------

/** A small live drawing beside a screen's words. The UI draws each kind (src/components/learn/visuals.tsx). */
export type Visual =
  /** The lifter's landmark bar; `slider` lets them move the sets through the zones. */
  | { kind: "landmarks"; highlight?: LandmarkZone; marker?: boolean; slider?: boolean }
  /** BLOCK_EXAMPLE as week bars, by sets or by reps left. */
  | { kind: "weeks"; show: "sets" | "repsLeft"; highlight?: number }
  /** BLOCK_EXAMPLE as a chart: sets, weight and reps left per week. */
  | { kind: "block"; highlight?: number }
  | { kind: "checkin"; highlight?: "fresh" | "okay" | "sore" }
  | { kind: "stimulus" }
  /** One set as reps done and reps left. */
  | { kind: "reps"; done: number; left: number }
  | { kind: "ranges" }
  | { kind: "lift" }
  | { kind: "xp" };

interface Base { id: string; visual?: Visual }
export type Screen =
  | (Base & { kind: "explain"; title: string; body: string })
  | (Base & { kind: "choice"; prompt: string; options: string[]; answer: number; why: string })
  /** Tap the right zone of the landmark bar or the right week of BLOCK_EXAMPLE. */
  | (Base & { kind: "tap"; prompt: string; target: "zone" | "week"; answer: number; why: string })
  /** `items` are in the right order; the player shuffles them. */
  | (Base & { kind: "order"; prompt: string; items: string[]; why: string });

export interface Lesson {
  id: string;
  title: string;
  pose: MyoPose;
  /** Event tips this lesson teaches in full: when Myo has shown one, the lesson is recommended. */
  concepts: ConceptId[];
  screens: Screen[];
}

export interface Unit { id: string; title: string; lessons: Lesson[] }

const explain = (id: string, title: string, body: string, visual?: Visual): Screen => ({ id, kind: "explain", title, body, visual });
const choice = (id: string, prompt: string, options: string[], why: string, visual?: Visual): Screen =>
  ({ id, kind: "choice", prompt, options, answer: 0, why, visual }); // options are written right answer first; the UI shuffles them
const tap = (id: string, prompt: string, target: "zone" | "week", answer: number, why: string): Screen => ({ id, kind: "tap", prompt, target, answer, why });
const order = (id: string, prompt: string, items: string[], why: string, visual?: Visual): Screen => ({ id, kind: "order", prompt, items, why, visual });
const zone = (z: LandmarkZone) => ZONES.indexOf(z);

export const LEARN_UNITS: readonly Unit[] = [
  {
    id: "landmarks", title: "Volume landmarks",
    lessons: [
      {
        id: "sets-per-week", title: "Sets per week", pose: "idle", concepts: [],
        screens: [
          explain("hard", "Hard sets", "Muscle grows from hard sets: sets you take close to failure. I count them for each muscle.", { kind: "reps", done: 8, left: 2 }),
          explain("week", "Across the week", "Bench on Monday and flyes on Thursday both count for chest. The total is that muscle's weekly sets."),
          choice("which", "Which one is a hard set?", ["8 reps with 2 left", "8 reps with 8 left", "A warm-up set"], "Hard means close to failure. A set with lots left barely moves the needle."),
          explain("helpers", "Helpers count half", "Rows train your back and help your biceps. The main muscle counts a full set, helpers count half."),
          choice("rows", "You do 3 hard sets of rows. How many count for back?", ["3", "1.5", "0"], "Back does the work, so all 3 count. Biceps get 1.5."),
        ],
      },
      {
        id: "keep-grow", title: "Keep and Grow", pose: "thinking", concepts: ["keep", "grow"],
        screens: [
          explain("four", "Four landmarks", "Every muscle has four set counts that matter each week: Keep, Grow, Sweet spot and Limit.", { kind: "landmarks" }),
          explain("keep", "Keep", "Keep is enough weekly sets to hold the muscle you have. Below it, you slowly lose size.", { kind: "landmarks", highlight: "keep" }),
          explain("grow", "Grow", "Grow is the fewest weekly sets that still build muscle. Every plan starts there.", { kind: "landmarks", highlight: "grow" }),
          tap("start", "Tap where a plan starts a muscle you want to grow.", "zone", zone("grow"), "Plans start at Grow, then add sets week by week."),
          choice("between", "Your sets sit between Keep and Grow. What happens?", ["You hold your size", "You grow fastest", "You lose muscle"], "Enough to keep what you built, not enough to add more."),
        ],
      },
      {
        id: "sweet-limit", title: "Sweet spot and Limit", pose: "cheering", concepts: ["sweet-spot", "limit"],
        screens: [
          explain("sweet", "Sweet spot", "The Sweet spot is where most people grow best. Sets climb toward it across a plan.", { kind: "landmarks", highlight: "sweet-spot" }),
          explain("limit", "Limit", "Limit is the most weekly sets you can recover from. Past it, you get weaker, not bigger.", { kind: "landmarks", highlight: "limit" }),
          explain("never", "I stop there", "I never plan a week past your Limit. When a muscle reaches it, its sets stop climbing."),
          tap("best", "Tap the zone where most people grow best.", "zone", zone("sweet-spot"), "The Sweet spot. Past the Limit, recovery can't keep up."),
          choice("at-limit", "Chest is at its Limit. Next week's chest sets?", ["No more than now", "Two more", "Double"], "Sets never go past your Limit. More would backfire."),
        ],
      },
      {
        id: "your-landmarks", title: "Your landmarks", pose: "proud", concepts: [],
        screens: [
          explain("yours", "Your numbers", "These are your own numbers. Drag the sets and watch the zone change.", { kind: "landmarks", marker: true, slider: true }),
          explain("diet", "Diet moves them", "Eating less shrinks your room: Grow rises and Limit drops. Eating more gives you a bit more room."),
          choice("cut", "You start a cut. What happens to your Limit?", ["It drops a little", "It goes up", "It stays put"], "Less food, less recovery. Limit drops and Grow rises."),
          explain("settings", "Make them yours", "Every muscle's landmarks live in Settings, if you ever want to tune them."),
          order("order", "Order the landmarks, fewest sets first.", ["Keep", "Grow", "Sweet spot", "Limit"], "Keep, Grow, Sweet spot, then Limit. Always in that order."),
        ],
      },
    ],
  },
  {
    id: "mesocycle", title: "How a plan works",
    lessons: [
      {
        id: "block-weeks", title: "Weeks of a plan", pose: "idle", concepts: [],
        screens: [
          explain("block", "A plan of weeks", "A plan (coaches call it a mesocycle) is a few hard weeks in a row, then one easy deload week.", { kind: "weeks", show: "sets" }),
          explain("same", "Same workouts", "Every week repeats the same workouts, so you can beat last week's numbers."),
          tap("deload", "Tap the deload week.", "week", 4, "The last week is the deload. Everything before it builds."),
          choice("changes", "What changes from week to week?", ["Sets, reps and weight", "The exercises", "Your training days"], "The workouts stay the same. The numbers climb."),
        ],
      },
      {
        id: "sets-ramp", title: "Sets ramp up", pose: "cheering", concepts: [],
        screens: [
          explain("low", "Start low", "Week 1 starts each muscle near Grow. Low on purpose, so there's room to climb.", { kind: "weeks", show: "sets", highlight: 0 }),
          explain("climb", "Then climb", "Most muscles climb toward the Sweet spot. Muscles you emphasize climb toward the Limit.", { kind: "weeks", show: "sets" }),
          explain("maintain", "Maintain muscles", "Muscles set to Maintain sit at Keep for the whole plan, saving recovery for the rest."),
          tap("peak", "Tap the week with the most sets.", "week", 3, "Sets peak in the last hard week, right before the deload."),
          choice("why-low", "Why not start at the Sweet spot?", ["No room left to add sets", "It's against the rules", "It's too easy"], "Starting low lets sets climb the whole plan, which keeps you growing longer."),
        ],
      },
      {
        id: "deload", title: "The deload", pose: "sleepy", concepts: ["deload"],
        screens: [
          explain("fatigue", "Fatigue piles up", "Hard weeks build fatigue faster than you can clear it. By the last one, it has piled up."),
          explain("easy", "The easy week", "The deload has fewer sets and fewer reps, with lots left in the tank. Your body catches up.", { kind: "weeks", show: "sets", highlight: 4 }),
          choice("for", "What's a deload for?", ["Clearing fatigue", "Testing your max", "Skipping the gym"], "You keep the muscle and clear the fatigue, so the next plan starts fresh."),
          explain("early", "Early deloads", "If several muscles struggle two weeks running, I suggest a deload early. You decide."),
          choice("stall", "Several muscles stall two weeks in a row. What do I do?", ["Suggest an early deload", "Deload you without asking", "Add more sets"], "It's only a suggestion. Nothing changes until you accept it."),
        ],
      },
      {
        id: "next-block", title: "The next plan", pose: "proud", concepts: ["mesocycle-planning"],
        screens: [
          explain("again", "Then again", "After the deload, a new plan starts. Sets go back near Grow and climb again."),
          explain("keep", "Keep what works", "Keep the lifts that felt good and kept climbing. Swap the ones that stalled or hurt."),
          order("cycle", "Put one plan in order.", ["Start near Grow", "Add sets each week", "Peak near the Sweet spot", "Deload", "Start the next plan"], "Start low, climb, peak, deload, repeat."),
          choice("swap", "A lift stalled the whole plan and bugged your elbow. Next plan?", ["Swap it", "Keep it and add weight", "Stop training that muscle"], "Same muscle, different lift. Growth comes from the muscle working, not one exercise."),
        ],
      },
    ],
  },
  {
    id: "progression", title: "Progress week over week",
    lessons: [
      {
        id: "reps-left-drops", title: "Reps left shrinks", pose: "thinking", concepts: [],
        screens: [
          explain("closer", "Closer each week", "Each week you stop a little closer to failure. Reps left counts down to 0 in the last hard week.", { kind: "weeks", show: "repsLeft" }),
          explain("beginners", "New lifters", "If you're new, reps left never goes below 2. Clean reps first, grinders later."),
          tap("zero", "Tap the week with 0 reps left.", "week", 3, "The last hard week is all-out. Then the deload."),
          order("countdown", "Put reps left in order, week 1 first.", ["4 left", "3 left", "1 left", "0 left"], "Effort climbs every week, so reps left only goes down."),
        ],
      },
      {
        id: "reps-then-weight", title: "Reps, then weight", pose: "cheering", concepts: ["overload"],
        screens: [
          explain("more", "A bit more", "Muscle grows when you do a bit more than last time: more reps, or more weight."),
          explain("reps", "Reps first", "At the same weight, your target adds a rep or two as reps left drops."),
          explain("weight", "Then weight", "When reps would pass the top of your range, the weight goes up a step and reps reset lower.", { kind: "block", highlight: 2 }),
          choice("past-top", "Your range is 5 to 10 and next week projects 11 reps. Then?", ["Weight goes up a step", "You do 11 reps", "Nothing changes"], "Past the top of the range, the weight steps up so reps land back in it."),
          choice("too-hard", "Your target was 2 left and you hit 0 left. Next time?", ["Same targets again", "More weight", "Two more reps"], "You went harder than planned, so I repeat the targets instead of piling on."),
        ],
      },
      {
        id: "five-weeks", title: "A 5-week plan", pose: "proud", concepts: [],
        screens: [
          explain("one-lift", "One lift, five weeks", "Here's one lift across a 5-week plan. Watch the sets, the weight and reps left.", { kind: "block" }),
          explain("read", "Read it", "Sets climb from 8 to 16. The weight steps up once. Reps left falls from 4 to 0.", { kind: "block" }),
          tap("step", "Tap the week the weight went up.", "week", 2, "Week 3. Reps would have passed 10, so the weight stepped up."),
          choice("light", "Why is week 5 so light?", ["It's the deload", "You got weaker", "It's a rest week"], "Week 5 is the deload. Fatigue clears, muscle stays."),
        ],
      },
      {
        id: "down-sets", title: "Down sets", pose: "idle", concepts: ["down-sets"],
        screens: [
          explain("tire", "Reps fall as you tire", "Each set you get a bit more tired, so reps fall: maybe 10, then 8, then 7."),
          explain("lighter", "Down sets", "When a set would fall below your range, it goes lighter so reps stay in range. That's a down set."),
          choice("what", "What's a down set?", ["A lighter set that keeps reps in range", "A set you skip", "A warm-up"], "Still a hard set. Planned, not a step back."),
          choice("below", "Range is 8 to 12 and set 3 projects 6 reps. Then?", ["It goes lighter", "You do 6 reps", "It goes heavier"], "6 is under 8, so the set drops weight until reps land back in range."),
        ],
      },
    ],
  },
  {
    id: "recovery", title: "Recovery and check-ins",
    lessons: [
      {
        id: "check-in", title: "The check-in", pose: "idle", concepts: ["soreness"],
        screens: [
          explain("ask", "Any soreness?", "Before each session I ask about the muscles you're about to train: Fresh, Okay or Sore.", { kind: "checkin" }),
          explain("why", "Why I ask", "Soreness means a muscle is still repairing. Your answer steers its sets for next week."),
          choice("ache", "Your quads still ache from last week. Your answer?", ["Sore", "Okay", "Fresh"], "Honest beats tough. Sore stops quads piling on more sets."),
          explain("quick", "Quick and honest", "One tap per muscle. A quick honest answer beats a perfect one."),
        ],
      },
      {
        id: "fresh-adds", title: "Fresh adds, sore holds", pose: "cheering", concepts: [],
        screens: [
          explain("fresh", "Fresh earns sets", "Fresh, and you hit or beat your targets? That muscle gets up to 3 more sets next week.", { kind: "checkin", highlight: "fresh" }),
          explain("hold", "Okay or Sore holds", "Okay or Sore means recovery is only just keeping up. Sets stay where they are.", { kind: "checkin", highlight: "sore" }),
          choice("chest", "Chest is Fresh and you beat your targets. Next week?", ["More chest sets", "Same sets", "Fewer sets"], "Recovered early and performing. That's room for more work."),
          choice("back", "Back is Sore. Next week's back sets?", ["They hold", "Two more", "Three more"], "Still repairing, so no extra work until it recovers."),
          explain("bounds", "Inside your landmarks", "Whatever you answer, I keep sets between Grow and your Limit.", { kind: "landmarks", highlight: "grow" }),
        ],
      },
      {
        id: "stimulus", title: "Week 1 stimulus check", pose: "thinking", concepts: ["stimulus"],
        screens: [
          explain("rate", "Rate the work", "In week 1, after a muscle's last exercise, you rate its effort and pump.", { kind: "stimulus" }),
          explain("sets", "It sets week 2", "Barely felt it? 2 to 4 more sets. Way too much? 1 or 2 fewer. In between, sets stay put."),
          choice("low", "Week 1 chest: easy effort, no pump. Week 2?", ["More chest sets", "Fewer chest sets", "No change"], "Barely challenged means room to grow. Chest gets more sets."),
          choice("high", "Week 1 quads: brutal effort, huge pump, still sore. Week 2?", ["Fewer quad sets", "More quad sets", "Double"], "Plenty already. A set or two less helps them recover."),
        ],
      },
      {
        id: "recovery-sessions", title: "When things go wrong", pose: "concerned", concepts: ["pain-pause"],
        screens: [
          explain("miss", "Missed reps", "If a muscle can't match last week's reps two sessions in a row, I suggest a recovery session."),
          explain("easy", "Recovery session", "A recovery session has half the sets and half the reps. One easy day, then back to it."),
          explain("pain", "Joint pain pauses", "If a joint hurts, that lift's weight and reps freeze until it feels fine. Swap it if it lingers."),
          choice("elbow", "Your elbow hurt on skull crushers. Next time?", ["Same weight and reps", "More weight", "More reps"], "Pain pauses progress on that lift. Try a swap if it still hurts."),
          choice("one-bad", "Does one bad session trigger a recovery session?", ["No, it takes two in a row", "Yes, right away", "Yes, plus a deload"], "One bad day is noise. I wait for a pattern."),
        ],
      },
    ],
  },
  {
    id: "weights", title: "Picking weights",
    lessons: [
      {
        id: "first-weight", title: "Your first weight", pose: "thinking", concepts: ["picking-weight"],
        screens: [
          explain("pick", "New lift, your pick", "The first time you do a lift there's no history yet, so you pick the weight."),
          explain("aim", "Aim for the target", "Pick a weight you could lift for the target reps with the week's reps left to spare."),
          choice("which", "Target is 10 reps with 3 left. Which weight?", ["One you could lift about 13 times", "Your one-rep max", "The lightest one there"], "10 reps plus 3 in the tank is about 13 to failure."),
          explain("close", "Close is fine", "It doesn't need to be perfect. After this, I set the weights from what you log."),
        ],
      },
      {
        id: "counting-reps-left", title: "Counting reps left", pose: "thinking", concepts: ["reps-left"],
        screens: [
          explain("ask", "How many more?", "When you stop a set, ask: how many more clean reps could I do? That's reps left.", { kind: "reps", done: 8, left: 2 }),
          explain("tap", "Tap it once", "After each exercise's last set you tap your reps left. It steers next time's targets."),
          choice("count", "You stop at 8 and could do 2 more. Reps left?", ["2", "8", "10"], "Reps left counts what's still in the tank, not what you did.", { kind: "reps", done: 8, left: 2 }),
          choice("more", "You report more left than planned. Next time?", ["Targets climb more", "Targets drop", "No change"], "More in the tank means you can take a bigger step next time."),
        ],
      },
      {
        id: "rep-ranges", title: "Rep ranges", pose: "idle", concepts: [],
        screens: [
          explain("three", "Three ranges", "Each lift trains in one range for the whole plan: heavy 5 to 10, moderate 10 to 20, or light 20 to 30.", { kind: "ranges" }),
          explain("suits", "Suited to the lift", "Every range builds muscle when sets are hard. Raises and flyes never go heavy; deadlifts never go light."),
          choice("moderate", "Which range is moderate?", ["10 to 20", "5 to 10", "20 to 30"], "Moderate is 10 to 20. Heavy is 5 to 10, light is 20 to 30.", { kind: "ranges" }),
          choice("raises", "Which range do lateral raises never use?", ["Heavy", "Moderate", "Light"], "Raises and flyes go moderate or light. Heavy is rough on shoulders."),
        ],
      },
    ],
  },
  {
    id: "data", title: "Reading your data",
    lessons: [
      {
        id: "sets-per-muscle", title: "Sets per muscle", pose: "idle", concepts: [],
        screens: [
          explain("bars", "This week's sets", "Progress shows each muscle's sets this week, so you can see who's getting enough."),
          explain("yours", "Against your landmarks", "Here's one of your muscles this week, against its own landmarks.", { kind: "landmarks", marker: true }),
          tap("losing", "Tap the zone where a muscle slowly shrinks.", "zone", zone("below"), "Under Keep, a muscle slowly loses size. A set or two fixes it."),
          choice("biceps", "Biceps show 18 sets and their Limit is 18. Read it.", ["At the Limit, hold here", "Room for more", "Too few to grow"], "At the Limit. More sets would cost you recovery."),
        ],
      },
      {
        id: "your-lifts", title: "Your lifts", pose: "proud", concepts: [],
        screens: [
          explain("best", "Best sets", "Your lifts lists every exercise with its best set. Tap one to see its trend."),
          explain("max", "Estimated max", "I estimate your one-rep max from your best set, so you never have to test it.", { kind: "lift" }),
          choice("higher", "Which set shows more strength?", ["100 for 8", "100 for 5", "90 for 8"], "Same weight, more reps, more strength. 100 for 8 wins."),
          choice("trend", "A lift's trend line climbs. That means?", ["You're getting stronger", "You need a deload", "Your form slipped"], "A rising line is the whole point. Keep going."),
        ],
      },
      {
        id: "xp-streak", title: "Streak and XP", pose: "cheering", concepts: [],
        screens: [
          explain("streak", "Your streak", "Your streak grows each day you train, or check in on a rest day. Only a whole week off resets it."),
          explain("xp", "XP", "XP comes from sessions, hard sets, new bests, perfect weeks and lessons like this one.", { kind: "xp" }),
          choice("miss", "You miss a planned day. Your streak?", ["It holds, without growing", "It resets to zero", "It grows anyway"], "A missed day never adds, but only a whole week off resets it. A pass, earned every 7 streak days, marks the day saved."),
          choice("most", "Which earns the most XP?", ["A finished plan", "A hard set", "A lesson"], "Finishing a whole plan is the big one. Hard sets add up too."),
        ],
      },
    ],
  },
];

export const LESSONS: readonly Lesson[] = LEARN_UNITS.flatMap(u => u.lessons);
const BY_ID = new Map(LESSONS.map(l => [l.id, l]));
const UNIT_OF = new Map(LEARN_UNITS.flatMap(u => u.lessons.map(l => [l.id, u] as const)));

export const lessonById = (id: string): Lesson | undefined => BY_ID.get(id);
export const unitOf = (id: string): Unit | undefined => UNIT_OF.get(id);
export const lessonForConcept = (id: ConceptId): Lesson | undefined => LESSONS.find(l => l.concepts.includes(id));

// ---- Answers -----------------------------------------------------------------------------------------------------------

export type Answer = number | number[];

export const isCheck = (s: Screen): boolean => s.kind !== "explain";

/** `answer` is an option, zone or week index; for order checks, item indexes in the order tapped. */
export function isCorrect(s: Screen, answer: Answer): boolean {
  switch (s.kind) {
    case "explain": return true;
    case "choice": case "tap": return answer === s.answer;
    case "order": return Array.isArray(answer) && answer.length === s.items.length && answer.every((v, i) => v === i);
  }
}

function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}

/** A stable shuffle of `n` indexes that never leaves them in order (n > 1). */
export function stableShuffle(n: number, seed: string): number[] {
  const rand = seeded(seed);
  const out = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  if (n > 1 && out.every((v, i) => v === i)) out.push(out.shift()!);
  return out;
}

/** The order an order check's items start in. */
export const orderShuffle = (s: Extract<Screen, { kind: "order" }>): number[] => stableShuffle(s.items.length, s.id + s.items.join());
/** The order a choice check's options show in (the right answer is written first in the data). */
export const choiceShuffle = (s: Extract<Screen, { kind: "choice" }>): number[] => stableShuffle(s.options.length, s.id + s.prompt);

// ---- Path ----------------------------------------------------------------------------------------------------------------

/** done: finished. current: next in order. open: unlocked early by a tip Myo showed. locked: still ahead. */
export type NodeState = "done" | "current" | "open" | "locked";
export interface PathNode { lesson: Lesson; state: NodeState; recommended: boolean }
export interface PathUnit { unit: Unit; index: number; nodes: PathNode[]; done: number; total: number }
export interface LearnPath { units: PathUnit[]; current: Lesson | null; currentUnit: PathUnit | null; done: number; total: number }

/**
 * The path from what is stored: `learned` (finished lesson ids) and `tipsSeen` (concept ids of event tips Myo has
 * shown). Lessons unlock in order; a lesson whose tip Myo already showed is open early and recommended.
 */
export function learnPath(learned: readonly string[], tipsSeen: readonly string[]): LearnPath {
  const finished = new Set(learned.filter(id => BY_ID.has(id)));
  const tips = new Set(tipsSeen);
  const current = LESSONS.find(l => !finished.has(l.id)) ?? null;
  let passed = false;
  const units = LEARN_UNITS.map((unit, index): PathUnit => {
    const nodes = unit.lessons.map((lesson): PathNode => {
      const done = finished.has(lesson.id);
      const recommended = !done && lesson.concepts.some(c => tips.has(c));
      const isCurrent = lesson === current;
      const state: NodeState = done ? "done" : isCurrent ? "current" : passed && recommended ? "open" : passed ? "locked" : "open";
      if (isCurrent) passed = true;
      return { lesson, state, recommended };
    });
    return { unit, index, nodes, done: nodes.filter(n => n.state === "done").length, total: nodes.length };
  });
  const currentUnit = current ? units.find(u => u.unit.lessons.includes(current)) ?? null : null;
  return { units, current, currentUnit, done: finished.size, total: LESSONS.length };
}

/** Finished lesson ids that are real lessons, once each. Lesson XP counts these. */
export const finishedLessons = (learned: readonly string[]): string[] => [...new Set(learned.filter(id => BY_ID.has(id)))];

// ---- Lesson player ---------------------------------------------------------------------------------------------------

export interface PlayerState {
  /** screens: working through `queue`. retry-offer: done, with wrong answers to retry. done: the finish screen. */
  phase: "screens" | "retry-offer" | "done";
  /** Screen indexes to play this round. */
  queue: number[];
  pos: number;
  round: 1 | 2;
  /** Set once the current check is answered. */
  feedback: "right" | "wrong" | null;
  /** Screen indexes answered wrong in round 1. */
  wrong: number[];
  /** First-try score. */
  right: number;
  checks: number;
  /** 0 to 1, for the top bar. */
  progress: number;
}

export type PlayerAction = { type: "check"; answer: Answer } | { type: "continue" } | { type: "retry" } | { type: "finish" };

export function startPlayer(lesson: Lesson): PlayerState {
  return { phase: "screens", queue: lesson.screens.map((_, i) => i), pos: 0, round: 1, feedback: null, wrong: [], right: 0, checks: 0, progress: 0 };
}

const withProgress = (s: PlayerState): PlayerState =>
  ({ ...s, progress: s.phase !== "screens" ? 1 : (s.pos + (s.feedback ? 1 : 0)) / s.queue.length });

export function playerReducer(lesson: Lesson, s: PlayerState, action: PlayerAction): PlayerState {
  const screen = s.phase === "screens" ? lesson.screens[s.queue[s.pos]] : undefined;
  switch (action.type) {
    case "check": {
      if (!screen || !isCheck(screen) || s.feedback) return s;
      const right = isCorrect(screen, action.answer);
      const first = s.round === 1;
      return withProgress({
        ...s, feedback: right ? "right" : "wrong",
        right: s.right + (first && right ? 1 : 0), checks: s.checks + (first ? 1 : 0),
        wrong: first && !right ? [...s.wrong, s.queue[s.pos]] : s.wrong,
      });
    }
    case "continue": {
      if (!screen || (isCheck(screen) && !s.feedback)) return s;
      if (s.pos + 1 < s.queue.length) return withProgress({ ...s, pos: s.pos + 1, feedback: null });
      const phase = s.round === 1 && s.wrong.length > 0 ? "retry-offer" : "done";
      return withProgress({ ...s, phase, feedback: null });
    }
    case "retry":
      if (s.phase !== "retry-offer") return s;
      return withProgress({ ...s, phase: "screens", queue: [...s.wrong], pos: 0, round: 2, feedback: null });
    case "finish":
      return s.phase === "retry-offer" ? withProgress({ ...s, phase: "done" }) : s;
  }
}

/** The right answer, in words, for the calm "wrong" panel. */
export function rightAnswerText(s: Screen): string {
  switch (s.kind) {
    case "choice": return s.options[s.answer];
    case "tap": return s.target === "zone" ? ZONE_LABEL[ZONES[s.answer]] : `Week ${BLOCK_EXAMPLE[s.answer].week}`;
    case "order": return s.items.join(", ");
    case "explain": return "";
  }
}

// ---- Pop-up lessons --------------------------------------------------------------------------------------------------

/**
 * The tiny lesson that comes up on its own when a concept first matters: two or three steps of one short line each,
 * Ember on the first. Finishing or dismissing it saves it to the Learn path (progressSeen.lessons), where it can be
 * reread under Past tips; the full path lesson goes deeper.
 */
export const POP_STEPS: Record<ConceptId, string[]> = {
  "pain-pause": ["Your joint grumbled, so I paused this lift.", "Its weight and reps hold until it feels fine.", "Still hurts? Swap it for a lift that hits the same muscle."],
  soreness: ["Quick check-in before you train.", "Fresh earns more sets. Okay or Sore holds them.", "One honest tap per muscle."],
  "picking-weight": ["New lift, your pick.", "Choose a weight you could lift a few more times than the target.", "Close is fine. I take it from here."],
  "reps-left": ["How many more clean reps could you have done?", "That's reps left. Tap it after the last set.", "It steers next time's weight and reps."],
  stimulus: ["Week 1: rate effort and pump for each muscle.", "Barely felt it? More sets next week.", "Way too much? A set or two less."],
  overload: ["Your target went up.", "A bit more than last time is how muscle grows.", "Reps climb first, then the weight."],
  "down-sets": ["This set goes lighter.", "It keeps your reps in range as you tire.", "Still a hard set. Planned, not a step back."],
  keep: ["Keep is enough weekly sets to hold your muscle.", "Below it, size slowly slips."],
  grow: ["Grow is the fewest weekly sets that still build muscle.", "Plans start here and climb."],
  "sweet-spot": ["This muscle hit its Sweet spot.", "Most people grow best right here."],
  limit: ["This muscle is at its Limit.", "That's the most you can recover from, so its sets stop climbing."],
  deload: ["Deload next week.", "Fewer sets, fewer reps, lots left in the tank.", "Fatigue clears, the muscle stays."],
  "mesocycle-planning": ["Plan done. Nice work.", "Keep the lifts that grew you. Swap the ones that stalled.", "The next plan starts back at Grow."],
};
