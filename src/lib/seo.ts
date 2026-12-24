import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestUrl } from "@tanstack/react-start/server";
import shareImage from "@/assets/hero-kyrgyzstan.jpg";
import { dictionary, langFromPath, localePath, SITE_LANGS, type SiteLang } from "@/i18n";
import type { StaffTexts } from "@/i18n/staffTexts";
import { isProductionHost, PRODUCTION_ORIGIN } from "@/lib/site";

export { PRODUCTION_ORIGIN } from "@/lib/site";

/**
 * Whether demo content — tours, organizers and contests marked is_demo, the
 * sample partners and the sample shops of «Всё для туристов» (slug demo-…) —
 * is indexed and listed in the sitemaps.
 * false: their pages get noindex,follow and leave the sitemaps, so made-up
 * tours and reviews never show in search (docs/seo.md, «Демо-контент»).
 */
export const INDEX_DEMO_CONTENT = false;

/**
 * The site's origin for absolute links: canonical, hreflang, og:url and
 * og:image (messengers need absolute ones), JSON-LD, sitemaps. The
 * production site under any of its names is always PRODUCTION_ORIGIN — a
 * setting left from another address does not move it; elsewhere SITE_URL (or
 * VITE_SITE_URL) when set, and previews and localhost their own origin.
 */
export const siteOrigin = createIsomorphicFn()
  .server(() => {
    const url = getRequestUrl({ xForwardedHost: true, xForwardedProto: true });
    if (isProductionHost(url.hostname)) return PRODUCTION_ORIGIN;
    const configured = process.env["SITE_URL"] || process.env["VITE_SITE_URL"];
    return configured ? configured.replace(/\/+$/, "") : url.origin;
  })
  .client(() => {
    if (isProductionHost(window.location.hostname)) return PRODUCTION_ORIGIN;
    const configured = import.meta.env["VITE_SITE_URL"] as string | undefined;
    return configured ? configured.replace(/\/+$/, "") : window.location.origin;
  });

/** The path being rendered: the request's on the server, the address bar's in the browser. */
export const currentPathname = createIsomorphicFn()
  .server(() => getRequestUrl().pathname)
  .client(() => window.location.pathname);

const OG_LOCALES: Record<SiteLang, string> = { ru: "ru_RU", en: "en_US", ky: "ky_KG" };

export const absolute = (url: string) => (/^https?:\/\//.test(url) ? url : `${siteOrigin()}${url}`);

/** What robots may do with a page. Indexable pages also allow large image previews. */
export type Robots = "index,follow" | "noindex,follow" | "noindex,nofollow";

/** The robots meta tag. Private pages: noindex() — login and sign-up: noindex("noindex,follow"). */
export function noindex(robots: Exclude<Robots, "index,follow"> = "noindex,nofollow") {
  return { name: "robots", content: robots };
}

let staffTexts: StaffTexts | undefined;

/**
 * The head of a page for the team or of a cabinet: its title is in the
 * Russian-only texts (src/i18n/staffTexts.ts), which come with such a page and
 * not with the site — a route's head is in the bundle every visitor loads.
 *
 * Once the texts are here the head is ready at once: the router waits for a
 * head at every change of the address, and a switch kept there (a filter's
 * tick) would jump back for that moment.
 */
export const staffHead = (title: (texts: StaffTexts) => string) => () => {
  // No module: the page is being reloaded for it (watchForNewBuild).
  const head = () => ({
    meta: [...(staffTexts ? [{ title: title(staffTexts) }] : []), noindex()],
  });
  if (staffTexts) return head();
  return import("@/i18n/staffTexts").then((m: { default: StaffTexts } | undefined) => {
    staffTexts = m?.default;
    return head();
  });
};

const TITLE_MAX = 60;
const DESCRIPTION_MAX = 160;

/**
 * Text for a meta description: markdown and line breaks gone, at most
 * ~160 characters, cut on a word boundary with «…».
 */
export function metaDescription(text: string | null | undefined, max = DESCRIPTION_MAX): string {
  const plain = (text ?? "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+•]|\d+[.)])\s+/gm, "")
    .replace(/(\*\*|__|`|~~)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  const words = space > max * 0.6 ? cut.slice(0, space) : cut;
  return `${words.replace(/[\s,.;:—–-]+$/, "")}…`;
}

/**
 * Title, description, robots and the Open Graph / Twitter tags of a page.
 * Without an image the page shares the mountain photo. og:locale:alternate
 * comes from the page's hreflang (RootShell in __root.tsx): head() keeps
 * one meta per property.
 */
export function seo({
  title,
  description,
  path,
  image,
  imageAlt,
  imageWidth,
  imageHeight,
  type = "website",
  lang = "ru",
  robots = "index,follow",
  share,
}: {
  title: string;
  description: string;
  /** Path of the page (with its language prefix), for og:url. */
  path: string;
  image?: string | null;
  imageAlt?: string;
  imageWidth?: number;
  imageHeight?: number;
  type?: "website" | "article";
  /** The page's language (Russian by default). */
  lang?: SiteLang;
  robots?: Robots;
  /**
   * The link preview's own title and description (Open Graph and the Twitter
   * card), when they differ from the page's: the home page's offer from the
   * admin panel (docs/share-preview.md). <title> and the meta description —
   * what search shows — stay the page's.
   */
  share?: { title?: string | null; description?: string | null };
}) {
  if (import.meta.env.DEV && title.length > TITLE_MAX) {
    console.warn(`[seo] title longer than ${TITLE_MAX} characters (${title.length}): ${title}`);
  }
  const text = metaDescription(description);
  const shareTitle = share?.title || title;
  const shareText = share?.description ? metaDescription(share.description, 300) : text;
  const img = absolute(image || shareImage);
  const size = image
    ? imageWidth && imageHeight
      ? { width: imageWidth, height: imageHeight }
      : null
    : { width: 1920, height: 1200 };
  const meta: { title?: string; name?: string; property?: string; content?: string }[] = [
    { title },
    { name: "description", content: text },
    {
      name: "robots",
      content: robots === "index,follow" ? "index,follow,max-image-preview:large" : robots,
    },
    { property: "og:site_name", content: "Tourricon" },
    { property: "og:locale", content: OG_LOCALES[lang] },
    { property: "og:type", content: type },
    { property: "og:title", content: shareTitle },
    { property: "og:description", content: shareText },
    { property: "og:url", content: absolute(path) },
    { property: "og:image", content: img },
    { property: "og:image:alt", content: imageAlt ?? shareTitle },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: shareTitle },
    { name: "twitter:description", content: shareText },
    { name: "twitter:image", content: img },
  ];
  if (size) {
    meta.push(
      { property: "og:image:width", content: String(size.width) },
      { property: "og:image:height", content: String(size.height) },
    );
  }
  return meta;
}

/**
 * <link> tags of a page: canonical and hreflang alternates. `path` is the
 * Russian path ("/", "/tours/burana-day"); `langs` the languages the page
 * exists in, all by default. A language the page is not in (its text fell
 * back to another) points its canonical at the first of `langs` — the
 * original — and stays out of hreflang. x-default: Russian when it exists.
 */
export function alternates(path: string, lang: SiteLang, langs: readonly SiteLang[] = SITE_LANGS) {
  const own = langs.length ? langs : SITE_LANGS;
  const canonical = own.includes(lang) ? lang : own[0]!;
  const fallback = own.includes("ru") ? "ru" : own[0]!;
  return [
    { rel: "canonical", href: absolute(localePath(canonical, path)) },
    ...own.map((l) => ({
      rel: "alternate",
      hrefLang: l,
      href: absolute(localePath(l, path)),
    })),
    { rel: "alternate", hrefLang: "x-default", href: absolute(localePath(fallback, path)) },
  ];
}

/** The head of a «not found» page in the language of `pathname`: 404 texts, noindex. */
export function notFoundHead(pathname = currentPathname()) {
  const lang = langFromPath(pathname);
  const t = dictionary(lang).pages.notFound;
  return {
    meta: [
      { title: `${t.title} — Tourricon` },
      { name: "description", content: t.description },
      noindex("noindex,follow"),
    ],
  };
}
