import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The type scale names sizes tailwind-merge does not know (globals.css), so it would read
// `text-title` as a colour and drop it beside `text-foreground`. Teach it the names.
const twMerge = extendTailwindMerge({
  extend: { theme: { text: ["3xs", "2xs", "md", "title", "display", "display-lg", "display-xl", "hero"] } },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
