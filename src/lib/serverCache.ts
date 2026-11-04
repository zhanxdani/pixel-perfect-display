/**
 * Public reads shared by the page renders of one server process
 * (docs/seo.md, «Ответ сервера»).
 *
 * On the hosting every read from the page's server to Supabase is a round
 * trip of 0.3–1 s, so the home page and the catalog waited for six and three
 * of them on every visit. A server process (a warm Worker isolate) serves many
 * visits in a row: what it read a moment ago for one visitor is served to the
 * next one without asking Supabase again.
 *
 * Only for data that is the same for every visitor (the server's Supabase
 * client is anonymous). Fresh for FRESH_MS: served as is. Up to MAX_AGE_MS
 * (the minute the hero, the feed and the marks are kept anyway, docs/living-home.md):
 * served at once and read again in the background for the next visitor.
 * Older or missing: read now. A failed read is not kept. Every caller gets
 * its own copy, so nobody changes another visitor's data.
 *
 * Off in the browser (react-query keeps its own copy) and in development
 * (e2e change the data and expect the next page to show it).
 *
 * Pending reads are not shared between requests: a Worker may not settle one
 * request's promise from another request.
 */

export const SERVER_CACHE_FRESH_MS = 20_000;
export const SERVER_CACHE_MAX_AGE_MS = 60_000;
/** A background read that has not finished by then is given up on (the request that ran it may be gone). */
const REFRESH_GIVE_UP_MS = 10_000;
const MAX_ENTRIES = 64;

type Entry = { value: unknown; at: number; refreshingSince: number | null };

const entries = new Map<string, Entry>();

function enabled(): boolean {
  if (typeof window !== "undefined") return false;
  if (import.meta.env.DEV) return false;
  return process.env["SERVER_CACHE"] !== "off";
}

function store(key: string, value: unknown, now: number) {
  entries.delete(key);
  entries.set(key, { value: structuredClone(value), at: now, refreshingSince: null });
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

/** `read()` through the server's short memory; see the top of this file. */
export async function serverCached<T>(
  key: string,
  read: () => Promise<T>,
  now: () => number = Date.now,
): Promise<T> {
  if (!enabled()) return read();
  const hit = entries.get(key);
  const age = hit ? now() - hit.at : Number.POSITIVE_INFINITY;
  if (hit && age < SERVER_CACHE_FRESH_MS) return structuredClone(hit.value) as T;
  if (hit && age < SERVER_CACHE_MAX_AGE_MS) {
    const since = hit.refreshingSince;
    if (since === null || now() - since > REFRESH_GIVE_UP_MS) {
      hit.refreshingSince = now();
      read().then(
        (value) => store(key, value, now()),
        () => {
          hit.refreshingSince = null;
        },
      );
    }
    return structuredClone(hit.value) as T;
  }
  const value = await read();
  store(key, value, now());
  return value;
}

/** For tests: forget everything. */
export function clearServerCache() {
  entries.clear();
}
