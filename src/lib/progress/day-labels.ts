// How a streak day reads to a screen reader: one wording for the week row, the streak page and the calendar.
import type { DayState } from "./engine.ts";

export const DAY_STATE_LABEL: Record<DayState, string> = {
  trained: "trained",
  bonus: "trained, a bonus day",
  checkedIn: "rest day, checked in",
  rest: "rest day",
  excused: "day off",
  missed: "missed",
  passed: "missed, covered by a streak save",
  planned: "training planned",
};
