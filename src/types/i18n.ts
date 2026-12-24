/**
 * Data shapes of the i18n data layer (docs/i18n.md): languages, translations,
 * get_tour_page(), get_organizer_page(), search_tours() and error codes.
 */
import type { TourCardRow, TourCardFormat } from "@/types/carousels";

/** Site and content languages. Kyrgyz is ready in the database, not yet in the UI. */
export type Lang = "ru" | "en" | "ky";

export const LANGS: readonly Lang[] = ["ru", "en", "ky"];
export const DEFAULT_LANG: Lang = "ru";

/** Who wrote a tour translation: the organizer, or machine/editorial ("auto", demo). */
export type TranslationSource = "organizer" | "auto";

/** A row of public.tour_translations. */
export type TourTranslation = {
  id: string;
  tour_id: string;
  lang: Lang;
  title: string;
  short_description: string | null;
  description: string | null;
  included: string[];
  not_included: string[];
  what_to_bring: string[];
  requirements: string | null;
  source: TranslationSource;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
};

/** A row of public.tour_day_translations. */
export type TourDayTranslation = {
  id: string;
  tour_day_id: string;
  lang: Lang;
  title: string | null;
  description: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
};

/** A row of public.organizer_translations. */
export type OrganizerTranslation = {
  id: string;
  organizer_id: string;
  lang: Lang;
  description: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
};

/** Any of the translation rows. */
export type Translation = TourTranslation | TourDayTranslation | OrganizerTranslation;

/** p_data of upsert_tour_translation(p_tour_id, p_lang, p_data). */
export type TourTranslationInput = {
  /** 3–120 characters. */
  title: string;
  /** Up to 300. */
  short_description?: string | null;
  /** Up to 5000. */
  description?: string | null;
  /** Up to 30 items of up to 200 characters each. */
  included?: string[];
  not_included?: string[];
  what_to_bring?: string[];
  /** Up to 2000. */
  requirements?: string | null;
  /**
   * Days to save. Leave the key out to keep day translations as they are; a
   * day with an empty title and description loses its translation.
   */
  days?: { tour_day_id: string; title?: string | null; description?: string | null }[];
};

export type RatingStats = {
  /** 0 while there are no reviews. */
  average: number;
  total: number;
  distribution: Record<"1" | "2" | "3" | "4" | "5", number>;
};

/** get_tour_page(p_slug, p_lang); null when there is no such tour or it is not visible. */
export type TourPage = {
  /** The language asked for (unknown values become "ru"). */
  lang: Lang;
  tour: {
    id: string;
    slug: string;
    status: "draft" | "pending_review" | "published" | "rejected" | "hidden";
    /** False for an organizer's own unpublished tour or an admin preview. */
    is_public: boolean;
    title: string;
    short_description: string | null;
    description: string | null;
    included: string[];
    not_included: string[];
    what_to_bring: string[];
    requirements: string | null;
    price_kgs: number;
    duration_hours: number | null;
    min_participants: number | null;
    max_participants: number | null;
    format: TourCardFormat;
    difficulty: "easy" | "medium" | "hard";
    min_age: number | null;
    /** As written by the organizer; not translated. */
    start_point: string | null;
    end_point: string | null;
    /** «Написать в WhatsApp»: digits with the country code; null — no button. */
    whatsapp?: string | null;
    published_at: string | null;
    is_promoted: boolean;
    /** True when the texts come from a translation into `lang`. */
    is_translated: boolean;
    translation_source: TranslationSource | null;
    original_language: Lang;
    /** The language the texts are actually in: `lang`, or the original as a fallback. */
    content_language: Lang;
    /** The original language and every translation, sorted. */
    available_languages: Lang[];
  };
  days: {
    id: string;
    day_number: number;
    title: string | null;
    description: string | null;
    is_translated: boolean;
  }[];
  /** Cover first. */
  photos: string[];
  categories: { id: string; slug: string; icon: string | null; name: string }[];
  locations: { id: string; slug: string; name: string; region_id: string; region_name: string }[];
  /** A trip abroad (docs/world-tours.md): see TourWorld in src/lib/world.ts; null otherwise. */
  world?: unknown;
  organizer: {
    id: string;
    slug: string;
    display_name: string;
    type: "individual" | "company";
    logo_url: string | null;
    city: string | null;
    region_name: string | null;
    description: string | null;
    is_translated: boolean;
    original_language: Lang;
    average_rating: number;
    total_reviews: number;
  };
  rating: RatingStats;
};

/** A review as the tour and organizer pages show it: always in its own language. */
export type PageReview = {
  id: string;
  rating: number;
  text: string | null;
  language: Lang;
  organizer_reply: string | null;
  created_at: string;
  /** First name only. */
  tourist_name: string | null;
  tour_slug: string;
  /** In the page language. */
  tour_title: string;
};

/** get_organizer_page(p_slug, p_lang, p_reviews_limit = 20); null when not found or blocked. */
export type OrganizerPage = {
  lang: Lang;
  organizer: {
    id: string;
    slug: string;
    display_name: string;
    type: "individual" | "company";
    logo_url: string | null;
    city: string | null;
    region_id: string | null;
    region_name: string | null;
    description: string | null;
    is_translated: boolean;
    original_language: Lang;
    content_language: Lang;
    /** False for a blocked organizer (only it and admins see the page). */
    is_public: boolean;
    completed_tours_count: number;
    created_at: string;
    /** Links the organizer shows (docs/whatsapp-button.md); absent before the migration. */
    instagram?: string | null;
    tiktok?: string | null;
    facebook?: string | null;
    website?: string | null;
    /** «Написать в WhatsApp» when the organizer shows it: digits with the country code. */
    whatsapp?: string | null;
  };
  rating: RatingStats;
  /** Public tours, newest first. */
  tours: TourCardRow[];
  /** Newest first. */
  reviews: PageReview[];
};

/** The stable code at the start of a database error message (docs/i18n.md). */
export type DbErrorCode =
  | "auth_required"
  | "account_blocked"
  | "admin_only"
  | "invalid_language"
  | "invalid_mode"
  | "mode_not_organizer"
  | "organizer_required"
  | "organizer_exists"
  | "organizer_invalid_name"
  | "organizer_invalid_type"
  | "organizer_invalid_region"
  | "organizer_invalid_description"
  | "organizer_invalid_contacts"
  | "email_not_confirmed"
  | "tour_unavailable"
  | "own_tour_booking"
  | "booking_invalid_name"
  | "booking_invalid_phone"
  | "booking_invalid_email"
  | "booking_invalid_date"
  | "booking_invalid_participants"
  | "booking_comment_too_long"
  | "booking_duplicate"
  | "booking_not_found"
  | "own_tour_booking_status"
  | "booking_transition_not_allowed"
  | "booking_too_early"
  | "booking_reason_required"
  | "booking_reason_too_long"
  | "review_booking_not_found"
  | "own_tour_review"
  | "review_not_completed"
  | "review_too_late"
  | "review_duplicate"
  | "review_invalid_rating"
  | "review_invalid_text"
  | "review_not_found"
  | "review_edit_too_late"
  | "reply_duplicate"
  | "reply_invalid_text"
  | "report_invalid_reason"
  | "report_comment_required"
  | "report_comment_too_long"
  | "report_duplicate"
  | "tour_not_found"
  | "tour_invalid_number"
  | "tour_invalid_title"
  | "tour_invalid_short_description"
  | "tour_invalid_description"
  | "tour_invalid_format"
  | "tour_invalid_price"
  | "tour_invalid_duration"
  | "tour_invalid_participants"
  | "tour_invalid_min_age"
  | "tour_invalid_language"
  | "tour_text_too_long"
  | "tour_invalid_photos"
  | "tour_invalid_days"
  | "tour_too_many_days"
  | "tour_day_text_too_long"
  | "tour_submit_not_allowed"
  | "tour_incomplete"
  | "tour_no_photos"
  | "tour_no_locations"
  | "tour_one_category"
  | "category_is_shop"
  | "tour_invalid_world"
  | "tour_invalid_whatsapp"
  | "tour_invalid_season"
  | "tour_hide_not_allowed"
  | "tour_show_not_allowed"
  | "tour_not_pending"
  | "tour_not_published"
  | "list_invalid"
  | "list_item_too_long"
  | "list_too_many_items"
  | "translation_invalid_language"
  | "translation_same_language"
  | "translation_invalid_data"
  | "translation_invalid_title"
  | "translation_invalid_short_description"
  | "translation_invalid_description"
  | "translation_text_too_long"
  | "translation_invalid_days"
  | "translation_invalid_day"
  | "translation_day_text_too_long"
  | "admin_account_delete"
  | "organizer_open_bookings"
  | "tour_open_bookings"
  | "seller_open_requests"
  | "tourist_open_bookings"
  | "shop_open_requests"
  // 20261223040000_cc_hotels.sql (docs/hotels-plan.md, О2): why an account stays.
  | "hotel_host_open_requests"
  | "hotel_open_requests"
  | "admin_invalid_status"
  | "admin_comment_required"
  | "admin_comment_too_long"
  | "admin_same_status"
  | "admin_reason_required"
  | "admin_reason_too_long"
  | "rejection_codes_required"
  | "rejection_code_unknown"
  | "admin_value_required"
  | "admin_self"
  | "admin_self_status"
  | "report_not_found"
  | "report_already_handled"
  | "review_same_status"
  | "user_not_found"
  | "category_invalid_icon"
  | "category_invalid_sort_order"
  | "category_not_found"
  | "location_invalid_region"
  | "location_invalid_synonyms"
  | "location_invalid_point"
  | "location_not_found"
  | "region_not_found"
  | "reference_invalid_name"
  | "hero_invalid_data"
  | "hero_text_too_long"
  | "hero_invalid_autoplay"
  | "hero_too_many_slides"
  | "hero_invalid_slide"
  | "site_media_invalid_file"
  | "site_media_invalid_type"
  | "site_media_too_large"
  | "hero_media_invalid"
  | "hero_media_not_found"
  | "hero_media_file_required"
  | "hero_media_poster_required"
  | "hero_media_alt_required"
  | "hero_media_text_too_long"
  | "hero_media_invalid_link"
  | "hero_media_invalid_focal"
  | "hero_media_too_small"
  | "hero_media_video_too_long"
  | "hero_media_active"
  | "category_cover_alt_required"
  | "category_cover_invalid"
  | "hero_invalid_image"
  | "hero_invalid_label"
  | "hero_invalid_link"
  | "contest_not_found"
  | "contest_entry_not_found"
  | "contest_comment_not_found"
  | "contest_report_not_found"
  | "contest_not_accepting"
  | "contest_voting_closed"
  | "contest_entry_limit"
  | "contest_instagram_required"
  | "contest_post_required"
  | "contest_post_invalid"
  | "contest_photo_invalid"
  | "contest_photo_too_small"
  | "contest_consent_required"
  | "contest_adult_required"
  | "contest_location_invalid"
  | "contest_invalid_text"
  | "contest_entry_not_editable"
  | "contest_own_entry"
  | "contest_account_too_new"
  | "contest_like_limit"
  | "contest_rate_limited"
  | "contest_banned"
  | "contest_comments_disabled"
  | "contest_comment_edit_too_late"
  | "contest_report_invalid"
  | "contest_report_duplicate"
  | "contest_invalid_data"
  | "contest_invalid_dates"
  | "contest_slug_taken"
  | "contest_invalid_status"
  | "contest_invalid_action"
  | "contest_reason_required"
  | "contest_invalid_score"
  | "contest_invalid_places"
  | "contest_places_required"
  | "contest_not_judging"
  | "instagram_invalid"
  | "instagram_taken"
  | "partner_invalid_data"
  | "partner_not_found"
  | "partner_invalid_name"
  | "partner_logo_required"
  | "partner_text_too_long"
  | "partner_invalid_website"
  | "partner_invalid_instagram"
  | "partner_invalid_telegram"
  | "partner_invalid_slug"
  | "partner_slug_taken"
  | "partner_invalid_order"
  | "partner_request_invalid_data"
  | "partner_request_invalid_kind"
  | "partner_request_invalid_company"
  | "partner_request_invalid_name"
  | "partner_request_invalid_email"
  | "partner_request_invalid_phone"
  | "partner_request_invalid_website"
  | "partner_request_invalid_message"
  | "partner_request_consent_required"
  | "partner_request_too_many_files"
  | "partner_request_invalid_file"
  | "partner_request_rate_limited"
  // «Всё для туристов» (docs/shop.md).
  | "shop_item_unavailable"
  | "shop_invalid_mode"
  | "shop_invalid_quantity"
  | "shop_invalid_size"
  | "shop_invalid_name"
  | "shop_invalid_phone"
  | "shop_comment_too_long"
  | "shop_invalid_dates"
  | "shop_rent_too_long"
  | "shop_rent_too_short"
  | "shop_request_duplicate"
  | "shop_rate_limited"
  | "shop_request_not_found"
  | "shop_request_transition"
  | "shop_closed"
  | "shop_sample"
  | "shop_sample_slug"
  // «Стать продавцом» (docs/shop.md, «Режим магазина»).
  | "shop_seller_exists"
  | "shop_invalid_seller_name"
  | "shop_application_open"
  | "shop_application_rate_limited"
  | "shop_invalid_kind"
  | "shop_invalid_city"
  | "shop_invalid_address"
  | "shop_invalid_hours"
  | "shop_invalid_whatsapp"
  | "shop_invalid_about"
  | "shop_consent_required"
  | "shop_invalid_document"
  // Reviews of a shop (docs/shop.md, «Рейтинг и отзывы»).
  | "shop_review_request_not_found"
  | "shop_review_own"
  | "shop_review_not_done"
  | "shop_review_shop_deleted"
  | "shop_review_too_late"
  | "shop_review_duplicate"
  | "shop_review_invalid_rating"
  | "shop_review_invalid_text"
  | "shop_review_not_found"
  | "shop_review_edit_too_late"
  | "shop_report_invalid_reason"
  | "shop_report_comment_required"
  | "shop_report_comment_too_long"
  | "shop_report_duplicate"
  | "partner_request_not_found"
  | "partner_request_invalid_status"
  | "partner_request_note_too_long"
  | "moderator_only"
  | "review_claimed"
  | "attendance_not_accepted"
  | "attendance_too_early"
  | "attendance_invalid_status"
  | "moderator_target_forbidden"
  | "tutorial_invalid_data"
  | "tutorial_not_found"
  | "tutorial_invalid_title"
  | "tutorial_text_too_long"
  | "tutorial_invalid_audience"
  | "tutorial_invalid_youtube"
  | "tutorial_invalid_duration"
  | "tutorial_invalid_slug"
  | "tutorial_slug_taken"
  | "tutorial_invalid_order"
  | "about_invalid_data"
  | "about_text_too_long"
  | "about_invalid_founder"
  | "about_invalid_values"
  | "about_invalid_metrics"
  | "about_invalid_email"
  | "about_invalid_url"
  | "about_invalid_stats_min"
  | "about_member_not_found"
  | "about_member_invalid_group"
  | "about_member_invalid_name"
  | "about_member_photo_required"
  | "about_member_invalid_order"
  | "about_invalid_linkedin"
  | "about_invalid_telegram"
  | "about_invalid_instagram"
  | "about_invalid_website"
  | "about_roadmap_not_found"
  | "about_roadmap_invalid_title"
  | "about_roadmap_invalid_status"
  | "about_roadmap_invalid_category"
  | "about_roadmap_invalid_date"
  | "about_roadmap_invalid_progress"
  | "about_roadmap_completed_required"
  | "about_roadmap_note_required"
  | "about_roadmap_promised"
  | "esim_sales_closed"
  | "esim_package_unavailable"
  | "esim_too_many_unpaid"
  | "esim_order_not_cancellable"
  | "esim_order_not_found"
  // The business funnel of /admin/funnel (docs/funnel.md).
  | "funnel_invalid_group"
  | "funnel_invalid_period"
  // An organizer's tour statistics (docs/funnel.md, «Аналитика тура для организатора»).
  | "stats_invalid_period"
  // Friends and group trips (docs/social.md).
  | "not_found"
  | "username_required"
  | "already_friends"
  | "friend_blocked"
  | "friend_not_allowed"
  | "friend_limit"
  | "privacy_invalid"
  | "profile_invalid_city"
  | "profile_invalid_cover"
  | "profile_report_duplicate"
  | "trip_full"
  | "trip_too_small"
  | "trip_not_open"
  | "trip_not_member"
  | "trip_host_only"
  | "trip_not_friend"
  | "trip_invalid_seats"
  | "trip_invalid_note"
  | "trip_limit"
  | "trip_date_locked"
  | "trip_host_leave"
  | "trip_nothing_to_send"
  // Reply templates of the organizer (docs/booking-chat.md, «Шаблоны ответов»).
  | "reply_template_limit"
  | "reply_template_invalid_title"
  | "reply_template_invalid_body"
  | "reply_template_not_found"
  | "reply_template_invalid_order"
  // 20261202110000_cc_web_push.sql (docs/push.md)
  | "push_unavailable"
  | "push_invalid_subscription"
  | "push_no_devices"
  | "battle_closed"
  | "battle_nick_required"
  | "battle_banned"
  | "battle_region_invalid"
  | "battle_city_too_long"
  | "battle_already_joined"
  | "battle_not_joined"
  | "battle_region_change_limit"
  | "battle_season_name"
  | "battle_season_dates"
  | "battle_season_not_found"
  | "battle_season_finished"
  | "battle_season_started"
  | "battle_season_past"
  | "battle_season_overlap"
  | "battle_season_not_finished"
  | "battle_recalc_expired"
  // 20261207140000_cc_xp_claims.sql (docs/xp-claims.md): what a traveller can meet.
  | "xp_claims_off"
  | "xp_claims_banned"
  | "xp_claim_account_young"
  | "xp_claim_account_unverified"
  | "xp_claim_date_invalid"
  | "xp_claim_not_winter"
  | "xp_claims_pending_limit"
  | "xp_claims_week_limit"
  | "xp_claim_place_repeat"
  | "xp_photo_duplicate"
  | "xp_photo_invalid"
  | "xp_photos_count"
  | "xp_claim_info_not_requested"
  // 20261222130000_cc_hotels_replace_homes.sql (docs/hotels-plan.md): «Отели» is not a kind of tour.
  | "category_is_hotels"
  // 20261223040000_cc_hotels.sql (docs/hotels-plan.md).
  | "hotels_account_not_found"
  | "hotels_account_taken"
  | "hotels_application_not_found"
  | "hotels_application_open"
  | "hotels_application_transition"
  | "hotels_changed"
  | "hotels_closed"
  | "hotels_comment_too_long"
  | "hotels_dates_busy"
  | "hotels_description_required"
  | "hotels_has_requests"
  | "hotels_host_exists"
  | "hotels_host_inactive"
  | "hotels_host_not_found"
  | "hotels_host_only"
  | "hotels_host_required"
  | "hotels_invalid_about"
  | "hotels_invalid_amenities"
  | "hotels_invalid_data"
  | "hotels_invalid_dates"
  | "hotels_invalid_days"
  | "hotels_invalid_description"
  | "hotels_invalid_guests"
  | "hotels_invalid_kind"
  | "hotels_invalid_location"
  | "hotels_invalid_name"
  | "hotels_invalid_numbers"
  | "hotels_invalid_phone"
  | "hotels_invalid_photo"
  | "hotels_invalid_photos"
  | "hotels_invalid_place"
  | "hotels_invalid_point"
  | "hotels_invalid_price"
  | "hotels_invalid_quantity"
  | "hotels_invalid_region"
  | "hotels_invalid_reply"
  | "hotels_invalid_season"
  | "hotels_invalid_text"
  | "hotels_invalid_times"
  | "hotels_invalid_title"
  | "hotels_invalid_unit_kind"
  | "hotels_invalid_whatsapp"
  | "hotels_message_required"
  | "hotels_message_too_long"
  | "hotels_not_found"
  | "hotels_not_published"
  | "hotels_out_of_season"
  | "hotels_own_hotel"
  | "hotels_photos_required"
  | "hotels_price_changed"
  | "hotels_price_not_found"
  | "hotels_price_overlap"
  | "hotels_rate_limited"
  | "hotels_reason_required"
  | "hotels_reply_exists"
  | "hotels_report_comment_required"
  | "hotels_report_comment_too_long"
  | "hotels_report_duplicate"
  | "hotels_report_invalid_reason"
  | "hotels_report_not_found"
  | "hotels_request_duplicate"
  | "hotels_request_expired"
  | "hotels_request_not_found"
  | "hotels_request_transition"
  | "hotels_review_duplicate"
  | "hotels_review_edit_too_late"
  | "hotels_review_invalid_rating"
  | "hotels_review_invalid_text"
  | "hotels_review_not_found"
  | "hotels_review_not_yet"
  | "hotels_review_too_late"
  | "hotels_sample"
  | "hotels_too_long"
  | "hotels_too_many"
  | "hotels_too_short"
  | "hotels_transition"
  | "hotels_unavailable"
  | "hotels_unit_not_found"
  | "hotels_units_required"
  | "hotels_units_taken";
