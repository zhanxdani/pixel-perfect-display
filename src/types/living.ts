/**
 * The living home page (docs/living-home.md): what get_hero_data() and
 * get_live_feed() return, and the hero media rows the admin panel edits.
 */
import type { TourCardData } from "@/types/carousels";

export type HeroMediaKind = "image" | "video";

/** The active hero background, texts in the page's language. */
export type HeroMedia = {
  id: string;
  kind: HeroMediaKind;
  /** kind = 'image' */
  image_url: string | null;
  /** Optional photo for phones (both kinds). */
  mobile_image_url: string | null;
  /** kind = 'video': MP4 (H.264), optional WebM, the poster shown until it plays. */
  video_mp4_url: string | null;
  video_webm_url: string | null;
  poster_url: string | null;
  alt: string | null;
  place_label: string | null;
  /** A site path ("/tours?q=…", Russian) or an https link. */
  place_href: string | null;
  /** object-position in % */
  focal_x: number;
  focal_y: number;
};

export type CategoryPhotoSource = "category" | "tour";

/** An active category with the photo the hero shows when a visitor taps it. */
export type HeroCategory = {
  id: string;
  slug: string;
  name: string;
  /** A Lucide icon name (kebab-case) or null. */
  icon: string | null;
  sort_order: number;
  tours_count: number;
  /** Views of its visible tours over the last 30 days (tour_daily_stats); the rows' order. */
  views_30d: number;
  /** Its own photo, else the cover of its highest-rated tour, else null. */
  photo_url: string | null;
  photo_alt: string | null;
  photo_focal_x: number | null;
  photo_focal_y: number | null;
  photo_source: CategoryPhotoSource | null;
  /** The /tours query for this category: "category=<id>". */
  catalog_query: string;
  /**
   * When its newest visible tour was published; null — no tours. Missing
   * until the migration cc_hero_stories is applied (docs/living-home.md).
   */
  latest_published_at?: string | null;
};

export type HeroData = {
  media: HeroMedia | null;
  categories: HeroCategory[];
  /** Visible tours in all (each once); missing until cc_hero_stories is applied. */
  tours_total?: number;
  /** Set by the page (fetchHeroData), not the database: reading failed, read again. */
  fallback?: boolean;
};

/** A contest entry for the moving rows. */
export type LivePost = {
  id: string;
  /** An external photo (demo entries); otherwise build the URL from photo_path (contestPhotoUrl). */
  photo_url: string | null;
  photo_path: string | null;
  title: string | null;
  author_name: string | null;
  author_avatar_url: string | null;
  instagram_handle: string | null;
  contest_title: string;
  contest_slug: string;
  /** Russian path: /contests/{slug}/entries/{id} */
  href: string;
};

/** A tour review for the moving rows: no contact data, a short author name. */
export type LiveComment = {
  id: string;
  rating: number;
  /** Up to 220 characters, cut at a word with «…»; contacts typed into it are removed. */
  text: string;
  /** «Айнура С.»; «Путешественник» / «Traveller» without a name. */
  author_display: string;
  author_avatar_url: string | null;
  language: string;
  tour_title: string;
  tour_slug: string;
  created_at: string;
};

export type LiveFeed = {
  posts: LivePost[];
  comments: LiveComment[];
  /** Tours outside the «Лучшие туры» row, a new stable selection every day. */
  tours: TourCardData[];
};

/** A site_hero_media row (admin panel). */
export type AdminHeroMedia = {
  id: string;
  kind: HeroMediaKind;
  image_url: string | null;
  video_mp4_url: string | null;
  video_webm_url: string | null;
  poster_url: string | null;
  mobile_image_url: string | null;
  alt_ru: string | null;
  alt_en: string | null;
  place_label_ru: string | null;
  place_label_en: string | null;
  place_href: string | null;
  focal_x: number;
  focal_y: number;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  is_demo: boolean;
};

/** admin_list_category_photos(): every category's photo and its source. */
export type AdminCategoryPhoto = {
  id: string;
  photo_url: string | null;
  photo_source: CategoryPhotoSource | null;
};
