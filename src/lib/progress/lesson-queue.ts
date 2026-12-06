// Lessons that come up on their own, one drawer at a time. A lesson is queued when its concept first matters (the
// curriculum trigger); it opens only while nothing else holds the screen (an open
// sheet, a full-screen lesson, a celebration). Plain module state, no React, so tests and any component can use it.

type Listener = () => void;

let queue: string[] = [];
let active: string | null = null;
let holds = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<Listener>();

/** Room for the previous drawer to slide out before the next one slides in. */
export const DRAWER_GAP_MS = 380;

/** What the drawer shows: the last lesson opened (kept while it slides out), whether it is open, and a run count. */
export interface DrawerState { id: string | null; open: boolean; run: number }
let drawer: DrawerState = { id: null, open: false, run: 0 };

const emit = () => {
  const next = active ? (drawer.open && drawer.id === active ? drawer : { id: active, open: true, run: drawer.run + 1 }) : { ...drawer, open: false };
  if (next.id !== drawer.id || next.open !== drawer.open || next.run !== drawer.run) drawer = next;
  for (const l of listeners) l();
};

function promote(delay: number) {
  if (timer) return;
  const run = () => {
    timer = null;
    if (active || holds > 0 || queue.length === 0) return;
    active = queue.shift()!;
    emit();
  };
  if (delay <= 0) run();
  else timer = setTimeout(run, delay);
}

/** Queue a lesson by id. A lesson already open or waiting is not queued twice. */
export function queueLesson(id: string, delay = DRAWER_GAP_MS): void {
  if (active === id || queue.includes(id)) return;
  queue = [...queue, id];
  emit();
  promote(delay);
}

/** Close the open drawer; the next queued lesson follows once the screen is free. */
export function closeActiveLesson(delay = DRAWER_GAP_MS): void {
  if (!active) return;
  active = null;
  emit();
  promote(delay);
}

/** Something else is on screen: hold queued drawers until the returned release is called. */
export function holdLessons(): () => void {
  holds++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds--;
    if (holds === 0) promote(DRAWER_GAP_MS);
  };
}

export const activeLesson = (): string | null => active;
export const drawerState = (): DrawerState => drawer;
export const queuedLessons = (): readonly string[] => queue;
export const lessonHolds = (): number => holds;

export function subscribeLessons(l: Listener): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** Tests and data wipes: forget everything queued. */
export function resetLessonQueue(): void {
  if (timer) clearTimeout(timer);
  timer = null; queue = []; active = null; holds = 0; drawer = { id: null, open: false, run: 0 };
  emit();
}
