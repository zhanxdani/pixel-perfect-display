/**
 * Contests in the admin panel (docs/contests.md, «Админка»): queries and
 * actions over the admin_* functions, the cover upload, Bishkek time for the
 * date fields, the slug and the CSV export.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { SITE_MEDIA_BUCKET } from "@/lib/hero";
import { preparePhoto, untypedSupabase } from "@/lib/tours";
import type {
  AdminContestComments,
  AdminContestEntry,
  AdminContestExportRow,
  AdminContestInput,
  AdminContestListItem,
  AdminContestPlace,
  AdminContestResults,
  AdminContestSuspicious,
  AdminContestVoter,
  ContestCommentAction,
  ContestEmailKind,
  ContestEmailStatus,
  ContestEntryAction,
  ContestRow,
  ContestStatus,
  ContestTranslationRow,
} from "@/types/contests";

const rpc = async <T>(fn: string, args: Record<string, unknown> = {}): Promise<T> => {
  const { data, error } = await untypedSupabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
};

/* ---------------- Bishkek time ---------------- */

/** Bishkek is UTC+6 all year (no daylight saving). */
const BISHKEK_OFFSET_MS = 6 * 3600 * 1000;

/** An ISO moment → "YYYY-MM-DDTHH:mm" in Bishkek, for <input type="datetime-local">. */
export function toBishkekInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + BISHKEK_OFFSET_MS);
  return d.toISOString().slice(0, 16);
}

/** "YYYY-MM-DDTHH:mm" typed as Bishkek time → an ISO moment (null when empty or invalid). */
export function fromBishkekInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}:00+06:00`);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

const bishkekFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Bishkek",
});
const bishkekDay = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  timeZone: "Asia/Bishkek",
});

/** «08.10.2026, 18:00» in Bishkek time. */
export const formatBishkekDateTime = (iso: string) => bishkekFormat.format(new Date(iso));
/** «08.10» in Bishkek time. */
export const formatBishkekDay = (iso: string) => bishkekDay.format(new Date(iso));

/* ---------------- Slug ---------------- */

const TRANSLIT: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "h",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "sch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
  ң: "ng",
  ө: "o",
  ү: "u",
};

/** «Лучшее фото природы» → "luchshee-foto-prirody" (the contests.slug rule). */
export function contestSlug(title: string): string {
  const latin = [...title.toLowerCase()].map((ch) => TRANSLIT[ch] ?? ch).join("");
  return latin
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export const isContestSlug = (slug: string) => /^[a-z0-9][a-z0-9-]{1,79}$/.test(slug);

/* ---------------- Cover ---------------- */

export const COVER_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const COVER_MAX_BYTES = 10 * 1024 * 1024;

/** Uploads a contest cover to the public site-media bucket (admins only) and returns its URL. */
export async function uploadContestCover(file: File): Promise<string> {
  const blob = await preparePhoto(file, 2400);
  const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
  const path = `contests/${Date.now()}-${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from(SITE_MEDIA_BUCKET)
    .upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
  if (error) throw error;
  return supabase.storage.from(SITE_MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
}

/* ---------------- Queries ---------------- */

function useAdminContestKey() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return { uid, key: ["admin", uid, "contests"] as const };
}

export function useAdminContests() {
  const { uid, key } = useAdminContestKey();
  return useQuery({
    queryKey: [...key, "list"],
    enabled: !!uid,
    queryFn: () => rpc<AdminContestListItem[]>("admin_list_contests"),
  });
}

/** Pending entries and new reports across contests, for the menu badge (0 before the migration). */
export function useAdminContestsWaiting() {
  const { uid, key } = useAdminContestKey();
  return useQuery({
    queryKey: [...key, "list"],
    enabled: !!uid,
    retry: false,
    queryFn: () => rpc<AdminContestListItem[]>("admin_list_contests"),
    select: (rows) => rows.reduce((n, c) => n + c.pending_count + c.reports_new, 0),
  });
}

export type AdminContest = ContestRow & { translations: ContestTranslationRow[] };

export function useAdminContest(id: string | undefined) {
  const { uid, key } = useAdminContestKey();
  return useQuery({
    queryKey: [...key, "contest", id],
    enabled: !!uid && !!id,
    queryFn: async (): Promise<AdminContest | null> => {
      const [c, tr] = await Promise.all([
        untypedSupabase.from("contests").select("*").eq("id", id!).maybeSingle(),
        untypedSupabase.from("contest_translations").select("*").eq("contest_id", id!),
      ]);
      if (c.error) throw c.error;
      if (tr.error) throw tr.error;
      if (!c.data) return null;
      return {
        ...(c.data as ContestRow),
        translations: (tr.data ?? []) as ContestTranslationRow[],
      };
    },
  });
}

export function useAdminContestEntries(id: string) {
  const { uid, key } = useAdminContestKey();
  return useQuery({
    queryKey: [...key, "entries", id],
    enabled: !!uid,
    queryFn: () => rpc<AdminContestEntry[]>("admin_contest_entries", { p_contest_id: id }),
  });
}

export function useAdminContestComments(id: string) {
  const { uid, key } = useAdminContestKey();
  return useQuery({
    queryKey: [...key, "comments", id],
    enabled: !!uid,
    queryFn: () => rpc<AdminContestComments>("admin_contest_comments", { p_contest_id: id }),
  });
}

export function useAdminContestSuspicious(id: string) {
  const { uid, key } = useAdminContestKey();
  return useQuery({
    queryKey: [...key, "suspicious", id],
    enabled: !!uid,
    queryFn: () => rpc<AdminContestSuspicious>("admin_contest_suspicious", { p_contest_id: id }),
  });
}

/** The given people, the voters of an entry, or (neither) everyone with annulled likes. */
export function useAdminContestVoters(
  id: string,
  filter: { userIds?: string[]; entryId?: string } = {},
  enabled = true,
) {
  const { uid, key } = useAdminContestKey();
  return useQuery({
    queryKey: [...key, "voters", id, filter.userIds ?? null, filter.entryId ?? null],
    enabled: !!uid && enabled,
    queryFn: () =>
      rpc<AdminContestVoter[]>("admin_contest_voters", {
        p_contest_id: id,
        p_user_ids: filter.userIds ?? null,
        p_entry_id: filter.entryId ?? null,
      }),
  });
}

export function useAdminContestResults(id: string, enabled: boolean) {
  const { uid, key } = useAdminContestKey();
  return useQuery({
    queryKey: [...key, "results", id],
    enabled: !!uid && enabled,
    retry: false,
    queryFn: () => rpc<AdminContestResults>("admin_preview_results", { p_contest_id: id }),
  });
}

export type ContestEmailStats = Partial<Record<ContestEmailStatus, number>> & {
  byKind: Partial<Record<ContestEmailKind, number>>;
};

/** How many emails of this contest are sent, waiting or failed (admins read the outbox). */
export function useContestEmailStats(id: string) {
  const { uid, key } = useAdminContestKey();
  return useQuery({
    queryKey: [...key, "emails", id],
    enabled: !!uid,
    retry: false,
    queryFn: async (): Promise<ContestEmailStats | null> => {
      const { data, error } = await untypedSupabase
        .from("contest_emails")
        .select("kind, status")
        .eq("contest_id", id);
      if (error) return null;
      const stats: ContestEmailStats = { byKind: {} };
      for (const row of (data ?? []) as { kind: ContestEmailKind; status: ContestEmailStatus }[]) {
        stats[row.status] = (stats[row.status] ?? 0) + 1;
        if (row.status === "sent") stats.byKind[row.kind] = (stats.byKind[row.kind] ?? 0) + 1;
      }
      return stats;
    },
  });
}

/* ---------------- Actions ---------------- */

/** Every action refreshes the admin data and the public contest pages. */
function useContestAction<V, R = unknown>(run: (vars: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["admin"] }),
        qc.invalidateQueries({ queryKey: ["contests"] }),
      ]),
  });
}

export const useUpsertContest = () =>
  useContestAction((data: AdminContestInput) =>
    rpc<string>("admin_upsert_contest", { p_data: data }),
  );

export const useSetContestStatus = () =>
  useContestAction(
    ({ id, status, reason }: { id: string; status: ContestStatus; reason?: string }) =>
      rpc<void>("admin_set_contest_status", {
        p_contest_id: id,
        p_status: status,
        p_reason: reason ?? null,
      }),
  );

export const useOpenContestEntries = () =>
  useContestAction((id: string) => rpc<void>("admin_open_contest_entries", { p_contest_id: id }));

export const useCloseContestVoting = () =>
  useContestAction((id: string) => rpc<void>("admin_close_contest_voting", { p_contest_id: id }));

export const useModerateEntry = () =>
  useContestAction(
    ({ id, action, reason }: { id: string; action: ContestEntryAction; reason?: string }) =>
      rpc<void>("admin_moderate_entry", {
        p_entry_id: id,
        p_action: action,
        p_reason: reason ?? null,
      }),
  );

export const useModerateComment = () =>
  useContestAction(({ id, action }: { id: string; action: ContestCommentAction }) =>
    rpc<void>("admin_moderate_comment", { p_comment_id: id, p_action: action }),
  );

export const useResolveContestReport = () =>
  useContestAction((id: string) => rpc<void>("admin_resolve_report", { p_report_id: id }));

type VotesTarget = { contestId: string; userId?: string; entryId?: string; reason?: string };

export const useAnnulVotes = () =>
  useContestAction((v: VotesTarget) =>
    rpc<number>("admin_annul_votes", {
      p_contest_id: v.contestId,
      p_user_id: v.userId ?? null,
      p_entry_id: v.entryId ?? null,
      p_reason: v.reason ?? null,
    }),
  );

export const useRestoreVotes = () =>
  useContestAction((v: VotesTarget) =>
    rpc<number>("admin_restore_votes", {
      p_contest_id: v.contestId,
      p_user_id: v.userId ?? null,
      p_entry_id: v.entryId ?? null,
      p_reason: v.reason ?? null,
    }),
  );

export const useSetJuryScore = () =>
  useContestAction(({ id, score }: { id: string; score: number | null }) =>
    rpc<void>("admin_set_jury_score", { p_entry_id: id, p_score: score }),
  );

export const useRecalculateContest = () =>
  useContestAction((id: string) => rpc<void>("admin_recalculate_contest", { p_contest_id: id }));

export const useSetPlaces = () =>
  useContestAction(
    ({
      id,
      places,
      audience,
    }: {
      id: string;
      places: AdminContestPlace[];
      audience: string | null;
    }) =>
      rpc<void>("admin_set_places", {
        p_contest_id: id,
        p_places: places,
        p_audience_entry_id: audience,
      }),
  );

export const usePublishResults = () =>
  useContestAction((id: string) =>
    rpc<AdminContestResults>("admin_publish_results", { p_contest_id: id }),
  );

export const useBanFromContests = () =>
  useContestAction(
    ({ userId, until, reason }: { userId: string; until: string | null; reason?: string }) =>
      rpc<void>("admin_ban_from_contests", {
        p_user_id: userId,
        p_until: until,
        p_reason: reason ?? null,
      }),
  );

/* ---------------- Export ---------------- */

const CSV_COLUMNS: { key: keyof AdminContestExportRow; label: string }[] = [
  { key: "entry_id", label: "ID работы" },
  { key: "status", label: "Статус" },
  { key: "title", label: "Название" },
  { key: "author_name", label: "Автор" },
  { key: "email", label: "Email" },
  { key: "instagram_handle", label: "Instagram" },
  { key: "instagram_post_url", label: "Пост в Instagram" },
  { key: "photo", label: "Фото" },
  { key: "location", label: "Место съёмки" },
  { key: "likes_count", label: "Лайки" },
  { key: "counted_comments_count", label: "Засчитанные комментарии" },
  { key: "jury_score", label: "Оценка жюри" },
  { key: "score", label: "Баллы" },
  { key: "place", label: "Место" },
  { key: "is_audience_award", label: "Приз зрителей" },
  { key: "created_at", label: "Отправлена" },
];

/**
 * One CSV cell. Texts people typed (entry titles, names) that start like a
 * formula — = + - @ (also full-width, also after spaces, which some
 * spreadsheets trim on import), a tab or a line break — get a leading
 * apostrophe, so Excel shows them as text instead of running them (CSV
 * injection, OWASP).
 */
const FORMULA_START = /^(?:[\t\r\n]|\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20])/;

const csvCell = (v: unknown) => {
  let s =
    v === null || v === undefined ? "" : typeof v === "boolean" ? (v ? "да" : "нет") : String(v);
  if (typeof v === "string" && FORMULA_START.test(s)) s = `'${s}`;
  return /[";\n\r\t]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * The entries as CSV for Excel: UTF-8 with a BOM (so Cyrillic opens correctly)
 * and «;» between columns (Excel's separator in Russian locales).
 */
export function contestCsv(rows: AdminContestExportRow[]): string {
  const lines = [
    CSV_COLUMNS.map((c) => csvCell(c.label)).join(";"),
    ...rows.map((r) =>
      CSV_COLUMNS.map((c) =>
        csvCell(
          c.key === "created_at" ? formatBishkekDateTime(r.created_at) : (r[c.key] as unknown),
        ),
      ).join(";"),
    ),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** Calls admin_contest_export (logged) and downloads the CSV. */
export async function downloadContestCsv(id: string, slug: string) {
  const rows = await rpc<AdminContestExportRow[]>("admin_contest_export", { p_contest_id: id });
  const blob = new Blob([contestCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `contest-${slug}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return rows.length;
}
