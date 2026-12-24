import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import staffTexts from "@/i18n/staffTexts";
import { adminErrorMessage } from "@/lib/admin";
import { useAuth } from "@/lib/auth";
import { errorCode } from "@/lib/errors";
import { rpc } from "@/lib/rpc";
import type { LangText, LeagueCode } from "@/lib/xp";
import type { XpSource } from "@/lib/adminLists";

/*
 * Experience for the staff (docs/xp.md, «Персонал»): the ledger, manual
 * awards and reversals, closed access, the settings and the summary. The
 * database checks every right and limit (staff_xp_*, admin_xp_*:
 * supabase/migrations/20261206100000_cc_xp_core.sql and
 * 20261207120000_cc_xp_admin.sql); the screens only hide what it would
 * refuse anyway. The ledger is never shown to a traveller.
 */

/** Reasons of a manual action (spec 5.3), in the order of the spec. */
export const XP_REASONS = [
  "community_help",
  "volunteering",
  "promo",
  "error_fix",
  "rules_violation",
  "fake_claim",
  "other",
] as const;
export type XpReason = (typeof XP_REASONS)[number];

/** A row of the ledger, as staff_xp_ledger gives it. */
export type XpLedgerRow = {
  id: number;
  user_id: string;
  nick: string | null;
  /** The profile's name, else the e-mail (20261207141000_cc_xp_ledger_names). */
  name: string | null;
  amount: number;
  source: XpSource;
  source_ref: string | null;
  rule_code: string;
  actor_id: string | null;
  actor_nick: string | null;
  /** The author's name, else the e-mail; null for the system. */
  actor_name: string | null;
  reason_code: string | null;
  comment: string | null;
  reverses_id: number | null;
  reversed_by: number | null;
  created_at: string;
};

/** staff_xp_user: the «Опыт» block of the user card. */
export type StaffXpUser = {
  user_id: string;
  nick: string | null;
  name: string | null;
  total: number;
  league: LeagueCode;
  /** A moderator or an admin: only an admin changes their experience. */
  is_staff: boolean;
  /** The one who looks: a moderator may reverse only his own manual rows. */
  viewer_id: string;
  restrictions: {
    battle_banned_until: string | null;
    battle_reason: string | null;
    battle_set_by_nick: string | null;
    claims_banned_until: string | null;
    claims_reason: string | null;
    claims_set_by_nick: string | null;
  };
  ledger: XpLedgerRow[];
  ledger_total: number;
  limits: { unlimited: boolean; action_max: number; daily_max: number; daily_used: number };
};

export type XpRuleSetting = {
  code: string;
  amount: number;
  enabled: boolean;
  kind: "earn" | "claim" | "limit";
  params: Record<string, number | number[]>;
};

export type XpLeagueSetting = {
  code: LeagueCode;
  sort: number;
  threshold: number;
  color_token: string;
  names: LangText;
  perks: {
    esim_percent: number;
    organizer_discounts: boolean;
    experienced_badge: boolean;
    special_frame: boolean;
  };
};

export type XpAchievementSetting = {
  code: string;
  enabled: boolean;
  bonus: number;
  rarity: "common" | "rare" | "epic" | "legendary";
  names: LangText;
  descriptions: LangText;
  share_texts: LangText;
  sort: number;
};

export type XpBattleRegionSetting = {
  code: string;
  sort: number;
  names: LangText;
  region_id: string | null;
  is_city: boolean;
};

/** admin_xp_settings: everything /admin/xp/settings changes. */
export type XpSettings = {
  rules: XpRuleSetting[];
  leagues: XpLeagueSetting[];
  achievements: XpAchievementSetting[];
  battle_regions: XpBattleRegionSetting[];
  regions: { id: string; name_ru: string }[];
};

/** admin_xp_summary: /admin/xp. */
export type XpSummary = {
  people: number;
  leagues: { code: LeagueCode; names: LangText; threshold: number; people: number }[];
  week: {
    from: string;
    gained: number;
    taken: number;
    reversed: number;
    people: number;
    by_source: { source: XpSource; rows: number; amount: number }[];
  };
  queue: { pending: number; info_requested: number; oldest_at: string | null };
  top_moderators: {
    actor_id: string;
    nick: string | null;
    name: string | null;
    decisions: number;
    manual: number;
  }[];
  battle: boolean;
  participants_by_region: { code: string; names: LangText; participants: number }[];
};

export type XpLedgerFilters = {
  user?: string | undefined;
  source?: XpSource | undefined;
  actor?: string | undefined;
  /** Days «YYYY-MM-DD», by Bishkek; `to` is included. */
  from?: string | undefined;
  to?: string | undefined;
};

export const LEDGER_PAGE = 50;

/** The start of a day in Bishkek (UTC+6, no summer time) as an instant. */
export const bishkekDayStart = (day: string) => `${day}T00:00:00+06:00`;

/** The day after `day` («2026-12-31» → «2027-01-01»): the end of the period, excluded. */
export function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function useStaffKey() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return { uid, key: ["admin", uid, "xp"] as const };
}

/** The ledger, newest first, page by page (by id). */
export function useXpLedger(filters: XpLedgerFilters) {
  const { uid, key } = useStaffKey();
  return useInfiniteQuery({
    queryKey: [...key, "ledger", filters],
    enabled: !!uid,
    placeholderData: keepPreviousData,
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) =>
      rpc<XpLedgerRow[]>("staff_xp_ledger", {
        p_user: filters.user ?? null,
        p_source: filters.source ?? null,
        p_actor: filters.actor ?? null,
        p_from: filters.from ? bishkekDayStart(filters.from) : null,
        p_to: filters.to ? bishkekDayStart(nextDay(filters.to)) : null,
        p_before_id: pageParam,
        p_limit: LEDGER_PAGE,
      }),
    getNextPageParam: (last) =>
      last.length === LEDGER_PAGE ? (last[last.length - 1]?.id ?? null) : null,
  });
}

/** One person's experience for the staff; nothing is asked while `userId` is null. */
export function useStaffXpUser(userId: string | null | undefined) {
  const { uid, key } = useStaffKey();
  return useQuery({
    queryKey: [...key, "user", userId],
    enabled: !!uid && !!userId,
    queryFn: () => rpc<StaffXpUser>("staff_xp_user", { p_user: userId as string }),
  });
}

export function useXpSettings() {
  const { uid, key } = useStaffKey();
  return useQuery({
    queryKey: [...key, "settings"],
    enabled: !!uid,
    queryFn: () => rpc<XpSettings>("admin_xp_settings"),
  });
}

export function useXpSummary() {
  const { uid, key } = useStaffKey();
  return useQuery({
    queryKey: [...key, "summary"],
    enabled: !!uid,
    queryFn: () => rpc<XpSummary>("admin_xp_summary"),
  });
}

/** A change of experience: everything of the admin is read again (ledger, card, log). */
function useXpMutation<V, R>(run: (vars: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSettled: () => void qc.invalidateQueries({ queryKey: ["admin"] }),
  });
}

export const useXpAdjust = () =>
  useXpMutation((v: { user: string; amount: number; reason: XpReason; comment: string }) =>
    rpc<number>("staff_xp_adjust", {
      p_user: v.user,
      p_amount: v.amount,
      p_reason_code: v.reason,
      p_comment: v.comment,
    }),
  );

export const useXpReverse = () =>
  useXpMutation((v: { ledgerId: number; reason: XpReason; comment: string }) =>
    rpc<number>("staff_xp_reverse", {
      p_ledger_id: v.ledgerId,
      p_reason_code: v.reason,
      p_comment: v.comment,
    }),
  );

export const useXpRestrict = () =>
  useXpMutation((v: { user: string; kind: "battle" | "claims"; days: number; reason: string }) =>
    rpc<null>("staff_xp_restrict", {
      p_user: v.user,
      p_kind: v.kind,
      p_days: v.days,
      p_reason: v.reason,
    }),
  );

type Patch<T> = ({ code: string } & Partial<T>)[];

export const useSaveXpRules = () =>
  useXpMutation((rules: Patch<Pick<XpRuleSetting, "amount" | "enabled" | "params">>) =>
    rpc<XpSettings>("admin_xp_save_rules", { p_rules: rules }),
  );

/** What the settings change in a league: its name, colour and frame are the site's and the apps' own. */
type XpLeaguePatch = Patch<{
  threshold: number;
  perks: Pick<XpLeagueSetting["perks"], "esim_percent" | "organizer_discounts">;
}>;

export const useSaveXpLeagues = () =>
  useXpMutation((leagues: XpLeaguePatch) =>
    rpc<XpSettings>("admin_xp_save_leagues", { p_leagues: leagues }),
  );

/** What a save of new thresholds would do (nothing written): admin_xp_save_leagues(…, p_dry_run). */
export type XpLeaguePreview = { changed: number; up: number; down: number; new_legends: number };
export const useXpLeaguePreview = () =>
  useMutation({
    mutationFn: (leagues: XpLeaguePatch) =>
      rpc<{ preview: XpLeaguePreview }>("admin_xp_save_leagues", {
        p_leagues: leagues,
        p_dry_run: true,
      }).then((r) => r.preview),
  });

export const useSaveXpAchievements = () =>
  useXpMutation(
    (
      items: Patch<
        Pick<XpAchievementSetting, "enabled" | "bonus" | "names" | "descriptions" | "share_texts">
      >,
    ) => rpc<XpSettings>("admin_xp_save_achievements", { p_items: items }),
  );

export const useSaveXpBattleRegions = () =>
  useXpMutation((items: { code: string; region_id: string | null }[]) =>
    rpc<XpSettings>("admin_xp_save_battle_regions", { p_items: items }),
  );

/** «+200» / «−120», with the sign always shown. */
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");

/** «@nick», else the fallback (a name), else «без ника». */
export const personLabel = (nick: string | null, fallback?: string | null) =>
  nick ? `@${nick}` : fallback || staffTexts.admin.xp.noNick;

/** A person in the ledger: the name, else «@nick», else «без ника». */
export const whoLabel = (nick: string | null, name: string | null) => name || personLabel(nick);

const sourceLabels: Record<string, string> = staffTexts.admin.xp.sources;
export const sourceLabel = (row: Pick<XpLedgerRow, "source">) =>
  sourceLabels[row.source] ?? row.source;

/**
 * An error of an XP action in words: the limits with their numbers (they are
 * settings), the rest from staffTexts.admin.xp.errors, then the admin's common texts.
 */
export function xpErrorMessage(error: unknown, limits?: StaffXpUser["limits"]): string {
  const t = staffTexts.admin.xp.errors;
  const code = errorCode(error);
  if (code === "xp_action_limit" && limits)
    return t.xp_action_limit.replace("{max}", String(limits.action_max));
  if (code === "xp_daily_limit" && limits)
    return t.xp_daily_limit
      .replace("{max}", String(limits.daily_max))
      .replace("{left}", String(Math.max(0, limits.daily_max - limits.daily_used)));
  const own: Record<string, string> = t;
  if (code && own[code]) return own[code];
  return adminErrorMessage(error);
}

/**
 * Whether the one who looks may reverse the row: an admin — any row that is
 * not a reversal and is not reversed yet; a moderator — his own manual row,
 * within 24 hours, not about himself (the database checks the same).
 */
export function canReverse(
  row: XpLedgerRow,
  viewer: { id: string; admin: boolean },
  now = Date.now(),
): boolean {
  if (row.reverses_id !== null || row.reversed_by !== null) return false;
  if (viewer.admin) return true;
  return (
    row.source === "manual" &&
    row.actor_id === viewer.id &&
    row.user_id !== viewer.id &&
    now - new Date(row.created_at).getTime() < 24 * 3600 * 1000
  );
}

/** Closed access is in force now. */
export const bannedNow = (until: string | null, now = Date.now()) =>
  !!until && new Date(until).getTime() > now;
