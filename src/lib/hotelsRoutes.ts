import type { QueryClient } from "@tanstack/react-query";
import { notFound } from "@tanstack/react-router";
import type { SiteLang } from "@/i18n";
import { fetchHotel, fetchHotels, knownHotel, type HotelsSearch } from "@/lib/hotels";
import { fetchRegions } from "@/lib/organizer";
import { hotelsListed } from "@/lib/pageSeo";
import { loadSiteFlags } from "@/lib/siteFlags";

/*
 * The loaders of /hotels and /hotels/<address> in three languages
 * (docs/hotels-plan.md, О5). The server and the first visit read the page. When
 * it is on the screen and only its dates, guests or filters change, the loader
 * does not hold it up: the page reads the answer itself and shows the former one
 * until then.
 */
type Visit = { cause: "preload" | "enter" | "stay"; context: { queryClient: QueryClient } };

const onScreen = ({ cause }: Visit) => cause === "stay" && typeof window !== "undefined";

export async function loadHotelsPage(lang: SiteLang, search: HotelsSearch, visit: Visit) {
  const flags = loadSiteFlags(visit.context.queryClient);
  if (onScreen(visit)) return { list: null, regions: null, flags: await flags };
  const [list, regions] = await Promise.all([
    fetchHotels(lang, search).catch(() => null),
    fetchRegions().catch(() => null),
  ]);
  // Closed for a visitor the server does not know: the team reads it in the browser.
  return { list: list?.open ? list : null, regions, flags: await flags };
}

/** With the section open an unknown property is a 404; its owner and the team still see it. */
export async function loadHotelPage(
  lang: SiteLang,
  slug: string,
  dates: Pick<HotelsSearch, "in" | "out">,
  visit: Visit,
) {
  const reading = loadSiteFlags(visit.context.queryClient);
  if (onScreen(visit)) {
    return { hotel: knownHotel(visit.context.queryClient, slug, lang), flags: await reading };
  }
  const [hotel, flags] = await Promise.all([
    fetchHotel(slug, lang, dates).catch(() => undefined),
    reading,
  ]);
  if (hotel === null && hotelsListed(flags, lang)) throw notFound();
  return { hotel, flags };
}
