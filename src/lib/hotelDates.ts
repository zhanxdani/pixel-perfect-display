/** Calendar days of «Отели» as «YYYY-MM-DD»: no clock and no time zone in them. */

const DAY_MS = 86_400_000;

/** Midnight UTC of a real day; null for «2026-02-31» and anything else. */
function dayMs(iso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const ms = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== iso ? null : ms;
}

export function addDays(iso: string, plus: number): string {
  const ms = dayMs(iso);
  return ms === null ? iso : new Date(ms + plus * DAY_MS).toISOString().slice(0, 10);
}

/** The nights between two days; null when one of them is not a day. */
export function nightsBetween(from: string, to: string): number | null {
  const a = dayMs(from);
  const b = dayMs(to);
  return a === null || b === null ? null : Math.round((b - a) / DAY_MS);
}
