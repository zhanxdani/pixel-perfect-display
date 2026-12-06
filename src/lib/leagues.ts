/**
 * Leagues of the traveller XP (docs/xp-components.md; spec «Опыт, лиги…»,
 * section 6): the codes, the default thresholds and the maths the badge, the
 * progress line, the share pictures and the battle use.
 *
 * The one definition of LeagueCode: src/lib/xp.ts (task 1) imports it from here.
 * No imports on purpose — the e2e specs load this file in Node.
 */

export const LEAGUE_CODES = ["bronze", "silver", "gold", "platinum", "diamond", "legend"] as const;

export type LeagueCode = (typeof LEAGUE_CODES)[number];

/** One league as the catalog (`xp_leagues`) gives it: the admin may change the thresholds. */
export type LeagueDef = { code: LeagueCode; sort: number; threshold: number };

/** The leagues of spec section 6, until the catalog from the database is loaded. */
export const DEFAULT_LEAGUES: readonly LeagueDef[] = [
  { code: "bronze", sort: 1, threshold: 0 },
  { code: "silver", sort: 2, threshold: 300 },
  { code: "gold", sort: 3, threshold: 1000 },
  { code: "platinum", sort: 4, threshold: 2500 },
  { code: "diamond", sort: 5, threshold: 5000 },
  { code: "legend", sort: 6, threshold: 10000 },
];

export const isLeagueCode = (v: unknown): v is LeagueCode =>
  typeof v === "string" && (LEAGUE_CODES as readonly string[]).includes(v);

/** Sorted by threshold; an empty list (the catalog still loading) stands for DEFAULT_LEAGUES. */
function ordered(leagues: readonly LeagueDef[]): LeagueDef[] {
  const list = leagues.length > 0 ? leagues : DEFAULT_LEAGUES;
  return [...list].sort((a, b) => a.threshold - b.threshold || a.sort - b.sort);
}

/**
 * The league of a total: the highest one whose threshold it reached; never
 * below the first. Pass the catalog's leagues — the admin may move thresholds.
 */
export function leagueFor(total: number, leagues: readonly LeagueDef[]): LeagueDef {
  const list = ordered(leagues);
  let current = list[0]!;
  for (const l of list) if (total >= l.threshold) current = l;
  return current;
}

/**
 * Where a total stands: its league, the next one, XP left to it and the share
 * of the way (0…1). The last league has `next = null`, `toNext = 0`, `ratio = 1`.
 */
export function leagueProgress(
  total: number,
  leagues: readonly LeagueDef[],
): { current: LeagueDef; next: LeagueDef | null; toNext: number; ratio: number } {
  const list = ordered(leagues);
  const current = leagueFor(total, list);
  const next = list[list.indexOf(current) + 1] ?? null;
  if (!next) return { current, next: null, toNext: 0, ratio: 1 };
  const have = Number.isFinite(total) ? Math.max(total, current.threshold) : current.threshold;
  const span = next.threshold - current.threshold;
  return {
    current,
    next,
    toNext: next.threshold - have,
    ratio: span > 0 ? Math.min(1, Math.max(0, (have - current.threshold) / span)) : 1,
  };
}

/** The league's color token (styles.css): the badge's background and the frame's ring. */
export const leagueColorVar = (code: LeagueCode): string => `var(--league-${code})`;

/** The text color on the league's color: AA (≥ 4.5:1) in both themes. */
export const leagueFgVar = (code: LeagueCode): string => `var(--league-${code}-fg)`;

/**
 * The league's edge: a thin line around the frame's ring and the progress
 * fill, ≥ 3:1 against the page in both themes, so pale silver and platinum
 * stay visible (gold for «Легенда Тянь-Шаня»).
 */
export const leagueEdgeVar = (code: LeagueCode): string => `var(--league-${code}-edge)`;

/**
 * The league's colors as the page has them now, for a canvas (share pictures):
 * `fillStyle` takes no var(). Read from `el` (a `.dark` container gives the dark ones).
 */
export function resolveLeagueColors(
  code: LeagueCode,
  el: Element = document.documentElement,
): { bg: string; fg: string; edge: string } {
  const cs = getComputedStyle(el);
  const read = (name: string) => cs.getPropertyValue(name).trim();
  return {
    bg: read(`--league-${code}`),
    fg: read(`--league-${code}-fg`),
    edge: read(`--league-${code}-edge`),
  };
}

/**
 * Whether a league is `min` or above, by the catalog's order: «скидки от
 * Золота», «Опытный турист» (Золото+, spec 6 and 10.3).
 */
export function leagueAtLeast(
  code: LeagueCode,
  min: LeagueCode,
  leagues: readonly LeagueDef[],
): boolean {
  const list = ordered(leagues);
  const rank = (c: LeagueCode) => list.findIndex((l) => l.code === c);
  return rank(code) >= 0 && rank(code) >= rank(min);
}

/** The league from which a traveller is «Опытный турист» (spec 6, 10.3). */
export const EXPERIENCED_FROM: LeagueCode = "gold";

/** Rarity of an achievement (spec section 7). */
export const ACHIEVEMENT_RARITIES = ["common", "rare", "epic", "legendary"] as const;
export type AchievementRarity = (typeof ACHIEVEMENT_RARITIES)[number];

/** The rarity's color token (styles.css): the achievement badge's icon and ring. */
export const rarityColorVar = (rarity: AchievementRarity): string => `var(--rarity-${rarity})`;

/**
 * The starting set of achievements (spec section 7), each with its icon in
 * src/components/xp/achievementIcons.tsx. A code the catalog adds later gets
 * the generic medal until it has an icon of its own.
 */
export const ACHIEVEMENT_CODES = [
  "first_tour",
  "tours_5",
  "tours_20",
  "regions_3",
  "regions_all",
  "issyk_kul",
  "son_kul",
  "alt_3000",
  "alt_4000",
  "alt_5000",
  "lenin_peak",
  "winter",
  "tent",
  "reviewer",
  "photographer",
  "champion",
  "inviter",
  "group_leader",
  "battle_join",
  "season_top10",
  "season_champion",
  "region_winner",
  "pioneer",
  "legend",
] as const;
export type AchievementCode = (typeof ACHIEVEMENT_CODES)[number];
