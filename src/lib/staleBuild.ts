/**
 * A tab opened before a new version of the site went out (docs/deploy.md,
 * «Старая вкладка после выкладки»). Every push to main replaces the site's
 * files and the old ones answer 404. A route component that does not load is
 * reloaded by TanStack Router itself (lazyRouteComponent, once); this covers
 * the rest: a stylesheet or another module Vite preloads (vite:preloadError)
 * and the «Обновить» of the error page. The page is reloaded once; a second
 * failure within 30 seconds (no network, a real fault) is left to the error
 * page, so nothing reloads in a loop.
 */

const KEY = "tourricon:stale-build-reload";
const WINDOW_MS = 30_000;

/** The browsers' words for a module file that did not load. */
const STALE =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;

export const isStaleBuildError = (error: unknown): boolean =>
  STALE.test(error instanceof Error ? error.message : String(error ?? ""));

/** Reloads the page unless it was just reloaded for this; true — it reloads. */
export function reloadForNewBuild(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const last = Number(window.sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < WINDOW_MS) return false;
    window.sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // No session storage: no way to tell a loop, so no reload.
    return false;
  }
  window.location.reload();
  return true;
}

let watching = false;

/** Vite reports a failed preload of a page's code: reload instead of breaking. */
export function watchForNewBuild() {
  if (typeof window === "undefined" || watching) return;
  watching = true;
  window.addEventListener("vite:preloadError", (event) => {
    if (reloadForNewBuild()) event.preventDefault();
  });
}
