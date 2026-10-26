import type { LinkHTMLAttributes } from "react";
import type { SiteLang } from "@/i18n";
import { getImageUrl, getSrcSet } from "@/lib/images";
import { defaultHeroMedia } from "@/lib/livingHome";
import type { HeroData, HeroMedia } from "@/types/living";

/* The hero's pictures (docs/living-home.md): sizes, keys, preloading. */

export const HERO_WIDTHS = [800, 1600, 2400] as const;
/** Phones get the admin's phone photo when there is one, and the phone video. */
export const PHONE_QUERY = "(max-width: 767px)";

export type HeroBg =
  | { type: "media"; media: HeroMedia }
  | { type: "photo"; id: string; url: string; alt: string; focalX: number; focalY: number };

/** Same key: same pictures (texts or the focal point may change in place). */
export function heroBgKey(bg: HeroBg): string {
  if (bg.type === "photo") return `photo:${bg.id}:${bg.url}`;
  const m = bg.media;
  return [
    "media",
    m.id,
    m.kind,
    m.image_url,
    m.poster_url,
    m.mobile_image_url,
    m.video_mp4_url,
    m.video_webm_url,
    m.mobile_video_mp4_url,
  ].join(":");
}

/** The picture a media background shows first: the photo, or the video's poster. */
export function mediaImage(m: HeroMedia): string | null {
  return m.kind === "video" ? m.poster_url : m.image_url;
}

type LinkAttrs = LinkHTMLAttributes<HTMLLinkElement>;

/**
 * Preloads the hero's first picture (the LCP element): the photo or the
 * video's poster; on phones the phone photo when there is one.
 */
export function heroPreloadLinks(data: HeroData | undefined, lang: SiteLang): LinkAttrs[] {
  const media = data?.media ?? defaultHeroMedia(lang);
  const main = mediaImage(media);
  const link = (url: string, mq?: string): LinkAttrs => {
    const srcSet = getSrcSet(url, HERO_WIDTHS);
    return {
      rel: "preload",
      as: "image",
      href: getImageUrl(url, { width: 1600 }),
      ...(srcSet ? { imageSrcSet: srcSet, imageSizes: "100vw" } : {}),
      fetchPriority: "high",
      ...(mq ? { media: mq } : {}),
    };
  };
  if (!main) return [];
  if (!media.mobile_image_url) return [link(main)];
  return [link(media.mobile_image_url, PHONE_QUERY), link(main, "(min-width: 768px)")];
}

/** Loads one category photo ahead of a tap, at the size the hero will ask for. */
const preloaded = new Set<string>();
export function preloadPhoto(url: string) {
  if (preloaded.has(url) || typeof window === "undefined") return;
  preloaded.add(url);
  const img = new Image();
  const srcSet = getSrcSet(url, HERO_WIDTHS);
  if (srcSet) {
    img.sizes = "100vw";
    img.srcset = srcSet;
  }
  img.src = getImageUrl(url, { width: 1600 });
}
