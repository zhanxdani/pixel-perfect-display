import { readFileSync } from "node:fs";
import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import { chromiumOnly, open, signIn, sql, uploadClip } from "./support/helpers";

// The living home page (docs/living-home.md) on a 1440px desktop and an
// iPhone 15: the hero's moving rows (desktop) or the strip of categories under
// it (phones), a category's photo, live changes, the video, «Что происходит
// на Tourricon», reduced motion and the tab bar.
// The iPhone profile keeps its size and touch in either engine; swipes (CDP)
// and the recorded clip (MediaRecorder) run in Chromium only (README.md «WebKit»).

const photo = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));

const LAKES = "82b6b7c4-a376-48a7-a066-45b8c9b20e9b";
const TOP = "Категории туров";
const FEED = "Что происходит на Tourricon";
const POSTS = "Фото участников конкурсов";
const COMMENTS = "Отзывы путешественников";
const TOURS = "Ещё туры";
const CONTEST = "ef000000-0000-0000-0000-000000000001";

type Captured = [string, Record<string, unknown>][];

/** Five approved contest photos and three more good reviews: every feed row has ≥ 4 cards. */
function seedFeed() {
  sql(`
    insert into public.contests (id, slug, status, title, short_description, rules, prizes, cover_url,
      announced_at, entries_open_at, entries_close_at, voting_open_at, voting_close_at, results_due_at,
      require_instagram_handle, min_photo_width, require_adult, premoderate_entries,
      min_voter_account_age_days, max_likes_per_user, comment_weight, min_comment_length)
    values ('${CONTEST}', 'e2e-live', 'accepting', 'Горы рядом', 'Снимки из походов',
      'Одна работа от участника.', '1 место — тур', '/demo/kyrgyzstan.jpg',
      now() - interval '10 days', now() - interval '5 days', now() + interval '5 days',
      now() - interval '5 days', now() + interval '10 days', now() + interval '12 days',
      false, 1600, false, true, 0, 5, 0.5, 20);
    insert into public.contest_entries (id, contest_id, user_id, photo_url, photo_width, photo_height,
      title, status, approved_at, instagram_handle_snapshot)
    select ('ef100000-0000-0000-0000-00000000000' || n)::uuid, '${CONTEST}',
      ('e0000000-0000-0000-0000-00000000000' || n)::uuid, '/demo/kyrgyzstan.jpg?post' || n, 1600, 1000,
      'Работа ' || n, 'approved', now() - (n || ' hours')::interval,
      case when n % 2 = 1 then 'peak_' || n end
    from generate_series(1, 5) n;
    insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
    select ('ef600000-0000-0000-0000-00000000000' || n)::uuid, tour::uuid,
      'e0000000-0000-0000-0000-000000000003', 'Айгуль', '+996 555 111 222', current_date - 6,
      'completed', now() - interval '5 days'
    from (values (1, 'e5000000-0000-0000-0000-000000000001'), (2, 'e5000000-0000-0000-0000-000000000004'),
                 (3, 'e5000000-0000-0000-0000-000000000006')) b(n, tour);
    insert into public.reviews (id, booking_id, tour_id, organizer_id, tourist_id, rating, text, language, created_at)
    select ('ef700000-0000-0000-0000-00000000000' || r.n)::uuid, b.id, b.tour_id, t.organizer_id, b.tourist_id,
      r.rating, r.text, r.lang, now() - interval '1 day'
    from (values
      (1, 5, 'Тропа к водопаду Ак-Сай оказалась проще, чем казалось. Гид следил за темпом, а виды невероятные.', 'ru'),
      (2, 5, 'Great horses and a calm guide. We rode along the shore of Issyk-Kul at sunset, worth every som.', 'en'),
      (3, 4, 'Каракол за один день — насыщенно, но успели всё: и мечеть, и собор, и обед у местной семьи.', 'ru')
    ) r(n, rating, text, lang)
    join public.bookings b on b.id = ('ef600000-0000-0000-0000-00000000000' || r.n)::uuid
    join public.tours t on t.id = b.tour_id;
  `);
}

function dropFeed() {
  sql(`
    delete from public.reviews where id::text like 'ef700000-%';
    delete from public.bookings where id::text like 'ef600000-%';
    delete from public.contests where id = '${CONTEST}';
  `);
}

const resetHero = () =>
  sql(`delete from public.site_hero_media
         where id <> (select id from public.site_hero_media order by created_at limit 1);
       update public.site_hero_media set is_active = true where not is_active;
       update public.categories set cover_url = null, cover_alt_ru = null, cover_alt_en = null,
         cover_focal_x = 50, cover_focal_y = 50 where cover_url is not null;
       delete from public.categories where slug like 'e2e-motion-%';`);

async function setUp(page: Page, { strongDevice = false } = {}) {
  await page.route("https://images.unsplash.com/**", (route) =>
    route.fulfill({ body: photo, contentType: "image/jpeg" }),
  );
  await page.addInitScript((strong) => {
    const w = window as unknown as { __events: unknown[]; posthog: unknown };
    w.__events = [];
    w.posthog = { capture: (event: string, props: unknown) => w.__events.push([event, props]) };
    // The test machine has 4 cores: the ornament would stand still there.
    if (strong) Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 8 });
  }, strongDevice);
  return () => page.evaluate(() => (window as unknown as { __events: Captured }).__events);
}

const row = (page: Page, name: string) => page.getByRole("group", { name, exact: true });

/**
 * Scrolls a block into view and waits until the page has not scrolled for
 * 300 ms. In WebKit a click that comes sooner, while the page still settles,
 * makes Playwright scroll its (already visible) target again before pressing,
 * and the page's smooth scrolling glides it a third of a screen on after the
 * press: the photo row then stops under the resting mouse, which pauses it.
 */
async function scrollIntoViewAndSettle(block: Locator) {
  await block.scrollIntoViewIfNeeded();
  await block.page().evaluate(
    () =>
      new Promise<void>((resolve) => {
        const done = () => {
          removeEventListener("scroll", onScroll, true);
          resolve();
        };
        let timer = window.setTimeout(done, 300);
        function onScroll() {
          window.clearTimeout(timer);
          timer = window.setTimeout(done, 300);
        }
        addEventListener("scroll", onScroll, { capture: true, passive: true });
      }),
  );
}

/** The hero background on top: the only picture with this description. */
const background = (page: Page, alt: string) =>
  page.locator("section img").and(page.getByAltText(alt, { exact: true }));

/**
 * How far a row's track moved between two readings, in px (− left, + right),
 * whichever way round the loop it went.
 */
async function trackShift(marquee: Locator, ms: number) {
  const read = () =>
    marquee.locator(".marquee-track").evaluate((el) => ({
      x: new DOMMatrix(getComputedStyle(el).transform).m41,
      loop: el.scrollWidth / 2,
    }));
  const a = await read();
  await marquee.page().waitForTimeout(ms);
  const b = await read();
  let d = b.x - a.x;
  if (d > a.loop / 2) d -= a.loop;
  if (d < -a.loop / 2) d += a.loop;
  return d;
}

/**
 * A point on a card of a row that stands still, inside the row and past its
 * faded edges, and where the card leads. Repeats count too: hidden from screen
 * readers, but a mouse or a finger can use them. A review card is a link as a
 * whole (its tour link covers it).
 */
async function cardPoint(rowLocator: Locator) {
  await rowLocator.scrollIntoViewIfNeeded();
  const point = await rowLocator.evaluate((row) => {
    const r = row.getBoundingClientRect();
    for (const a of row.querySelectorAll("a")) {
      const card = (a.closest("article") ?? a).getBoundingClientRect();
      const left = Math.max(card.left, r.left + 60);
      const right = Math.min(card.right, r.right - 60);
      if (right - left >= 40) {
        return {
          href: a.getAttribute("href")!,
          x: (left + right) / 2,
          y: card.top + card.height / 2,
        };
      }
    }
    return null;
  });
  if (!point) throw new Error("no card on screen");
  return point;
}

/** Phones: the categories under the hero. */
const strip = (page: Page) => page.getByRole("navigation", { name: TOP, exact: true });

/** A sideways swipe to the left over an element (CDP touch events, like a finger). */
async function swipeLeft(page: Page, target: Locator) {
  chromiumOnly(page, "touch swipes go through CDP");
  const box = (await target.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const x = Math.round(box.x + box.width * 0.8);
  const y = Math.round(box.y + box.height / 2);
  const touch = (type: string, xx: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x: xx, y }],
    });
  await touch("touchStart", x);
  for (let i = 1; i <= 8; i++) await touch("touchMove", x - i * 25);
  await touch("touchEnd", 0);
}

/** A vertical swipe over an element (CDP touch events, like a finger). */
async function swipeUp(page: Page, target: Locator) {
  chromiumOnly(page, "touch swipes go through CDP");
  const box = (await target.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  const touch = (type: string, yy: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y: yy }],
    });
  await touch("touchStart", y);
  for (let i = 1; i <= 8; i++) await touch("touchMove", y - i * 25);
  await touch("touchEnd", 0);
}

const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 15"];
const SCREENS = [
  { name: "desktop 1440", use: { viewport: { width: 1440, height: 900 } }, phone: false },
  { name: "iPhone 15", use: IPHONE, phone: true },
] as const;

test.beforeAll(() => {
  dropFeed();
  resetHero();
  seedFeed();
  sql(`update public.categories set cover_url = '/demo/kyrgyzstan.jpg?lakes',
         cover_alt_ru = 'Озеро для теста', cover_focal_x = 30, cover_focal_y = 60
       where id = '${LAKES}'`);
});
test.afterAll(() => {
  dropFeed();
  resetHero();
});

for (const screen of SCREENS) {
  test.describe(`living home, ${screen.name}`, () => {
    test.use(screen.use);

    if (screen.phone) {
      test("1) phones: no rows over the photo; the categories are a still strip of «stories» under it", async ({
        page,
      }) => {
        await setUp(page);
        await open(page, "/");
        const s = strip(page);
        await expect(s).toBeVisible();
        // The rows, their pause and the place caption are for wide screens only.
        await expect(row(page, TOP)).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Остановить ленты категорий" })).toHaveCount(
          0,
        );
        await expect(
          page.getByRole("link", { name: "Ала-Арча, Чуйская область", exact: true }),
        ).toHaveCount(0);
        // Right under the hero: «Все», then every category once.
        const hero = (await page.locator(".hero-exit").boundingBox())!;
        expect(Math.round((await s.boundingBox())!.y)).toBe(Math.round(hero.y + hero.height));
        const categories = Number(sql("select count(*) from public.categories where is_active"));
        await expect(s.getByRole("link")).toHaveCount(categories + 1);
        await expect(s.getByRole("link", { name: /^Озёра, \d+ тур/ })).toBeVisible();
        // It stands still and swipes sideways, snapping to a category near where it stops.
        const list = page.getByTestId("story-strip");
        // («proximity» is the default, so it reads back as plain "x").
        expect(await list.evaluate((el) => getComputedStyle(el).scrollSnapType)).toBe("x");
        const left = () => list.evaluate((el) => el.scrollLeft);
        await page.waitForTimeout(1500);
        expect(await left()).toBe(0);
        await swipeLeft(page, list);
        await expect.poll(left).toBeGreaterThan(20);
      });

      test("2) phones: every category of the strip opens the catalog filtered by it", async ({
        page,
      }) => {
        const events = await setUp(page);
        const rows = sql(
          "select name_ru || '|' || id || '|' || slug from public.categories where is_active",
        ).split("\n");
        expect(rows.length).toBeGreaterThan(1);
        for (const line of rows) {
          const [name, id, slug] = line.split("|") as [string, string, string];
          await open(page, "/");
          const link = strip(page).getByRole("link", { name: new RegExp(`^${name}(,|$)`) });
          await link.scrollIntoViewIfNeeded();
          await link.tap();
          await expect(page).toHaveURL(new RegExp(`/tours\\?category=${id}$`));
          expect((await events()).at(-1)).toEqual(["hero_category_click", { slug }]);
        }
        // No category photo on the way: straight to the catalog.
        expect((await events()).filter(([e]) => e !== "hero_category_click")).toEqual([]);
      });

      test("3) phones: a category added in the database appears in the strip within 5 s", async ({
        page,
      }) => {
        await setUp(page);
        await open(page, "/");
        await page.waitForTimeout(1500);
        sql(`insert into public.categories (name_ru, name_en, slug, sort_order)
             values ('Новая категория', 'New category', 'e2e-motion-new', 0)`);
        // Named with its count: no tours yet — «скоро».
        const added = strip(page).getByRole("link", {
          name: "Новая категория, скоро",
          exact: true,
        });
        await expect(added).toBeAttached({ timeout: 5_000 });
        sql(`delete from public.categories where slug = 'e2e-motion-new'`);
        await expect(added).toHaveCount(0, { timeout: 5_000 });
      });
    } else {
      test("1) a computer: no rows over the photo; the stories stand centred right under it", async ({
        page,
      }) => {
        await setUp(page);
        await open(page, "/");
        const s = strip(page);
        await expect(s).toBeVisible();
        await expect(row(page, TOP)).toHaveCount(0);
        await expect(page.locator(".hero-exit [data-chip]")).toHaveCount(0);
        const hero = (await page.locator(".hero-exit").boundingBox())!;
        const box = (await s.boundingBox())!;
        expect(Math.round(box.y)).toBe(Math.round(hero.y + hero.height));
        // On the first screen, and centred.
        expect(box.y + box.height).toBeLessThanOrEqual(900);
        const list = (await s.getByRole("list").boundingBox())!;
        expect(Math.abs(list.x + list.width / 2 - 720)).toBeLessThanOrEqual(1);
        await expect(s.locator(".story-ring").first()).toHaveCSS("width", "84px");
        const categories = Number(sql("select count(*) from public.categories where is_active"));
        await expect(s.getByRole("link")).toHaveCount(categories + 1);
        // Nothing moves by itself.
        const x = () =>
          s
            .getByRole("link")
            .nth(1)
            .evaluate((el) => el.getBoundingClientRect().x);
        const first = await x();
        await page.waitForTimeout(1000);
        expect(await x()).toBe(first);
      });

      test("2) a computer: every story opens the catalog filtered by it", async ({ page }) => {
        const events = await setUp(page);
        const rows = sql(
          "select name_ru || '|' || id || '|' || slug from public.categories where is_active",
        ).split("\n");
        expect(rows.length).toBeGreaterThan(1);
        for (const line of rows) {
          const [name, id, slug] = line.split("|") as [string, string, string];
          await open(page, "/");
          await strip(page)
            .getByRole("link", { name: new RegExp(`^${name}(,|$)`) })
            .click();
          await expect(page).toHaveURL(new RegExp(`/tours\\?category=${id}$`));
          expect((await events()).at(-1)).toEqual(["hero_category_click", { slug }]);
        }
        // No category photo on the way: straight to the catalog.
        expect((await events()).filter(([e]) => e !== "hero_category_click")).toEqual([]);
      });

      test("3) a computer: a category added in the database grows into the centred row within 5 s", async ({
        page,
      }) => {
        await setUp(page);
        await open(page, "/");
        // Let the page subscribe first (after load and idle).
        await page.waitForTimeout(1500);
        sql(`insert into public.categories (name_ru, name_en, slug, sort_order)
             values ('Новая категория', 'New category', 'e2e-motion-new', 0)`);
        const added = strip(page).getByRole("link", {
          name: "Новая категория, скоро",
          exact: true,
        });
        await expect(added).toBeAttached({ timeout: 5_000 });
        await expect(
          strip(page)
            .getByRole("listitem")
            .filter({ has: page.getByRole("link", { name: /^Новая категория,/ }) }),
        ).toHaveClass(/story-enter/);
        await expect
          .poll(async () => {
            const b = (await strip(page).getByRole("list").boundingBox())!;
            return Math.abs(b.x + b.width / 2 - 720);
          })
          .toBeLessThanOrEqual(1);
        sql(`delete from public.categories where slug = 'e2e-motion-new'`);
        await expect(added).toHaveCount(0, { timeout: 5_000 });
      });
    }

    test("4) a video background plays muted; with reduced motion only its poster shows", async ({
      page,
      browser,
    }) => {
      await setUp(page);
      await open(page, "/");
      const clip = await uploadClip(page);
      sql(`update public.site_hero_media set is_active = false where is_active;
           insert into public.site_hero_media (kind, video_mp4_url, video_webm_url, poster_url, alt_ru, is_active)
           values ('video', '${clip}', '${clip}', '/demo/kyrgyzstan.jpg?poster', 'Облака над озером', true);`);
      try {
        await open(page, "/");
        const video = page.locator("section video");
        await expect
          .poll(() =>
            video.evaluate((v: HTMLVideoElement) => ({
              playing: !v.paused && v.currentTime > 0,
              muted: v.muted,
            })),
          )
          .toEqual({ playing: true, muted: true });

        if (screen.phone) {
          // A 40px round button top right, under the header; it pauses the video.
          const pause = page.getByRole("button", { name: "Остановить видео" });
          const b = (await pause.boundingBox())!;
          const header = (await page.locator("header").first().boundingBox())!;
          expect([Math.round(b.width), Math.round(b.height)]).toEqual([40, 40]);
          expect(b.y).toBeGreaterThanOrEqual(header.y + header.height);
          expect(Math.round(b.x + b.width)).toBe(IPHONE.viewport.width - 20);
          await pause.tap();
          await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
          await page.getByRole("button", { name: "Включить видео" }).tap();
          await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);
        }

        const context = await browser.newContext({
          ...screen.use,
          locale: "ru-RU",
          reducedMotion: "reduce",
        });
        const calm = await context.newPage();
        await setUp(calm);
        const videoRequests: string[] = [];
        calm.on("request", (r) => {
          if (r.url().includes("e2e-clip")) videoRequests.push(r.url());
        });
        await open(calm, "/");
        await expect(background(calm, "Облака над озером")).toBeVisible();
        await calm.waitForTimeout(2500);
        await expect(calm.locator("section video")).toHaveCount(0);
        expect(videoRequests).toEqual([]);
        await context.close();
      } finally {
        resetHero();
        sql(`update public.categories set cover_url = '/demo/kyrgyzstan.jpg?lakes',
               cover_alt_ru = 'Озеро для теста', cover_focal_x = 30, cover_focal_y = 60
             where id = '${LAKES}'`);
      }
    });

    test("5) the live feed: «Отзывы» and «Фото конкурсов» tabs; a photo opens the contest entry", async ({
      page,
    }) => {
      const events = await setUp(page);
      await open(page, "/");
      const feed = page.getByRole("region", { name: FEED });
      await scrollIntoViewAndSettle(feed);
      const tabs = feed.getByRole("tab");
      await expect(tabs).toHaveText(["Отзывы", "Фото конкурсов"]);
      await expect(tabs.first()).toHaveAttribute("aria-selected", "true");

      // «Отзывы»: a carousel of the feed's reviews that never moves by itself; no «Пауза».
      const reviews = feed.getByRole("region", { name: "Что говорят путешественники" });
      await expect(reviews).toHaveAttribute("aria-roledescription", "carousel");
      const count = Number(sql(`select jsonb_array_length(public.get_home_feed()->'reviews')`));
      await expect(reviews.locator("article")).toHaveCount(count);
      await expect(feed.getByRole("button", { name: "Пауза" })).toHaveCount(0);
      // The live feed's own review and tour rows are gone from the home page.
      await expect(row(page, COMMENTS)).toHaveCount(0);
      await expect(row(page, TOURS)).toHaveCount(0);

      // «Фото конкурсов»: one row moving left, each photo once for keyboards; «Пауза» in the header.
      await feed.getByRole("tab", { name: "Фото конкурсов" }).click();
      const posts = row(page, POSTS);
      await expect(posts).toHaveAttribute("data-running", "true");
      // Moving left (36 px/s): half a second at a time, so a slow start or a busy machine
      // does not read as a stopped row.
      await expect.poll(() => trackShift(posts, 500), { timeout: 8_000 }).toBeLessThan(-5);
      const total = Number(sql(`select jsonb_array_length(public.get_live_feed('ru')->'posts')`));
      expect(total).toBeGreaterThanOrEqual(5);
      await expect(posts.getByRole("link")).toHaveCount(total);

      // «Пауза» stops it (and is remembered for the session).
      await feed.getByRole("button", { name: "Пауза" }).click();
      await expect(posts).not.toHaveAttribute("data-running", "true");

      const tap = (p: { x: number; y: number }) =>
        screen.phone ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y);
      const post = await cardPoint(posts);
      expect(post.href).toMatch(/^\/contests\/[a-z0-9-]+\/entries\/[0-9a-f-]{36}$/);
      await tap(post);
      await expect(page).toHaveURL(post.href);

      // Back: the photos tab is still chosen, still on pause.
      await page.goBack();
      await page.waitForLoadState("networkidle");
      const back = page.getByRole("region", { name: FEED });
      await back.scrollIntoViewIfNeeded();
      await expect(back.getByRole("tab", { name: "Фото конкурсов" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(back.getByRole("button", { name: "Воспроизвести" })).toBeVisible();

      const sent = await events();
      expect(sent.filter(([e]) => e === "live_feed_click")).toEqual([
        ["live_feed_click", { kind: "post" }],
      ]);
      expect(sent.filter(([e]) => e === "home_tab_select")).toEqual([
        ["home_tab_select", { block: "life", key: "photos" }],
      ]);
      expect(sent.filter(([e]) => e === "live_feed_view")).toContainEqual([
        "live_feed_view",
        { rows_visible: 1 },
      ]);
    });

    test("6) reduced motion: the stories stand still, no parallax, a still ornament", async ({
      browser,
    }) => {
      const context = await browser.newContext({
        ...screen.use,
        locale: "ru-RU",
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      await setUp(page, { strongDevice: true });
      await open(page, "/");
      await expect(strip(page)).toBeVisible();
      const media = page.locator(".hero-exit-media");
      const height = await page.locator(".hero-exit").evaluate((el) => el.clientHeight);
      await page.evaluate((y) => window.scrollTo(0, y), Math.round(height / 2));
      await page.waitForTimeout(300);
      expect(await media.evaluate((el) => getComputedStyle(el).transform)).toBe("none");

      const feed = page.getByRole("region", { name: FEED });
      await feed.scrollIntoViewIfNeeded();
      // The tab switches at once: no fade, no slide.
      await feed.getByRole("tab", { name: "Фото конкурсов" }).click();
      await expect(feed.locator(".home-tab-panel[data-phase='out']")).toHaveCount(0);
      const r = row(page, POSTS);
      await expect(r).toHaveAttribute("data-static", "true");
      expect(await r.evaluate((el) => getComputedStyle(el).overflowX)).toBe("auto");
      // Sections are simply there: nothing waits to slide in.
      await expect(page.locator("[data-reveal='hidden']")).toHaveCount(0);
      const ornament = page.locator(".ornament");
      await expect(ornament).toBeAttached();
      expect(await ornament.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
      await context.close();
    });
  });
}

test.describe("living home, motion on a 1440px desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("sections slide in once; the hero leaves with parallax; the ornament stands still and stays out of /admin", async ({
    page,
  }) => {
    await setUp(page, { strongDevice: true });
    await open(page, "/");
    // Below the screen: waiting to slide in.
    const reviews = page.getByRole("region", { name: FEED });
    await expect(reviews).toHaveAttribute("data-reveal", "hidden");
    await expect(reviews.locator("h2.reveal-title")).toHaveCSS("opacity", "0");
    await reviews.scrollIntoViewIfNeeded();
    await expect(reviews).toHaveAttribute("data-reveal", "shown");
    await expect(reviews.locator("h2.reveal-title")).toHaveCSS("opacity", "1");
    await expect(reviews.locator(".reveal-right").first()).toHaveCSS("transform", "none");

    // Halfway past the hero its picture has moved down and grown, the title faded.
    await page.evaluate(() => window.scrollTo(0, 0));
    const height = await page.locator(".hero-exit").evaluate((el) => el.clientHeight);
    await page.evaluate((y) => window.scrollTo(0, y), Math.round(height / 2));
    await expect
      .poll(() =>
        page
          .locator(".hero-exit-media")
          .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a),
      )
      .toBeGreaterThan(1.02);
    await expect
      .poll(() =>
        page.locator(".hero-exit-content").evaluate((el) => Number(getComputedStyle(el).opacity)),
      )
      .toBeLessThan(0.5);

    // The ornament: one still layer behind everything (no animation: it repainted
    // a layer larger than the screen for ever, invisibly at 3.5 %).
    const ornament = page.locator(".ornament");
    await expect(ornament).toBeAttached();
    expect(await ornament.evaluate((el) => getComputedStyle(el).zIndex)).toBe("-1");
    expect(await ornament.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
    await expect(ornament).toHaveAttribute("aria-hidden", "true");
    expect(await ornament.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");

    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin");
    await expect(page.locator(".ornament")).toHaveCount(0);
    await open(page, "/account");
    await expect(page.locator(".ornament")).toBeAttached();
  });
});

test.describe("living home, 375px signed in", () => {
  test.use({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });

  test("7) nothing covers the tab bar; a vertical swipe over the feed rows scrolls the page", async ({
    page,
  }) => {
    await setUp(page);
    await signIn(page, "aigul@e2e.kg");
    await open(page, "/");
    const bar = page.getByRole("navigation", { name: "Основная навигация" });
    await expect(bar).toBeVisible();
    const barBox = (await bar.boundingBox())!;
    // Whatever is scrolled under it, the tab bar is on top.
    const onTop = () =>
      page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest(".app-tabbar"), {
        x: Math.round(barBox.x + barBox.width / 2),
        y: Math.round(barBox.y + barBox.height / 2),
      });
    expect(await onTop()).toBe(true);
    // The hero's search and the categories under it end above the bar.
    for (const part of [page.getByRole("search"), strip(page)]) {
      const box = (await part.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(barBox.y);
    }

    const feed = page.getByRole("region", { name: FEED });
    await feed.scrollIntoViewIfNeeded();
    expect(await onTop()).toBe(true);
    await feed.getByRole("tab", { name: "Фото конкурсов" }).tap();
    const posts = row(page, POSTS);
    await posts.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);
    await swipeUp(page, posts);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before + 60);
    expect(await onTop()).toBe(true);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(300);
    expect(await onTop()).toBe(true);
  });
});
