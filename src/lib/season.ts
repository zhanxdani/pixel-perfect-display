/**
 * «Лучший сезон» of a tour (docs/weather.md, docs/tour-wizard.md): the months
 * the organizer ticked (tours.season_months), or — when none — the default of
 * the kind of tour below.
 *
 * The defaults agree with the ram's seasons (PACK_SEASONS and seasonNow() in
 * src/components/kochkor/kochkor.ts: summer June–August, winter December–
 * February, spring and autumn between) and with its «Когда лучше ехать»
 * answers (ram.season.places): snow — December to March, hikes, mountains and
 * horses — June to September (the high trails and the yurt camps), roads —
 * May to October, the city — spring to autumn.
 */

export const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

/** Kinds of tour (categories.slug) and their months, the first that matches wins. */
export const SEASON_DEFAULTS: readonly { slugs: readonly string[]; months: readonly number[] }[] = [
  // Snow first: a winter hike is a winter tour.
  { slugs: ["type-snow", "winter-tours", "winter", "ski"], months: [12, 1, 2, 3] },
  {
    slugs: [
      "hiking",
      "trekking",
      "mountain-tours",
      "horseback-tours",
      "horse-tours",
      "horse",
      "horseback",
      "type-air",
    ],
    months: [6, 7, 8, 9],
  },
  {
    slugs: [
      "road-trips",
      "type-moto",
      "type-bike",
      "jeep-tours",
      "jeep",
      "auto-tours",
      "type-nomad-home",
      "nomad-life",
      "ethno",
      "culture",
    ],
    months: [5, 6, 7, 8, 9, 10],
  },
  { slugs: ["city-tours", "city", "excursions"], months: [4, 5, 6, 7, 8, 9, 10] },
];

/** Any other kind: the country's main season. */
export const SEASON_FALLBACK: readonly number[] = [5, 6, 7, 8, 9];

/** The default months of a tour by its kinds (category slugs). */
export function defaultSeasonMonths(slugs: readonly (string | undefined)[]): number[] {
  const set = new Set(slugs.filter(Boolean));
  const hit = SEASON_DEFAULTS.find((d) => d.slugs.some((s) => set.has(s)));
  return [...(hit?.months ?? SEASON_FALLBACK)];
}

/** Months 1–12, sorted, once each — what set_tour_season keeps. */
export function normalizeMonths(months: readonly number[] | null | undefined): number[] {
  return [...new Set((months ?? []).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].sort(
    (a, b) => a - b,
  );
}

/** The tour's months: its own, else the default of its kind. */
export function tourSeasonMonths(
  own: readonly number[] | null | undefined,
  slugs: readonly (string | undefined)[],
): { months: number[]; own: boolean } {
  const kept = normalizeMonths(own);
  return kept.length
    ? { months: kept, own: true }
    : { months: defaultSeasonMonths(slugs), own: false };
}

/** The month (1–12) in Bishkek now. */
export const bishkekMonth = (now: Date = new Date()) =>
  new Date(now.getTime() + 6 * 3600_000).getUTCMonth() + 1;

/**
 * The months as runs, across the new year too: [6, 7, 8, 9] → [[6, 9]],
 * [1, 2, 3, 12] → [[12, 3]], all twelve → [[1, 12]].
 */
export function monthRuns(months: readonly number[]): [number, number][] {
  const set = new Set(normalizeMonths(months));
  if (set.size === 0) return [];
  if (set.size === 12) return [[1, 12]];
  // Start right after a month that is not in the season: no run is cut in two.
  const gap = MONTHS.find((m) => !set.has(m))!;
  const runs: [number, number][] = [];
  for (let i = 1; i <= 12; i++) {
    const m = ((gap - 1 + i) % 12) + 1;
    if (!set.has(m)) continue;
    const last = runs[runs.length - 1];
    const prev = ((m + 10) % 12) + 1;
    if (last && last[1] === prev) last[1] = m;
    else runs.push([m, m]);
  }
  return runs;
}

/** «июн–сен», «дек–мар, июл»: the runs with the given month names. */
export const monthsText = (months: readonly number[], names: readonly string[]) =>
  monthRuns(months)
    .map(([a, b]) => (a === b ? names[a - 1] : `${names[a - 1]}–${names[b - 1]}`))
    .join(", ");
