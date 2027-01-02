import {
  count,
  dictionary,
  formatDurationIn,
  formatNumberIn,
  localePath,
  UNITS,
  type SiteLang,
} from "@/i18n";
import { leader, regionName, seasonName, type Battle } from "@/lib/battle";
import type { PublicTour } from "@/lib/booking";
import { contestPhotoUrl } from "@/lib/contests";
import {
  breadcrumbs,
  contestNode,
  entryNode,
  jsonLd,
  organizerNode,
  partnerNode,
  tourNodes,
  type JsonLdNode,
} from "@/lib/jsonld";
import { pageRobots, type PageFacts } from "@/lib/pageLangs";
import { partnerDescription, type Partner } from "@/lib/partners";
import type { PublicReview } from "@/lib/reviews";
import { alternates, notFoundHead, seo, type Robots } from "@/lib/seo";
import { searchLangs, type SiteFlagsAnswer } from "@/lib/siteFlags";
import type { ContestEntryPage, ContestPage } from "@/types/contests";
import type { OrganizerPage } from "@/types/i18n";

/*
 * head() of the pages of tours, organizers, partners, contests and contest
 * entries in every language (docs/seo.md). A route passes its loader data:
 * undefined — the loader threw notFound() — gives the 404 head.
 */

const TITLE_MAX = 60;

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "");

/**
 * «{name} — {part · part} | Tourricon» within 60 characters: parts are
 * dropped from the end until it fits; a long name keeps only the brand.
 */
export function fitTitle(name: string, parts: (string | null | undefined)[]): string {
  const list = parts.filter((p): p is string => !!p);
  for (let n = list.length; n > 0; n--) {
    const title = `${name} — ${list.slice(0, n).join(" · ")} | Tourricon`;
    if (title.length <= TITLE_MAX) return title;
  }
  return `${name} | Tourricon`;
}

type Head = {
  meta: ReturnType<typeof seo>;
  links: ReturnType<typeof alternates>;
  scripts?: ReturnType<typeof jsonLd>[];
};

/** Home → Tours (→ the page): the trail the catalog, tour and organizer pages show. */
export function trail(lang: SiteLang, last?: { name: string; path: string }) {
  const d = dictionary(lang);
  const base = [
    { name: d.seo.home, path: "/" },
    { name: d.nav.tours, path: "/tours" },
  ];
  return last ? [...base, last] : base;
}

/* ---------------- Pages without a slug ---------------- */

export type StaticPage =
  | "home"
  | "tours"
  | "about"
  | "forOrganizers"
  | "investors"
  | "partners"
  | "partnership"
  | "contests"
  | "tutorials"
  | "guides"
  | "game"
  | "otara"
  | "quiz"
  | "battle"
  | "hotels"
  | "hotelBusiness"
  | "shop"
  | "shopNoRent"
  | "shopSell"
  | "shopSellNoRent"
  | "deleteAccount"
  | "androidApp";

/**
 * head() of the home page, the catalog, «О проекте», «Организаторам», «Инвесторам» and
 * the partners and contests lists: the search title and description of the
 * page in its language (seo.pages in the dictionaries), all languages in
 * hreflang, and structured data when given.
 */
export function staticHead(
  lang: SiteLang,
  page: StaticPage,
  path: string,
  {
    robots,
    langs,
    nodes = [],
    image,
    share,
  }: {
    robots?: Robots;
    /** The languages the page is open in (all of them otherwise). */
    langs?: readonly SiteLang[];
    nodes?: (JsonLdNode | null | undefined)[];
    /** The picture of the page's link preview (the site's own otherwise). */
    image?: { url: string; width: number; height: number; alt: string };
    /** The link preview's own title and description (seo(), «share»). */
    share?: { title?: string | null; description?: string | null };
  } = {},
) {
  const t = dictionary(lang).seo.pages[page];
  return {
    meta: seo({
      title: t.title,
      description: t.description,
      path: localePath(lang, path),
      lang,
      ...(robots ? { robots } : {}),
      ...(share ? { share } : {}),
      ...(image
        ? {
            image: image.url,
            imageWidth: image.width,
            imageHeight: image.height,
            imageAlt: image.alt,
          }
        : {}),
    }),
    links: alternates(path, lang, langs),
    scripts: nodes.some(Boolean) ? [jsonLd(...nodes)] : [],
  } satisfies Head;
}

/* ---------------- eSIM Travel, Buy Tickets ---------------- */

/** head() of /esim and /tickets (docs/extra.md): out of search until they have something to show. */
export function extraHead(lang: SiteLang, page: "esim" | "tickets") {
  const d = dictionary(lang).extra;
  const t = page === "esim" ? d.esimPage : d.ticketsPage;
  return {
    meta: seo({
      title: t.seoTitle,
      description: t.seoDescription,
      path: localePath(lang, page === "esim" ? "/esim" : "/tickets"),
      lang,
      robots: "noindex,follow",
    }),
  };
}

/* ---------------- Tours ---------------- */

export type TourLoaderData = {
  tour: PublicTour | null;
  facts: PageFacts | null;
  /** Published reviews read on the server; undefined when the read failed. */
  reviews?: PublicReview[] | undefined;
};

/** «Башня Бурана — 2 500 сом · 8 часов | Tourricon»; «2 500 сом за человека · 8 часов · Бурана. …» */
export function tourHead(lang: SiteLang, slug: string, data: TourLoaderData | undefined) {
  if (!data) return notFoundHead();
  const d = dictionary(lang);
  const path = `/tours/${slug}`;
  const t = data.tour;
  if (!t) {
    // The server could not read the tour: generic texts, the page loads it in the browser.
    return {
      meta: seo({
        title: `${d.pages.tourDetail.title} — Tourricon`,
        description: d.pages.tourDetail.description,
        path: localePath(lang, path),
        lang,
      }),
      links: alternates(path, lang),
    } satisfies Head;
  }
  const price = `${formatNumberIn(lang, t.price_kgs)} ${d.seo.som}`;
  const duration = t.duration_hours ? formatDurationIn(lang, t.duration_hours) : null;
  const facts = [`${price} ${d.catalog.perPerson}`, duration, t.locations.slice(0, 3).join(", ")];
  return {
    meta: seo({
      title: fitTitle(t.title, [price, duration]),
      description: [facts.filter(Boolean).join(" · "), t.short_description]
        .filter(Boolean)
        .join(". "),
      path: localePath(lang, path),
      image: t.cover_url,
      imageAlt: t.title,
      type: "article",
      lang,
      robots: pageRobots(data.facts, lang),
    }),
    links: alternates(path, lang, data.facts?.langs),
    scripts: [
      jsonLd(
        ...tourNodes(lang, t, data.reviews ?? []),
        breadcrumbs(lang, trail(lang, { name: t.title, path })),
      ),
    ],
  } satisfies Head;
}

/* ---------------- Organizers ---------------- */

export type OrganizerLoaderData = { page: OrganizerPage | null; facts: PageFacts | null };

/**
 * «Алтын Тоо: туры и отзывы | Tourricon». Without a published tour the page
 * is not worth a search result: noindex.
 */
export function organizerHead(lang: SiteLang, slug: string, data: OrganizerLoaderData | undefined) {
  if (!data) return notFoundHead();
  const d = dictionary(lang);
  const path = `/organizers/${slug}`;
  const page = data.page;
  if (!page) {
    return {
      meta: seo({
        title: `${d.pages.organizer.title} — Tourricon`,
        description: d.pages.organizer.description,
        path: localePath(lang, path),
        lang,
      }),
      links: alternates(path, lang),
    } satisfies Head;
  }
  const o = page.organizer;
  const robots: Robots = page.tours.length ? pageRobots(data.facts, lang) : "noindex,follow";
  return {
    meta: seo({
      title: fill(d.seo.organizerTitle, { name: o.display_name }),
      description:
        o.description ||
        fill(d.seo.organizerDescription, {
          name: o.display_name,
          tours: count(lang, page.tours.length, UNITS.tour),
        }),
      path: localePath(lang, path),
      image: o.logo_url,
      imageAlt: o.display_name,
      lang,
      robots,
    }),
    links: alternates(path, lang, data.facts?.langs),
    scripts: [
      jsonLd(
        organizerNode(lang, o, page.rating, page.tours),
        breadcrumbs(lang, trail(lang, { name: o.display_name, path })),
      ),
    ],
  } satisfies Head;
}

/* ---------------- Partners ---------------- */

export type PartnerLoaderData = { partner: Partner | undefined; facts: PageFacts | null };

/** «Tian Shan Trek — партнёр Tourricon». partner undefined: the read failed. */
export function partnerHead(lang: SiteLang, slug: string, data: PartnerLoaderData | undefined) {
  if (!data) return notFoundHead();
  const d = dictionary(lang);
  const path = `/partners/${slug}`;
  const p = data.partner;
  return {
    meta: seo({
      title: p ? fill(d.seo.partnerTitle, { name: p.name }) : `${d.partners.title} — Tourricon`,
      description: (p && partnerDescription(p, lang)) || d.partners.metaDescription,
      path: localePath(lang, path),
      image: p?.logo_url ?? null,
      imageAlt: p?.name ?? d.partners.title,
      lang,
      robots: pageRobots(data.facts, lang),
    }),
    links: alternates(path, lang, data.facts?.langs),
    scripts: p ? [jsonLd(partnerNode(lang, p, partnerDescription(p, lang)))] : [],
  } satisfies Head;
}

/* ---------------- Contests ---------------- */

export type ContestLoaderData = { page: ContestPage | null; facts: PageFacts | null };

/** «Горы рядом — конкурс Tourricon». */
export function contestHead(lang: SiteLang, slug: string, data: ContestLoaderData | undefined) {
  if (!data) return notFoundHead();
  const d = dictionary(lang);
  const path = `/contests/${slug}`;
  const c = data.page?.contest;
  return {
    meta: seo({
      title: c ? fill(d.seo.contestTitle, { title: c.title }) : d.contests.title,
      description:
        [c?.short_description, c?.prizes_summary].filter(Boolean).join(". ") ||
        d.contests.metaDescription,
      path: localePath(lang, path),
      image: c?.cover_url ?? null,
      imageAlt: c?.title ?? d.contests.title,
      type: "article",
      lang,
      robots: pageRobots(data.facts, lang),
    }),
    links: alternates(path, lang, data.facts?.langs),
    scripts: c ? [jsonLd(contestNode(lang, c))] : [],
  } satisfies Head;
}

export type EntryLoaderData = { entry: ContestEntryPage | null; facts: PageFacts | null };

/**
 * «Работа 1 — Горы рядом». The canonical address is under the entry's own
 * contest; the languages are the contest's.
 */
export function entryHead(
  lang: SiteLang,
  params: { slug: string; entryId: string },
  data: EntryLoaderData | undefined,
) {
  if (!data) return notFoundHead();
  const d = dictionary(lang);
  const p = data.entry;
  const path = `/contests/${p?.contest.slug ?? params.slug}/entries/${params.entryId}`;
  const title = p
    ? fill(d.seo.entryTitle, {
        title: p.entry.title || d.contests.gallery.untitled,
        contest: p.contest.title,
      })
    : d.contests.entry.notFound;
  return {
    meta: seo({
      title,
      description: p?.entry.story || p?.contest.short_description || d.contests.metaDescription,
      path: localePath(lang, path),
      image: p ? contestPhotoUrl(p.entry) : null,
      imageAlt: title,
      ...(p ? { imageWidth: p.entry.photo_width, imageHeight: p.entry.photo_height } : {}),
      type: "article",
      lang,
      robots: pageRobots(data.facts, lang),
    }),
    links: alternates(path, lang, data.facts?.langs),
    scripts: p
      ? [
          jsonLd(
            entryNode(
              lang,
              {
                id: p.entry.id,
                title: p.entry.title || d.contests.gallery.untitled,
                story: p.entry.story,
                photo: contestPhotoUrl(p.entry),
                width: p.entry.photo_width,
                height: p.entry.photo_height,
                author: p.entry.author.name,
                created_at: p.entry.approved_at ?? p.entry.created_at,
              },
              p.contest,
            ),
          ),
        ]
      : [],
  } satisfies Head;
}

/* ---------------- «Батл областей» ---------------- */

export type BattleLoaderData = {
  battle: Battle | undefined;
  /** The languages search may show the page in: those the flag «battle» is open to every visitor in. */
  langs: readonly SiteLang[];
};

/**
 * /battle (docs/battle.md): the link preview names the season's leader —
 * «Батл областей: лидирует Нарынская область» — over a picture of the map
 * with that region lit (public/og/battle-<code>.png, scripts/battle-og.ts).
 * A closed battle stays out of search, and one open in some of the languages is
 * named to the robots only in those (docs/seo.md, «Страница за выключателем»).
 */
export function battleHead(lang: SiteLang, data: BattleLoaderData | undefined) {
  const b = data?.battle;
  const t = dictionary(lang).battle;
  const langs = data?.langs ?? [];
  const search = { langs, ...(langs.includes(lang) ? {} : { robots: "noindex,follow" as const }) };
  if (b && !b.open) return staticHead(lang, "battle", "/battle", { robots: "noindex,follow" });
  const top = b?.open ? leader(b) : null;
  const season = b?.open && b.season ? seasonName(b.season, lang) : null;
  if (!top || !season) {
    return staticHead(lang, "battle", "/battle", {
      ...search,
      image: { url: "/og/battle.png", width: 1200, height: 630, alt: t.og.plain },
    });
  }
  const name = regionName(top, lang);
  // A finished season (?season=<past>) has a winner, not a leader.
  const won = b?.open && b.season?.status === "finished";
  const vars = { region: name, points: count(lang, top.points, UNITS.point), season };
  return staticHead(lang, "battle", "/battle", {
    ...search,
    image: {
      url: `/og/battle-${top.code}.png`,
      width: 1200,
      height: 630,
      alt: fill(won ? t.og.winnerAlt : t.og.alt, vars),
    },
    share: {
      title: fill(won ? t.og.winnerTitle : t.og.title, vars),
      description: fill(won ? t.og.winnerDescription : t.og.description, vars),
    },
  });
}

/* ---------------- Pages behind a rollout flag ---------------- */

/**
 * A page behind a flag (docs/seo.md, «Страница за выключателем»): in search
 * only once the flag is open to everyone in the page's language, and the
 * robots are named only the languages it is open in (searchLangs).
 */
export const flaggedHead = (
  lang: SiteLang,
  page: StaticPage,
  path: string,
  langs: readonly SiteLang[],
) =>
  staticHead(lang, page, path, {
    langs,
    ...(langs.includes(lang) ? {} : { robots: "noindex,follow" as const }),
  });

/** /hotel-business (docs/hotels-plan.md, О3). */
export const hotelBusinessHead = (lang: SiteLang, flags: SiteFlagsAnswer | null | undefined) =>
  flaggedHead(lang, "hotelBusiness", "/hotel-business", searchLangs(flags, "hotels"));
