import { expect, test } from "@playwright/test";
import { SUPABASE_URL, open } from "./support/helpers";

// The carousels data layer (docs/carousels.md) through PostgREST, as a guest,
// and the pages that already use it: home, catalog, tour page.

async function rpc(fn: string, args: Record<string, unknown> = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: "e2e-publishable-key" },
    body: JSON.stringify(args),
  });
  return { status: res.status, body: (await res.json()) as unknown };
}

type Card = { slug: string; photos: string[]; is_promoted: boolean } & Record<string, unknown>;
type Feed = {
  sections: { key: string; title: string; see_all_query: string; items: Card[] }[];
  destinations: {
    location_slug: string;
    name: string;
    tours_count: number;
    cover_url: string | null;
  }[];
  reviews: (Record<string, unknown> & { tourist_name: string | null; tour_slug: string })[];
};

const CARD_FIELDS = [
  "average_rating",
  "duration_hours",
  "format",
  "id",
  "is_promoted",
  "is_translated",
  "max_participants",
  "organizer_average_rating",
  "organizer_display_name",
  "organizer_logo_url",
  "organizer_slug",
  "original_language",
  "photos",
  "price_kgs",
  "region_name",
  "slug",
  "title",
  "total_reviews",
];

test.describe("carousels data layer", () => {
  test("get_home_feed for a guest", async () => {
    const { status, body } = await rpc("get_home_feed");
    expect(status).toBe(200);
    const feed = body as Feed;

    // «top_rated» (no tour with 3 reviews) and «horse» (2 tours) are left out.
    expect(feed.sections.map((s) => s.key)).toEqual([
      "recommended",
      "one_day",
      "near_bishkek",
      "new",
    ]);
    const section = (key: string) => feed.sections.find((s) => s.key === key)!;
    expect(section("recommended").title).toBe("Рекомендуем");
    expect(section("recommended").items.map((i) => i.slug)).toEqual(["burana-day"]);
    expect(section("one_day").items.map((i) => i.slug)).toEqual([
      "chon-kemin-horse",
      "burana-day",
      "karakol-day",
      "bishkek-city-walk",
      "ala-archa-hike",
    ]);
    expect(section("near_bishkek").items.map((i) => i.slug)).toEqual([
      "chon-kemin-horse",
      "burana-day",
      "bishkek-city-walk",
      "ala-archa-hike",
    ]);
    expect(section("near_bishkek").see_all_query).toMatch(
      /^region=[0-9a-f-]{36},[0-9a-f-]{36}&sort=rating$/,
    );
    // The tour waiting for moderation is nowhere.
    expect(section("new").items.map((i) => i.slug)).not.toContain("karakol-skitour");
    expect(section("new").items).toHaveLength(6);
    expect(Object.keys(section("new").items[0]!).sort()).toEqual(CARD_FIELDS);
    expect(section("new").items[0]!.photos).toEqual(["/demo/kyrgyzstan.jpg"]);

    expect(feed.destinations[0]).toMatchObject({ location_slug: "karakol", tours_count: 2 });
    expect(feed.destinations[0]!.cover_url).toBe("/demo/kyrgyzstan.jpg");

    expect(feed.reviews.map((r) => r.tour_slug)).toEqual(["burana-day", "chon-kemin-horse"]);
    expect(feed.reviews[0]!.tourist_name).toBe("Нурбек");
    // Organizers' and travellers' contacts never leave the database.
    expect(JSON.stringify(feed)).not.toMatch(/\+996|@|e2e\.kg/);
  });

  test("get_similar_tours and get_tour_cards for a guest", async () => {
    const similar = await rpc("get_similar_tours", {
      p_tour_id: "e5000000-0000-0000-0000-000000000001",
      p_limit: 8,
    });
    expect(similar.status).toBe(200);
    expect((similar.body as Card[]).map((c) => c.slug)).toEqual(["chon-kemin-horse", "burana-day"]);

    const cards = await rpc("get_tour_cards");
    expect(cards.status).toBe(200);
    const slugs = (cards.body as Card[]).map((c) => c.slug).sort();
    expect(slugs).toEqual([
      "ala-archa-hike",
      "bishkek-city-walk",
      "burana-day",
      "chon-kemin-horse",
      "issyk-kul-horse",
      "karakol-day",
    ]);
  });

  test("home page, catalog and tour page still work", async ({ page }) => {
    await open(page, "/");
    await expect(page.getByText("Башня Бурана за один день").first()).toBeVisible();
    // Other sections' tours are in their tabs.
    await page.getByRole("tab", { name: "Новые", exact: true }).click();
    await expect(
      page
        .getByRole("region", { name: "Новые на Tourricon", exact: true })
        .getByText("Поход в ущелье Ала-Арча"),
    ).toBeVisible();

    await open(page, "/tours");
    const cards = page.locator("main ul li a[href^='/tours/']");
    await expect(cards).toHaveCount(6);
    await expect(page.locator("main ul li img[src='/demo/kyrgyzstan.jpg']")).toHaveCount(6);
    const burana = cards.filter({ hasText: "Башня Бурана за один день" });
    await expect(burana).toContainText("Рекомендуем");
    await expect(burana).toContainText("Бурана");
    await expect(burana).toContainText("Ала-Тоо Трек");

    // The region filter of the current page: a tile of the region schematic.
    await page
      .getByRole("complementary", { name: "Фильтры" })
      .getByRole("button", { name: "Бишкек, 1 тур" })
      .click();
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText("Прогулка по Бишкеку");

    await cards.first().click();
    await expect(page).toHaveURL(/\/tours\/bishkek-city-walk$/);
    await expect(page.getByRole("heading", { name: "Прогулка по Бишкеку" })).toBeVisible();
  });

  test("image, catalog and analytics helpers in the browser", async ({ page }) => {
    await open(page, "/");
    const result = await page.evaluate(async () => {
      /* eslint-disable @typescript-eslint/no-explicit-any */
      const images: any = await (window as any).tourriconModules["lib/images"]();
      const catalog: any = await (window as any).tourriconModules["lib/catalog"]();
      return {
        unsplash: images.getImageUrl("https://images.unsplash.com/photo-1?ixid=a", { width: 800 }),
        local: images.getImageUrl("/demo/kyrgyzstan.jpg", { width: 400 }),
        storageSrcSet: images.getSrcSet(
          "https://x.supabase.co/storage/v1/object/public/tour-media/a/b.jpg",
          [400, 800],
        ),
        unsplashSrcSet: images.getSrcSet("https://images.unsplash.com/photo-1", [400, 800]),
        search: catalog.catalogSearchFromQuery("region=a,b&sort=rating&min_reviews=3&bogus=1"),
      };
    });
    expect(result.unsplash).toBe(
      "https://images.unsplash.com/photo-1?ixid=a&w=800&q=75&auto=format",
    );
    expect(result.local).toBe("/demo/kyrgyzstan.jpg");
    // Storage transformations are off unless VITE_SUPABASE_IMAGE_TRANSFORMS=true.
    expect(result.storageSrcSet).toBeUndefined();
    expect(result.unsplashSrcSet).toBe(
      "https://images.unsplash.com/photo-1?w=400&q=75&auto=format 400w, https://images.unsplash.com/photo-1?w=800&q=75&auto=format 800w",
    );
    expect(result.search).toEqual({ region: "a,b", min_reviews: 3, sort: "rating" });

    // Analytics: once per page view, to window.posthog when it is there.
    const track = () =>
      page.evaluate(async () => {
        const w = window as any;
        w.__events ??= [];
        w.posthog = { capture: (event: string, props: unknown) => w.__events.push([event, props]) };
        const a: any = await (window as any).tourriconModules["lib/analytics"]();
        a.trackCarouselView("new", 6);
        a.trackCarouselView("new", 6);
        a.trackCarouselScroll("new");
        a.trackCarouselScroll("new");
        a.trackCardPhotoSwipe("t1");
        a.trackCardPhotoSwipe("t1");
        a.trackCardPhotoSwipe("t2");
        a.trackTourCardClick({ tourId: "t1", source: "carousel:new", position: 2 });
        return w.__events as [string, Record<string, unknown>][];
      });
    const first = await track();
    expect(first.map(([e]) => e)).toEqual([
      "carousel_view",
      "carousel_scroll",
      "card_photo_swipe",
      "card_photo_swipe",
      "tour_card_click",
    ]);
    expect(first[0]![1]).toEqual({ section: "new", items_count: 6 });
    expect(first[4]![1]).toEqual({ tour_id: "t1", source: "carousel:new", position: 2 });

    // Same page again: only the click (not deduplicated) is sent.
    expect((await track()).length).toBe(first.length + 1);

    // Another page (client-side navigation): a new page view.
    // «Туры» left the header (docs/battle.md, «Шапка»): the catalog is in the footer.
    // Clicked without scrolling down to it: scrolling would show sections that send their own events.
    await page.locator("footer").getByRole("link", { name: "Все туры" }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/tours$/);
    expect((await track()).length).toBe(first.length + 1 + first.length);
  });
});
