import { dictionary, formatNumberIn, localePath, SITE_LANGS, type SiteLang } from "@/i18n";
import { hotelPlace, type HotelPage, type HotelsList, type HotelsSearch } from "@/lib/hotels";
import { breadcrumbs, itemList, jsonLd, type JsonLdNode } from "@/lib/jsonld";
import { hotelsListed, staticHead } from "@/lib/pageSeo";
import { absolute, alternates, INDEX_DEMO_CONTENT, notFoundHead, seo } from "@/lib/seo";
import type { SiteFlagsAnswer } from "@/lib/siteFlags";

/*
 * head() of «Отели» (docs/hotels-plan.md, О5): in search only once the section
 * is open to every visitor in the page's language; a view with filters, an
 * example and a property that is not on the site never are.
 */

const trail = (lang: SiteLang, last?: { name: string; path: string }) => {
  const d = dictionary(lang);
  const base = [
    { name: d.seo.home, path: "/" },
    { name: d.hotels.guest.title, path: "/hotels" },
  ];
  return last ? [...base, last] : base;
};

/** The languages the section is open in: the others are not named to the robots. */
const openLangs = (flags: SiteFlagsAnswer | undefined) =>
  SITE_LANGS.filter((l) => hotelsListed(flags, l));

const sampleHidden = (h: { is_sample: boolean }) => h.is_sample && !INDEX_DEMO_CONTENT;

export function hotelsHead(
  lang: SiteLang,
  search: HotelsSearch,
  data: { list: HotelsList | null; flags: SiteFlagsAnswer } | undefined,
) {
  const listed = hotelsListed(data?.flags, lang) && Object.keys(search).length === 0;
  const items = listed ? (data?.list?.items ?? []).filter((h) => !sampleHidden(h)) : [];
  return staticHead(lang, "hotels", "/hotels", {
    langs: openLangs(data?.flags),
    robots: listed ? "index,follow" : "noindex,follow",
    nodes: [
      itemList(
        lang,
        items.map((h) => ({ name: h.title, path: `/hotels/${h.slug}` })),
      ),
      breadcrumbs(lang, trail(lang)),
    ],
  });
}

/** The place, its prices and rating; the exact address is not public, so it is not here. */
function lodgingNode(lang: SiteLang, h: HotelPage, path: string): JsonLdNode {
  const d = dictionary(lang).hotels;
  const url = absolute(localePath(lang, path));
  return {
    "@type": "LodgingBusiness",
    name: h.title,
    url,
    description: h.description || null,
    image: h.photos.map(absolute),
    address: {
      "@type": "PostalAddress",
      addressLocality: h.place,
      addressRegion: h.region,
      addressCountry: "KG",
    },
    checkinTime: h.check_in_time,
    checkoutTime: h.check_out_time,
    petsAllowed: h.pets_ok,
    amenityFeature: h.amenities.map((a) => ({
      "@type": "LocationFeatureSpecification",
      name: d.amenities[a],
      value: true,
    })),
    makesOffer: h.units.map((u) => ({
      "@type": "Offer",
      url,
      itemOffered: {
        "@type": "Accommodation",
        name: u.title,
        occupancy: { "@type": "QuantitativeValue", maxValue: u.max_guests },
      },
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        price: u.price,
        priceCurrency: "KGS",
        unitCode: "DAY",
      },
    })),
    ...(h.rating_count
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: Number(h.rating_avg),
            reviewCount: h.rating_count,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
  };
}

export function hotelHead(
  lang: SiteLang,
  slug: string,
  data: { hotel: HotelPage | null | undefined; flags: SiteFlagsAnswer } | undefined,
) {
  if (!data) return notFoundHead();
  const d = dictionary(lang);
  const path = `/hotels/${slug}`;
  const h = data.hotel;
  if (!h) {
    return {
      meta: seo({
        title: `${d.hotels.guest.title} — Tourricon`,
        description: d.seo.pages.hotels.description,
        path: localePath(lang, path),
        lang,
        // A failed read (undefined) does not take a good property out of search.
        robots:
          h === undefined && hotelsListed(data.flags, lang) ? "index,follow" : "noindex,follow",
      }),
      links: alternates(path, lang),
    };
  }
  // Without a translation the page shows the Russian text: only the Russian one is for search.
  const langs = SITE_LANGS.filter((l) => l === "ru" || h.langs?.includes(l));
  const open = openLangs(data.flags);
  const listed = open.includes(lang) && langs.includes(lang) && !h.preview && !sampleHidden(h);
  const from =
    h.price_from === null
      ? null
      : (h.price_basis === "person" ? d.hotels.guest.fromPerson : d.hotels.guest.fromUnit).replace(
          "{price}",
          formatNumberIn(lang, h.price_from),
        );
  return {
    meta: seo({
      title: `${h.title} — Tourricon`,
      description: [d.hotels.kinds[h.kind], hotelPlace(h), from].filter(Boolean).join(" · "),
      path: localePath(lang, path),
      image: h.photos[0] ?? null,
      imageAlt: h.title,
      lang,
      robots: listed ? "index,follow" : "noindex,follow",
    }),
    links: alternates(path, lang, listed ? langs.filter((l) => open.includes(l)) : langs),
    scripts: listed
      ? [
          jsonLd(
            lodgingNode(lang, h, path),
            breadcrumbs(lang, trail(lang, { name: h.title, path })),
          ),
        ]
      : [],
  };
}
