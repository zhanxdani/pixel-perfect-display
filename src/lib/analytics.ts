import { countTour } from "@/lib/featured";
import type { HomeSectionKey } from "@/types/carousels";

/**
 * Product analytics events (docs/carousels.md).
 *
 * Events go to PostHog when it is on the page (window.posthog, from the
 * PostHog snippet or posthog-js); otherwise they are dropped (logged in
 * development). Connecting PostHog changes nothing here.
 */

type EventProps = Record<string, string | number | boolean | null>;
type PostHogLike = { capture: (event: string, properties?: EventProps) => void };

function posthog(): PostHogLike | null {
  if (typeof window === "undefined") return null;
  const ph = (window as unknown as { posthog?: PostHogLike }).posthog;
  return ph && typeof ph.capture === "function" ? ph : null;
}

export function track(event: string, properties: EventProps = {}) {
  const ph = posthog();
  if (ph) ph.capture(event, properties);
  else if (import.meta.env.DEV && typeof window !== "undefined")
    console.debug("[analytics]", event, properties);
}

/* ---------------- Once per page view ---------------- */

// A page view lasts until the user goes to another page (path), including
// going back; changing only the query (catalog filters) keeps it.
let currentPageView = "";
const sentThisPageView = new Set<string>();

/**
 * Starts a new page view on every navigation (called by the root route), so
 * coming back to a page counts again even if the page in between sent nothing.
 */
export function startPageView(path: string) {
  currentPageView = path;
  sentThisPageView.clear();
}

function once(key: string, send: () => void) {
  if (typeof window === "undefined") return;
  const page = window.location.pathname;
  if (page !== currentPageView) {
    currentPageView = page;
    sentThisPageView.clear();
  }
  if (sentThisPageView.has(key)) return;
  sentThisPageView.add(key);
  send();
}

/* ---------------- Carousels ---------------- */

/** A carousel became visible — once per page view per section. */
export function trackCarouselView(section: HomeSectionKey | string, itemsCount: number) {
  once(`carousel_view:${section}`, () =>
    track("carousel_view", { section, items_count: itemsCount }),
  );
}

/** The user scrolled a carousel — once per page view per section. */
export function trackCarouselScroll(section: HomeSectionKey | string) {
  once(`carousel_scroll:${section}`, () => track("carousel_scroll", { section }));
}

/** The user swiped the photos of a card — once per tour per page view. */
export function trackCardPhotoSwipe(tourId: string) {
  once(`card_photo_swipe:${tourId}`, () => track("card_photo_swipe", { tour_id: tourId }));
}

/* ---------------- Home page blocks (docs/carousels.md, «Главная») ---------------- */

/** The user chose a tab of a home block — not the default, not one restored from the session. */
export function trackHomeTabSelect(block: "tours" | "life", key: string) {
  track("home_tab_select", { block, key });
}

/** «Показать все направления» was opened — on every opening. */
export function trackDestinationsExpand() {
  track("home_destinations_expand");
}

/* ---------------- Catalog (docs/catalog.md) ---------------- */

/** The user changed a catalog filter (region, category, duration, …) — on every change. */
export function trackCatalogFilter(filter: string, value: string) {
  track("catalog_filter", { filter, value });
}

/** The user switched the catalog's view on a phone: list, grid or the region map. */
export function trackCatalogView(mode: "list" | "grid" | "regions") {
  track("catalog_view_mode", { mode });
}

/* ---------------- Tour cards ---------------- */

/** Where a tour card was clicked: a page, the home page's search line, or a home carousel («carousel:top_rated»). */
export type TourCardClickSource =
  | "catalog"
  | "catalog:regions"
  | "home"
  | "home_search"
  | "similar"
  | "organizer"
  | "kochkor"
  | `carousel:${HomeSectionKey}`;

/** A click on a tour card; position is 1-based within its list or carousel. */
export function trackTourCardClick({
  tourId,
  source,
  position,
}: {
  tourId: string;
  source: TourCardClickSource;
  position?: number;
}) {
  track("tour_card_click", { tour_id: tourId, source, position: position ?? null });
  // The tour's own counter for «Топ-выбор» (docs/top-picks.md), apart from PostHog.
  countTour(tourId, "click");
}

/* ---------------- Home hero (docs/living-home.md) ---------------- */

/** The user went from a hero category to the catalog — on every click. */
export function trackHeroCategoryClick(slug: string) {
  track("hero_category_click", { slug });
}

/** The user paused the hero video with its button. */
export function trackHeroVideoPause() {
  track("hero_video_pause");
}

/* ---------------- Live feed on the home page (docs/living-home.md) ---------------- */

/** The contest photos of «Что происходит на Tourricon» came into view — once per page view. */
export function trackLiveFeedView(rowsVisible: number) {
  once("live_feed_view", () => track("live_feed_view", { rows_visible: rowsVisible }));
}

/** A card of the live feed was opened — on every click. */
export function trackLiveFeedClick(kind: "post" | "comment" | "tour") {
  track("live_feed_click", { kind });
}

/* ---------------- Contests (docs/contests.md) ---------------- */

/** A contest page was opened — once per page view. */
export function trackContestView(slug: string, status: string) {
  once(`contest_view:${slug}`, () => track("contest_view", { slug, status }));
}

/** An entry page was opened — once per page view. */
export function trackContestEntryView(entryId: string) {
  once(`contest_entry_view:${entryId}`, () => track("contest_entry_view", { entry_id: entryId }));
}

export function trackContestLike(entryId: string, liked: boolean) {
  track("contest_like", { entry_id: entryId, liked });
}

export function trackContestComment(entryId: string) {
  track("contest_comment", { entry_id: entryId });
}

/** The first photo was chosen on the submit page — once per page view. */
export function trackContestSubmitStart(contestId: string) {
  once(`contest_submit_start:${contestId}`, () =>
    track("contest_submit_start", { contest_id: contestId }),
  );
}

export function trackContestSubmitSuccess(contestId: string, status: string) {
  track("contest_submit_success", { contest_id: contestId, status });
}

export function trackContestInstagramSet(source: "contest" | "profile") {
  track("contest_instagram_set", { source });
}

export function trackContestInstagramEmbedOpen(entryId: string) {
  track("contest_instagram_embed_open", { entry_id: entryId });
}

/* ---------------- Experience and the battle (docs/xp-share.md) ---------------- */

/** Where a picture or a link «поделиться» went from the «Поделиться» window. */
export type XpShareChannel = "share" | "download" | "copy" | "telegram" | "whatsapp";

/** Shared from the «Поделиться» window: `type` is what (achievement, league, battle, …). */
export function trackXpShare(type: string, channel: XpShareChannel) {
  track("xp_share", { type, channel });
}
