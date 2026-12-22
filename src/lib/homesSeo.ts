import { count, dictionary, formatNumberIn, localePath, UNITS, type SiteLang } from "@/i18n";
import { breadcrumbs, itemList, jsonLd, type JsonLdNode } from "@/lib/jsonld";
import {
  hasHomesFilters,
  type HomesSearch,
  type NomadHome,
  type NomadHomesPage,
} from "@/lib/nomadHomes";
import { staticHead } from "@/lib/pageSeo";
import {
  absolute,
  alternates,
  INDEX_DEMO_CONTENT,
  notFoundHead,
  seo,
  type Robots,
} from "@/lib/seo";

/*
 * head() of «Дом кочевника» (docs/nomad-homes.md, docs/seo.md): the list and a
 * home's page. While the section is closed (the list's `open`), every page is
 * noindex; so is a home not on the site (a preview) and, while
 * INDEX_DEMO_CONTENT is off, a sample home.
 */

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "");

const TITLE_MAX = 60;

/** Home → Дом кочевника (→ the home). */
function homesTrail(lang: SiteLang, last?: { name: string; path: string }) {
  const d = dictionary(lang);
  const base = [
    { name: d.seo.home, path: "/" },
    { name: d.homes.title, path: "/nomad-homes" },
  ];
  return last ? [...base, last] : base;
}

const sampleHidden = (h: { is_sample: boolean }) => h.is_sample && !INDEX_DEMO_CONTENT;

export function nomadHomesHead(
  lang: SiteLang,
  search: HomesSearch,
  data: { page: NomadHomesPage | null } | undefined,
) {
  const open = data?.page?.open === true;
  // A page with filters is one of many views of the same list: not for search.
  const robots: Robots = !open || hasHomesFilters(search) ? "noindex,follow" : "index,follow";
  const items =
    robots === "index,follow" ? (data?.page?.items ?? []).filter((h) => !sampleHidden(h)) : [];
  return staticHead(lang, "nomadHomes", "/nomad-homes", {
    robots,
    nodes: [
      itemList(
        lang,
        items.map((h) => ({ name: h.title, path: `/nomad-homes/${h.slug}` })),
      ),
      breadcrumbs(lang, homesTrail(lang)),
    ],
  });
}

/** A place to stay with its price, rating and region (schema.org LodgingBusiness). */
function homeNode(lang: SiteLang, home: NomadHome, path: string, description: string): JsonLdNode {
  const loc = home.location;
  return {
    "@type": "LodgingBusiness",
    name: home.title,
    description,
    url: absolute(localePath(lang, path)),
    image: home.photos.map(absolute),
    priceRange: `${home.price_night} KGS`,
    address: {
      "@type": "PostalAddress",
      addressCountry: "KG",
      addressRegion: home.region,
      addressLocality: home.place ?? loc?.name,
    },
    geo:
      loc?.lat != null && loc.lng != null
        ? { "@type": "GeoCoordinates", latitude: loc.lat, longitude: loc.lng }
        : null,
    petsAllowed: home.pets_ok,
    checkinTime: home.check_in_time,
    checkoutTime: home.check_out_time,
    aggregateRating:
      home.rating_count > 0 && home.rating_avg != null
        ? {
            "@type": "AggregateRating",
            ratingValue: home.rating_avg,
            reviewCount: home.rating_count,
            bestRating: 5,
          }
        : null,
  };
}

/** The home page's loader data: `home` undefined — the read failed. */
export type NomadHomeLoaderData = { home: NomadHome | undefined };

/** «Юрта на берегу Сон-Куля — Юрта, Нарын | Tourricon». */
export function nomadHomeHead(lang: SiteLang, slug: string, data: NomadHomeLoaderData | undefined) {
  if (!data) return notFoundHead();
  const d = dictionary(lang);
  const path = `/nomad-homes/${slug}`;
  const home = data.home;
  if (!home) {
    return {
      meta: seo({
        title: d.seo.pages.nomadHomes.title,
        description: d.seo.pages.nomadHomes.description,
        path: localePath(lang, path),
        lang,
        robots: "noindex,follow",
      }),
      links: alternates(path, lang),
    };
  }
  const kind = d.homes.kinds[home.kind];
  const values = {
    title: home.title,
    kind,
    region: home.region ?? "",
    where: [home.place, home.region].filter(Boolean).join(", "),
    guests: count(lang, home.max_guests, UNITS.guestUpTo),
    price: formatNumberIn(lang, home.price_night),
  };
  const full = fill(d.homes.seo.title, values);
  const title = full.length <= TITLE_MAX ? full : fill(d.homes.seo.shortTitle, values);
  const description = fill(d.homes.seo.description, values).replace(/\s+/g, " ");
  const robots: Robots = home.preview || sampleHidden(home) ? "noindex,follow" : "index,follow";
  return {
    meta: seo({
      title,
      description,
      path: localePath(lang, path),
      image: home.photos[0] ?? null,
      imageAlt: home.title,
      lang,
      robots,
    }),
    links: alternates(path, lang),
    scripts: [
      jsonLd(
        homeNode(lang, home, path, description),
        breadcrumbs(lang, homesTrail(lang, { name: home.title, path })),
      ),
    ],
  };
}
