import { dictionary, formatNumberIn, localePath, type SiteLang } from "@/i18n";
import { breadcrumbs, itemList, jsonLd, type JsonLdNode } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";
import {
  absolute,
  alternates,
  INDEX_DEMO_CONTENT,
  notFoundHead,
  seo,
  type Robots,
} from "@/lib/seo";
import {
  isSampleShop,
  SHOP_ON,
  type ShopItem,
  type ShopItems,
  type ShopSearch,
  type ShopSellerPage,
} from "@/lib/shop";
import { type SiteFlags } from "@/lib/siteFlags";

/*
 * head() of the pages of «Всё для туристов» (docs/shop.md, docs/seo.md): the
 * search title and description, hreflang for the languages a page exists in,
 * Product / Offer structured data. Until the section is switched on
 * (SHOP_ON), and while an administrator keeps it hidden (the loader's
 * shopOpen, «Скрыть раздел»), every page is noindex. The pages of a sample shop (isSampleShop)
 * are noindex while INDEX_DEMO_CONTENT is off, and the section's own list
 * names no sample thing.
 */

/** A sample shop's page, kept out of search like the rest of the demo content. */
const sampleHidden = (sellerSlug: string) => !INDEX_DEMO_CONTENT && isSampleShop(sellerSlug);

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "");

const TITLE_MAX = 60;
/** «… | Tourricon» when it fits into a search title. */
const branded = (title: string) =>
  `${title} | Tourricon`.length <= TITLE_MAX ? `${title} | Tourricon` : title;

/** Home → Всё для туристов (→ the page). */
function shopTrail(lang: SiteLang, last?: { name: string; path: string }) {
  const d = dictionary(lang);
  const base = [
    { name: d.seo.home, path: "/" },
    { name: d.shop.title, path: "/shop" },
  ];
  return last ? [...base, last] : base;
}

/** The section is in search: switched on (SHOP_ON) and not hidden by an administrator. */
const listed = (data: { shopOpen?: boolean } | undefined) => SHOP_ON && data?.shopOpen !== false;

/** A page with filters is one of many views of the same list: not for search. */
const filtered = (s: ShopSearch) => !!(s.category || s.mode || s.city || s.q || s.from);

export function shopHead(
  lang: SiteLang,
  search: ShopSearch,
  data: { items: ShopItems | null; shopOpen?: boolean; flags?: Partial<SiteFlags> } | undefined,
) {
  const robots: Robots = !listed(data) || filtered(search) ? "noindex,follow" : "index,follow";
  const items =
    robots === "index,follow"
      ? (data?.items?.items ?? []).filter((i) => !sampleHidden(i.seller_slug))
      : [];
  // Rent off on the whole site: no «напрокат» in the title (health audit HA-0020).
  return staticHead(lang, data?.flags?.shop_rent === false ? "shopNoRent" : "shop", "/shop", {
    robots,
    nodes: [
      itemList(
        lang,
        items.map((i) => ({ name: i.title, path: `/shop/${i.seller_slug}/${i.slug}` })),
      ),
      breadcrumbs(lang, shopTrail(lang)),
    ],
  });
}

/** /shop/sell — «Стать продавцом»; in search while the section is. */
export function shopSellHead(
  lang: SiteLang,
  data: { shopOpen?: boolean; flags?: Partial<SiteFlags> } | undefined,
) {
  const t = dictionary(lang).shop.sell;
  // Rent off on the whole site: no «прокат» in the title (health audit HA-0036).
  const page = data?.flags?.shop_rent === false ? "shopSellNoRent" : "shopSell";
  return staticHead(lang, page, "/shop/sell", {
    robots: listed(data) ? "index,follow" : "noindex,follow",
    nodes: [breadcrumbs(lang, shopTrail(lang, { name: t.title, path: "/shop/sell" }))],
  });
}

const robotsFor = (langs: readonly SiteLang[], lang: SiteLang, hidden: boolean): Robots =>
  !SHOP_ON || hidden || !langs.includes(lang) ? "noindex,follow" : "index,follow";

/** Product with an Offer for the sale price and one for a day's rent. */
function itemNode(lang: SiteLang, item: ShopItem, path: string): JsonLdNode {
  const url = absolute(localePath(lang, path));
  const seller = { "@type": "Organization", name: item.seller.name };
  const offers = [
    item.sale_price != null
      ? {
          "@type": "Offer",
          url,
          price: item.sale_price,
          priceCurrency: "KGS",
          availability: "https://schema.org/InStock",
          seller,
        }
      : null,
    item.rent_price_day != null
      ? {
          "@type": "Offer",
          url,
          businessFunction: "http://purl.org/goodrelations/v1#LeaseOut",
          availability: "https://schema.org/InStock",
          seller,
          priceSpecification: {
            "@type": "UnitPriceSpecification",
            price: item.rent_price_day,
            priceCurrency: "KGS",
            unitCode: "DAY",
          },
        }
      : null,
  ].filter((o): o is NonNullable<typeof o> => !!o);
  return {
    "@type": "Product",
    name: item.title,
    description: item.description,
    image: item.photos.map(absolute),
    category: item.category.name,
    url,
    offers,
  };
}

/** shopOpen: false while an administrator keeps the section hidden (docs/shop.md, «Скрыть раздел»). */
export type ShopItemLoaderData = { item: ShopItem | undefined; shopOpen?: boolean };

/** «Спальник −10° напрокат в Бишкеке | Tourricon». item undefined: the read failed. */
export function shopItemHead(
  lang: SiteLang,
  params: { seller: string; item: string },
  data: ShopItemLoaderData | undefined,
) {
  if (!data) return notFoundHead();
  const d = dictionary(lang);
  const path = `/shop/${params.seller}/${params.item}`;
  const item = data.item;
  if (!item) {
    return {
      meta: seo({
        title: `${d.shop.title} — Tourricon`,
        description: d.seo.pages.shop.description,
        path: localePath(lang, path),
        lang,
        robots: listed(data) ? "index,follow" : "noindex,follow",
      }),
      links: alternates(path, lang),
    };
  }
  const city = item.seller.city ?? "";
  const rent = item.rent_price_day != null;
  const values = {
    title: item.title,
    seller: item.seller.name,
    city,
    price: formatNumberIn(lang, rent ? item.rent_price_day! : (item.sale_price ?? 0)),
  };
  const title =
    rent && city ? fill(d.shop.seo.itemTitleRent, values) : fill(d.shop.seo.itemTitle, values);
  const description = fill(
    rent ? d.shop.seo.itemDescriptionRent : d.shop.seo.itemDescriptionBuy,
    values,
  )
    .replace(/, \./g, ".")
    .replace(/\s+/g, " ");
  return {
    meta: seo({
      title: branded(title),
      description,
      path: localePath(lang, path),
      image: item.photos[0] ?? null,
      imageAlt: item.title,
      lang,
      robots: robotsFor(
        item.langs,
        lang,
        item.hidden || sampleHidden(params.seller) || !listed(data),
      ),
    }),
    links: alternates(path, lang, item.langs),
    scripts: [
      jsonLd(
        itemNode(lang, item, path),
        breadcrumbs(lang, shopTrail(lang, { name: item.title, path })),
      ),
    ],
  };
}

export type ShopSellerLoaderData = {
  seller: ShopSellerPage | undefined;
  shopOpen?: boolean;
  flags?: Partial<SiteFlags>;
};

/** «Перевал: снаряжение для туристов | Tourricon». */
export function shopSellerHead(
  lang: SiteLang,
  slug: string,
  data: ShopSellerLoaderData | undefined,
) {
  if (!data) return notFoundHead();
  const d = dictionary(lang);
  const path = `/shop/sellers/${slug}`;
  const s = data.seller;
  if (!s) {
    return {
      meta: seo({
        title: `${d.shop.sellers.title} — Tourricon`,
        description: d.seo.pages.shop.description,
        path: localePath(lang, path),
        lang,
        robots: listed(data) ? "index,follow" : "noindex,follow",
      }),
      links: alternates(path, lang),
    };
  }
  const values = { name: s.name, city: s.city ?? "" };
  return {
    meta: seo({
      title: branded(fill(d.shop.seo.sellerTitle, values)),
      description:
        s.description ||
        fill(
          data.flags?.shop_rent === false
            ? d.shop.seo.sellerDescriptionNoRent
            : d.shop.seo.sellerDescription,
          values,
        ).replace(/, :/g, ":"),
      path: localePath(lang, path),
      image: s.logo_url,
      imageAlt: s.name,
      lang,
      // A shop without things is not worth a search result.
      robots: s.items.length
        ? robotsFor(s.langs, lang, s.hidden || sampleHidden(slug) || !listed(data))
        : "noindex,follow",
    }),
    links: alternates(path, lang, s.langs),
    scripts: [
      jsonLd(
        {
          "@type": "Store",
          name: s.name,
          url: absolute(localePath(lang, path)),
          description: s.description,
          image: s.logo_url ? absolute(s.logo_url) : null,
          address: s.address
            ? {
                "@type": "PostalAddress",
                streetAddress: s.address,
                addressLocality: s.city,
                addressCountry: "KG",
              }
            : null,
          openingHours: s.hours,
          // The shop's rating, once somebody has rated it (docs/shop.md, «Рейтинг и отзывы»).
          ...(Number(s.rating_count ?? 0) > 0
            ? {
                aggregateRating: {
                  "@type": "AggregateRating",
                  ratingValue: Math.round(Number(s.rating_avg ?? 0) * 10) / 10,
                  reviewCount: Number(s.rating_count),
                  bestRating: 5,
                  worstRating: 1,
                },
              }
            : {}),
        },
        breadcrumbs(lang, shopTrail(lang, { name: s.name, path })),
      ),
    ],
  };
}
