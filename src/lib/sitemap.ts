import { localePath, SITE_LANGS, type SiteLang } from "@/i18n";
import { isListed, listPageFacts, type PageFacts, type PageKind } from "@/lib/pageLangs";
import { INDEX_DEMO_CONTENT, siteOrigin } from "@/lib/seo";
import { fetchShopSwitches, isSampleShop } from "@/lib/shop";
import type { FlagKey, SiteFlagsAnswer } from "@/lib/siteFlags";
import { untypedSupabase } from "@/lib/tours";

/*
 * Sitemaps (docs/seo.md, «Sitemap»): /sitemap.xml lists the files below,
 * each <url> is one language version of a page with its hreflang
 * alternates (the languages the page exists in, x-default) and <lastmod>.
 * Read as a guest: only what is public. Server routes in
 * src/routes/sitemap*.xml.ts.
 */

export const SITEMAPS = [
  "pages",
  "tours",
  "organizers",
  "partners",
  "contests",
  "shop",
  "hotels",
] as const;
export type SitemapName = (typeof SITEMAPS)[number];

/** Pages without a slug, in every language. */
const STATIC_PAGES = [
  "/",
  "/tours",
  "/about",
  "/tutorials",
  "/quiz",
  "/for-organizers",
  "/investors",
  "/partners",
  "/partnership",
  "/contests",
  "/terms",
  "/privacy",
  "/delete-account",
];

const KIND_PATH: Record<PageKind, string> = {
  tour: "/tours",
  organizer: "/organizers",
  partner: "/partners",
  contest: "/contests",
};

/** The protocol's limit per file; split into pages if a list ever gets near it. */
const MAX_URLS = 50_000;

const xml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type Page = {
  path: string;
  langs: readonly SiteLang[];
  listed: readonly SiteLang[];
  lastmod: string | null;
};

function urlset(pages: Page[]): string {
  const origin = siteOrigin();
  const href = (lang: SiteLang, path: string) => xml(`${origin}${localePath(lang, path)}`);
  const urls: string[] = [];
  for (const p of pages) {
    const fallback: SiteLang = p.langs.includes("ru") ? "ru" : p.langs[0]!;
    const links = [
      ...p.langs.map(
        (l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${href(l, p.path)}"/>`,
      ),
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${href(fallback, p.path)}"/>`,
    ].join("\n");
    for (const lang of p.listed) {
      urls.push(
        [
          "  <url>",
          `    <loc>${href(lang, p.path)}</loc>`,
          ...(p.lastmod ? [`    <lastmod>${p.lastmod.slice(0, 10)}</lastmod>`] : []),
          links,
          "  </url>",
        ].join("\n"),
      );
    }
  }
  if (urls.length > MAX_URLS) {
    console.warn(`[sitemap] ${urls.length} URLs, over ${MAX_URLS}: split the file`);
    urls.length = MAX_URLS;
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
}

const entityPages = (kind: PageKind, facts: PageFacts[]): Page[] =>
  facts.map((f) => ({
    path: `${KIND_PATH[kind]}/${f.slug}`,
    langs: f.langs,
    listed: f.langs.filter((l) => isListed(f, l)),
    lastmod: f.updatedAt,
  }));

const KINDS: Record<Exclude<SitemapName, "pages" | "shop" | "hotels">, PageKind> = {
  tours: "tour",
  organizers: "organizer",
  partners: "partner",
  contests: "contest",
};

/**
 * «Всё для туристов» (docs/shop.md): the section's page, the shops and the
 * things, each in the languages it exists in (shop_sitemap() in the
 * database). Empty until the section is switched on (SHOP_ON) and while an
 * administrator keeps it hidden («Скрыть раздел»).
 */
async function shopPages(): Promise<Page[]> {
  if (!(await fetchShopSwitches()).shopOpen) return [];
  const { data, error } = await untypedSupabase.rpc("shop_sitemap");
  if (error) throw error;
  const all = (data ?? []) as { path: string; updated_at: string | null; langs: string[] }[];
  // «/shop/sellers/<shop>» and «/shop/<shop>/<thing>»: a sample shop's pages are
  // noindex (shopSeo.ts), so the sitemap does not name them either.
  const shopOf = (path: string) => {
    const [, , a, b] = path.split("/");
    return a === "sellers" ? b : a;
  };
  const rows = INDEX_DEMO_CONTENT ? all : all.filter((r) => !isSampleShop(shopOf(r.path)));
  return [
    { path: "/shop", langs: SITE_LANGS, listed: SITE_LANGS, lastmod: null },
    // «Стать продавцом» (docs/shop.md, «Режим магазина»).
    { path: "/shop/sell", langs: SITE_LANGS, listed: SITE_LANGS, lastmod: null },
    ...rows.map((r) => {
      const langs = SITE_LANGS.filter((l) => r.langs.includes(l));
      return { path: r.path, langs, listed: langs, lastmod: r.updated_at };
    }),
  ];
}

/**
 * Pages behind a rollout flag — «Батл областей» (docs/battle.md), «В походе»
 * (docs/hike-guides.md) and the Android app (docs/android-app.md): listed once
 * the flag is open to every visitor (audience «all»), in the languages it is
 * open in.
 */
const FLAG_PAGES = [
  { key: "battle", path: "/battle" },
  { key: "hike_guides", path: "/guides" },
  { key: "android_app", path: "/app" },
] as const satisfies readonly { key: FlagKey; path: string }[];

async function fetchFlags(): Promise<SiteFlagsAnswer> {
  const { data } = await untypedSupabase.rpc("get_site_flags");
  return (data as SiteFlagsAnswer | null) ?? {};
}

/** The languages a flag is open to every visitor in. */
function openLangs(flags: SiteFlagsAnswer, key: FlagKey): readonly SiteLang[] {
  const flag = flags[key];
  if (flag?.audience !== "all") return [];
  return flag.langs?.length ? SITE_LANGS.filter((l) => flag.langs!.includes(l)) : SITE_LANGS;
}

async function flagPages(): Promise<Page[]> {
  const flags = await fetchFlags();
  return FLAG_PAGES.flatMap(({ key, path }) => {
    const langs = openLangs(flags, key);
    return langs.length ? [{ path, langs, listed: langs, lastmod: null }] : [];
  });
}

/**
 * «Отели» (docs/hotels-plan.md): the section's page, «Отельный бизнес» and the
 * properties, each in the languages it is written in (hotels_sitemap() in the
 * database). Empty until the flag is open to every visitor; the examples are
 * noindex (hotelsSeo.ts), so they are not named here either.
 */
async function hotelsPages(): Promise<Page[]> {
  const open = openLangs(await fetchFlags(), "hotels");
  if (!open.length) return [];
  const { data, error } = await untypedSupabase.rpc("hotels_sitemap");
  if (error) throw error;
  const rows = (data ?? []) as {
    path: string;
    updated_at: string | null;
    langs: string[];
    is_sample: boolean;
  }[];
  return [
    { path: "/hotels", langs: open, listed: open, lastmod: null },
    { path: "/hotel-business", langs: open, listed: open, lastmod: null },
    ...rows
      .filter((r) => INDEX_DEMO_CONTENT || !r.is_sample)
      .map((r) => {
        const langs = open.filter((l) => r.langs.includes(l));
        return { path: r.path, langs, listed: langs, lastmod: r.updated_at };
      })
      .filter((p) => p.langs.length > 0),
  ];
}

/** The XML of one sitemap. */
export async function buildSitemap(name: SitemapName): Promise<string> {
  if (name === "pages") {
    return urlset([
      ...STATIC_PAGES.map((path) => ({
        path,
        langs: SITE_LANGS,
        listed: SITE_LANGS,
        lastmod: null,
      })),
      ...(await flagPages()),
    ]);
  }
  if (name === "shop") return urlset(await shopPages());
  if (name === "hotels") return urlset(await hotelsPages());
  const kind = KINDS[name];
  return urlset(entityPages(kind, await listPageFacts(kind)));
}

/** /sitemap.xml: the index of the sitemaps. */
export async function buildSitemapIndex(): Promise<string> {
  const origin = siteOrigin();
  const [{ shopOpen }, flags] = await Promise.all([fetchShopSwitches(), fetchFlags()]);
  const hotelsOpen = openLangs(flags, "hotels").length > 0;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    // The shop's and the hotels' files are in the index while the section is open to visitors.
    ...SITEMAPS.filter((n) => (n !== "shop" || shopOpen) && (n !== "hotels" || hotelsOpen)).map(
      (n) => `  <sitemap><loc>${xml(`${origin}/sitemap-${n}.xml`)}</loc></sitemap>`,
    ),
    "</sitemapindex>",
    "",
  ].join("\n");
}

const HEADERS = {
  "content-type": "application/xml; charset=utf-8",
  "cache-control": "public, max-age=3600",
};

/** The GET handler of a sitemap route. A failed read is a 503: robots come back later. */
export function sitemapResponse(name: SitemapName | "index") {
  return async () => {
    try {
      const body = name === "index" ? await buildSitemapIndex() : await buildSitemap(name);
      return new Response(body, { headers: HEADERS });
    } catch (error) {
      console.error(error);
      return new Response("Sitemap is temporarily unavailable", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8", "retry-after": "3600" },
      });
    }
  };
}
