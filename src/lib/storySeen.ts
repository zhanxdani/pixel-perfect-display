/*
 * Which categories of the phone's «stories» strip the visitor has opened
 * (docs/living-home.md, «Mobile»): { [categoryId]: ISO date } in
 * localStorage. Nothing in the database. Storage that is off (private mode,
 * blocked) simply means nothing is seen.
 */

const KEY = "tourricon:stories-seen:v1";
const DAY_MS = 24 * 60 * 60 * 1000;
/** An opened category counts as seen this long. */
export const SEEN_DAYS = 30;
/** A category whose newest tour is this fresh gets «Новое». */
export const NEW_DAYS = 14;
/** «Новое» on this many categories at most, the freshest. */
export const NEW_MAX = 3;

export type SeenStories = Record<string, string>;

/** The stored map, without entries older than SEEN_DAYS or that do not parse. */
export function readSeen(now = Date.now()): SeenStories {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: SeenStories = {};
    for (const [id, at] of Object.entries(raw as Record<string, unknown>)) {
      const t = typeof at === "string" ? Date.parse(at) : NaN;
      if (Number.isFinite(t) && now - t < SEEN_DAYS * DAY_MS) out[id] = at as string;
    }
    return out;
  } catch {
    return {};
  }
}

/** Notes that the category was opened now; old entries are dropped. The map written, or null. */
export function markSeen(categoryId: string, now = Date.now()): SeenStories | null {
  try {
    const next = { ...readSeen(now), [categoryId]: new Date(now).toISOString() };
    localStorage.setItem(KEY, JSON.stringify(next));
    return next;
  } catch {
    return null;
  }
}

/**
 * Seen: opened in the last SEEN_DAYS, and no tour published in the category
 * since then (a new tour brings the teal ring back).
 */
export function isSeen(
  seen: SeenStories,
  categoryId: string,
  latestPublishedAt: string | null | undefined,
  now = Date.now(),
): boolean {
  const at = seen[categoryId];
  const opened = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(opened) || now - opened >= SEEN_DAYS * DAY_MS) return false;
  const latest = latestPublishedAt ? Date.parse(latestPublishedAt) : NaN;
  return !Number.isFinite(latest) || latest <= opened;
}

/**
 * The categories that get «Новое»: a tour published in the last NEW_DAYS,
 * not seen, at most NEW_MAX — the freshest. No latest_published_at (the
 * database does not send it yet) — none.
 */
export function newStories(
  categories: readonly { id: string; latest_published_at?: string | null }[],
  seen: SeenStories,
  now = Date.now(),
): Set<string> {
  const fresh = categories
    .map((c) => ({ c, at: c.latest_published_at ? Date.parse(c.latest_published_at) : NaN }))
    .filter(
      ({ c, at }) =>
        Number.isFinite(at) &&
        now - at < NEW_DAYS * DAY_MS &&
        !isSeen(seen, c.id, c.latest_published_at, now),
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, NEW_MAX);
  return new Set(fresh.map(({ c }) => c.id));
}
