import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { LIVE_MAX_AGE_MS, LIVE_MODE, LIVE_REFETCH_DEBOUNCE_MS } from "@/config/live";
import { supabase } from "@/integrations/supabase/client";
import { dictionary, type SiteLang } from "@/i18n";
import { carouselKeys, fetchHomeFeed, toHomeFeed } from "@/lib/carousels";
import { featuredKey, loadFeatured, toFeaturedRow, type FeaturedRow } from "@/lib/featured";
import {
  DEFAULT_HERO,
  fetchHomeHero,
  heroFromSettings,
  SITE_MEDIA_BUCKET,
  type HomeHeroData,
} from "@/lib/hero";
import { SITE_PHOTO_WIDTHS, sitePhotoCopies } from "@/lib/images";
import { loaderRead } from "@/lib/loaderRead";
import { fetchPartnersForHome, toPartners, type Partner } from "@/lib/partners";
import { serverCached } from "@/lib/serverCache";
import {
  loadWorldCollections,
  toWorldCollections,
  worldCollectionsKey,
  type WorldCollection,
} from "@/lib/world";
import { untypedSupabase } from "@/lib/tours";
import type { HomeFeed } from "@/types/carousels";
import type {
  AdminCategoryPhoto,
  AdminHeroMedia,
  HeroData,
  HeroMedia,
  HeroMediaKind,
  LiveFeed,
} from "@/types/living";

/*
 * The living home page (docs/living-home.md): get_hero_data with live updates,
 * get_live_feed, and the admin side — hero backgrounds and category photos in
 * the public bucket site-media (hero/…, categories/…).
 */

export const MEDIA_LIMITS = {
  imageTypes: ["image/jpeg", "image/png", "image/webp"] as readonly string[],
  imageMaxBytes: 10 * 1024 * 1024,
  /** The hero photo, the video poster and category photos fill the whole hero. */
  minImageWidth: 1920,
  /** The optional photo for phones (portrait). */
  minMobileWidth: 1080,
  videoMaxBytes: 15 * 1024 * 1024,
  videoMaxSeconds: 20,
};

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await untypedSupabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

/* ---------------- Public reads ---------------- */

export const heroDataKey = (lang: SiteLang) => ["hero-data", lang] as const;

const DEFAULT_HERO_PHOTO =
  "https://images.unsplash.com/photo-1484507842654-d54de2d07723?auto=format&fit=crop&w=2400&q=80";

/** The built-in background (Ala-Archa) while there is no active one or reading fails. */
export function defaultHeroMedia(lang: SiteLang): HeroMedia {
  const t = dictionary(lang).home.heroDefault;
  return {
    id: "default",
    kind: "image",
    image_url: DEFAULT_HERO_PHOTO,
    mobile_image_url: null,
    video_mp4_url: null,
    video_webm_url: null,
    poster_url: null,
    alt: t.alt,
    place_label: t.place,
    place_href: `/tours?q=${encodeURIComponent(t.placeQuery)}`,
    focal_x: 50,
    focal_y: 50,
  };
}

const HERO_DATA_TIMEOUT_MS = 2500;

/**
 * get_hero_data for the page's loader: the server renders the background
 * with the page. Reading never holds the page up: after 2.5 s, or on an
 * error, the built-in background without categories (`fallback`; the page
 * reads again right away).
 */
export async function fetchHeroData(lang: SiteLang): Promise<HeroData> {
  try {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("hero data: timeout")), HERO_DATA_TIMEOUT_MS),
    );
    return await Promise.race([
      serverCached(`hero-data:${lang}`, () => rpc<HeroData>("get_hero_data", { p_lang: lang })),
      timeout,
    ]);
  } catch {
    return { media: null, categories: [], fallback: true };
  }
}

export type HomeLoaderData = {
  hero: HomeHeroData;
  heroData: HeroData;
  /** The partners' row under the hero; null — reading failed, the page reads again. */
  partners: Partner[] | null;
  /** get_home_feed: every tour of the feed in the server's HTML; null — the page reads it. */
  feed?: HomeFeed | null;
  /** Golden categories and top picks (docs/top-picks.md); null — the page reads them. */
  featured?: FeaturedRow | null;
  /** «Подборки за границей» (docs/world-tours.md); null — the page reads them. */
  collections?: WorldCollection[] | null;
};

const HOME_FEED_TIMEOUT_MS = 2500;

/**
 * get_home_feed for the page's loader, from the query cache when it is
 * there (coming back to the page). Never holds the page up: after 2.5 s, or
 * on an error, null — the page shows its skeleton and reads it itself.
 */
async function loadHomeFeed(lang: SiteLang, queryClient?: QueryClient): Promise<HomeFeed | null> {
  return loaderRead({
    queryClient,
    queryKey: carouselKeys.homeFeedIn(lang),
    read: () => serverCached(`home-feed:${lang}`, () => fetchHomeFeed(lang)),
    timeoutMs: HOME_FEED_TIMEOUT_MS,
    label: "home feed",
  });
}

/**
 * The home routes' loader: the hero's titles, its background and the
 * partners' row, rendered on the server.
 */
export async function loadHomePage(
  lang: SiteLang,
  queryClient?: QueryClient,
): Promise<HomeLoaderData> {
  // The server: everything in one read (docs/seo.md, «Ответ сервера»). In the
  // browser the parts below come from the query cache when they are there.
  if (typeof window === "undefined" && Date.now() >= atOnceOffUntil) {
    const page = await loadHomePageAtOnce(lang, queryClient);
    if (page) return page;
  }
  const [hero, heroData, partners, feed, featured, collections] = await Promise.all([
    fetchHomeHero(),
    fetchHeroData(lang),
    fetchPartnersForHome(),
    loadHomeFeed(lang, queryClient),
    loadFeatured(queryClient),
    loadWorldCollections(lang, queryClient),
  ]);
  return { hero, heroData, partners, feed, featured, collections };
}

type HomePageRow = {
  hero_settings: Parameters<typeof heroFromSettings>[0];
  hero_data: HeroData;
  partners: unknown;
  feed: unknown;
  featured: unknown;
  collections: unknown;
};

const HOME_PAGE_TIMEOUT_MS = 2500;
const TIMED_OUT = Symbol("timed out");
/** After get_home_page failed, this server process reads the parts for a while (before the migration it is not there). */
const AT_ONCE_RETRY_MS = 5 * 60_000;
let atOnceOffUntil = 0;

/**
 * get_home_page: the six parts of the home page in one request (on a freshly
 * started server process each request to Supabase opens its own connection).
 * Through the server's short memory, like the parts. Not in 2.5 s: the page
 * without them (it reads them itself, as when each part was late); a value
 * coming later is not put into the query cache (src/lib/loaderRead.ts). An
 * error (no such function before the migration, or a part failing): null —
 * the loader reads the parts one by one.
 */
async function loadHomePageAtOnce(
  lang: SiteLang,
  queryClient?: QueryClient,
): Promise<HomeLoaderData | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let row: HomePageRow | typeof TIMED_OUT;
  try {
    row = await Promise.race([
      serverCached(`home-page:${lang}`, () => rpc<HomePageRow>("get_home_page", { p_lang: lang })),
      new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), HOME_PAGE_TIMEOUT_MS);
      }),
    ]);
  } catch {
    atOnceOffUntil = Date.now() + AT_ONCE_RETRY_MS;
    return null;
  } finally {
    clearTimeout(timer);
  }
  if (row === TIMED_OUT) {
    return {
      hero: DEFAULT_HERO,
      heroData: { media: null, categories: [], fallback: true },
      partners: null,
      feed: null,
      featured: null,
      collections: null,
    };
  }
  const feed = toHomeFeed(row.feed);
  const featured = toFeaturedRow(row.featured);
  const collections = toWorldCollections(row.collections);
  queryClient?.setQueryData(carouselKeys.homeFeedIn(lang), feed);
  queryClient?.setQueryData(featuredKey, featured);
  queryClient?.setQueryData(worldCollectionsKey(lang), collections);
  return {
    hero: heroFromSettings(row.hero_settings),
    heroData: row.hero_data,
    partners: toPartners(row.partners),
    feed,
    featured,
    collections,
  };
}

/**
 * get_hero_data: the active background and the active categories. Kept at
 * most a minute (also read again every minute while the tab is visible);
 * with `live` the page follows changes (useLiveHeroUpdates).
 */
export function useHeroData(
  lang: SiteLang,
  { live = true, initial }: { live?: boolean; initial?: HeroData | undefined } = {},
) {
  useLiveHeroUpdates(lang, live);
  return useQuery({
    queryKey: heroDataKey(lang),
    staleTime: LIVE_MAX_AGE_MS,
    gcTime: LIVE_MAX_AGE_MS,
    refetchInterval: LIVE_MAX_AGE_MS,
    ...(initial ? { initialData: initial } : {}),
    // The built-in background from a failed load is read again right away.
    ...(initial?.fallback ? { initialDataUpdatedAt: 0 } : {}),
    queryFn: () => rpc<HeroData>("get_hero_data", { p_lang: lang }),
  });
}

/**
 * The client contract (docs/living-home.md): one channel with postgres_changes
 * on categories, site_hero_media and site_live_signal (it hears the changes
 * Realtime does not show guests, like a hidden category); any event refetches
 * get_hero_data (500 ms debounce). A hidden tab unsubscribes; when it is visible again it
 * subscribes and refetches. LIVE_MODE 'focus': no channel, refetch on focus.
 */
export function useLiveHeroUpdates(lang: SiteLang, enabled = true) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    let timer: number | undefined;
    const refetch = () => {
      void qc.invalidateQueries({ queryKey: heroDataKey(lang) });
      // A category turned gold (or not) is a change of categories too.
      void qc.invalidateQueries({ queryKey: featuredKey });
    };
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(refetch, LIVE_REFETCH_DEBOUNCE_MS);
    };

    if (LIVE_MODE === "focus") {
      const onVisible = () => document.visibilityState === "visible" && refetch();
      document.addEventListener("visibilitychange", onVisible);
      window.addEventListener("focus", refetch);
      return () => {
        document.removeEventListener("visibilitychange", onVisible);
        window.removeEventListener("focus", refetch);
        window.clearTimeout(timer);
      };
    }

    let channel: ReturnType<typeof supabase.channel> | null = null;
    const subscribe = () => {
      if (channel) return;
      channel = supabase
        .channel(`living-home-${lang}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "categories" }, soon)
        .on("postgres_changes", { event: "*", schema: "public", table: "site_hero_media" }, soon)
        .on("postgres_changes", { event: "*", schema: "public", table: "site_live_signal" }, soon)
        .subscribe();
    };
    const unsubscribe = () => {
      if (!channel) return;
      void supabase.removeChannel(channel);
      channel = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        subscribe();
        refetch();
      } else {
        unsubscribe();
      }
    };
    // The first subscription waits until the page has loaded and is idle: the
    // connection never competes with the first paint (the data came with the page).
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idle: number | undefined;
    let startTimer: number | undefined;
    const start = () => {
      const go = () => document.visibilityState === "visible" && subscribe();
      if (w.requestIdleCallback) idle = w.requestIdleCallback(go, { timeout: 3000 });
      else startTimer = window.setTimeout(go, 1000);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("load", start);
      if (idle !== undefined) w.cancelIdleCallback?.(idle);
      window.clearTimeout(startTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [lang, enabled, qc]);
}

/** The live feed refreshes this often while the tab is visible, and when it comes back. */
const LIVE_FEED_REFRESH_MS = 5 * 60_000;

/**
 * get_live_feed: contest posts, reviews and more tours for the moving rows of
 * «Что происходит на Tourricon». One call for the three rows.
 */
export function useLiveFeed(lang: SiteLang, { limit = 16, enabled = true } = {}) {
  return useQuery({
    queryKey: ["live-feed", lang, limit],
    enabled,
    staleTime: LIVE_MAX_AGE_MS,
    refetchInterval: LIVE_FEED_REFRESH_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    queryFn: () => rpc<LiveFeed>("get_live_feed", { p_lang: lang, p_limit: limit }),
  });
}

/* ---------------- Admin: reads ---------------- */

const adminHeroKey = ["admin", "hero-media"] as const;
const adminCategoryPhotosKey = ["admin", "category-photos"] as const;

/** Every background, newest first (admins read the whole table). */
export function useAdminHeroMedia() {
  return useQuery({
    queryKey: adminHeroKey,
    queryFn: async () => {
      const { data, error } = await untypedSupabase
        .from("site_hero_media")
        .select("*")
        .order("is_active", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as AdminHeroMedia[];
    },
  });
}

/** Every category's photo and where it comes from («Своё фото» / «Из тура» / «Нет»). */
export function useAdminCategoryPhotos() {
  return useQuery({
    queryKey: adminCategoryPhotosKey,
    queryFn: () => rpc<AdminCategoryPhoto[]>("admin_list_category_photos"),
  });
}

/* ---------------- Admin: changes ---------------- */

/** What admin_upsert_hero_media takes; widths and the length come from the browser. */
export type HeroMediaPayload = {
  id?: string;
  kind: HeroMediaKind;
  image_url?: string | null;
  image_width?: number | null;
  mobile_image_url?: string | null;
  mobile_image_width?: number | null;
  video_mp4_url?: string | null;
  video_webm_url?: string | null;
  video_duration?: number | null;
  poster_url?: string | null;
  poster_width?: number | null;
  alt_ru: string;
  alt_en?: string | null;
  place_label_ru?: string | null;
  place_label_en?: string | null;
  place_href?: string | null;
  focal_x: number;
  focal_y: number;
};

function useInvalidateLiving() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["admin"] });
    void qc.invalidateQueries({ queryKey: ["hero-data"] });
  };
}

/** Removes files from site-media; a file that stays behind is harmless, so this never fails. */
async function removeFiles(paths: readonly (string | null | undefined)[]) {
  // A photo goes with its smaller copies (uploadSitePhoto).
  const list = paths.filter((p): p is string => !!p).flatMap((p) => [p, ...sitePhotoCopies(p)]);
  if (list.length === 0) return;
  const { error } = await supabase.storage.from(SITE_MEDIA_BUCKET).remove(list);
  if (error) console.warn("[living-home] could not remove files", list, error);
}

/**
 * Of these files, removes the ones nothing uses any more
 * (admin_unused_site_media): what an edit replaced or a cancelled form uploaded.
 */
export async function removeUnusedSiteMedia(urls: readonly (string | null | undefined)[]) {
  const list = [...new Set(urls.filter((u): u is string => !!u))];
  if (list.length === 0) return;
  try {
    await removeFiles(await rpc<string[]>("admin_unused_site_media", { p_urls: list }));
  } catch (e) {
    console.warn("[living-home] could not check files", list, e);
  }
}

/**
 * Saves a background; with `activate` it also becomes the active one, then the
 * `discard` files (replaced or unused uploads) are removed if nothing uses them.
 * Returns its id.
 */
export function useSaveHeroMedia() {
  const invalidate = useInvalidateLiving();
  return useMutation({
    mutationFn: async ({
      payload,
      activate,
      discard = [],
    }: {
      payload: HeroMediaPayload;
      activate: boolean;
      discard?: readonly (string | null | undefined)[];
    }) => {
      const id = await rpc<string>("admin_upsert_hero_media", { p_data: payload });
      if (activate) await rpc("admin_set_active_hero_media", { p_id: id });
      await removeUnusedSiteMedia(discard);
      return id;
    },
    onSettled: invalidate,
  });
}

export function useSetActiveHeroMedia() {
  const invalidate = useInvalidateLiving();
  return useMutation({
    mutationFn: (id: string) => rpc("admin_set_active_hero_media", { p_id: id }),
    onSettled: invalidate,
  });
}

/** Deletes a background, then its files (the function returns which ones). */
export function useDeleteHeroMedia() {
  const invalidate = useInvalidateLiving();
  return useMutation({
    mutationFn: async (id: string) => {
      const { paths } = await rpc<{ paths: string[] }>("admin_delete_hero_media", { p_id: id });
      await removeFiles(paths);
    },
    onSettled: invalidate,
  });
}

export type CategoryCoverPayload = {
  categoryId: string;
  /** null removes the photo */
  url: string | null;
  altRu: string;
  altEn: string;
  focalX: number;
  focalY: number;
};

/** Sets, replaces or removes a category's photo, then removes the old file. */
export function useUpdateCategoryCover() {
  const invalidate = useInvalidateLiving();
  return useMutation({
    mutationFn: async (p: CategoryCoverPayload) => {
      const { removed_path } = await rpc<{ removed_path: string | null }>(
        "admin_update_category_cover",
        {
          p_category_id: p.categoryId,
          p_url: p.url,
          p_alt_ru: p.altRu,
          p_alt_en: p.altEn,
          p_focal_x: p.focalX,
          p_focal_y: p.focalY,
        },
      );
      await removeFiles([removed_path]);
    },
    onSettled: invalidate,
  });
}

/** A link as people read it: «/tours?q=%D0%90…» → «/tours?q=Ала-Арча». */
export function readableLink(href: string): string {
  try {
    return decodeURI(href);
  } catch {
    return href;
  }
}

/* ---------------- Admin: files ---------------- */

/** A friendly Russian message for a file that does not fit. */
export class MediaFileError extends Error {}

const MB = 1024 * 1024;
const formatMb = (bytes: number) => `${Math.round(bytes / MB)} МБ`;

/** Width and height of an image file, after checking its type and size. */
export async function checkImageFile(
  file: File,
  minWidth: number,
): Promise<{ width: number; height: number }> {
  if (!MEDIA_LIMITS.imageTypes.includes(file.type)) {
    throw new MediaFileError("Фото — только JPG, PNG или WebP.");
  }
  if (file.size > MEDIA_LIMITS.imageMaxBytes) {
    throw new MediaFileError(
      `Фото весит ${formatMb(file.size)} — нужно не больше ${formatMb(MEDIA_LIMITS.imageMaxBytes)}.`,
    );
  }
  const size = await imageSize(file);
  if (size.width < minWidth) {
    throw new MediaFileError(
      `Фото ${size.width} пикселей в ширину — нужно не меньше ${minWidth}. Возьмите фото крупнее.`,
    );
  }
  return size;
}

function imageSize(file: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new MediaFileError("Не получилось открыть фото. Попробуйте другой файл."));
    };
    img.src = url;
  });
}

export type VideoInfo = { duration: number; width: number; height: number };

/**
 * Checks a hero video: MP4 (H.264) or, as the extra file, WebM; up to 15 MB
 * and 20 seconds (read from the file's metadata).
 */
export async function checkVideoFile(file: File, format: "mp4" | "webm"): Promise<VideoInfo> {
  const type = format === "mp4" ? "video/mp4" : "video/webm";
  if (file.type !== type) {
    throw new MediaFileError(
      format === "mp4"
        ? "Видео — в формате MP4 (H.264)."
        : "Дополнительное видео — в формате WebM.",
    );
  }
  if (file.size > MEDIA_LIMITS.videoMaxBytes) {
    throw new MediaFileError(
      `Видео весит ${formatMb(file.size)} — нужно не больше ${formatMb(MEDIA_LIMITS.videoMaxBytes)}. Сожмите его или сократите.`,
    );
  }
  if (format === "mp4") {
    const codec = await mp4Codec(file);
    if (codec === "hevc") {
      throw new MediaFileError(
        "Видео в формате HEVC (так снимает iPhone) открывается не во всех браузерах. Сохраните его в H.264.",
      );
    }
  }
  const info = await videoInfo(file);
  if (info.duration > MEDIA_LIMITS.videoMaxSeconds + 0.5) {
    throw new MediaFileError(
      `Видео длится ${Math.round(info.duration)} с — нужно не больше ${MEDIA_LIMITS.videoMaxSeconds} секунд.`,
    );
  }
  return info;
}

/** The MP4's video codec by its sample entry: 'avc1' (H.264) or 'hvc1'/'hev1' (HEVC). */
export async function mp4Codec(file: File): Promise<"h264" | "hevc" | "unknown"> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const find = (tag: string) => {
    const [a, b, c, d] = [...tag].map((ch) => ch.charCodeAt(0));
    for (let i = 0; i < bytes.length - 3; i++) {
      if (bytes[i] === a && bytes[i + 1] === b && bytes[i + 2] === c && bytes[i + 3] === d)
        return true;
    }
    return false;
  };
  if (find("avc1")) return "h264";
  if (find("hvc1") || find("hev1")) return "hevc";
  return "unknown";
}

/** How long the browser gets to open a video or show one of its frames. */
const VIDEO_WAIT_MS = 10_000;

function loadVideo(src: Blob): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    const fail = () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(video.src);
      reject(new MediaFileError("Не получилось открыть видео. Попробуйте другой файл."));
    };
    // Never «Проверяем файл…» for ever: a browser that cannot open it gets an error.
    const timer = window.setTimeout(fail, VIDEO_WAIT_MS);
    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      resolve(video);
    };
    video.onerror = fail;
    video.src = URL.createObjectURL(src);
  });
}

async function videoInfo(file: File): Promise<VideoInfo> {
  const video = await loadVideo(file);
  const info = {
    duration: await knownDuration(video),
    width: video.videoWidth,
    height: video.videoHeight,
  };
  URL.revokeObjectURL(video.src);
  return info;
}

/**
 * Files recorded in a browser (MediaRecorder) carry no length: the video
 * reports Infinity until it is played or seeked to the end.
 */
function knownDuration(video: HTMLVideoElement): Promise<number> {
  if (Number.isFinite(video.duration)) return Promise.resolve(video.duration);
  return new Promise((resolve) => {
    const done = () => {
      if (!Number.isFinite(video.duration)) return;
      video.removeEventListener("durationchange", done);
      resolve(video.duration);
    };
    video.addEventListener("durationchange", done);
    video.currentTime = Number.MAX_SAFE_INTEGER;
    window.setTimeout(() => resolve(video.duration), 5000);
  });
}

const FRAME_FAILED =
  "Не получилось взять кадр из видео на этом устройстве. Загрузите обложку сами: JPG, PNG или WebP от 1920 px в ширину.";

/** Resolves on the element's event, or rejects with `message` after VIDEO_WAIT_MS. */
function once(video: HTMLVideoElement, event: string, message: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      window.clearTimeout(timer);
      video.removeEventListener(event, done);
      resolve();
    };
    const timer = window.setTimeout(() => {
      video.removeEventListener(event, done);
      reject(new MediaFileError(message));
    }, VIDEO_WAIT_MS);
    video.addEventListener(event, done);
  });
}

/**
 * «Взять кадр из видео»: a frame (at `at` seconds, by default a second in) as
 * a JPEG the size of the video — the poster.
 *
 * Safari on iPhone and iPad loads no frames into a video that nobody plays
 * (it ignores preload): there the seek never ends. So the video goes into the
 * page, invisible, and plays muted for a moment first; every wait has a limit,
 * and when it runs out the admin is asked to upload the cover.
 */
export async function captureVideoFrame(file: File, at?: number): Promise<File> {
  const video = await loadVideo(file);
  video.setAttribute("aria-hidden", "true");
  video.style.cssText =
    "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
  document.body.appendChild(video);
  try {
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      const loaded = once(video, "loadeddata", FRAME_FAILED);
      // Not awaited: play() may never settle where it is not allowed; the data may come anyway.
      void video.play().then(
        () => video.pause(),
        () => undefined,
      );
      await loaded;
      video.pause();
    }
    const time = Math.min(at ?? 1, Math.max(video.duration - 0.1, 0));
    const seeked = once(video, "seeked", FRAME_FAILED);
    video.currentTime = time;
    await seeked;
    // The frame is painted on the next one (Safari draws an empty canvas before that).
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.9),
    );
    if (!blob) throw new MediaFileError(FRAME_FAILED);
    return new File([blob], "poster.jpg", { type: "image/jpeg" });
  } finally {
    video.pause();
    video.remove();
    URL.revokeObjectURL(video.src);
  }
}

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "application/pdf": "pdf",
};

/** PUT-like upload of one file through XMLHttpRequest, for its progress (0–1). */
async function putFile(file: Blob, path: string, onProgress: (share: number) => void) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new MediaFileError("Войдите заново и повторите загрузку.");
  const base = import.meta.env["VITE_SUPABASE_URL"] as string;
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${base}/storage/v1/object/${SITE_MEDIA_BUCKET}/${path}`);
    xhr.setRequestHeader("authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string);
    xhr.setRequestHeader("content-type", file.type);
    xhr.setRequestHeader("cache-control", "max-age=31536000");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new MediaFileError("Файл не загрузился. Попробуйте ещё раз."));
    xhr.onerror = () => reject(new MediaFileError("Файл не загрузился: нет соединения."));
    xhr.send(file);
  });
}

const publicUrl = (path: string) =>
  supabase.storage.from(SITE_MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;

/**
 * Uploads a file (a video) to site-media/{folder}/{uuid}.{ext} with progress
 * (0–100; supabase-js has no upload progress, so this is the same request
 * through XMLHttpRequest). Returns its public URL.
 */
export async function uploadSiteMedia(
  file: Blob,
  folder: "hero" | "categories" | "partners" | "esim" | "about" | "tutorials" | "shop",
  onProgress: (percent: number) => void = () => {},
): Promise<string> {
  const path = `${folder}/${crypto.randomUUID()}.${EXT[file.type] ?? "bin"}`;
  await putFile(file, path, (share) => onProgress(Math.round(share * 100)));
  onProgress(100);
  return publicUrl(path);
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new MediaFileError("Не получилось открыть фото. Попробуйте другой файл."));
    };
    img.src = url;
  });
}

/** The photo `width` px wide (never wider than it is), as WebP — JPEG where the browser cannot. */
async function encodePhoto(img: HTMLImageElement, width: number): Promise<Blob> {
  const scale = Math.min(1, width / img.naturalWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new MediaFileError("Не получилось подготовить фото. Попробуйте другой браузер.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const toBlob = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  const webp = await toBlob("image/webp", 0.8);
  const blob = webp?.type === "image/webp" ? webp : await toBlob("image/jpeg", 0.85);
  if (!blob) throw new MediaFileError("Не получилось подготовить фото. Попробуйте другой файл.");
  return blob;
}

/**
 * A hero or category photo: up to 2400 px wide, as WebP, saved as
 * site-media/{folder}/{uuid}-2400w.webp with -1600w and -800w copies next to
 * it (src/lib/images.ts picks the size; removing the photo removes them).
 * Image transformations are not needed for phones to get a small file.
 * Returns the URL of the full one and its width.
 */
export async function uploadSitePhoto(
  file: File,
  folder: "hero" | "categories",
  onProgress: (percent: number) => void = () => {},
): Promise<{ url: string; width: number }> {
  const img = await loadImage(file);
  try {
    const sizes = [...SITE_PHOTO_WIDTHS].reverse(); // 2400 first: the server checks it
    const blobs = await Promise.all(sizes.map((w) => encodePhoto(img, w)));
    const ext = blobs[0]!.type === "image/webp" ? "webp" : "jpg";
    const id = crypto.randomUUID();
    const total = blobs.reduce((n, b) => n + b.size, 0);
    let done = 0;
    for (const [i, blob] of blobs.entries()) {
      await putFile(blob, `${folder}/${id}-${sizes[i]}w.${ext}`, (share) =>
        onProgress(Math.round(((done + share * blob.size) / total) * 100)),
      );
      done += blob.size;
    }
    onProgress(100);
    return {
      url: publicUrl(`${folder}/${id}-${sizes[0]}w.${ext}`),
      width: Math.min(img.naturalWidth, sizes[0]!),
    };
  } finally {
    URL.revokeObjectURL(img.src);
  }
}
