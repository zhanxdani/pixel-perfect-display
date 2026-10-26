import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestUrl } from "@tanstack/react-start/server";
import shareImage from "@/assets/hero-kyrgyzstan.jpg";
import { localePath, SITE_LANGS, type SiteLang } from "@/i18n";

/**
 * The site's origin for absolute links in meta tags. Messengers (WhatsApp,
 * Telegram) need absolute og:image / og:url. SITE_URL (or VITE_SITE_URL)
 * wins when set, e.g. for a custom domain; otherwise the request's host.
 */
export const siteOrigin = createIsomorphicFn()
  .server(() => {
    const configured = process.env["SITE_URL"] || process.env["VITE_SITE_URL"];
    if (configured) return configured.replace(/\/+$/, "");
    return getRequestUrl({ xForwardedHost: true, xForwardedProto: true }).origin;
  })
  .client(() => {
    const configured = import.meta.env["VITE_SITE_URL"] as string | undefined;
    return configured ? configured.replace(/\/+$/, "") : window.location.origin;
  });

const OG_LOCALES: Record<SiteLang, string> = { ru: "ru_RU", en: "en_US", ky: "ky_KG" };

const absolute = (url: string) => (/^https?:\/\//.test(url) ? url : `${siteOrigin()}${url}`);

/**
 * Title, description and the Open Graph / Twitter tags for a public page.
 * Without an image the page shares the mountain photo.
 */
export function seo({
  title,
  description,
  path,
  image,
  imageAlt,
  type = "website",
  lang = "ru",
}: {
  title: string;
  description: string;
  /** Path of the page, for og:url. */
  path?: string;
  image?: string | null;
  imageAlt?: string;
  type?: "website" | "article";
  /** The page's language (Russian by default). */
  lang?: SiteLang;
}) {
  const img = absolute(image || shareImage);
  const meta: { title?: string; name?: string; property?: string; content?: string }[] = [
    { title },
    { name: "description", content: description },
    { property: "og:site_name", content: "Tourricon" },
    { property: "og:locale", content: OG_LOCALES[lang] },
    { property: "og:type", content: type },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:image", content: img },
    { property: "og:image:alt", content: imageAlt ?? title },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: img },
  ];
  if (!image) {
    meta.push(
      { property: "og:image:width", content: "1920" },
      { property: "og:image:height", content: "1200" },
    );
  }
  if (path) meta.push({ property: "og:url", content: absolute(path) });
  return meta;
}

/**
 * <link> tags of a page that exists in every language: canonical (this
 * language) and hreflang alternates (ru, en, ky, x-default → Russian).
 * `path` is the Russian path ("/", "/tours").
 */
export function alternates(path: string, lang: SiteLang) {
  return [
    { rel: "canonical", href: absolute(localePath(lang, path)) },
    ...SITE_LANGS.map((l) => ({
      rel: "alternate",
      hrefLang: l,
      href: absolute(localePath(l, path)),
    })),
    { rel: "alternate", hrefLang: "x-default", href: absolute(path) },
  ];
}
