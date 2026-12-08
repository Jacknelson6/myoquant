// The app's route map, one place for the nav, the layout and the back button.

/** The five tabs: the bottom nav on phones, the side nav on desktop. */
export const TAB_ROUTES = ["/dashboard", "/mesocycle", "/workout", "/progress", "/settings"] as const;

/** Sub pages outside a tab's path, and the tab they belong to (back goes there, that tab stays lit). */
export const SUB_PAGE_PARENT: Record<string, string> = {
  "/exercises": "/mesocycle",
  "/streak": "/dashboard",
};

/** Drops a trailing slash so "/streak/" and "/streak" compare equal (the static export serves both). */
export function normalizePath(path: string | null | undefined): string {
  if (!path) return "/";
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

/** True on every route that gets the app chrome (nav, centred column). */
export function isAppRoute(path: string | null | undefined): boolean {
  const p = normalizePath(path);
  return TAB_ROUTES.some((r) => p === r || p.startsWith(`${r}/`)) || p in SUB_PAGE_PARENT;
}

/** The tab a path lights up. */
export function tabFor(path: string | null | undefined): string | undefined {
  const p = normalizePath(path);
  return SUB_PAGE_PARENT[p] ?? TAB_ROUTES.find((r) => p === r || p.startsWith(`${r}/`));
}

let previous: string | null = null;
let current: string | null = null;

/** Called on every route change (MainContent), so back can tell an in-app visit from a deep link. */
export function trackPath(path: string | null | undefined): void {
  const p = normalizePath(path);
  if (p === current) return;
  previous = current;
  current = p;
}

/** The page the lifter was on before this one, inside the app; null after a cold open or deep link. */
export function previousPath(): string | null {
  return previous;
}
