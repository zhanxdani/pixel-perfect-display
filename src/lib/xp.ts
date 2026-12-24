/*
 * Experience (XP), leagues and achievements of a traveller: the types and the
 * reads of the database's core (docs/xp.md,
 * supabase/migrations/20261206100000_cc_xp_core.sql). The ledger of points is
 * never read here: only the staff see it (staff_xp_ledger).
 *
 * Every read is soft: before the owner applies the migration the function is
 * missing, and the read answers null, so a page keeps working without XP.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { localePath, type SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import type { AchievementRarity, LeagueCode, LeagueDef } from "@/lib/leagues";
import { isMissingFunction, rpc } from "@/lib/rpc";
import { absolute } from "@/lib/seo";
import { useFlag } from "@/lib/siteFlags";

// One definition of the league codes and rarities: src/lib/leagues.ts (task 4).
export { LEAGUE_CODES } from "@/lib/leagues";
export type { AchievementRarity, LeagueCode } from "@/lib/leagues";

/** A text in the three languages of the site. */
export type LangText = Record<SiteLang, string>;

export type XpLeague = {
  code: LeagueCode;
  /** The total of experience from which the league starts. */
  threshold: number;
  /** The CSS custom property of its colour, e.g. «--league-gold». */
  color_token: string;
  names: LangText;
  perks: {
    esim_percent: number;
    organizer_discounts: boolean;
    experienced_badge: boolean;
    special_frame: boolean;
  };
};

export type XpAchievement = {
  code: string;
  bonus: number;
  rarity: AchievementRarity;
  names: LangText;
  /** The condition, shown under a badge not unlocked yet. */
  descriptions: LangText;
  /** The text of «Поделиться»; {region} and {season} are filled in. */
  share_texts: LangText;
};

export type XpRule = {
  code: string;
  amount: number;
  /** earn — «Как заработать опыт»; claim — a hike claim by its altitude or kind. */
  kind: "earn" | "claim";
  params: Record<string, unknown>;
};

/** get_xp_catalog(): for everyone, guests too. */
export type XpCatalog = {
  leagues: XpLeague[];
  /** Switched-on achievements only. */
  achievements: XpAchievement[];
  rules: XpRule[];
};

export type UnlockedAchievement = { code: string; unlocked_at: string };

export type XpEventKind =
  | "league_up"
  | "league_down"
  | "achievement_unlocked"
  | "claim_decided"
  | "season_result"
  | `battle_${string}`;

export type XpEvent = {
  id: number;
  kind: XpEventKind;
  payload: Record<string, unknown>;
  created_at: string;
};

/**
 * The events the congratulation (LeagueUpDialog) is about. The others in
 * unseen_events — decisions on claims, a season's result — are shown on their
 * own pages and never marked seen: no reason to load the dialog.
 */
export const CONGRATS_KINDS: ReadonlySet<XpEventKind> = new Set([
  "league_up",
  "league_down",
  "achievement_unlocked",
]);

/** get_my_xp(): the signed-in traveller's own experience. */
export type MyXp = {
  total: number;
  league: LeagueCode;
  /** The threshold of the current league. */
  threshold: number;
  /** null in the top league. */
  next_league: LeagueCode | null;
  next_threshold: number | null;
  achievements: UnlockedAchievement[];
  /** Not seen yet (mark_xp_events_seen), quiet ones left out. */
  unseen_events: XpEvent[];
};

/**
 * get_traveller_xp(): another person's experience as the profile shows it.
 * `achievements` is missing when the section «Достижения» is closed to the
 * viewer.
 */
export type TravellerXp = {
  user_id: string;
  total: number;
  league: LeagueCode;
  achievements?: UnlockedAchievement[];
};

async function soft<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (isMissingFunction(error)) return null;
    throw error;
  }
}

/** The own experience; null before the migration. */
export function fetchMyXp(): Promise<MyXp | null> {
  return soft(() => rpc<MyXp>("get_my_xp"));
}

/** Another person's experience; null when it is not visible (or before the migration). */
export function fetchTravellerXp(userId: string): Promise<TravellerXp | null> {
  return soft(() => rpc<TravellerXp | null>("get_traveller_xp", { p_user: userId }));
}

/** Leagues, achievements and «how to earn»; null before the migration. */
export function fetchXpCatalog(): Promise<XpCatalog | null> {
  return soft(() => rpc<XpCatalog>("get_xp_catalog"));
}

/** Marks the own events as seen (the congratulation was shown). */
export function markXpEventsSeen(ids: number[]): Promise<void> {
  return rpc<void>("mark_xp_events_seen", { p_ids: ids });
}

/** The league of a total by the catalog's thresholds (the database decides; this is for drawing). */
export function leagueFor(
  total: number,
  leagues: Pick<XpLeague, "code" | "threshold">[],
): LeagueCode {
  let best: LeagueCode = "bronze";
  let top = -1;
  for (const l of leagues) {
    if (l.threshold <= total && l.threshold > top) {
      best = l.code;
      top = l.threshold;
    }
  }
  return best;
}

/* ---------------- Hooks of the traveller's pages (task 9) ---------------- */

/**
 * Everything a traveller sees of experience is behind the flag «battle»
 * (docs/xp.md, «Флаги»): off — no card, no frame, no page.
 */
export const useXpOn = (): boolean => useFlag("battle");

export const xpKeys = {
  all: ["xp"] as const,
  catalog: ["xp", "catalog"] as const,
  my: (uid: string | null) => ["xp", "my", uid] as const,
  traveller: (uid: string | null, viewer: string | null) =>
    ["xp", "traveller", uid, viewer] as const,
  leagues: (kind: string, ids: string[], viewer: string | null) =>
    ["xp", "leagues", kind, viewer, ids.join(",")] as const,
};

/**
 * An achievement's text «Поделиться» with {region} and {season} filled in
 * (spec 10.3); a text whose blanks are not known here (the battle's region and
 * season come with the battle) gives way to the achievement's name.
 */
export function achievementShareText(
  a: Pick<XpAchievement, "names" | "share_texts">,
  lang: SiteLang,
  vars: Partial<Record<"region" | "season", string>> = {},
): string {
  const text = (a.share_texts[lang] ?? "").replace(
    /\{(region|season)\}/g,
    (all, key: "region" | "season") => vars[key] ?? all,
  );
  return !text || /\{\w+\}/.test(text) ? a.names[lang] : text;
}

/**
 * The link and the QR of a picture «Поделиться» (docs/xp-share.md): the
 * person's profile with ?ref=1 — the invitation link of spec 5 (task 11 makes
 * it count); without a nick, the home page: the battle's page may be closed to
 * the friend. The apps make the same link (XpScreen.swift, XpScreen.kt).
 */
export function xpInviteUrl(nick: string | null | undefined): string {
  return absolute(nick ? `/u/${encodeURIComponent(nick)}?ref=1` : "/");
}

/**
 * The link to an achievement's own page (docs/xp.md, «Страница достижения»):
 * its preview is the badge's picture, and ?ref=1 invites as the profile's link
 * does. Only while that page is open to anyone (useAchievementLink).
 */
export function xpAchievementUrl(nick: string, code: string, lang: SiteLang): string {
  const path = `/u/${encodeURIComponent(nick)}/a/${encodeURIComponent(code)}`;
  return absolute(`${localePath(lang, path)}?ref=1`);
}

/** The catalog's leagues as the components take them (LeagueDef: the catalog's order). */
export const leagueDefs = (catalog: XpCatalog | null | undefined): LeagueDef[] =>
  (catalog?.leagues ?? []).map((l, i) => ({ code: l.code, sort: i + 1, threshold: l.threshold }));

/** Leagues, achievements and «how to earn» (for everyone): read once in a while. */
export function useXpCatalog(enabled = true) {
  return useQuery({
    queryKey: xpKeys.catalog,
    enabled,
    staleTime: 10 * 60_000,
    queryFn: fetchXpCatalog,
  });
}

/** The signed-in traveller's own experience (null for a guest or with the flag off). */
export function useMyXp(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: xpKeys.my(uid),
    enabled: enabled && !!uid,
    staleTime: 60_000,
    queryFn: fetchMyXp,
  });
}

/** Another person's experience as their profile shows it (null when not visible). */
export function useTravellerXp(userId: string | null | undefined, enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: xpKeys.traveller(userId ?? null, user?.id ?? null),
    enabled: enabled && !!userId,
    staleTime: 60_000,
    queryFn: () => fetchTravellerXp(userId!),
  });
}

/** League codes of a list: {id: league}; ids the viewer may not see are left out. */
export type LeagueMap = Partial<Record<string, LeagueCode>>;

function useLeagueMap(kind: "users" | "reviews" | "bookings", ids: string[], enabled: boolean) {
  const { user } = useAuth();
  // The first 200 as the list shows them (the newest bookings first), sorted for the key.
  const list = [...new Set(ids.filter(Boolean))].slice(0, 200).sort();
  const read = (): Promise<unknown> =>
    kind === "users"
      ? rpc("get_xp_leagues", { p_users: list })
      : kind === "reviews"
        ? rpc("get_review_leagues", { p_reviews: list })
        : rpc("organizer_booking_leagues", { p_bookings: list });
  return useQuery({
    queryKey: xpKeys.leagues(kind, list, user?.id ?? null),
    enabled: enabled && list.length > 0 && (kind !== "bookings" || !!user),
    staleTime: 5 * 60_000,
    // Another filter of the same list: the frames known stay while the new set is read.
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<LeagueMap> => ((await soft(read)) as LeagueMap | null) ?? {},
  });
}

/**
 * Leagues of people in a list (friends, chats): one request for the list, only
 * with the flag «battle» on. The frame waits for it; no league — no frame.
 */
export function useXpLeagues(userIds: string[]): LeagueMap {
  return useLeagueMap("users", userIds, useXpOn()).data ?? {};
}

/** Leagues of the authors of reviews, by the review's id (the author's id is not given). */
export function useReviewLeagues(reviewIds: string[]): LeagueMap {
  return useLeagueMap("reviews", reviewIds, useXpOn()).data ?? {};
}

/** Leagues of the travellers of the organizer's bookings, by the booking's id. */
export function useOrganizerBookingLeagues(bookingIds: string[]): LeagueMap {
  return useLeagueMap("bookings", bookingIds, useXpOn()).data ?? {};
}

/** Marks the shown congratulations seen and drops them from the own experience. */
export function useMarkXpEventsSeen() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: markXpEventsSeen,
    // Off the cache at once, and a read of get_my_xp already on its way (from
    // before the mark) is dropped: it would bring the congratulation back. The
    // rest of the answer keeps its age — it is not news for a visit that has
    // just begun (XpCongrats) — and is read again after the mark.
    onMutate: async (ids) => {
      const key = xpKeys.my(uid);
      await qc.cancelQueries({ queryKey: key });
      const updatedAt = qc.getQueryState(key)?.dataUpdatedAt;
      qc.setQueryData<MyXp | null>(
        key,
        (d) =>
          d ? { ...d, unseen_events: d.unseen_events.filter((e) => !ids.includes(e.id)) } : d,
        updatedAt ? { updatedAt } : undefined,
      );
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: xpKeys.my(uid) }),
  });
}
