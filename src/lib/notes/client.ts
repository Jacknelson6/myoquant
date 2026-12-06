import { supabase } from "../supabase";
import { NOTE_MAX_CHARS } from "./basics";
import type { MuscleGroup, NoteFlag } from "../training/types";

/** Asks the note-check function whether a workout note describes pain. Fails closed: any error or no session returns no flags. */
export async function checkWorkoutNote(note: string, muscles: MuscleGroup[]): Promise<NoteFlag[]> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return [];
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/myoquant-note-check`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "" },
      body: JSON.stringify({ note: note.trim().slice(0, NOTE_MAX_CHARS), muscles }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return [];
    const body = await res.json().catch(() => null) as { flags?: unknown } | null;
    if (!body || !Array.isArray(body.flags)) return [];
    // Re-validate: only known muscles with a numeric probability are kept.
    return body.flags.flatMap((f): NoteFlag[] => {
      const flag = f as Partial<NoteFlag> | null;
      return flag && flag.kind === "pain" && typeof flag.muscle === "string" && (muscles as string[]).includes(flag.muscle) && typeof flag.probability === "number"
        ? [{ muscle: flag.muscle, kind: "pain", probability: flag.probability }] : [];
    });
  } catch {
    return [];
  }
}
