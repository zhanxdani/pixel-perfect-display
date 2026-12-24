import { readdirSync, readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { hasTranslatedPage } from "../src/i18n/index";
import { APP_URL, sql } from "./support/helpers";

// SEO of the server HTML (docs/seo.md): what a search robot gets with a plain
// request, no JavaScript. As on tourricon.com: the requests say
// X-Forwarded-Host: tourricon.com, so absolute URLs are https://tourricon.com.
// Pages: home, catalog, a tour with an English translation only, an
// organizer and a partner, each in ru / en / ky; 404s, private pages,
// sitemaps, robots.txt, redirects.

const ORIGIN = "https://tourricon.com";
const AS_SITE = { "x-forwarded-host": "tourricon.com", "x-forwarded-proto": "https" };
const LANGS = ["ru", "en", "ky"] as const;
type Lang = (typeof LANGS)[number];
const inLang = (lang: Lang, path: string) =>
  lang === "ru" ? path : path === "/" ? `/${lang}` : `/${lang}${path}`;

const TOUR = "issyk-kul-horse";
const PARTNER = "e2e-seo-partner";

test.beforeAll(() => {
  sql(`
    delete from public.tour_translations where tour_id = (select id from public.tours where slug = '${TOUR}');
    insert into public.tour_translations (tour_id, lang, title, short_description, source)
      select id, 'en', 'Horse ride along Issyk-Kul', 'A day on horseback by the lake.', 'organizer'
      from public.tours where slug = '${TOUR}';
    delete from public.partners where slug = '${PARTNER}';
    insert into public.partners (slug, name, logo_url, description_ru, description_en, website_url, is_active, sort_order)
      values ('${PARTNER}', 'Тестовый партнёр', '/demo/partners/tian-shan-trek.svg',
        'Пример партнёра для проверки SEO.', 'A sample partner for the SEO check.', 'https://example.com', true, 990);
  `);
});
test.afterAll(() => {
  sql(`
    delete from public.tour_translations where tour_id = (select id from public.tours where slug = '${TOUR}');
    delete from public.partners where slug = '${PARTNER}';
  `);
});

// One page with scripts off: the server HTML is parsed, nothing runs.
test.use({ javaScriptEnabled: false });

type Head = {
  status: number;
  lang: string | null;
  title: string;
  description: string;
  robots: string;
  canonical: string | null;
  hreflang: Record<string, string>;
  h1: number;
  jsonld: Record<string, unknown>[];
  xRobots: string | null;
};

async function fetchHead(
  request: APIRequestContext,
  page: Page,
  path: string,
  headers: Record<string, string> = AS_SITE,
): Promise<Head> {
  const res = await request.get(path, { headers, maxRedirects: 0 });
  const html = await res.text();
  await page.route("**", (r) => r.abort());
  await page.setContent(html);
  const head = await page.evaluate(() => {
    const meta = (sel: string) => document.querySelector(sel)?.getAttribute("content") ?? "";
    return {
      lang: document.documentElement.getAttribute("lang"),
      title: document.title,
      description: meta('meta[name="description"]'),
      robots: meta('meta[name="robots"]'),
      canonical: document.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? null,
      hreflang: Object.fromEntries(
        [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((l) => [
          l.getAttribute("hreflang"),
          l.getAttribute("href"),
        ]),
      ),
      h1: document.querySelectorAll("h1").length,
      jsonld: [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => {
        const data = JSON.parse(s.textContent ?? "{}");
        return data["@graph"] ?? [data];
      }),
    };
  });
  return { status: res.status(), xRobots: res.headers()["x-robots-tag"] ?? null, ...head };
}

/* ---------------- JSON-LD: required fields per type ---------------- */

const isAbsolute = (v: unknown) => typeof v === "string" && v.startsWith(`${ORIGIN}/`);

function checkNode(node: Record<string, unknown>) {
  const type = String(node["@type"]);
  const name = `${type} ${String(node["name"] ?? "")}`;
  const has = (k: string) => expect(node[k], `${name}: ${k}`).toBeTruthy();
  switch (type) {
    case "Organization":
      has("name");
      has("url");
      if (node["logo"]) expect(isAbsolute(node["logo"]), `${name}: logo`).toBe(true);
      break;
    case "WebSite": {
      has("url");
      const action = node["potentialAction"] as { target: { urlTemplate: string } };
      expect(action.target.urlTemplate).toContain("{search_term_string}");
      break;
    }
    case "BreadcrumbList":
    case "ItemList": {
      const items = node["itemListElement"] as Record<string, unknown>[];
      expect(items.length, `${type}: items`).toBeGreaterThan(0);
      items.forEach((item, i) => {
        expect(item["position"]).toBe(i + 1);
        expect(item["name"]).toBeTruthy();
        expect(isAbsolute(item["item"] ?? item["url"]), `${type}: item ${i + 1} URL`).toBe(true);
      });
      break;
    }
    case "Product": {
      has("name");
      expect((node["image"] as string[]).length).toBeGreaterThan(0);
      const offer = node["offers"] as Record<string, unknown>;
      expect(Number(offer["price"])).toBeGreaterThan(0);
      expect(offer["priceCurrency"]).toBe("KGS");
      if (node["aggregateRating"]) {
        const rating = node["aggregateRating"] as Record<string, number>;
        expect(rating["ratingValue"]).toBeGreaterThanOrEqual(1);
        expect(rating["ratingValue"]).toBeLessThanOrEqual(5);
        expect(rating["reviewCount"]).toBeGreaterThan(0);
        for (const r of node["review"] as Record<string, Record<string, unknown>>[])
          expect(r["author"]?.["name"]).toBeTruthy();
      }
      break;
    }
    case "TouristTrip":
      has("name");
      has("url");
      break;
    case "TravelAgency":
      has("name");
      has("url");
      expect((node["address"] as Record<string, string>)["addressCountry"]).toBe("KG");
      break;
    case "FAQPage":
      for (const q of node["mainEntity"] as Record<string, Record<string, string>>[]) {
        expect(q["name"]).toBeTruthy();
        expect(q["acceptedAnswer"]?.["text"]).toBeTruthy();
      }
      break;
    case "Event":
      has("name");
      has("startDate");
      has("location");
      break;
    case "ImageObject":
      has("contentUrl");
      break;
    case "CreativeWork":
      has("name");
      break;
    default:
      throw new Error(`unexpected JSON-LD type ${type}`);
  }
}

/* ---------------- Public pages in three languages ---------------- */

const PAGES: { name: string; path: string; types: string[]; langs: Lang[]; ours?: true }[] = [
  { name: "home", path: "/", types: ["Organization", "WebSite"], langs: [...LANGS], ours: true },
  {
    name: "catalog",
    path: "/tours",
    types: ["ItemList", "BreadcrumbList"],
    langs: [...LANGS],
    ours: true,
  },
  // Translated into English only: Kyrgyz falls back to the Russian original.
  {
    name: "tour",
    path: `/tours/${TOUR}`,
    types: ["Product", "TouristTrip", "BreadcrumbList"],
    langs: ["ru", "en"],
  },
  // No description: nothing to translate, every language is a page.
  {
    name: "organizer",
    path: "/organizers/altyn-too",
    types: ["TravelAgency", "BreadcrumbList"],
    langs: [...LANGS],
  },
  { name: "partner", path: `/partners/${PARTNER}`, types: ["Organization"], langs: ["ru", "en"] },
  // No JSON-LD until a guide has a video (docs/tutorials.md).
  { name: "tutorials", path: "/tutorials", types: [], langs: [...LANGS], ours: true },
  // «Какой вы путешественник?» (docs/quiz.md).
  { name: "quiz", path: "/quiz", types: [], langs: [...LANGS], ours: true },
];

for (const p of PAGES) {
  test(`${p.name}: ru / en / ky — status, lang, one h1, texts, canonical, hreflang, JSON-LD`, async ({
    request,
    page,
  }) => {
    const heads = {} as Record<Lang, Head>;
    for (const lang of LANGS) heads[lang] = await fetchHead(request, page, inLang(lang, p.path));

    for (const lang of LANGS) {
      const h = heads[lang];
      const where = `${p.name} ${lang}`;
      expect(h.status, where).toBe(200);
      expect(h.lang, where).toBe(lang);
      expect(h.h1, `${where}: h1`).toBe(1);
      expect(h.title.length, `${where}: title`).toBeGreaterThan(5);
      expect(h.description.length, `${where}: description`).toBeGreaterThan(20);
      expect(h.description.length, `${where}: description`).toBeLessThanOrEqual(160);
      expect(h.xRobots, `${where}: no X-Robots-Tag on tourricon.com`).toBeNull();

      const own = p.langs.includes(lang);
      // A language the page is not in: noindex, canonical on the original.
      expect(h.robots, where).toBe(own ? "index,follow,max-image-preview:large" : "noindex,follow");
      expect(h.canonical, where).toBe(`${ORIGIN}${inLang(own ? lang : p.langs[0]!, p.path)}`);

      // The same alternates on every version: the languages the page exists in.
      expect(Object.keys(h.hreflang).sort(), where).toEqual([...p.langs, "x-default"].sort());
      expect(h.hreflang, where).toEqual(heads.ru.hreflang);
      for (const l of p.langs) expect(h.hreflang[l]).toBe(`${ORIGIN}${inLang(l, p.path)}`);

      // Structured data: the expected nodes, each valid.
      expect(h.jsonld.map((n) => String(n["@type"])).sort(), where).toEqual([...p.types].sort());
      h.jsonld.forEach(checkNode);
    }

    // Each language's own texts, not the Russian ones. Names stay as they
    // are (an organizer's name is Cyrillic), so no Cyrillic only on our pages.
    expect(heads.en.title).not.toBe(heads.ru.title);
    for (const lang of p.langs.filter((l) => l !== "ru"))
      expect(heads[lang].description, lang).not.toBe(heads.ru.description);
    if (p.ours) expect(`${heads.en.title} ${heads.en.description}`).not.toMatch(/[а-яё]/i);
  });
}

test("the tour's JSON-LD: its language, price in som, a rating only with reviews", async ({
  request,
  page,
}) => {
  const nodes = async (path: string) => {
    const h = await fetchHead(request, page, path);
    const of = (type: string) => h.jsonld.find((n) => n["@type"] === type)!;
    return { product: of("Product"), trip: of("TouristTrip") };
  };
  const en = await nodes(`/en/tours/${TOUR}`);
  expect(en.product["name"]).toBe("Horse ride along Issyk-Kul");
  expect(en.product["inLanguage"]).toBe("en");
  expect(en.trip["url"]).toBe(`${ORIGIN}/en/tours/${TOUR}`);
  const price = sql(`select price_kgs from public.tours where slug = '${TOUR}'`);
  expect((en.product["offers"] as Record<string, unknown>)["price"]).toBe(Number(price));
  expect(en.product["aggregateRating"]).toBeUndefined();

  // chon-kemin-horse has one published review in the seed.
  const reviewed = (await nodes("/tours/chon-kemin-horse")).product;
  expect(reviewed["aggregateRating"]).toMatchObject({ reviewCount: 1 });
  expect(reviewed["review"]).toHaveLength(1);
});

/* ---------------- Demo content ---------------- */

// INDEX_DEMO_CONTENT = false (src/lib/seo.ts): made-up tours and the sample
// partners (slug demo-…) stay on the site, out of search and the sitemaps.
test("demo content: noindex,follow and not in the sitemaps", async ({ request, page }) => {
  const demoTour = "bishkek-city-walk";
  const demoPartner = "demo-e2e-seo";
  sql(`
    update public.tours set is_demo = true where slug = '${demoTour}';
    delete from public.partners where slug = '${demoPartner}';
    insert into public.partners (slug, name, logo_url, description_ru, website_url, is_active, sort_order)
      values ('${demoPartner}', 'Пример партнёра', '/demo/partners/tian-shan-trek.svg',
        'Пример партнёра для проверки SEO.', 'https://example.com', true, 991);
  `);
  try {
    for (const path of [
      `/tours/${demoTour}`,
      `/en/tours/${demoTour}`,
      `/partners/${demoPartner}`,
    ]) {
      const h = await fetchHead(request, page, path);
      expect(h.status, path).toBe(200);
      expect(h.robots, path).toBe("noindex,follow");
    }
    const tours = await (await request.get("/sitemap-tours.xml", { headers: AS_SITE })).text();
    expect(tours).not.toContain(`/tours/${demoTour}<`);
    expect(tours).toContain(`/tours/${TOUR}<`);
    const partners = await (
      await request.get("/sitemap-partners.xml", { headers: AS_SITE })
    ).text();
    expect(partners).not.toContain(`/partners/${demoPartner}<`);
    expect(partners).toContain(`/partners/${PARTNER}<`);
  } finally {
    sql(`
      update public.tours set is_demo = false where slug = '${demoTour}';
      delete from public.partners where slug = '${demoPartner}';
    `);
  }
});

/* ---------------- Not found, private, catalog filters ---------------- */

test("missing pages: 404 with noindex, in the page's language", async ({ request, page }) => {
  for (const [path, lang] of [
    ["/tours/no-such-tour", "ru"],
    ["/en/organizers/no-such-organizer", "en"],
    ["/ky/partners/no-such-partner", "ky"],
    ["/contests/no-such-contest", "ru"],
    ["/en/contests/no-such-contest/entries/00000000-0000-0000-0000-000000000000", "en"],
    ["/no-such-page", "ru"],
    ["/ky/no-such-page", "ky"],
  ] as const) {
    const h = await fetchHead(request, page, path);
    expect(h.status, path).toBe(404);
    expect(h.robots, path).toBe("noindex,follow");
    expect(h.lang, path).toBe(lang);
    expect(h.canonical, path).toBeNull();
  }
});

test("private pages: noindex, no canonical or hreflang", async ({ request, page }) => {
  for (const [path, robots] of [
    ["/login", "noindex,follow"],
    ["/en/register", "noindex,follow"],
    ["/ky/forgot-password", "noindex,nofollow"],
    ["/account", "noindex,nofollow"],
    ["/en/account/bookings", "noindex,nofollow"],
    ["/organizer", "noindex,nofollow"],
    ["/organizer/tours", "noindex,nofollow"],
    ["/admin", "noindex,nofollow"],
    ["/admin/tours", "noindex,nofollow"],
    ["/ky/unsubscribe/contests", "noindex,nofollow"],
  ] as const) {
    const h = await fetchHead(request, page, path);
    expect(h.robots, path).toBe(robots);
    expect(h.canonical, path).toBeNull();
    expect(Object.keys(h.hreflang), path).toEqual([]);
  }
});

test("catalog search and filter combinations: noindex,follow, canonical on /tours", async ({
  request,
  page,
}) => {
  for (const path of ["/tours?q=horse", "/en/tours?region=a,b", "/tours?category=x&sort=rating"]) {
    const h = await fetchHead(request, page, path);
    expect(h.robots, path).toBe("noindex,follow");
    expect(h.canonical, path).toMatch(new RegExp(`^${ORIGIN}(/en)?/tours$`));
    // No list of results for a page that is not indexed.
    expect(
      h.jsonld.map((n) => n["@type"]),
      path,
    ).toEqual(["BreadcrumbList"]);
  }
});

/* ---------------- One host, one URL ---------------- */

test("redirects: other hosts and trailing slashes are 301; previews are noindex", async ({
  request,
}) => {
  for (const host of ["www.tourricon.com", "tourricon.app", "www.tourricon.app"]) {
    const res = await request.get("/tours/burana-day?x=1", {
      headers: { "x-forwarded-host": host },
      maxRedirects: 0,
    });
    expect(res.status(), host).toBe(301);
    expect(res.headers()["location"]).toBe(`${ORIGIN}/tours/burana-day?x=1`);
  }
  const slash = await request.get("/en/tours/", { headers: AS_SITE, maxRedirects: 0 });
  expect(slash.status()).toBe(301);
  expect(slash.headers()["location"]).toBe("/en/tours");
  // This test machine is not tourricon.com: every response says noindex.
  const preview = await request.get("/tours", { maxRedirects: 0 });
  expect(preview.headers()["x-robots-tag"]).toBe("noindex, nofollow");
});

test("security headers: only Telegram's web client frames the site, nobody the admin; the same and the page itself on previews", async ({
  request,
}) => {
  // The Mini App in Telegram's web client is a frame (docs/telegram-mini-app.md).
  const site = await request.get("/tours", { headers: AS_SITE, maxRedirects: 0 });
  expect(site.headers()["content-security-policy"]).toBe(
    "frame-ancestors https://web.telegram.org",
  );
  expect(site.headers()["x-frame-options"]).toBeUndefined();
  const admin = await request.get("/admin", { headers: AS_SITE, maxRedirects: 0 });
  expect(admin.headers()["content-security-policy"]).toBe("frame-ancestors 'none'");
  expect(admin.headers()["x-frame-options"]).toBe("DENY");
  expect(site.headers()["x-content-type-options"]).toBe("nosniff");
  expect(site.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(site.headers()["strict-transport-security"]).toBe("max-age=31536000; includeSubDomains");

  const preview = await request.get("/tours", { maxRedirects: 0 });
  expect(preview.headers()["content-security-policy"]).toBe(
    "frame-ancestors 'self' https://web.telegram.org",
  );
  expect(preview.headers()["x-frame-options"]).toBeUndefined();
  expect(preview.headers()["strict-transport-security"]).toBeUndefined();
  expect(preview.headers()["x-content-type-options"]).toBe("nosniff");
});

/* ---------------- the route files ---------------- */

const ROUTES = new URL("../src/routes/", import.meta.url);
const routeFiles = readdirSync(ROUTES).filter((f) => f.endsWith(".tsx"));

test("every page in three languages is known to the language switch", () => {
  // The showcases of the developers and the return from Telegram's sign-in are not pages to switch.
  const pages = (lang: "en" | "ky") =>
    routeFiles
      .filter((f) => f.startsWith(`${lang}.`) && !/^..\.(dev|auth)\./.test(f))
      .map((f) => f.slice(3, -".tsx".length))
      .sort();
  expect(pages("ky")).toEqual(pages("en"));
  // contests.$slug_.submit → /contests/x/submit
  const address = (name: string) =>
    `/${name
      .split(".")
      .filter((part) => part !== "index")
      .map((part) => part.replace(/^\$\w+?_?$/, "x"))
      .join("/")}`;
  expect(pages("en").length).toBeGreaterThan(40);
  expect(
    pages("en")
      .map(address)
      .filter((path) => !hasTranslatedPage(path)),
  ).toEqual([]);
});

test("a route's address check does not bring the page into every page's first load", () => {
  // What a route's options use, except its components, is in the bundle every
  // visitor loads (docs/seo.md, «Скорость»): the check of an address lives in
  // its own file, not in the page's.
  const heavy: string[] = [];
  for (const file of routeFiles) {
    const code = readFileSync(new URL(file, ROUTES), "utf8");
    const options = /createFileRoute\([^)]*\)\(\{([\s\S]*?\n)\}\);/.exec(code)?.[1] ?? "";
    const used = options.replace(/^ {2}\w*[cC]omponent:.*\n(?: {4}.*\n| {2}\),?\n)*/gm, "");
    for (const m of code.matchAll(
      /import (?!type)\{([^}]*)\} from "(@\/components\/[^"]*\/[A-Z]\w*)"/g,
    )) {
      for (const name of m[1]!.split(",").map((n) => n.trim())) {
        if (!name || name.startsWith("type ")) continue;
        if (new RegExp(`\\b${name}\\b`).test(used)) heavy.push(`${file}: ${name} from ${m[2]}`);
      }
    }
  }
  expect(heavy).toEqual([]);
});

/* ---------------- the switches of the sections ---------------- */

test.describe("sections behind a flag", () => {
  const KEYS = "('hotels', 'hike_guides', 'android_app')";
  const flags = (audience: "all" | "off", langs: string[] | null = null) =>
    sql(`update public.site_flags set audience = '${audience}', percent = null,
      langs = ${langs ? `array[${langs.map((l) => `'${l}'`).join(", ")}]` : "null"} where key in ${KEYS}`);
  const readable = (on: boolean) =>
    sql(
      `${on ? "grant" : "revoke"} execute on function public.get_site_flags() ${on ? "to" : "from"} anon`,
    );
  const robots = async (request: APIRequestContext, path: string) => {
    const html = await (await request.get(path, { headers: AS_SITE })).text();
    return /<meta name="robots" content="([^"]*)"/.exec(html)?.[1] ?? null;
  };
  test.afterEach(() => {
    readable(true);
    flags("off");
  });

  test("open in two languages: /hotel-business names only them to the robots", async ({
    request,
  }) => {
    flags("all", ["ru", "en"]);
    const named = async (path: string) => {
      const html = await (await request.get(path, { headers: AS_SITE })).text();
      return [...html.matchAll(/hrefLang="([^"]*)"/gi)].map((m) => m[1]!).sort();
    };
    expect(await named("/hotels")).toEqual(["en", "ru", "x-default"]);
    expect(await named("/hotel-business")).toEqual(["en", "ru", "x-default"]);
    expect(await robots(request, "/hotel-business")).toMatch(/^index,follow/);
    expect(await robots(request, "/ky/hotel-business")).toBe("noindex,follow");
  });

  test("the switches cannot be read: the sitemaps say «later», no page asks to be forgotten", async ({
    request,
  }) => {
    flags("all");
    const PAGES = ["/hotels", "/hotel-business", "/guides", "/app"];
    const MAPS = ["/sitemap.xml", "/sitemap-pages.xml", "/sitemap-hotels.xml", "/sitemap-shop.xml"];
    for (const path of PAGES) expect(await robots(request, path), path).toMatch(/^index,follow/);
    for (const path of MAPS) expect((await request.get(path)).status(), path).toBe(200);

    readable(false);
    for (const path of MAPS) {
      const res = await request.get(path);
      expect(res.status(), path).toBe(503);
      expect(res.headers()["retry-after"], path).toBeTruthy();
    }
    for (const path of PAGES) expect(await robots(request, path), path).toMatch(/^index,follow/);
    // A view with filters is not for search whatever the switches say.
    expect(await robots(request, "/hotels?guests=3")).toBe("noindex,follow");
  });
});

/* ---------------- robots.txt and sitemaps ---------------- */

test("robots.txt: public open, private closed, the sitemap", async ({ request }) => {
  const text = await (await request.get("/robots.txt")).text();
  expect(text).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  for (const line of ["Disallow: /admin", "Disallow: /organizer/", "Disallow: /en/account"])
    expect(text).toContain(line);
  expect(text).not.toMatch(/Disallow: \/(assets|_server|tours|organizers)\b/);
});

test("sitemaps: valid XML, every URL answers 200, languages as on the pages", async ({
  request,
  page,
}) => {
  const xml = async (path: string) => {
    const res = await request.get(path, { headers: AS_SITE });
    expect(res.status(), path).toBe(200);
    expect(res.headers()["content-type"]).toContain("application/xml");
    const text = await res.text();
    const ok = await page.evaluate(
      (t) => !new DOMParser().parseFromString(t, "application/xml").querySelector("parsererror"),
      text,
    );
    expect(ok, `${path}: XML`).toBe(true);
    return text;
  };
  const locs = (t: string) => [...t.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);

  const index = await xml("/sitemap.xml");
  const files = locs(index);
  expect(files.map((u) => u.replace(ORIGIN, "")).sort()).toEqual([
    "/sitemap-contests.xml",
    "/sitemap-organizers.xml",
    "/sitemap-pages.xml",
    "/sitemap-partners.xml",
    // «Магазин для туристов» (docs/shop.md): the stand runs with the section on.
    "/sitemap-shop.xml",
    "/sitemap-tours.xml",
  ]);
  const all: string[] = [];
  const bodies: Record<string, string> = {};
  for (const f of files) {
    const path = f.replace(ORIGIN, "");
    bodies[path] = await xml(path);
    all.push(...locs(bodies[path]!));
  }
  expect(all.length).toBeGreaterThan(20);
  for (const url of all) {
    const res = await request.get(url.replace(ORIGIN, APP_URL), {
      headers: AS_SITE,
      maxRedirects: 0,
    });
    expect(res.status(), url).toBe(200);
  }
  // The English-only translated tour: ru and en listed, ky not; alternates as on the page.
  const tours = bodies["/sitemap-tours.xml"]!;
  expect(tours).toContain(`<loc>${ORIGIN}/tours/${TOUR}</loc>`);
  expect(tours).toContain(`<loc>${ORIGIN}/en/tours/${TOUR}</loc>`);
  expect(tours).not.toContain(`<loc>${ORIGIN}/ky/tours/${TOUR}</loc>`);
  expect(tours).toContain(
    `<xhtml:link rel="alternate" hreflang="en" href="${ORIGIN}/en/tours/${TOUR}"/>`,
  );
  // Tours that are not published (drafts, on review, deleted) are not listed —
  // one draft of its own, whatever other specs published before.
  const draft = "karakol-skitour";
  const was = sql(`select status from public.tours where slug = '${draft}'`).trim();
  sql(`update public.tours set status = 'draft' where slug = '${draft}'`);
  try {
    const now = await (await request.get("/sitemap-tours.xml", { headers: AS_SITE })).text();
    const hidden = sql(
      "select string_agg(slug, ' ') from public.tours where status <> 'published' or deleted_at is not null",
    )
      .split(" ")
      .filter(Boolean);
    expect(hidden).toContain(draft);
    for (const slug of hidden) expect(now, slug).not.toContain(`/tours/${slug}<`);
  } finally {
    sql(`update public.tours set status = '${was}' where slug = '${draft}'`);
  }
});
