import type { Lang } from "@/types/i18n";
import type { TourWorld } from "@/lib/world";

/**
 * Data shapes of the carousels data layer (docs/carousels.md):
 * get_tour_cards(), get_home_feed() and get_similar_tours(). Each takes an
 * optional p_lang (docs/i18n.md): texts and names come in that language.
 */

export type TourCardFormat = "group" | "individual";

/** One tour card — the same shape everywhere: catalog, home carousels, similar tours. */
export type TourCardData = {
  id: string;
  slug: string;
  title: string;
  /**
   * The region most of the tour's locations are in; a trip abroad: its
   * countries («Турция, Грузия»). null when it has neither.
   */
  region_name: string | null;
  duration_hours: number | null;
  max_participants: number | null;
  format: TourCardFormat;
  price_kgs: number;
  /** 0 while there are no reviews. */
  average_rating: number;
  total_reviews: number;
  /** True only while the promotion is active (promoted_until is ahead). */
  is_promoted: boolean;
  organizer_display_name: string;
  organizer_slug: string;
  organizer_logo_url: string | null;
  organizer_average_rating: number;
  /** Cover first, then by sort_order; at most 5; may be empty. */
  photos: string[];
  /** True when title and short description come from a translation into p_lang. */
  is_translated?: boolean;
  /** The language the tour was written in. */
  original_language?: Lang;
};

/**
 * A public.tour_card row, as get_tour_cards() and get_similar_tours() return
 * it: the card plus what the catalog searches and filters by.
 */
export type TourCardRow = TourCardData & {
  short_description: string | null;
  published_at: string | null;
  organizer_id: string;
  region_ids: string[];
  location_names: string[];
  category_ids: string[];
  /** A trip abroad: route, activities, package (docs/world-tours.md); null otherwise. */
  world: TourWorld | null;
};

export type HomeSectionKey =
  "recommended" | "popular" | "top_rated" | "one_day" | "near_bishkek" | "horse" | "new";

export type HomeSection = {
  key: HomeSectionKey;
  /** Ready to show, in p_lang: «Рекомендуем» / "Recommended", … */
  title: string;
  /** Catalog query string without «?», e.g. "min_reviews=3&sort=rating" → /tours?min_reviews=3&sort=rating. */
  see_all_query: string;
  /** 3–12 cards («recommended»: 1–12). */
  items: TourCardData[];
};

export type Destination = {
  location_slug: string;
  name: string;
  region_name: string;
  tours_count: number;
  /** Cover of the best-rated tour there that has a photo; null if none has. */
  cover_url: string | null;
};

export type FeaturedReview = {
  id: string;
  rating: number;
  text: string;
  /** The language the review is written in; reviews are never translated. */
  language?: Lang;
  created_at: string;
  /** First name only; null when the author deleted the account or has no name. */
  tourist_name: string | null;
  tourist_avatar_url: string | null;
  tour_title: string;
  tour_slug: string;
};

export type HomeFeed = {
  /** In display order; sections without enough tours are left out. */
  sections: HomeSection[];
  /** Up to 8, most tours first. */
  destinations: Destination[];
  /** Up to 10, newest first, at most 2 per tour. */
  reviews: FeaturedReview[];
};
