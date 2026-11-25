import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dictionary, type SiteLang } from "@/i18n";
import { dbErrorByCode } from "@/i18n/errors";
import { useAuth } from "@/lib/auth";
import { errorCode, errorText } from "@/lib/errors";
import { untypedSupabase } from "@/lib/tours";
import type {
  ContestCard,
  ContestCommentsPage,
  ContestEntriesPage,
  ContestEntry,
  ContestEntryPage,
  ContestFilter,
  ContestLikeResult,
  ContestPage,
  ContestReportReason,
  ContestReportTarget,
  ContestSort,
  ContestSubmitReason,
  MyContestEntry,
} from "@/types/contests";

/**
 * Contests in the UI (docs/contests.md): queries and actions over the
 * contest functions. The functions are not in the generated Supabase types
 * until they are regenerated after the migration, hence untypedSupabase.
 */

/* ---------------- Photos ---------------- */

/**
 * Participants upload into the public bucket contest-entries at
 * {contest_id}/{user_id}/{uuid}.{ext}, then pass that path to submit_contest_entry().
 */
export const CONTEST_ENTRIES_BUCKET = "contest-entries";
export const CONTEST_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const CONTEST_PHOTO_MAX_BYTES = 15 * 1024 * 1024;

/** Where a participant's upload goes: {contest_id}/{user_id}/{uuid}.{ext}. */
export function contestPhotoPath(contestId: string, userId: string, mimeType: string): string {
  const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  return `${contestId}/${userId}/${crypto.randomUUID()}.${ext}`;
}

/** The URL of an entry's photo: an external one (demo) or the upload's public URL. */
export function contestPhotoUrl(
  entry: Pick<ContestEntry, "photo_url" | "photo_path">,
): string | null {
  if (entry.photo_url) return entry.photo_url;
  if (!entry.photo_path) return null;
  return supabase.storage.from(CONTEST_ENTRIES_BUCKET).getPublicUrl(entry.photo_path).data
    .publicUrl;
}

const storageUrl = (path: string) =>
  `${import.meta.env["VITE_SUPABASE_URL"] as string}/storage/v1/object/${CONTEST_ENTRIES_BUCKET}/${path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;

/**
 * Uploads a contest photo, reporting progress (0–100). supabase-js has no
 * upload progress, so this is the same request through XMLHttpRequest.
 */
export async function uploadContestPhoto(
  file: File,
  path: string,
  onProgress: (percent: number) => void,
): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("auth_required");
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", storageUrl(path));
    xhr.setRequestHeader("authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string);
    xhr.setRequestHeader("content-type", file.type);
    xhr.setRequestHeader("cache-control", "max-age=31536000");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(xhr.responseText));
    xhr.onerror = () => reject(new Error("upload failed"));
    xhr.send(file);
  });
  onProgress(100);
}

/** Removes an upload that was never submitted. */
export async function removeContestPhoto(path: string) {
  await supabase.storage.from(CONTEST_ENTRIES_BUCKET).remove([path]);
}

/** The same, while the page is closing (a request that outlives the page). */
export function removeContestPhotoOnExit(path: string, token: string) {
  void fetch(storageUrl(path), {
    method: "DELETE",
    keepalive: true,
    headers: {
      authorization: `Bearer ${token}`,
      apikey: import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string,
    },
  }).catch(() => undefined);
}

/** Reads a picture's size in the browser (the contest's minimum width is checked before upload). */
export function readImageSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      reject(new Error("not an image"));
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

/* ---------------- Text helpers ---------------- */

/** An error of a contest function in the page's language. */
export function contestErrorMessage(error: unknown, lang: SiteLang): string {
  const code = errorCode(error);
  const generic = dictionary(lang).auth.errors.generic;
  if (!code) return generic;
  if (lang === "ru") return errorText(error) || generic;
  return dbErrorByCode(lang, error) ?? (lang === "en" ? generic : errorText(error) || generic);
}

/** Why the user cannot send an entry (get_contest_page → me.submit_reason). */
export function submitReasonText(reason: ContestSubmitReason, lang: SiteLang): string {
  return dictionary(lang).contests.reasons[reason];
}

/** "@name" or a profile link → "name"; null when it cannot be a handle (as set_instagram_handle). */
export function normalizeInstagramHandle(value: string): string | null {
  const h = value
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^(www\.|m\.)?instagram\.com\//i, "")
    .replace(/^@/, "")
    .split(/[?#/]/)[0]!
    .toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(h) ? h : null;
}

/** A post or Reel link, as the database accepts it. */
export const isInstagramPostUrl = (value: string) =>
  /^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/(p|reel)\/[A-Za-z0-9_-]{5,40}\/?(?:[?#].*)?$/i.test(
    value.trim(),
  );

/** A random seed for the gallery, kept for the browser tab so the order stays while browsing. */
export function gallerySeed(contestId: string): number {
  const key = `contest-seed:${contestId}`;
  try {
    const saved = Number(sessionStorage.getItem(key));
    if (Number.isInteger(saved) && saved > 0) return saved;
    const seed = 1 + Math.floor(Math.random() * 1_000_000);
    sessionStorage.setItem(key, String(seed));
    return seed;
  } catch {
    return 1;
  }
}

/* ---------------- Queries ---------------- */

const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await untypedSupabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export const contestKeys = {
  all: ["contests"] as const,
  list: (filter: ContestFilter, lang: SiteLang) => ["contests", "list", filter, lang] as const,
  banner: (lang: SiteLang) => ["contests", "banner", lang] as const,
  page: (slug: string, lang: SiteLang, uid: string | null) =>
    ["contests", "page", slug, lang, uid] as const,
  entries: (
    contestId: string,
    sort: ContestSort,
    seed: number,
    lang: SiteLang,
    uid: string | null,
  ) => ["contests", "entries", contestId, sort, seed, lang, uid] as const,
  entry: (id: string, lang: SiteLang, sort: ContestSort, seed: number, uid: string | null) =>
    ["contests", "entry", id, lang, sort, seed, uid] as const,
  comments: (entryId: string, uid: string | null) =>
    ["contests", "comments", entryId, uid] as const,
  mine: (uid: string | null) => ["contests", "mine", uid] as const,
};

export const PAGE_SIZE = 24;
const COMMENTS_PAGE = 30;

export function useContests(filter: ContestFilter, lang: SiteLang) {
  return useQuery({
    queryKey: contestKeys.list(filter, lang),
    queryFn: () => rpc<ContestCard[]>("get_contests", { p_lang: lang, p_filter: filter }),
  });
}

/** The contest to advertise (header dot, home banner); quietly nothing on errors. */
export function useContestBanner(lang: SiteLang) {
  return useQuery({
    queryKey: contestKeys.banner(lang),
    staleTime: 5 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      try {
        return await rpc<ContestCard | null>("get_active_contest_banner", { p_lang: lang });
      } catch {
        return null;
      }
    },
  });
}

export const fetchContestPage = (slug: string, lang: SiteLang) =>
  rpc<ContestPage | null>("get_contest_page", { p_slug: slug, p_lang: lang });

/**
 * The contest page. The loader's copy (a guest's view, for link previews)
 * shows at once; the page then reads it again with the user's session.
 */
export function useContestPage(slug: string, lang: SiteLang, initial?: ContestPage | null) {
  const { user, loading } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: contestKeys.page(slug, lang, uid),
    enabled: !loading,
    queryFn: () => fetchContestPage(slug, lang),
    ...(initial !== undefined && !uid ? { initialData: initial, initialDataUpdatedAt: 0 } : {}),
  });
}

export function useContestEntries(
  contestId: string | undefined,
  sort: ContestSort,
  seed: number,
  lang: SiteLang,
) {
  const { user, loading } = useAuth();
  const uid = user?.id ?? null;
  return useInfiniteQuery({
    queryKey: contestKeys.entries(contestId ?? "", sort, seed, lang, uid),
    enabled: !!contestId && !loading && seed > 0,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      rpc<ContestEntriesPage>("get_contest_entries", {
        p_contest_id: contestId,
        p_sort: sort,
        p_seed: seed,
        p_limit: PAGE_SIZE,
        p_offset: pageParam,
        p_lang: lang,
      }),
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.entries.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
  });
}

export const fetchContestEntry = (
  id: string,
  lang: SiteLang,
  sort: ContestSort = "new",
  seed = 0,
) =>
  rpc<ContestEntryPage | null>("get_contest_entry", {
    p_entry_id: id,
    p_lang: lang,
    p_sort: sort,
    p_seed: seed,
  });

export function useContestEntry(
  id: string,
  lang: SiteLang,
  sort: ContestSort,
  seed: number,
  initial?: ContestEntryPage | null,
) {
  const { user, loading } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: contestKeys.entry(id, lang, sort, seed, uid),
    enabled: !loading,
    queryFn: () => fetchContestEntry(id, lang, sort, seed),
    ...(initial !== undefined && !uid ? { initialData: initial, initialDataUpdatedAt: 0 } : {}),
  });
}

export function useEntryComments(entryId: string) {
  const { user, loading } = useAuth();
  const uid = user?.id ?? null;
  return useInfiniteQuery({
    queryKey: contestKeys.comments(entryId, uid),
    enabled: !loading,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      rpc<ContestCommentsPage | null>("get_entry_comments", {
        p_entry_id: entryId,
        p_limit: COMMENTS_PAGE,
        p_offset: pageParam,
      }),
    getNextPageParam: (last, pages) => {
      if (!last) return undefined;
      const loaded = pages.reduce((n, p) => n + (p?.comments.length ?? 0), 0);
      return loaded < last.total ? loaded : undefined;
    },
  });
}

export function useMyContestEntries(lang: SiteLang) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: contestKeys.mine(uid),
    enabled: !!uid,
    queryFn: () => rpc<MyContestEntry[]>("get_my_contest_entries", { p_lang: lang }),
  });
}

/**
 * The signed-in user's contest settings: the Instagram handle and the news
 * opt-in. null when the columns are not there yet; newsOptIn is null until
 * the second contests migration is applied.
 */
export function useMyInstagram() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["contests", "instagram", uid],
    enabled: !!uid,
    queryFn: async (): Promise<{ handle: string | null; newsOptIn: boolean | null } | null> => {
      type Row = { instagram_handle: string | null; contest_news_opt_in?: boolean };
      const full = await untypedSupabase
        .from("profiles")
        .select("instagram_handle, contest_news_opt_in")
        .eq("id", uid!)
        .maybeSingle();
      if (!full.error) {
        const row = full.data as Row | null;
        return {
          handle: row?.instagram_handle ?? null,
          newsOptIn: row?.contest_news_opt_in ?? false,
        };
      }
      const { data, error } = await untypedSupabase
        .from("profiles")
        .select("instagram_handle")
        .eq("id", uid!)
        .maybeSingle();
      if (error) return null;
      return { handle: (data as Row | null)?.instagram_handle ?? null, newsOptIn: null };
    },
  });
}

/* ---------------- Actions ---------------- */

/** After any change: everything about contests is read again. */
function useInvalidateContests() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: contestKeys.all });
}

export function useSetInstagram() {
  const invalidate = useInvalidateContests();
  return useMutation({
    mutationFn: (handle: string) =>
      rpc<string | null>("set_instagram_handle", { p_handle: handle }),
    onSettled: invalidate,
  });
}

/** «Сообщать о новых конкурсах». */
export function useSetContestNewsOptIn() {
  const invalidate = useInvalidateContests();
  return useMutation({
    mutationFn: (value: boolean) => rpc<boolean>("set_contest_news_opt_in", { p_value: value }),
    onSettled: invalidate,
  });
}

/** The unsubscribe link from a news email: true when the token is known. */
export const unsubscribeContestNews = (token: string) =>
  rpc<boolean>("contest_news_unsubscribe", { p_token: token });

/** Like or unlike; the card or page shows the change at once and rolls it back on errors. */
export function useToggleLike() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (entryId: string) =>
      rpc<ContestLikeResult>("toggle_contest_like", { p_entry_id: entryId }),
    onSuccess: (res, entryId) => {
      // Keep the galleries in step without reloading them.
      qc.setQueriesData<InfiniteData<ContestEntriesPage>>(
        { queryKey: ["contests", "entries"] },
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((p) => ({
              ...p,
              entries: p.entries.map((e) =>
                e.id === entryId
                  ? { ...e, liked_by_me: res.liked, likes_count: res.likes_count }
                  : e,
              ),
            })),
          },
      );
      void qc.invalidateQueries({ queryKey: ["contests", "page"] });
      void qc.invalidateQueries({ queryKey: ["contests", "entry", entryId] });
    },
  });
}

export type NewContestEntry = {
  contestId: string;
  path: string;
  width: number;
  height: number;
  title: string;
  story: string;
  locationId: string | null;
  postUrl: string;
  acceptRules: boolean;
  acceptLicense: boolean;
  confirmAdult: boolean;
};

export function useSubmitEntry() {
  const invalidate = useInvalidateContests();
  return useMutation({
    mutationFn: (e: NewContestEntry) =>
      rpc<string>("submit_contest_entry", {
        p_contest_id: e.contestId,
        p_photo_path: e.path,
        p_width: e.width,
        p_height: e.height,
        p_title: e.title,
        p_story: e.story,
        p_location_id: e.locationId,
        p_instagram_post_url: e.postUrl,
        p_accept_rules: e.acceptRules,
        p_accept_license: e.acceptLicense,
        p_confirm_adult: e.confirmAdult,
      }),
    onSettled: invalidate,
  });
}

export function useWithdrawEntry() {
  const invalidate = useInvalidateContests();
  return useMutation({
    mutationFn: (entryId: string) => rpc<void>("withdraw_contest_entry", { p_entry_id: entryId }),
    onSettled: invalidate,
  });
}

export function useAddComment(entryId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) =>
      rpc<string>("add_contest_comment", { p_entry_id: entryId, p_text: text }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["contests", "comments", entryId] });
      void qc.invalidateQueries({ queryKey: ["contests", "entry", entryId] });
    },
  });
}

export function useEditComment(entryId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) =>
      rpc<void>("edit_contest_comment", { p_comment_id: id, p_text: text }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["contests", "comments", entryId] }),
  });
}

export function useDeleteComment(entryId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => rpc<void>("delete_contest_comment", { p_comment_id: id }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["contests", "comments", entryId] });
      void qc.invalidateQueries({ queryKey: ["contests", "entry", entryId] });
    },
  });
}

export function useReportContest() {
  return useMutation({
    mutationFn: (r: {
      targetType: ContestReportTarget;
      targetId: string;
      reason: ContestReportReason;
      comment: string;
    }) =>
      rpc<string>("report_contest_content", {
        p_target_type: r.targetType,
        p_target_id: r.targetId,
        p_reason: r.reason,
        p_comment: r.comment.trim() || null,
      }),
  });
}

/** Places for the photo's place chip, in the page's language. */
export function useContestLocations() {
  return useQuery({
    queryKey: ["locations", "names"],
    staleTime: 60 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("locations")
        .select("id, name_ru, name_en, names")
        .order("name_ru");
      if (error) throw error;
      return data;
    },
  });
}
