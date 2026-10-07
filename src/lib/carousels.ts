import { useQuery } from "@tanstack/react-query";
import type { SiteLang } from "@/i18n";
import { toTourCardRow, untypedSupabase } from "@/lib/tours";
import type { HomeFeed, TourCardData, TourCardRow } from "@/types/carousels";

/**
 * Data for the carousels (docs/carousels.md). Plain fetchers for route
 * loaders and React Query hooks for components.
 */

const toCard = (raw: Record<string, unknown>): TourCardData => {
  const c = raw as TourCardData;
  return {
    ...c,
    average_rating: Number(c.average_rating ?? 0),
    organizer_average_rating: Number(c.organizer_average_rating ?? 0),
    total_reviews: Number(c.total_reviews ?? 0),
    price_kgs: Number(c.price_kgs ?? 0),
    photos: c.photos ?? [],
  };
};

/**
 * Everything the home page needs, in one call (public; works for guests).
 * Texts, names and section titles in `lang` (docs/i18n.md).
 */
export async function fetchHomeFeed(lang: SiteLang = "ru"): Promise<HomeFeed> {
  const { data, error } =
    lang === "ru"
      ? await untypedSupabase.rpc("get_home_feed")
      : await untypedSupabase.rpc("get_home_feed", { p_lang: lang });
  if (error) throw error;
  const feed = (data ?? {}) as Partial<HomeFeed>;
  return {
    sections: (feed.sections ?? []).map((s) => ({
      ...s,
      items: (s.items ?? []).map((i) => toCard(i as unknown as Record<string, unknown>)),
    })),
    destinations: (feed.destinations ?? []).map((d) => ({
      ...d,
      tours_count: Number(d.tours_count),
    })),
    reviews: feed.reviews ?? [],
  };
}

/** Public tours sharing a region or category with the tour; never the tour itself. */
export async function fetchSimilarTours(
  tourId: string,
  limit = 8,
  lang: SiteLang = "ru",
): Promise<TourCardRow[]> {
  const { data, error } = await untypedSupabase.rpc("get_similar_tours", {
    p_tour_id: tourId,
    p_limit: limit,
    ...(lang === "ru" ? {} : { p_lang: lang }),
  });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map(toTourCardRow);
}

export const carouselKeys = {
  homeFeed: ["home-feed"] as const,
  /** Russian keeps the old key; other languages add theirs. */
  homeFeedIn: (lang: SiteLang) =>
    lang === "ru" ? (["home-feed"] as const) : (["home-feed", lang] as const),
  similar: (tourId: string, limit: number, lang: SiteLang = "ru") =>
    lang === "ru"
      ? (["similar-tours", tourId, limit] as const)
      : (["similar-tours", tourId, limit, lang] as const),
};

export function useHomeFeed(lang: SiteLang = "ru") {
  return useQuery({
    queryKey: carouselKeys.homeFeedIn(lang),
    queryFn: () => fetchHomeFeed(lang),
    staleTime: 5 * 60 * 1000,
  });
}

export function useSimilarTours(
  tourId: string | null | undefined,
  limit = 8,
  lang: SiteLang = "ru",
) {
  return useQuery({
    queryKey: carouselKeys.similar(tourId ?? "", limit, lang),
    queryFn: () => fetchSimilarTours(tourId!, limit, lang),
    enabled: !!tourId,
    staleTime: 5 * 60 * 1000,
  });
}
