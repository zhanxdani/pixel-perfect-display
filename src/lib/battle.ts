/*
 * «Батл областей» (docs/battle.md, supabase/migrations/20261207160000_cc_battle.sql):
 * the types and calls of the battle — get_battle (one read per view of
 * /battle, served from the server's short memory to guests), joining,
 * changing the region, leaving, the visibility, and the admin's seasons.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { dictionary, formatDate, formatNumberIn, type SiteLang } from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";
import { isBattleRegionCode, type BattleRegionCode } from "@/lib/battleMap";
import type { LeagueCode } from "@/lib/leagues";
import { isMissingFunction, rpc } from "@/lib/rpc";
import { serverCached } from "@/lib/serverCache";
import { loadSiteFlags, searchLangs } from "@/lib/siteFlags";
import type { LangText } from "@/lib/xp";

/** A region of the battle: the codes of battle_regions (src/lib/battleMap.ts). */
export type BattleRegion = BattleRegionCode;
export const isBattleRegion = isBattleRegionCode;

export type BattleSeasonStatus = "upcoming" | "active" | "finished";

export type BattleSeason = {
  id: string;
  names: LangText;
  starts_at: string;
  ends_at: string;
  status: BattleSeasonStatus;
};

export type BattleRegionScore = {
  code: BattleRegion;
  names: LangText;
  is_city: boolean;
  points: number;
  place: number;
  participants: number;
  /** Points per participant, rounded. */
  avg: number;
  /** Fewer than 3 participants: «Стань первым за …», not a zero. */
  few: boolean;
};

/** A row of «Лучшие». A hidden participant has no nick, league, avatar or city. */
export type BattleTopRow = {
  place: number;
  points: number;
  region: BattleRegion;
  me: boolean;
  hidden: boolean;
  nick: string | null;
  avatar_url: string | null;
  league: LeagueCode | null;
  city: string | null;
};

export type BattleMe =
  | {
      joined: true;
      region: BattleRegion;
      city: string | null;
      show_city: boolean;
      show_in_ranking: boolean;
      joined_at: string;
      banned_until: string | null;
      can_change_region: boolean;
      /** In the season shown, for the current region. */
      points: number;
      region_place: number | null;
    }
  | {
      joined: false;
      has_nick: boolean;
      banned_until: string | null;
      /** The region of one who left. */
      left_region: BattleRegion | null;
    };

export type BattleOpen = {
  open: true;
  season: BattleSeason | null;
  /** Started seasons, newest first. */
  seasons: BattleSeason[];
  next: Omit<BattleSeason, "status"> | null;
  /** The winning region of a finished season. */
  winner: BattleRegion | null;
  top_per_region: number;
  /** In place order. */
  regions: BattleRegionScore[];
  region: BattleRegion | null;
  top: BattleTopRow[];
  me: BattleMe | null;
};

export type Battle = BattleOpen | { open: false };

/** The battle with the flag off, or before the migration is applied. */
export const CLOSED_BATTLE: Battle = { open: false };

/** One read; a missing function (the migration not applied yet) reads as closed. */
export async function fetchBattle(
  season: string | null = null,
  region: BattleRegion | null = null,
): Promise<Battle> {
  try {
    const data = await rpc<Battle | null>("get_battle", {
      p_season_id: season,
      p_region: region,
    });
    return data ?? CLOSED_BATTLE;
  } catch (error) {
    if (isMissingFunction(error)) return CLOSED_BATTLE;
    throw error;
  }
}

/**
 * The guest's view, read on the server for the page and its link preview:
 * through the server's short memory (src/lib/serverCache.ts, up to 60 s),
 * so many visitors in a row cost one read.
 */
export function fetchBattleForGuest(
  season: string | null,
  region: BattleRegion | null,
): Promise<Battle> {
  // A past season (?season=<id>) is read directly: any well-formed id is a
  // valid address, and a cache entry per made-up id would push the pages'
  // entries out of the server's small memory.
  if (season) return fetchBattle(season, region);
  return serverCached(`battle::${region ?? ""}`, () => fetchBattle(null, region));
}

export const battleKey = (uid: string | null, season: string | null, region: string | null) =>
  ["battle", uid ?? "guest", season ?? "", region ?? ""] as const;

/**
 * The page's data. A guest starts from what the server read (no second
 * read); a signed-in person reads his own view once, with «me».
 */
export function useBattle(
  uid: string | null,
  season: string | null,
  region: BattleRegion | null,
  initial: Battle | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: battleKey(uid, season, region),
    queryFn: () => fetchBattle(season, region),
    initialData: uid ? undefined : initial,
    enabled,
    staleTime: 60_000,
  });
}

/** What the home page says of a participant: «Ты за Нарын · мой вклад 240 очков». */
export type MyBattleRegion = { region: BattleRegion; points: number };

/**
 * The person's own region and points of the season (my_battle_region), without
 * the rest of get_battle: every region and the best fifty people. Null — not
 * in the battle, or a database that does not know the function yet.
 */
export function useMyBattleRegion(uid: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ["battle", uid, "region"] as const,
    queryFn: async () => {
      try {
        return await rpc<MyBattleRegion | null>("my_battle_region");
      } catch (error) {
        if (isMissingFunction(error)) return null;
        throw error;
      }
    },
    enabled: enabled && !!uid,
    staleTime: 60_000,
  });
}

function useBattleMutation<A>(call: (args: A) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: call,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["battle"] }),
  });
}

export type JoinArgs = {
  region: BattleRegion;
  city: string;
  showCity: boolean;
  showInRanking: boolean;
};

export const useJoinBattle = () =>
  useBattleMutation((a: JoinArgs) =>
    rpc("battle_join", {
      p_region: a.region,
      p_city: a.city.trim() || null,
      p_show_city: a.showCity,
      p_show_in_ranking: a.showInRanking,
    }),
  );

export const useChangeBattleRegion = () =>
  useBattleMutation((region: BattleRegion) => rpc("battle_change_region", { p_region: region }));

export const useLeaveBattle = () => useBattleMutation(() => rpc("battle_leave"));

export const useBattleVisibility = () =>
  useBattleMutation((a: { showCity?: boolean; showInRanking?: boolean }) =>
    rpc("battle_update_visibility", {
      p_show_city: a.showCity ?? null,
      p_show_in_ranking: a.showInRanking ?? null,
    }),
  );

/* ---------------- Helpers of the page ---------------- */

export const regionName = (r: { names: LangText }, lang: SiteLang) => r.names[lang] || r.names.ru;

/**
 * The region after «за» («Стань первым за …», «Я за …»): Russian wants the
 * accusative — «Нарынскую область»; «Бишкек» and «Ош (город)» stay as they are.
 * English and Kyrgyz take the name as it is.
 */
export const regionNameFor = (r: { names: LangText }, lang: SiteLang) => {
  const name = regionName(r, lang);
  return lang === "ru" ? name.replace(/ая область$/, "ую область") : name;
};

export const seasonName = (s: { names: LangText }, lang: SiteLang) => s.names[lang] || s.names.ru;

/** 12 840 → «12,8К» / "12.8k": a label on the map is a few characters. */
export function shortPoints(lang: SiteLang, n: number, kilo: string): string {
  if (n < 1000) return formatNumberIn(lang, n);
  const v = n < 10_000 ? Math.floor(n / 100) / 10 : Math.floor(n / 1000);
  return kilo.split("{n}").join(formatNumberIn(lang, v));
}

/** A database error of the battle in a language (codes: src/i18n/errors.ts). */
export function battleError(error: unknown, lang: SiteLang): string {
  const t = dictionary(lang).battle;
  return dbErrorMessage(error, lang, t.errors, t.failedAction);
}

/** Whole days left until the end (0 on the last day). */
/**
 * A date of the battle — a season's start or end, a ban's end — as it is in
 * Bishkek: «1 марта 2027», wherever the page is drawn or read (seasons start
 * at midnight in Bishkek, 18:00 UTC the day before).
 */
export function battleDate(lang: SiteLang, iso: string): string {
  return formatDate(lang, new Date(iso), {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Bishkek",
  }).replace(/\s?г\.$/, "");
}

/**
 * Whole days to the season's end, as the countdown counts them (BattleCountdown:
 * «12 дней 06 часов» is 12): the line «осталось 12 дней» and the clock next to
 * it never differ. Less than a day — 0: «последний день».
 */
export function daysLeft(endsAt: string, now = Date.now()): number {
  return Math.max(0, Math.floor((Date.parse(endsAt) - now) / 86_400_000));
}

/** The leading region of a season with points, or null. */
export function leader(b: BattleOpen): BattleRegionScore | null {
  const first = b.regions.find((r) => r.place === 1);
  return first && first.points > 0 ? first : null;
}

/* ---------------- Admin: seasons (/admin/xp/seasons) ---------------- */

export type AdminSeason = BattleSeason & {
  closed_at: string | null;
  /** Until when the result can be recounted (7 days after the end). */
  recalc_until: string | null;
  participants: number;
  results: {
    region: BattleRegion;
    names: LangText;
    place: number;
    points: number;
    participants: number;
  }[];
};

export const adminSeasonsKey = ["admin-battle-seasons"] as const;

export function useAdminSeasons() {
  return useQuery({
    queryKey: adminSeasonsKey,
    queryFn: () => rpc<AdminSeason[]>("admin_battle_seasons"),
  });
}

export type SeasonDraft = {
  id: string | null;
  names: LangText;
  startsAt: string;
  endsAt: string;
};

export function useSaveSeason() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (d: SeasonDraft) =>
      rpc<string>("admin_battle_save_season", {
        p_id: d.id,
        p_names: d.names,
        p_starts_at: d.startsAt,
        p_ends_at: d.endsAt,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: adminSeasonsKey });
      void qc.invalidateQueries({ queryKey: ["battle"] });
    },
  });
}

export function useRecalcSeason() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => rpc("admin_battle_recalc_season", { p_season: id }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: adminSeasonsKey });
      void qc.invalidateQueries({ queryKey: ["battle"] });
    },
  });
}

/**
 * The first day of the quarter after `from`, at midnight in Bishkek (UTC+6,
 * no summer time), as an ISO moment: the default start of a new season.
 */
export function nextQuarterStart(from = new Date()): Date {
  const bishkek = new Date(from.getTime() + 6 * 3_600_000);
  const y = bishkek.getUTCFullYear();
  const q = Math.floor(bishkek.getUTCMonth() / 3) + 1;
  return new Date(Date.UTC(y, q * 3, 1) - 6 * 3_600_000);
}

/** «2027-03-01» (a date in Bishkek) → the moment of its midnight there. */
export function bishkekMidnight(date: string): string {
  return new Date(`${date}T00:00:00+06:00`).toISOString();
}

/** The moment → its date in Bishkek, «2027-03-01». */
export function bishkekDate(iso: string): string {
  return new Date(Date.parse(iso) + 6 * 3_600_000).toISOString().slice(0, 10);
}

/* ---------------- The route /battle ---------------- */

export type BattleSearch = { season?: string; region?: BattleRegion };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ?season=<id>&region=<code>: anything else is dropped. */
export function validateBattleSearch(search: Record<string, unknown>): BattleSearch {
  const season = search["season"];
  const region = search["region"];
  return {
    ...(typeof season === "string" && UUID.test(season) ? { season } : {}),
    ...(isBattleRegionCode(region) ? { region } : {}),
  };
}

/**
 * The guest's view, read on the server only (for the page drawn there and its
 * link preview). In the browser the page reads its own view once: a second
 * read here would be a second query per view. The languages of the flag
 * «battle» are for battleHead (src/lib/pageSeo.ts).
 */
export async function loadBattle(
  deps: BattleSearch,
  queryClient?: QueryClient,
): Promise<{ battle: Battle | undefined; langs: readonly SiteLang[] }> {
  const [flags, battle] = await Promise.all([
    loadSiteFlags(queryClient),
    typeof document === "undefined"
      ? fetchBattleForGuest(deps.season ?? null, deps.region ?? null).catch(() => undefined)
      : undefined,
  ]);
  return { battle, langs: searchLangs(flags, "battle") };
}
