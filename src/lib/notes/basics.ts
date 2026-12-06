// The zod-free parts of note checking. The store (loaded on every page) imports these, so they must not pull in zod.

export const NOTE_MAX_CHARS = 2000;

/** Notes shorter than 3 non-space characters are not worth checking for pain or injury. */
export function shouldCheckNote(note: string | undefined): boolean {
  return (note ?? "").replace(/\s/g, "").length >= 3;
}
