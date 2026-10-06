/**
 * Image URLs at the size they are shown (docs/carousels.md).
 *
 * - Supabase Storage (…/storage/v1/object/public/…): Storage image
 *   transformations (…/storage/v1/render/image/public/…?width=&quality=),
 *   when they are enabled for the project — set
 *   VITE_SUPABASE_IMAGE_TRANSFORMS=true. Until then the original is used.
 * - Unsplash (images.unsplash.com): w, q, auto=format.
 * - Anything else (other hosts, /demo/… files): unchanged.
 */

/** Widths for tour cards and for galleries. */
export const CARD_IMAGE_WIDTHS = [400, 800] as const;
export const GALLERY_IMAGE_WIDTHS = [400, 800, 1600] as const;

const DEFAULT_QUALITY = 75;
const STORAGE_OBJECT_PATH = "/storage/v1/object/public/";
const STORAGE_RENDER_PATH = "/storage/v1/render/image/public/";

export const STORAGE_TRANSFORMS_ENABLED =
  import.meta.env["VITE_SUPABASE_IMAGE_TRANSFORMS"] === "true";

export type ImageOptions = { width: number; quality?: number };

function parse(url: string): URL | null {
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

const isUnsplash = (u: URL) =>
  /(^|\.)unsplash\.com$/i.test(u.hostname) && u.hostname !== "unsplash.com";

/** The URL of the image resized to `width` (or the URL itself when it cannot be resized). */
export function getImageUrl(
  url: string,
  { width, quality = DEFAULT_QUALITY }: ImageOptions,
): string {
  const u = parse(url);
  if (!u) return url;
  const w = String(Math.max(1, Math.round(width)));
  const q = String(Math.min(100, Math.max(20, Math.round(quality))));

  if (u.pathname.includes(STORAGE_OBJECT_PATH)) {
    if (!STORAGE_TRANSFORMS_ENABLED) return url;
    u.pathname = u.pathname.replace(STORAGE_OBJECT_PATH, STORAGE_RENDER_PATH);
    u.searchParams.set("width", w);
    u.searchParams.set("quality", q);
    return u.toString();
  }

  if (isUnsplash(u)) {
    u.searchParams.set("w", w);
    u.searchParams.set("q", q);
    u.searchParams.set("auto", "format");
    return u.toString();
  }

  return url;
}

/** Whether getImageUrl can resize this URL. */
export function canResizeImage(url: string): boolean {
  return getImageUrl(url, { width: 400 }) !== url;
}

/**
 * srcset for the widths, e.g. "…?width=400 400w, …?width=800 800w".
 * undefined when the URL cannot be resized (then pass just src).
 */
export function getSrcSet(
  url: string,
  widths: readonly number[] = CARD_IMAGE_WIDTHS,
  quality?: number,
): string | undefined {
  if (!canResizeImage(url)) return undefined;
  return widths
    .map(
      (width) =>
        `${getImageUrl(url, quality === undefined ? { width } : { width, quality })} ${width}w`,
    )
    .join(", ");
}
