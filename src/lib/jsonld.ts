import { dictionary, localePath, type SiteLang } from "@/i18n";
import type { AboutPageData } from "@/lib/about";
import { youtubeId } from "@/lib/esim";
import { tutorialText, type TutorialVideo } from "@/lib/tutorials";
import { absolute } from "@/lib/seo";
import { instagramUrl, tiktokUrl } from "@/lib/contactLinks";

/*
 * Structured data (JSON-LD, schema.org) for search engines (docs/seo.md,
 * «JSON-LD»). Builders return plain nodes; jsonLd() puts them into head():
 *
 *   head: () => ({ meta, links, scripts: [jsonLd(organization("ru"), website("ru"))] })
 *
 * Rules: absolute URLs, texts in the page's language with inLanguage, and
 * nothing that is not on the page.
 */

type Json = string | number | boolean | null | undefined | Json[] | { [key: string]: Json };
export type JsonLdNode = { "@type": string | string[]; [key: string]: Json };

const LOGO = "/icons/icon-512.png";
const IN_LANGUAGE: Record<SiteLang, string> = { ru: "ru", en: "en", ky: "ky" };

/** «<» and friends never close the <script> early; the JSON stays the same. */
const escapeJson = (s: string) =>
  s.replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** Drops empty values, so optional fields simply disappear. */
function clean<T extends Json>(value: T): T {
  if (Array.isArray(value)) return value.map(clean).filter((v) => v !== undefined) as T;
  if (value && typeof value === "object") {
    const out: Record<string, Json> = {};
    for (const [k, v] of Object.entries(value)) {
      const c = clean(v);
      if (c === undefined || c === null || c === "" || (Array.isArray(c) && c.length === 0))
        continue;
      out[k] = c;
    }
    return out as T;
  }
  return value;
}

/** One <script type="application/ld+json"> for head().scripts: the nodes as an @graph. */
export function jsonLd(...nodes: (JsonLdNode | null | undefined)[]) {
  const graph = nodes.filter((n): n is JsonLdNode => !!n).map((n) => clean(n));
  return {
    type: "application/ld+json",
    children: escapeJson(JSON.stringify({ "@context": "https://schema.org", "@graph": graph })),
  };
}

const url = (lang: SiteLang, path: string) => absolute(localePath(lang, path));

/* ---------------- Site ---------------- */

export const organizationId = () => `${absolute("/")}#organization`;

/** Tourricon itself. */
export function organization(lang: SiteLang): JsonLdNode {
  return {
    "@type": "Organization",
    "@id": organizationId(),
    name: "Tourricon",
    url: url(lang, "/"),
    logo: absolute(LOGO),
    description: dictionary(lang).brand.tagline,
  };
}

/**
 * The organization as the «О нас» page describes it (docs/about.md): legal
 * name, address and contacts from the dictionary, the founder when the page
 * shows one. `data` null: the loader failed — the plain organization node.
 */
export function aboutNodes(lang: SiteLang, data: AboutPageData | null | undefined): JsonLdNode[] {
  const d = dictionary(lang);
  const c = d.about.contacts;
  const founder = data?.founder?.member;
  const org: JsonLdNode = {
    ...organization(lang),
    legalName: "Highland Haven LLC",
    email: c.email,
    telephone: c.phone,
    address: {
      "@type": "PostalAddress",
      streetAddress: c.street,
      addressLocality: c.cityName,
      postalCode: c.postalCode,
      addressCountry: "KG",
    },
    ...(founder
      ? {
          founder: {
            "@type": "Person",
            name: founder.name,
            jobTitle: founder.role,
            image: founder.photo ? absolute(founder.photo) : undefined,
            sameAs: [founder.linkedin, founder.telegram, founder.instagram, founder.website].filter(
              (l): l is string => !!l,
            ),
          },
        }
      : {}),
  };
  return [
    org,
    {
      "@type": "AboutPage",
      "@id": `${url(lang, "/about")}#about`,
      url: url(lang, "/about"),
      name: d.seo.pages.about.title,
      inLanguage: IN_LANGUAGE[lang],
      about: { "@id": organizationId() },
    },
  ];
}

/**
 * The video guides (docs/tutorials.md): a VideoObject per tutorial that has
 * a video, inside an ItemList. `data` null or empty: no node.
 */
export function tutorialNodes(
  lang: SiteLang,
  data: TutorialVideo[] | null | undefined,
): JsonLdNode[] {
  const d = dictionary(lang);
  const videos = (data ?? []).filter(
    (v) => v.video_url || (v.youtube_url && youtubeId(v.youtube_url)),
  );
  if (videos.length === 0) return [];
  const page = url(lang, "/tutorials");
  return [
    {
      "@type": "ItemList",
      "@id": `${page}#videos`,
      name: d.seo.pages.tutorials.title,
      numberOfItems: videos.length,
      itemListElement: videos.map((v, i) => {
        const yt = !v.video_url && v.youtube_url ? youtubeId(v.youtube_url) : null;
        return {
          "@type": "ListItem",
          position: i + 1,
          item: {
            "@type": "VideoObject",
            "@id": `${page}#${v.slug}`,
            url: `${page}#${v.slug}`,
            name: tutorialText(v, "title", lang),
            description: tutorialText(v, "description", lang) ?? undefined,
            thumbnailUrl: v.poster_url ?? undefined,
            uploadDate: v.updated_at,
            duration: v.duration_seconds ? `PT${v.duration_seconds}S` : undefined,
            contentUrl: v.video_url ?? undefined,
            embedUrl: yt ? `https://www.youtube-nocookie.com/embed/${yt}` : undefined,
            inLanguage: IN_LANGUAGE[lang],
            publisher: { "@id": organizationId() },
          },
        };
      }),
    },
  ];
}

/** The site with its search: /tours?q=… in the page's language. */
export function website(lang: SiteLang): JsonLdNode {
  return {
    "@type": "WebSite",
    "@id": `${url(lang, "/")}#website`,
    name: "Tourricon",
    url: url(lang, "/"),
    inLanguage: IN_LANGUAGE[lang],
    publisher: { "@id": organizationId() },
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${url(lang, "/tours")}?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

/** Breadcrumbs: the same items the page shows. */
export function breadcrumbs(lang: SiteLang, items: { name: string; path: string }[]): JsonLdNode {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: url(lang, item.path),
    })),
  };
}

/** A list of pages (catalog cards, partners) in the order shown. */
export function itemList(
  lang: SiteLang,
  items: { name: string; path: string }[],
): JsonLdNode | null {
  // An empty list is not valid structured data: no node at all.
  if (!items.length) return null;
  return {
    "@type": "ItemList",
    numberOfItems: items.length,
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      url: url(lang, item.path),
    })),
  };
}

/** Questions and answers shown on the page. */
export function faqPage(lang: SiteLang, items: readonly { q: string; a: string }[]): JsonLdNode {
  return {
    "@type": "FAQPage",
    inLanguage: IN_LANGUAGE[lang],
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

/* ---------------- Tours ---------------- */

export type JsonLdTour = {
  slug: string;
  title: string;
  short_description: string | null;
  description: string | null;
  price_kgs: number;
  cover_url: string | null;
  photos: string[];
  duration_hours: number | null;
  locations: string[];
  days: { day_number: number; title: string | null; description: string | null }[];
  organizer: { display_name: string; slug: string; logo_url: string | null } | null;
};

export type JsonLdReview = {
  rating: number;
  text: string | null;
  author_name: string | null;
  created_at: string;
};

const iso8601Duration = (hours: number) =>
  hours >= 24 && hours % 24 === 0 ? `P${hours / 24}D` : `PT${hours}H`;

/**
 * A tour: a Product (price, rating and reviews — rich results) and a
 * TouristTrip (the days). aggregateRating and reviews only when the tour has
 * published reviews; at most 5 reviews.
 */
export function tourNodes(lang: SiteLang, t: JsonLdTour, reviews: readonly JsonLdReview[]) {
  const d = dictionary(lang);
  const pageUrl = url(lang, `/tours/${t.slug}`);
  const images = [...new Set([t.cover_url, ...t.photos].filter((p): p is string => !!p))].map(
    absolute,
  );
  const description = t.short_description || t.description || t.title;
  const organizer = t.organizer
    ? {
        "@type": "TravelAgency",
        name: t.organizer.display_name,
        url: url(lang, `/organizers/${t.organizer.slug}`),
        ...(t.organizer.logo_url ? { logo: absolute(t.organizer.logo_url) } : {}),
      }
    : undefined;
  const offer = {
    "@type": "Offer",
    price: t.price_kgs,
    priceCurrency: "KGS",
    availability: "https://schema.org/InStock",
    url: pageUrl,
    ...(organizer ? { seller: organizer } : {}),
  };
  const rated = reviews.filter((r) => r.rating >= 1 && r.rating <= 5);
  const average = rated.length ? rated.reduce((s, r) => s + r.rating, 0) / rated.length : 0;
  const product: JsonLdNode = {
    "@type": "Product",
    "@id": `${pageUrl}#product`,
    name: t.title,
    description,
    image: images,
    url: pageUrl,
    inLanguage: IN_LANGUAGE[lang],
    ...(organizer ? { brand: { "@type": "Brand", name: t.organizer!.display_name } } : {}),
    offers: offer,
    ...(rated.length
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: Math.round(average * 10) / 10,
            reviewCount: rated.length,
            bestRating: 5,
            worstRating: 1,
          },
          review: rated.slice(0, 5).map((r) => ({
            "@type": "Review",
            reviewRating: {
              "@type": "Rating",
              ratingValue: r.rating,
              bestRating: 5,
              worstRating: 1,
            },
            author: { "@type": "Person", name: r.author_name || d.reviews.anonymous },
            datePublished: r.created_at.slice(0, 10),
            reviewBody: r.text,
          })),
        }
      : {}),
  };
  const trip: JsonLdNode = {
    "@type": "TouristTrip",
    "@id": `${pageUrl}#trip`,
    name: t.title,
    description,
    url: pageUrl,
    image: images.slice(0, 1),
    inLanguage: IN_LANGUAGE[lang],
    ...(t.duration_hours ? { duration: iso8601Duration(t.duration_hours) } : {}),
    ...(t.locations.length
      ? { touristDestination: t.locations.map((name) => ({ "@type": "Place", name })) }
      : {}),
    ...(organizer ? { provider: organizer } : {}),
    offers: offer,
    ...(t.days.length
      ? {
          itinerary: {
            "@type": "ItemList",
            numberOfItems: t.days.length,
            itemListElement: t.days.map((day) => ({
              "@type": "ListItem",
              position: day.day_number,
              name: [d.tourPage.day.replace("{n}", String(day.day_number)), day.title]
                .filter(Boolean)
                .join(": "),
              description: day.description,
            })),
          },
        }
      : {}),
  };
  return [product, trip];
}

/* ---------------- Organizers and partners ---------------- */

export type JsonLdOrganizer = {
  slug: string;
  display_name: string;
  description: string | null;
  logo_url: string | null;
  city: string | null;
  region_name: string | null;
  /** Their pages elsewhere (docs/whatsapp-button.md): sameAs. */
  instagram?: string | null | undefined;
  tiktok?: string | null | undefined;
  facebook?: string | null | undefined;
  website?: string | null | undefined;
};

/** An organizer: a TravelAgency with its rating (when shown) and its tours as offers. */
export function organizerNode(
  lang: SiteLang,
  o: JsonLdOrganizer,
  rating: { average: number; total: number },
  tours: readonly { slug: string; title: string; price_kgs: number }[],
): JsonLdNode {
  const pageUrl = url(lang, `/organizers/${o.slug}`);
  const sameAs = [
    o.instagram ? instagramUrl(o.instagram) : null,
    o.tiktok ? tiktokUrl(o.tiktok) : null,
    o.facebook ?? null,
    o.website ?? null,
  ].filter((l): l is string => !!l);
  return {
    "@type": "TravelAgency",
    "@id": `${pageUrl}#organization`,
    name: o.display_name,
    url: pageUrl,
    description: o.description,
    ...(o.logo_url ? { logo: absolute(o.logo_url), image: absolute(o.logo_url) } : {}),
    ...(sameAs.length ? { sameAs } : {}),
    address: {
      "@type": "PostalAddress",
      addressCountry: "KG",
      addressLocality: o.city,
      addressRegion: o.region_name,
    },
    ...(rating.total > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: Math.round(Number(rating.average) * 10) / 10,
            reviewCount: rating.total,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
    ...(tours.length
      ? {
          makesOffer: tours.map((t) => ({
            "@type": "Offer",
            price: t.price_kgs,
            priceCurrency: "KGS",
            url: url(lang, `/tours/${t.slug}`),
            itemOffered: {
              "@type": "TouristTrip",
              name: t.title,
              url: url(lang, `/tours/${t.slug}`),
            },
          })),
        }
      : {}),
  };
}

/** A partner: an Organization with its website and social links. */
export function partnerNode(
  lang: SiteLang,
  p: {
    slug: string;
    name: string;
    logo_url: string;
    website_url: string | null;
    instagram_url: string | null;
    telegram_url: string | null;
  },
  description: string | null,
): JsonLdNode {
  return {
    "@type": "Organization",
    name: p.name,
    url: url(lang, `/partners/${p.slug}`),
    logo: absolute(p.logo_url),
    description,
    sameAs: [p.website_url, p.instagram_url, p.telegram_url].filter((l): l is string => !!l),
  };
}

/* ---------------- Contests ---------------- */

export type JsonLdContest = {
  slug: string;
  title: string;
  status: string;
  short_description: string | null;
  cover_url: string | null;
  entries_open_at: string | null;
  voting_close_at: string | null;
  results_due_at: string | null;
};

/**
 * A contest: an online Event when the page shows its dates (entries open →
 * voting closes or results), otherwise a CreativeWork.
 */
export function contestNode(lang: SiteLang, c: JsonLdContest): JsonLdNode {
  const pageUrl = url(lang, `/contests/${c.slug}`);
  const end = c.voting_close_at ?? c.results_due_at;
  const common = {
    name: c.title,
    description: c.short_description,
    url: pageUrl,
    inLanguage: IN_LANGUAGE[lang],
    ...(c.cover_url ? { image: absolute(c.cover_url) } : {}),
  };
  if (c.entries_open_at && end) {
    return {
      "@type": "Event",
      ...common,
      startDate: c.entries_open_at,
      endDate: end,
      eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode",
      eventStatus:
        c.status === "cancelled"
          ? "https://schema.org/EventCancelled"
          : "https://schema.org/EventScheduled",
      location: { "@type": "VirtualLocation", url: pageUrl },
      organizer: { "@type": "Organization", name: "Tourricon", url: url(lang, "/") },
    };
  }
  return { "@type": "CreativeWork", ...common, publisher: { "@id": organizationId() } };
}

/** A contest entry: the photo with its title, author (when shown) and contest. */
export function entryNode(
  lang: SiteLang,
  e: {
    id: string;
    title: string;
    story: string | null;
    photo: string | null;
    width: number;
    height: number;
    author: string | null;
    created_at: string;
  },
  contest: { slug: string; title: string },
): JsonLdNode {
  const pageUrl = url(lang, `/contests/${contest.slug}/entries/${e.id}`);
  return {
    "@type": "ImageObject",
    name: e.title,
    caption: e.story ?? e.title,
    url: pageUrl,
    ...(e.photo ? { contentUrl: absolute(e.photo), width: e.width, height: e.height } : {}),
    inLanguage: IN_LANGUAGE[lang],
    datePublished: e.created_at.slice(0, 10),
    ...(e.author ? { author: { "@type": "Person", name: e.author } } : {}),
    isPartOf: {
      "@type": "CreativeWork",
      name: contest.title,
      url: url(lang, `/contests/${contest.slug}`),
    },
  };
}
