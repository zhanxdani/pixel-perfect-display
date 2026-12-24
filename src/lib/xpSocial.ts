/*
 * Invitations, the delivery of experience events and the achievement page
 * (docs/xp.md, «Приглашения», «Уведомления», «Страница достижения»;
 * supabase/migrations/20261207190000_cc_xp_invites_notify.sql).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { put } from "@/components/xp/text";
import type { Dict, SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { isMissingFunction, rpc } from "@/lib/rpc";
import { ACHIEVEMENT_CODES } from "@/lib/leagues";
import { untypedSupabase } from "@/lib/tours";
import type { AchievementRarity, LangText, LeagueCode } from "@/lib/xp";

/* ---------------- «Батл и опыт» ---------------- */

const notifyKey = (uid: string | null) => ["xp", "notify", uid] as const;

/** The switch «Батл и опыт»: true/false, or null before the migration. */
export function useXpNotify() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: notifyKey(uid),
    enabled: !!uid,
    queryFn: async (): Promise<boolean | null> => {
      const { data, error } = await untypedSupabase
        .from("profiles")
        .select("notify_xp")
        .eq("id", uid!)
        .maybeSingle();
      if (error) return null;
      const v = (data as { notify_xp?: boolean } | null)?.notify_xp;
      return typeof v === "boolean" ? v : null;
    },
  });
}

export function useSetXpNotify() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useMutation({
    mutationFn: (on: boolean) => rpc<boolean>("set_xp_notify", { p_on: on }),
    onSuccess: (on) => qc.setQueryData(notifyKey(uid), on),
  });
}

/* ---------------- The bell ---------------- */

/** social_notifications.data of kind «xp», as _xp_event_data() writes it. */
export type XpBellData = {
  event?: string;
  path?: string;
  code?: string;
  bonus?: number;
  to?: LeagueCode;
  status?: string;
  xp?: number;
  place?: number;
  days_left?: number;
  points_needed?: number;
  achievement?: Partial<LangText>;
  league?: Partial<LangText>;
  region_names?: Partial<LangText>;
};

type BellTexts = Dict["xpSocial"]["bell"];

/** The text of an experience event in the bell. */
export function xpBellText(d: XpBellData, t: BellTexts, lang: SiteLang): string {
  const pick = (v?: Partial<LangText>) => (v ? (v[lang] ?? v.ru ?? "") : "");
  const n = (v: number | undefined) => String(v ?? 0);
  switch (d.event) {
    case "achievement_unlocked": {
      const text = d.bonus ? put(t.achievementBonus, "xp", n(d.bonus)) : t.achievement;
      return put(text, "name", pick(d.achievement) || d.code || "");
    }
    case "league_up":
      return put(t.leagueUp, "league", pick(d.league) || d.to || "");
    case "league_down":
      return put(t.leagueDown, "league", pick(d.league) || d.to || "");
    case "claim_decided":
      if (d.status === "approved") return put(t.claimApproved, "xp", n(d.xp));
      if (d.status === "info_requested") return t.claimInfo;
      // The decision was undone: the claim waits again (docs/xp-claims.md, «Отмена решения»).
      if (d.status === "pending") return t.claimReopened;
      return t.claimRejected;
    case "battle_region_place":
      return put(put(t.battlePlace, "region", pick(d.region_names)), "place", n(d.place));
    case "battle_season_ending":
      // No points to catch up with: the region leads.
      return put(
        put(
          put(d.points_needed ? t.battleEnding : t.battleLeading, "days", n(d.days_left)),
          "points",
          n(d.points_needed),
        ),
        "region",
        pick(d.region_names),
      );
    case "season_result":
      return put(put(t.seasonResult, "region", pick(d.region_names)), "place", n(d.place));
    default:
      return t.battleOther;
  }
}

/** The page an experience event leads to, with the language prefix. */
export function xpBellHref(d: XpBellData, lang: SiteLang): string {
  const path = d.path && d.path.startsWith("/") && !d.path.startsWith("//") ? d.path : "/account";
  return lang === "ru" ? path : `/${lang}${path}`;
}

/* ---------------- The achievement page ---------------- */

/** get_achievement_page(): only what an open profile shows anyway. */
export type AchievementPage = {
  username: string;
  first_name: string | null;
  avatar_url: string | null;
  league: LeagueCode;
  code: string;
  rarity: AchievementRarity;
  bonus: number;
  name: string;
  description: string;
  share_text: string | null;
  unlocked_at: string;
};

/**
 * The achievement page /u/<ник>/a/<код>: null when the database does not
 * show it — the section is not open to everyone, the achievement is not
 * unlocked, the account is closed, the battle is off — and before the
 * migration. The page answers 404 then, without saying why. A read that failed
 * is not that answer: it throws.
 */
export async function fetchAchievementPage(
  username: string,
  code: string,
  lang: SiteLang,
): Promise<AchievementPage | null> {
  try {
    const page = await rpc<AchievementPage | null>("get_achievement_page", {
      p_username: username,
      p_code: code,
      p_lang: lang,
    });
    return page ?? null;
  } catch (e) {
    if (isMissingFunction(e)) return null;
    throw e;
  }
}

/**
 * For the loaders of the page: undefined — the database could not be asked,
 * so there is nothing to answer 404 to; the page asks again in the browser.
 */
export const loadAchievementPage = (username: string, code: string, lang: SiteLang) =>
  fetchAchievementPage(username, code, lang).catch((e: unknown) => {
    console.error("[xp] achievement page", e);
    return undefined;
  });

/**
 * The preview drawn in advance for every achievement, without a nick
 * (docs/xp.md): /og/achievements/<lang>/<code>.jpg, or the generic one for an
 * achievement added later.
 */
export function achievementOgPath(code: string, lang: SiteLang): string {
  return (ACHIEVEMENT_CODES as readonly string[]).includes(code)
    ? `/og/achievements/${lang}/${code}.jpg`
    : `/og/achievements/${lang}/_default.jpg`;
}
