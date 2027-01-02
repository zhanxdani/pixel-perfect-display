/**
 * A tab opened before a new version of the site went out (docs/deploy.md,
 * «Старая вкладка после выкладки»). Every push to main replaces the site's
 * files and the old ones answer 404. A route component that does not load is
 * reloaded by TanStack Router itself (lazyRouteComponent, once); this covers
 * the rest: a stylesheet or another module Vite preloads (vite:preloadError)
 * and the «Обновить» of the error page. The page is reloaded once; a second
 * failure within 30 seconds (no network, a real fault) is left to the error
 * page, so nothing reloads in a loop.
 *
 * A failed preload reloads the page only when it looks like a new build: the
 * browser's words for a missing module, the device is online, and nothing
 * typed would be lost (health audit HA-0033). Vite sends the event for a
 * background preload and for a dropped connection too; then the page stays,
 * and a navigation that really fails ends at the error page with «Обновить».
 *
 * A part the page works without (the catalog's filter sheet, the form of a
 * request) is loaded with loadOptional — by usePagePart
 * (src/hooks/use-page-part.ts): its failure never reloads the page by itself.
 * Needed and still not there, it is for reloadForPart to take the page anew.
 */

const KEY = "tourricon:stale-build-reload";
const WINDOW_MS = 30_000;

/** The browsers' words for a module file that did not load. */
const STALE =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;

export const isStaleBuildError = (error: unknown): boolean =>
  STALE.test(error instanceof Error ? error.message : String(error ?? ""));

let underWay = false;

/** The page is being taken anew: what it shows meanwhile is not an error (PageError). */
export const isReloading = () => underWay;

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
  underWay = true;
  window.location.reload();
  return true;
}

/** Fields that hold a line of text (not a checkbox, a file or a button). */
const TEXT_INPUT = /^(?:text|search|email|tel|url|number|password|)$/i;

/**
 * Something typed that a reload would lose: a message being written, a form
 * being filled in. Any text area with text, or the field the person is in.
 */
export function hasUnsavedInput(doc: Document = document): boolean {
  for (const area of doc.querySelectorAll("textarea")) {
    if (area.value.trim() !== "") return true;
  }
  const active = doc.activeElement;
  if (active instanceof HTMLInputElement) {
    return TEXT_INPUT.test(active.type) && active.value.trim() !== "";
  }
  return active instanceof HTMLElement && active.isContentEditable;
}

let optional = 0;

/** Loads a part the page works without: a failure is the caller's, the page stays. */
export async function loadOptional<T>(load: () => Promise<T>): Promise<T> {
  optional++;
  try {
    return await load();
  } finally {
    optional--;
  }
}

/**
 * A part from loadOptional was asked for and did not come: the page is taken
 * anew when the site answers — the file went with an old build, or WebKit
 * remembers the failure and does not ask again. No answer — the page stays:
 * the browser's own error page would replace it. The answer may take seconds:
 * something typed meanwhile, or the part no longer `wanted` — the page stays
 * too. True — it reloads.
 */
export async function reloadForPart(wanted: () => boolean): Promise<boolean> {
  if (hasUnsavedInput()) return false;
  try {
    const answer = await fetch(window.location.href, {
      method: "HEAD",
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    return answer.ok && wanted() && !hasUnsavedInput() && reloadForNewBuild();
  } catch {
    return false;
  }
}

let watching = false;

/**
 * Vite reports a failed preload of a page's code: reload instead of breaking —
 * when it is a new build and nothing typed is lost.
 *
 * The event is not prevented: a prevented one makes the failed import() resolve
 * to nothing, and while the reload is on its way the router reads «component»
 * of it — the error page for a moment and a false TypeError in the error log.
 * The real failure is known to the router (it waits for the reload) and left
 * out of the log (src/lib/errorReport.ts).
 */
export function watchForNewBuild() {
  if (typeof window === "undefined" || watching) return;
  watching = true;
  window.addEventListener("vite:preloadError", (event) => {
    if (optional > 0) return;
    const error = (event as Event & { payload?: unknown }).payload;
    if (!isStaleBuildError(error)) return;
    if (window.navigator.onLine === false) return;
    if (hasUnsavedInput()) return;
    reloadForNewBuild();
  });
}
