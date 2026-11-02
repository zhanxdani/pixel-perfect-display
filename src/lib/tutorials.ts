import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { SiteLang } from "@/i18n";
import { youtubeId } from "@/lib/esim";
import { SITE_MEDIA_BUCKET } from "@/lib/hero";
import { captureVideoFrame, MediaFileError, mp4Codec, uploadSiteMedia } from "@/lib/livingHome";
import { untypedSupabase } from "@/lib/tours";

/*
 * Видеоуроки «Как пользоваться Tourricon» (docs/tutorials.md): короткие
 * вертикальные ролики, которые админ снимает сам и загружает в
 * /admin/tutorials. Каркас страницы — строки tutorial_videos: порядок,
 * раздел (туристам / организаторам), названия и описания на трёх языках,
 * видео (MP4 в site-media/tutorials/ или YouTube) и постер.
 *
 * Гость читает показанные уроки под RLS; пока таблицы нет или она пуста,
 * страница показывает только заголовок и подсказку «скоро».
 */

/* ---------------- Rows ---------------- */

export type TutorialAudience = "tourist" | "organizer";
export const TUTORIAL_AUDIENCES: readonly TutorialAudience[] = ["tourist", "organizer"];

type L<K extends string> = Record<`${K}_ru` | `${K}_en` | `${K}_ky`, string | null>;

export type TutorialVideo = L<"title"> &
  L<"description"> & {
    id: string;
    slug: string;
    audience: TutorialAudience;
    /** MP4 in site-media/tutorials/. */
    video_url: string | null;
    /** A YouTube link instead of (or besides) the file; the file wins when both are set. */
    youtube_url: string | null;
    poster_url: string | null;
    duration_seconds: number | null;
    is_active: boolean;
    sort_order: number;
    created_at: string;
    updated_at: string;
  };

/** The text in the page's language, the Russian one when it is empty. */
export function tutorialText(
  row: TutorialVideo,
  key: "title" | "description",
  lang: SiteLang,
): string | null {
  const own = row[`${key}_${lang}`];
  return own && own.trim() ? own : row[`${key}_ru`];
}

/** Has a video to play (a file or a YouTube link). */
export const tutorialHasVideo = (row: TutorialVideo) =>
  !!row.video_url || (!!row.youtube_url && !!youtubeId(row.youtube_url));

/** «0:45» for the duration chip. */
export function formatDuration(seconds: number | null | undefined): string | null {
  if (!seconds || seconds <= 0) return null;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/* ---------------- Public reads ---------------- */

export const tutorialsKey = ["tutorials"] as const;
const TUTORIALS_TIMEOUT_MS = 2500;
const TUTORIALS_STALE_MS = 60_000;

const COLUMNS =
  "id, slug, audience, title_ru, title_en, title_ky, description_ru, description_en, description_ky, video_url, youtube_url, poster_url, duration_seconds, is_active, sort_order, created_at, updated_at";

/** The shown tutorials in their order. */
export async function fetchTutorials(): Promise<TutorialVideo[]> {
  const { data, error } = await untypedSupabase
    .from("tutorial_videos")
    .select(COLUMNS)
    .eq("is_active", true)
    .order("sort_order")
    .order("created_at");
  if (error) throw error;
  return (data as TutorialVideo[] | null) ?? [];
}

/**
 * The route loader: the list within 2.5 s, or null — then the page reads it
 * itself (and shows the empty state while the table does not exist yet).
 */
export async function loadTutorials(queryClient?: QueryClient): Promise<TutorialVideo[] | null> {
  try {
    const read = queryClient
      ? queryClient.ensureQueryData({
          queryKey: tutorialsKey,
          queryFn: fetchTutorials,
          staleTime: TUTORIALS_STALE_MS,
        })
      : fetchTutorials();
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("tutorials: timeout")), TUTORIALS_TIMEOUT_MS),
    );
    return await Promise.race([read, timeout]);
  } catch {
    return null;
  }
}

export function useTutorials(initial: TutorialVideo[] | null | undefined) {
  return useQuery({
    queryKey: tutorialsKey,
    queryFn: fetchTutorials,
    staleTime: TUTORIALS_STALE_MS,
    ...(initial ? { initialData: initial } : {}),
  });
}

/* ---------------- Admin ---------------- */

export const adminTutorialsKey = ["admin", "tutorials"] as const;

/** Every tutorial, shown and hidden (admins read the whole table). */
export function useAdminTutorials() {
  return useQuery({
    queryKey: adminTutorialsKey,
    queryFn: async () => {
      const { data, error } = await untypedSupabase
        .from("tutorial_videos")
        .select(COLUMNS)
        .order("sort_order")
        .order("created_at");
      if (error) throw error;
      return (data as TutorialVideo[] | null) ?? [];
    },
  });
}

/** What admin_save_tutorial takes. */
export type TutorialPayload = {
  slug: string;
  audience: TutorialAudience;
  title_ru: string;
  title_en: string;
  title_ky: string;
  description_ru: string;
  description_en: string;
  description_ky: string;
  video_url: string | null;
  youtube_url: string;
  poster_url: string | null;
  duration_seconds: number | null;
  is_active: boolean;
};

export const tutorialPayload = (v: TutorialVideo): TutorialPayload => ({
  slug: v.slug,
  audience: v.audience,
  title_ru: v.title_ru ?? "",
  title_en: v.title_en ?? "",
  title_ky: v.title_ky ?? "",
  description_ru: v.description_ru ?? "",
  description_en: v.description_en ?? "",
  description_ky: v.description_ky ?? "",
  video_url: v.video_url,
  youtube_url: v.youtube_url ?? "",
  poster_url: v.poster_url,
  duration_seconds: v.duration_seconds,
  is_active: v.is_active,
});

function useInvalidateTutorials() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: adminTutorialsKey });
    void qc.invalidateQueries({ queryKey: tutorialsKey });
  };
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await untypedSupabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

/**
 * Creates (id null) or updates a tutorial. Files replaced in the form
 * (`discard`) are removed once the save went through. Returns the id.
 */
export function useSaveTutorial() {
  const invalidate = useInvalidateTutorials();
  return useMutation({
    mutationFn: async ({
      id,
      payload,
      discard = [],
    }: {
      id: string | null;
      payload: TutorialPayload;
      discard?: readonly (string | null | undefined)[];
    }) => {
      const saved = await rpc<string>("admin_save_tutorial", { p_id: id, p_data: payload });
      await removeTutorialFiles(
        discard.filter((u) => u !== payload.video_url && u !== payload.poster_url),
      );
      return saved;
    },
    onSettled: invalidate,
  });
}

/** Deletes a tutorial, then the files nobody else uses (the function says which). */
export function useDeleteTutorial() {
  const invalidate = useInvalidateTutorials();
  return useMutation({
    mutationFn: async (id: string) => {
      const free = await rpc<string[] | null>("admin_delete_tutorial", { p_id: id });
      await removeTutorialFiles(free ?? []);
    },
    onSettled: invalidate,
  });
}

/** Saves the order of the list: every tutorial's id once. */
export function useReorderTutorials() {
  const invalidate = useInvalidateTutorials();
  return useMutation({
    mutationFn: (ids: string[]) => rpc<null>("admin_reorder_tutorials", { p_ids: ids }),
    onSettled: invalidate,
  });
}

/* ---------------- Admin: files ---------------- */

const MB = 1024 * 1024;

export const TUTORIAL_LIMITS = {
  videoType: "video/mp4",
  /** The site-media bucket's limit (docs/living-home.md). */
  videoMaxBytes: 15 * MB,
  videoMaxSeconds: 3600,
  imageTypes: ["image/jpeg", "image/png", "image/webp"] as readonly string[],
  imageMaxBytes: 10 * MB,
} as const;

const formatMb = (bytes: number) => `${Math.round((bytes / MB) * 10) / 10} МБ`;

/** The duration of a video file, measured in the browser (0 when it cannot be read). */
export function videoDuration(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    const done = (seconds: number) => {
      URL.revokeObjectURL(url);
      video.removeAttribute("src");
      resolve(Number.isFinite(seconds) ? seconds : 0);
    };
    video.onloadedmetadata = () => done(video.duration);
    video.onerror = () => done(0);
    video.src = url;
  });
}

/**
 * Uploads the MP4 to site-media/tutorials/ after checking its type and size
 * (an HEVC file from an iPhone is refused: most browsers cannot play it).
 * Returns the public URL and the duration in whole seconds.
 */
export async function uploadTutorialVideo(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<{ url: string; duration: number | null }> {
  if (file.type !== TUTORIAL_LIMITS.videoType) {
    throw new MediaFileError("Видео — только MP4 (H.264).");
  }
  if (file.size > TUTORIAL_LIMITS.videoMaxBytes) {
    throw new MediaFileError(
      `Видео весит ${formatMb(file.size)} — нужно не больше ${formatMb(TUTORIAL_LIMITS.videoMaxBytes)}. Сожмите его или дайте ссылку на YouTube.`,
    );
  }
  if ((await mp4Codec(file)) === "hevc") {
    throw new MediaFileError(
      "Видео в формате HEVC (так снимает iPhone) открывается не во всех браузерах. Сохраните его в H.264.",
    );
  }
  const seconds = Math.round(await videoDuration(file));
  const url = await uploadSiteMedia(file, "tutorials", onProgress);
  return { url, duration: seconds > 0 ? seconds : null };
}

/** Uploads a poster (JPG, PNG or WebP up to 10 MB) to site-media/tutorials/. */
export async function uploadTutorialPoster(file: Blob): Promise<string> {
  if (!TUTORIAL_LIMITS.imageTypes.includes(file.type)) {
    throw new MediaFileError("Постер — только JPG, PNG или WebP.");
  }
  if (file.size > TUTORIAL_LIMITS.imageMaxBytes) {
    throw new MediaFileError(
      `Постер весит ${formatMb(file.size)} — нужно не больше ${formatMb(TUTORIAL_LIMITS.imageMaxBytes)}.`,
    );
  }
  return uploadSiteMedia(file, "tutorials");
}

/** «Взять кадр из видео»: a frame of the file, uploaded as the poster. */
export async function uploadPosterFromVideo(video: File): Promise<string> {
  return uploadTutorialPoster(await captureVideoFrame(video));
}

/** The path inside site-media of a tutorial file, null for anything else. */
export function tutorialFilePath(url: string | null | undefined): string | null {
  const m = /\/storage\/v1\/object\/public\/site-media\/(tutorials\/[^?#]+)/.exec(url ?? "");
  return m?.[1] ?? null;
}

/** Removes tutorial files from Storage (best effort: a leftover is not an error). */
export async function removeTutorialFiles(urls: readonly (string | null | undefined)[]) {
  const paths = [...new Set(urls.map(tutorialFilePath).filter((p): p is string => !!p))];
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(SITE_MEDIA_BUCKET).remove(paths);
  if (error) console.warn("[tutorials] could not remove files", paths, error);
}
