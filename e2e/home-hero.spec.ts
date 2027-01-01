import { readFileSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { open, signIn, sql, uploadClip } from "./support/helpers";

// The home hero (docs/living-home.md): the admin's background, the category
// «stories» under it (centred on a computer, shrinking and then scrolling
// when they do not fit; from the left edge on phones), live changes (the
// local Realtime stand-in), the video rules and reduced motion; on phones the
// compact hero.

// Unsplash is not reachable from the test machine.
const photo = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));

const LAKES = "82b6b7c4-a376-48a7-a066-45b8c9b20e9b";
const SEED_ALT = "Заснеженные пики Тянь-Шаня в ущелье Ала-Арча";
const TOP = "Категории туров";

type Captured = [string, Record<string, unknown>][];

async function setUp(page: Page) {
  await page.route("https://images.unsplash.com/**", (route) =>
    route.fulfill({ body: photo, contentType: "image/jpeg" }),
  );
  await page.addInitScript(() => {
    const w = window as unknown as { __events: unknown[]; posthog: unknown };
    w.__events = [];
    w.posthog = { capture: (event: string, props: unknown) => w.__events.push([event, props]) };
  });
  return async () =>
    (await page.evaluate(() => (window as unknown as { __events: Captured }).__events)).filter(
      ([e]) => e.startsWith("hero_"),
    );
}

/** The category «stories» under the hero. */
const stories = (page: Page) => page.getByRole("navigation", { name: TOP, exact: true });
/** A story by its category's name («Озёра, 3 тура»). */
const story = (page: Page, name: string) =>
  stories(page).getByRole("link", { name: new RegExp(`^${name}(,|$)`) });
/** How far the row's middle is from the window's. */
const offCentre = (page: Page) =>
  stories(page)
    .getByRole("list")
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return Math.abs(r.left + r.width / 2 - window.innerWidth / 2);
    });

/** The hero background on top: the only picture with this description. */
const background = (page: Page, alt: string) =>
  page.locator("section img").and(page.getByAltText(alt, { exact: true }));

const resetHero = () =>
  sql(`delete from public.site_hero_media
         where id <> (select id from public.site_hero_media order by created_at limit 1);
       update public.site_hero_media set is_active = true where not is_active;
       update public.categories set cover_url = null, cover_alt_ru = null, cover_alt_en = null,
         cover_focal_x = 50, cover_focal_y = 50 where cover_url is not null;
       delete from public.categories where slug like 'e2e-live-%';`);

test.describe("home hero", () => {
  test.beforeAll(() => {
    resetHero();
    // Lakes gets its own photo; the other categories show their best tour's cover.
    sql(`update public.categories set cover_url = '/demo/kyrgyzstan.jpg?lakes',
           cover_alt_ru = 'Озеро для теста', cover_focal_x = 30, cover_focal_y = 60
         where id = '${LAKES}'`);
  });
  test.afterAll(resetHero);

  test("desktop: the stories stand centred under the hero, the most viewed first; a story opens the catalog", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const events = await setUp(page);
    // Views over the last 30 days put a category first; without any the admin's order holds.
    // Every seed tour has two categories, so the viewed tour's first category (by the admin's
    // order) leads, and it is picked so that it is not the one leading without any views.
    const defaultFirst = sql(
      `select name_ru from public.categories where is_active order by sort_order, name_ru limit 1`,
    );
    const [viewedTour, viewedName] = sql(
      `select x.id || '|' || x.first from (
         select t.id, (select c.name_ru from public.tour_categories tc
                        join public.categories c on c.id = tc.category_id
                        where tc.tour_id = t.id and c.is_active
                        order by c.sort_order, c.name_ru limit 1) as first
         from public.tours t where t.status = 'published') x
       where x.first <> '${defaultFirst}' order by x.first, x.id limit 1`,
    ).split("|") as [string, string];
    sql(`insert into public.tour_daily_stats (tour_id, day, views) values ('${viewedTour}', current_date, 50)
         on conflict (tour_id, day) do update set views = 50`);
    await open(page, "/");
    await expect(background(page, SEED_ALT)).toBeVisible();
    // The place caption; tour cards and the destination tile name the place in their alt.
    await expect(
      page.getByRole("link", { name: "Ала-Арча, Чуйская область", exact: true }),
    ).toBeVisible();

    // No rows of chips in the hero any more: title, slogan, search, the place and the video.
    const hero = page.locator(".hero-exit");
    await expect(hero.locator("[data-chip]")).toHaveCount(0);
    await expect(hero.getByRole("group")).toHaveCount(0);

    // The stories right under it, on the first screen, centred, 84px rings.
    const strip = stories(page);
    const heroBox = (await hero.boundingBox())!;
    const box = (await strip.boundingBox())!;
    expect(Math.round(box.y)).toBe(Math.round(heroBox.y + heroBox.height));
    expect(box.y + box.height).toBeLessThanOrEqual(900);
    await expect(strip.locator(".story-ring").first()).toHaveCSS("width", "84px");
    expect(await offCentre(page)).toBeLessThanOrEqual(1);
    await expect(page.getByTestId("story-strip")).not.toHaveAttribute("data-overflow", "");
    await expect(strip.getByRole("button")).toHaveCount(0);
    // «Все», then every category once, the most viewed first.
    const categories = Number(sql("select count(*) from public.categories where is_active"));
    const links = strip.getByRole("link");
    await expect(links).toHaveCount(categories + 1);
    await expect(links.first()).toHaveAccessibleName(/^Все(,|$)/);
    await expect(links.nth(1)).toHaveAccessibleName(new RegExp(`^${viewedName},`));
    sql(
      `delete from public.tour_daily_stats where tour_id = '${viewedTour}' and day = current_date`,
    );

    // A story opens the catalog at once, as on a phone.
    await story(page, "Озёра").click();
    await expect(page).toHaveURL(new RegExp(`/tours\\?category=${LAKES}$`));
    expect(await events()).toEqual([["hero_category_click", { slug: "lakes" }]]);
  });

  test("live: a new category grows in and the row stays centred; the background follows the admin", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setUp(page);
    await open(page, "/");
    // Let the page subscribe (one channel for the hero).
    await page.waitForTimeout(1500);
    const before = (await stories(page).getByRole("list").boundingBox())!.width;

    sql(`insert into public.categories (name_ru, name_en, slug, sort_order)
         values ('Живая категория', 'Live category', 'e2e-live-new', 0)`);
    const added = story(page, "Живая категория");
    await expect(added).toBeAttached({ timeout: 5_000 });
    // It grows into its place; the row is wider and still centred: it widened from the middle.
    await expect(
      stories(page)
        .getByRole("listitem")
        .filter({ has: page.getByRole("link", { name: /^Живая категория,/ }) }),
    ).toHaveClass(/story-enter/);
    await expect
      .poll(async () => (await stories(page).getByRole("list").boundingBox())!.width)
      .toBeGreaterThan(before);
    expect(await offCentre(page)).toBeLessThanOrEqual(1);

    sql(`update public.categories set name_ru = 'Переименована' where slug = 'e2e-live-new'`);
    await expect(story(page, "Переименована")).toBeAttached({ timeout: 5_000 });
    await expect(story(page, "Живая категория")).toHaveCount(0);

    sql(`update public.categories set is_active = false where slug = 'e2e-live-new'`);
    await expect(story(page, "Переименована")).toHaveCount(0, { timeout: 5_000 });

    // A new active background: it fades in over the old one.
    sql(`update public.site_hero_media set is_active = false where is_active;
         insert into public.site_hero_media (kind, image_url, alt_ru, place_label_ru, place_href, is_active)
         values ('image', '/demo/kyrgyzstan.jpg?live', 'Новый фон', 'Сон-Куль', '/tours?q=Сон-Куль', true);`);
    await expect(background(page, "Новый фон")).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("link", { name: "Сон-Куль" })).toBeVisible();
    await expect(background(page, SEED_ALT)).toHaveCount(0, { timeout: 3_000 });
    resetHero();
    sql(`update public.categories set cover_url = '/demo/kyrgyzstan.jpg?lakes',
           cover_alt_ru = 'Озеро для теста', cover_focal_x = 30, cover_focal_y = 60
         where id = '${LAKES}'`);
  });

  test("many categories: the row shrinks to fit, then scrolls with ‹ ›; a wide screen fits them", async ({
    page,
  }) => {
    const names = [
      "Сафари",
      "Рыбалка",
      "Йога",
      "Гастро",
      "Пещеры",
      "Каньоны",
      "Ремёсла",
      "Звёзды",
      "Ночёвки",
      "Бани",
    ];
    sql(`insert into public.categories (name_ru, name_en, slug, sort_order) values
         ${names.map((n, i) => `('${n}', '${n}', 'e2e-live-many-${i}', ${200 + i})`).join(",")}`);
    const strip = page.getByTestId("story-strip");
    const ring = () =>
      stories(page)
        .locator(".story-ring")
        .first()
        .evaluate((el) => el.getBoundingClientRect().width);

    // 1920 px: everything in one centred line, a little smaller, nothing to scroll.
    await page.setViewportSize({ width: 1920, height: 1000 });
    await open(page, "/");
    await expect(stories(page).getByRole("link")).toHaveCount(
      Number(sql("select count(*) from public.categories where is_active")) + 1,
    );
    await expect.poll(ring).toBeLessThan(84);
    expect(await ring()).toBeGreaterThanOrEqual(65);
    await expect(strip).not.toHaveAttribute("data-overflow", "");
    expect(await offCentre(page)).toBeLessThanOrEqual(1);

    // 1280 px: the smallest rings (66 px) still do not fit — the row scrolls, with arrows.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(strip).toHaveAttribute("data-overflow", "");
    await expect.poll(ring).toBeLessThan(67);
    const back = stories(page).getByRole("button", { name: "Назад" });
    const next = stories(page).getByRole("button", { name: "Вперёд" });
    await expect(next).toBeEnabled();
    await expect(back).toBeDisabled();
    await next.click();
    await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(100);
    await expect(back).toBeEnabled();
    // The first story is still there to come back to.
    await back.click();
    await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBeLessThan(2);
    sql(`delete from public.categories where slug like 'e2e-live-many-%'`);
  });

  test("reduced motion: a new category appears without growing", async ({ browser }) => {
    const context = await browser.newContext({
      reducedMotion: "reduce",
      locale: "ru-RU",
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    await setUp(page);
    await open(page, "/");
    await page.waitForTimeout(1500);
    sql(`insert into public.categories (name_ru, name_en, slug, sort_order)
         values ('Тихая категория', 'Quiet category', 'e2e-live-quiet', 0)`);
    const added = story(page, "Тихая категория");
    await expect(added).toBeAttached({ timeout: 5_000 });
    const item = stories(page)
      .getByRole("listitem")
      .filter({ has: page.getByRole("link", { name: /^Тихая категория,/ }) });
    expect(await item.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
    sql(`delete from public.categories where slug = 'e2e-live-quiet'`);
    await context.close();
  });

  test("signed in on a phone: the search and the categories end above the tab bar", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 375, height: 667 },
      isMobile: true,
      hasTouch: true,
      locale: "ru-RU",
    });
    const page = await context.newPage();
    await setUp(page);
    await signIn(page, "aigul@e2e.kg");
    await open(page, "/");
    const bar = (await page.getByRole("navigation", { name: "Основная навигация" }).boundingBox())!;
    for (const part of [
      page.getByRole("search"),
      page.getByRole("navigation", { name: TOP, exact: true }),
    ]) {
      const box = (await part.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
    }
    await context.close();
  });
});

/* ---------------- phones ---------------- */

const PHONES = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
] as const;

const PHONE_TEXTS = {
  ru: {
    path: "/",
    slogan: "Местные гиды • рейтинги • отзывы.\nНапрямую — без посредников.",
    search: "Куда поедем? Место, вид отдыха, срок или бюджет",
    go: "Найти туры",
    pause: "Остановить подсказки",
    categories: "Категории туров",
    all: "Все",
    catalog: "/tours",
  },
  en: {
    path: "/en",
    slogan: "Local guides • ratings • reviews.\nDirect, no middlemen.",
    search: "Where to? A place, a kind of trip, how long or how much",
    go: "Find tours",
    pause: "Stop the hints",
    categories: "Tour categories",
    all: "All",
    catalog: "/en/tours",
  },
  ky: {
    path: "/ky",
    slogan: "Жергиликтүү гиддер • рейтингдер • пикирлер.\nТүз — ортомчусуз.",
    search: "Кайда барабыз? Жер, эс алуунун түрү, мөөнөтү же бюджети",
    go: "Турларды табуу",
    pause: "Кеңештерди токтотуу",
    categories: "Турлардын категориялары",
    all: "Баары",
    catalog: "/ky/tours",
  },
} as const;

for (const size of PHONES) {
  for (const [lang, x] of Object.entries(PHONE_TEXTS)) {
    test(`phone ${size.width}×${size.height}, ${lang}: a compact hero — title, slogan in two lines, the search pill — and the categories under it`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        viewport: size,
        isMobile: true,
        hasTouch: true,
        locale: "ru-RU",
      });
      const page = await context.newPage();
      await setUp(page);
      await open(page, x.path);
      const hero = page.locator(".hero-exit");
      const box = (await hero.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(400);
      expect(box.height).toBeLessThanOrEqual(460);

      // The slogan breaks after its first sentence.
      const slogan = hero.locator("p").first();
      expect(await slogan.evaluate((el) => (el as HTMLElement).innerText)).toBe(x.slogan);
      await expect(slogan).toHaveCSS("font-size", "15px");

      // One search (home-search.spec.ts has the rest): a 16px field and a round button.
      const search = page.getByRole("search");
      await expect(search).toHaveCount(1);
      const pill = (await search.boundingBox())!;
      expect(Math.round(pill.height)).toBe(56);
      // Bottom left: 24px of photo under it.
      expect(Math.round(box.y + box.height - (pill.y + pill.height))).toBe(24);
      const field = search.getByRole("searchbox", { name: x.search, exact: true });
      await expect(field).toHaveCSS("font-size", "16px");
      const go = search.getByRole("button", { name: x.go, exact: true });
      const goBox = (await go.boundingBox())!;
      expect([Math.round(goBox.width), Math.round(goBox.height)]).toEqual([44, 44]);

      // Nothing else in the hero but the pause of the hints: no rows, no category button, no caption.
      await expect(hero.getByRole("button", { name: x.pause, exact: true })).toBeVisible();
      await expect(hero.getByRole("button")).toHaveCount(2);
      await expect(hero.getByRole("link")).toHaveCount(0);
      await expect(hero.getByRole("group")).toHaveCount(0);

      // The categories right under it as «stories»: «All» first (the whole catalog), then
      // each category's photo in a 72px ring with its icon badge, name and tour count.
      const strip = page.getByRole("navigation", { name: x.categories, exact: true });
      const stripBox = (await strip.boundingBox())!;
      expect(Math.round(stripBox.y)).toBe(Math.round(box.y + box.height));
      const links = strip.getByRole("link");
      await expect(links.first()).toHaveAccessibleName(new RegExp(`^${x.all}(,|$)`));
      await expect(links.first()).toHaveAttribute("href", x.catalog);
      const ring = strip.locator(".story-ring").first();
      await expect(ring).toHaveCSS("width", "72px");
      await expect(ring).toHaveCSS("height", "72px");
      // The seed's categories have tours, so a photo (their best tour's cover) and a badge.
      const category = strip.getByRole("listitem").nth(1);
      await expect(category.locator(".story-photo img")).toHaveCount(1);
      await expect(category.locator(".story-badge svg")).toHaveCount(1);
      await expect(category.getByText(/^\d+ (тур|тура|туров|tours?)$/)).toBeVisible();
      const first = (await links.first().boundingBox())!;
      expect(Math.round(first.x)).toBe(16);
      for (const link of (await links.all()).slice(0, 3)) {
        const b = (await link.boundingBox())!;
        expect(b.width).toBeGreaterThanOrEqual(44);
        expect(b.height).toBeGreaterThanOrEqual(44);
      }
      // Room for «Наши партнёры» on the first screen: its heading ends 72px under the strip
      // (the seed has no partners, so the row itself is not here).
      expect(stripBox.y + stripBox.height + 72).toBeLessThanOrEqual(size.height);

      // The search opens the catalog with the words typed.
      await field.fill("Ала-Арча");
      await search.locator("button[type=submit]").tap();
      await expect(page).toHaveURL((u) => u.pathname === x.catalog);
      expect(new URL(page.url()).searchParams.get("q")).toBe("Ала-Арча");
      await context.close();
    });
  }
}

test("phone: an opened category's ring turns grey and stays so; «Новое»; no photo — the icon", async ({
  browser,
}) => {
  sql(`insert into public.categories (name_ru, name_en, slug, icon, sort_order)
       values ('Без фото', 'No photo', 'e2e-live-story-empty', 'tent', 9999)`);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "ru-RU",
  });
  const page = await context.newPage();
  try {
    const events = await setUp(page);
    await open(page, "/");
    const strip = page.getByRole("navigation", { name: TOP, exact: true });
    const item = (name: string) =>
      strip
        .getByRole("listitem")
        .filter({ has: page.getByRole("link", { name: new RegExp(`^${name},`) }) });

    // No tours, no photo: the icon on solid teal, no badge, «скоро».
    const empty = item("Без фото");
    await expect(empty.locator("img")).toHaveCount(0);
    await expect(empty.locator(".story-photo svg")).toHaveCount(1);
    await expect(empty.locator(".story-badge")).toHaveCount(0);
    await expect(empty.getByRole("link")).toHaveAccessibleName("Без фото, скоро");

    // The seed's tours are a few days old: «Новое» on at most three categories, named for screen readers.
    const tags = strip.locator(".story-new");
    await expect(tags.first()).toHaveText("Новое");
    expect(await tags.count()).toBeLessThanOrEqual(3);
    const fresh = strip.getByRole("link", { name: /, есть новые туры$/ });
    await expect(fresh).toHaveCount(await tags.count());

    // Nothing is seen yet; open a category with «Новое», come back, reload.
    await expect(strip.locator("[data-seen]")).toHaveCount(0);
    const label = (await fresh.first().getAttribute("aria-label"))!;
    const name = label.split(",")[0]!;
    await fresh.first().tap();
    await expect(page).toHaveURL(/\/tours\?category=/);
    expect((await events()).at(-1)?.[0]).toBe("hero_category_click");
    await page.goBack();
    await expect(item(name).locator(".story-ring")).toHaveAttribute("data-seen", "");
    await page.reload();
    await expect(item(name).locator(".story-ring")).toHaveAttribute("data-seen", "");
    // Seen: grey ring, no «Новое», not announced; the photo keeps its colours.
    await expect(item(name).locator(".story-ring")).toHaveCSS("background-image", "none");
    await expect(item(name).locator(".story-new")).toHaveCount(0);
    await expect(item(name).getByRole("link")).toHaveAccessibleName(/^[^,]+, \d+ тур(а|ов)?$/);
    await expect(strip.locator("[data-seen]")).toHaveCount(1);
    const stored = await page.evaluate(() => localStorage.getItem("tourricon:stories-seen:v1"));
    expect(Object.keys(JSON.parse(stored!) as object)).toHaveLength(1);

    // «Все» never greys out; it opens the catalog.
    await strip.getByRole("link").first().tap();
    await expect(page).toHaveURL((u) => u.pathname === "/tours" && u.search === "");
    expect((await events()).at(-1)).toEqual(["hero_category_click", { slug: "all" }]);
  } finally {
    await context.close();
    sql(`delete from public.categories where slug = 'e2e-live-story-empty'`);
  }
});

/* ---------------- video ---------------- */

test.describe("home hero video", () => {
  test.afterAll(resetHero);

  test("the poster first, then the video; its button pauses it; Save-Data gets the poster only; phones play it too", async ({
    page,
    browser,
  }) => {
    const events = await setUp(page);
    await open(page, "/");
    const clip = await uploadClip(page);
    sql(`update public.site_hero_media set is_active = false where is_active;
         insert into public.site_hero_media (kind, video_mp4_url, video_webm_url, poster_url, alt_ru, is_active)
         values ('video', '${clip}', '${clip}', '/demo/kyrgyzstan.jpg?poster', 'Облака над озером', true);`);

    await open(page, "/");
    // The server renders the poster (the LCP picture) and preloads it.
    await expect(background(page, "Облака над озером")).toBeVisible();
    await expect(page.locator("link[rel=preload][as=image]")).toHaveAttribute(
      "href",
      /kyrgyzstan\.jpg\?poster/,
    );
    const video = page.locator("section video");
    await expect(video).toHaveAttribute("poster", /kyrgyzstan\.jpg\?poster/);
    // The whole state, so a failure says where the video got stuck.
    await expect
      .poll(() =>
        video.evaluate((v: HTMLVideoElement) => ({
          playing: !v.paused && v.currentTime > 0,
          paused: v.paused,
          currentTime: v.currentTime,
          readyState: v.readyState,
          networkState: v.networkState,
          error: v.error?.code ?? null,
        })),
      )
      .toMatchObject({ playing: true });

    await page.getByRole("button", { name: "Остановить видео" }).click();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    await expect(page.getByRole("button", { name: "Включить видео" })).toBeVisible();
    expect(await events()).toEqual([["hero_video_pause", {}]]);
    await page.getByRole("button", { name: "Включить видео" }).click();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);

    // Off screen it pauses by itself, and plays again when it is back.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);

    // Save-Data, or a 3G connection: no video request at all.
    for (const connection of [
      { saveData: true, effectiveType: "4g" },
      { saveData: false, effectiveType: "3g" },
    ]) {
      const context: BrowserContext = await browser.newContext({ locale: "ru-RU" });
      await context.addInitScript((c) => {
        Object.defineProperty(navigator, "connection", {
          value: Object.assign(new EventTarget(), c),
          configurable: true,
        });
      }, connection);
      const slow = await context.newPage();
      await setUp(slow);
      const requests: string[] = [];
      slow.on("request", (r) => r.url().includes("e2e-clip") && requests.push(r.url()));
      await open(slow, "/");
      await expect(background(slow, "Облака над озером")).toBeVisible();
      await slow.waitForTimeout(1000);
      await expect(slow.locator("section video")).toHaveCount(0);
      await expect(slow.getByRole("button", { name: "Остановить видео" })).toHaveCount(0);
      expect(requests).toEqual([]);
      await context.close();
    }

    // Reduced motion: the poster only.
    const calm = await browser.newContext({ reducedMotion: "reduce", locale: "ru-RU" });
    const still = await calm.newPage();
    await setUp(still);
    await open(still, "/");
    await expect(background(still, "Облака над озером")).toBeVisible();
    await still.waitForTimeout(1000);
    await expect(still.locator("section video")).toHaveCount(0);
    await calm.close();

    // A phone, with a photo for phones: the same video plays there; the phone photo is
    // its poster (shown while it loads), not a replacement.
    sql(
      `update public.site_hero_media set mobile_image_url = '/demo/kyrgyzstan.jpg?phone' where is_active`,
    );
    const phoneContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      locale: "ru-RU",
    });
    const phone = await phoneContext.newPage();
    await setUp(phone);
    await open(phone, "/");
    const phoneVideo = phone.locator("section video");
    await expect(phoneVideo).toHaveAttribute("poster", /kyrgyzstan\.jpg\?phone/);
    await expect
      .poll(() => phoneVideo.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0))
      .toBe(true);
    await expect(phone.getByRole("button", { name: "Остановить видео" })).toBeVisible();
    await phoneContext.close();
  });
});
