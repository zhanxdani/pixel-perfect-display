/*
 * Experience (XP), leagues and achievements of a traveller: the types and the
 * reads of the database's core (docs/xp.md,
 * supabase/migrations/20261206100000_cc_xp_core.sql). The ledger of points is
 * never read here: only the staff see it (staff_xp_ledger).
 *
 * Every read is soft: before the owner applies the migration the function is
 * missing, and the read answers null, so a page keeps working without XP.
 */
import type { SiteLang } from "@/i18n";
import { isMissingFunction, rpc } from "@/lib/rpc";

export const LEAGUE_CODES = ["bronze", "silver", "gold", "platinum", "diamond", "legend"] as const;
export type LeagueCode = (typeof LEAGUE_CODES)[number];

export type AchievementRarity = "common" | "rare" | "epic" | "legendary";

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
