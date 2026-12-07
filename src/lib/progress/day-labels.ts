// How a streak day reads to a screen reader: one wording for the week row, the streak page and the calendar.
import type { DayState } from "./engine.ts";

export const DAY_STATE_LABEL: Record<DayState, string> = {
  trained: "trained",
  checkedIn: "rest day, checked in",
  rest: "rest day",
  missed: "missed",
  passed: "missed, covered by a streak save",
  planned: "training planned",
};
