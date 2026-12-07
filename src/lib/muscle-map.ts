import type { MuscleGroup } from "./training/types.ts";

// Geometry for the muscle map: an abstract front and back figure drawn in code on a 100 x 192 grid per view.
// Shapes marked `mirror` are drawn for the left side and reflected across x = 50. Original art, no anatomy assets.

export type MapView = "front" | "back";
export interface MapShape {
  view: MapView;
  d: string;
  mirror?: boolean;
}
export interface MuscleRegion extends MapShape {
  muscle: MuscleGroup;
}

export const MAP_WIDTH = 100;
export const MAP_HEIGHT = 192;

const ell = (cx: number, cy: number, rx: number, ry: number) =>
  `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
const rr = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;

/** The figure itself: head, neck, torso, forearms, hands, knees, shins. Never lit. */
const BODY = (view: MapView): MapShape[] => [
  { view, d: ell(50, 13, 8, 9.5) },
  { view, d: "M45 21L55 21L56.5 29L43.5 29Z" },
  { view, d: "M36 30Q50 27 64 30L66 50Q64.5 68 62.5 84L37.5 84Q35.5 68 34 50Z" },
  { view, d: "M37.5 82L62.5 82Q64 93 58 99L50 101L42 99Q36 93 37.5 82Z" },
  { view, d: "M22.5 63Q19 76 20 88Q22.5 90.5 25 88Q28.5 76 28.5 64.5Z", mirror: true },
  { view, d: ell(21.8, 93, 3.2, 4.5), mirror: true },
  { view, d: "M38 99Q34.5 110 35 125Q36 136 41 137Q46 136 47.5 125Q49 110 48.5 101Z", mirror: true },
  { view, d: ell(41.3, 139, 4.8, 4.2), mirror: true },
  { view, d: "M36.8 142Q35 160 37.5 178L36 185.5Q38 188.5 44 187.5L44.5 178Q46.6 160 45.6 142Z", mirror: true },
];

export const MAP_BODY: MapShape[] = [...BODY("front"), ...BODY("back")];

const delt = "M36 30.5Q28.5 30 25.8 37Q24.2 44 27 48.5Q31.5 44.5 35 41Q37.2 36 36 30.5Z";
const upperArm = "M26.2 49.5Q23 55.5 23.4 62Q25 65.5 28.2 64.2Q31.4 58 31.2 50.5Q29.2 47.4 26.2 49.5Z";

/** Every muscle group the app trains, placed on the view where it shows. A test checks none is missing. */
export const MUSCLE_MAP_REGIONS: MuscleRegion[] = [
  // Front
  { muscle: "Shoulders", view: "front", d: delt, mirror: true },
  { muscle: "Chest", view: "front", d: "M50 31.5L38.5 31.5Q35.4 33.5 35.4 40Q36.2 47 42 48.6Q47.8 49.2 50 46.6Z", mirror: true },
  { muscle: "Biceps", view: "front", d: upperArm, mirror: true },
  { muscle: "Abs", view: "front", d: rr(43.2, 51, 6.1, 8.6, 2.2), mirror: true },
  { muscle: "Abs", view: "front", d: rr(43.2, 61, 6.1, 8.6, 2.2), mirror: true },
  { muscle: "Abs", view: "front", d: rr(43.6, 71, 5.7, 10, 2.2), mirror: true },
  { muscle: "Quads", view: "front", d: "M38.8 100Q34.8 109 35.6 123Q36.8 133.5 41.2 134Q45.8 133.4 47.2 123.5Q48.6 111 48 102Q44 102.4 38.8 100Z", mirror: true },
  { muscle: "Calves", view: "front", d: "M36.6 146Q35 154 36.4 164Q38.4 160 38.8 152Q38.4 148 36.6 146Z", mirror: true },
  // Back
  { muscle: "Back", view: "back", d: "M50 27.5L44 28.5Q38.4 30 36.2 33.4Q35.2 42 37.2 52Q40.2 64 46 72L50 75L54 72Q59.8 64 62.8 52Q64.8 42 63.8 33.4Q61.6 30 56 28.5Z" },
  { muscle: "Shoulders", view: "back", d: delt, mirror: true },
  { muscle: "Triceps", view: "back", d: upperArm, mirror: true },
  { muscle: "Glutes", view: "back", d: "M50 84.5Q41 82.4 38.2 87.6Q36.4 95 39.4 100Q45 103 50 100.2Z", mirror: true },
  { muscle: "Hamstrings", view: "back", d: "M38.8 102Q35.2 112 36 125Q37.8 133.6 42 133.8Q46 132.4 47 124Q48.4 112 48 104Q44 104.6 38.8 102Z", mirror: true },
  { muscle: "Calves", view: "back", d: "M36.8 144Q34.4 152 35.8 162Q38.2 168 41.2 166Q44.2 160 44.6 152Q44.2 146 41.2 143.2Q38.8 142 36.8 144Z", mirror: true },
];

/** The spine line drawn over the back so it reads as a back at a glance. */
export const MAP_SPINE = "M50 30L50 74";
