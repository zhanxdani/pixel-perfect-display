import { readFileSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { open, signIn, sql, uploadClip } from "./support/helpers";

// The home hero (docs/living-home.md): the admin's background, two moving rows
// of categories, a category's photo and its button, the way back, the pause
// buttons, live changes (the local Realtime stand-in), the video rules and
// reduced motion; on phones the compact hero and the strip of categories.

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

/** The first chip of a category that keyboards and screen readers get. */
const chip = (page: Page, name: string) =>
  page
    .getByRole("group", { name: TOP, exact: true })
    .locator("button[data-chip]:not([tabindex='-1'])")
    .filter({ hasText: name });

/** The row stops under the mouse, so the chip can be clicked like a person would. */
async function clickChip(page: Page, name: string) {
  await page.getByRole("group", { name: TOP, exact: true }).hover();
  await chip(page, name).click();
}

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

  test("desktop: rows move, a category shows its photo, then opens the catalog", async ({
    page,
  }) => {
    const events = await setUp(page);
    await open(page, "/");
    await expect(background(page, SEED_ALT)).toBeVisible();
    // The place caption; tour cards and the destination tile name the place in their alt.
    await expect(
      page.getByRole("link", { name: "Ала-Арча, Чуйская область", exact: true }),
    ).toBeVisible();

    const top = page.getByRole("group", { name: TOP, exact: true });
    await expect(top).toHaveAttribute("data-running", "true");
    // The lower row repeats the upper one here (few categories): hidden from screen readers.
    await expect(page.locator(".marquee").nth(1)).toHaveAttribute("data-running", "true");
    // Each category once for keyboards and screen readers; the copies are hidden.
    const categories = Number(sql("select count(*) from public.categories where is_active"));
    await expect(top.locator("button[data-chip]:not([tabindex='-1'])")).toHaveCount(categories);
    // The mouse over a row stops it.
    await top.hover();
    await expect(top).not.toHaveAttribute("data-running", "true");

    await clickChip(page, "Озёра");
    await expect(chip(page, "Озёра")).toHaveAttribute("aria-pressed", "true");
    await expect(background(page, "Озеро для теста")).toBeVisible();
    await expect(background(page, "Озеро для теста")).toHaveCSS("object-position", "30% 60%");
    await expect(page.getByRole("link", { name: /^Озёра · \d+ тур/ })).toBeVisible();
    const cta = page.getByRole("link", { name: "Смотреть туры: Озёра" });
    await expect(cta).toBeVisible();
    // Both rows stop while a category is chosen, even without the mouse.
    await page.mouse.move(5, 5);
    await expect(top).not.toHaveAttribute("data-running", "true");

    // Esc: back to the admin's background; focus returns to the chip.
    await page.keyboard.press("Escape");
    await expect(cta).toHaveCount(0);
    await expect(background(page, SEED_ALT)).toBeVisible();
    await expect(chip(page, "Озёра")).toBeFocused();
    await expect(top).toHaveAttribute("data-running", "true");

    // The same chip twice: the catalog with that category.
    await clickChip(page, "Озёра");
    await clickChip(page, "Озёра");
    await expect(page).toHaveURL(new RegExp(`/tours\\?category=${LAKES}$`));
    expect(await events()).toEqual([
      ["hero_category_select", { slug: "lakes", has_photo: true, photo_source: "category" }],
      ["hero_category_select", { slug: "lakes", has_photo: true, photo_source: "category" }],
      ["hero_category_click", { slug: "lakes" }],
    ]);
  });

  test("the button, «×», 15 s without touching, and a category without a photo", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const events = await setUp(page);
    sql(`insert into public.categories (name_ru, name_en, slug, sort_order)
         values ('Без фото', 'No photo', 'e2e-live-nophoto', 99)`);
    await open(page, "/");

    await clickChip(page, "Озёра");
    await page.getByRole("button", { name: "Убрать фото категории" }).click();
    await expect(background(page, SEED_ALT)).toBeVisible();
    await expect(chip(page, "Озёра")).toHaveAttribute("aria-pressed", "false");

    // Without any interaction the admin's background comes back after 15 s.
    await clickChip(page, "Озёра");
    await expect(background(page, "Озеро для теста")).toBeVisible();
    await page.mouse.move(5, 5);
    await page.waitForTimeout(13_000);
    await expect(background(page, "Озеро для теста")).toBeVisible();
    await expect(background(page, SEED_ALT)).toBeVisible({ timeout: 5_000 });

    // No photo (no tours, no own photo): straight to the catalog.
    await clickChip(page, "Без фото");
    await expect(page).toHaveURL(/\/tours\?category=/);
    expect((await events()).at(-1)).toEqual(["hero_category_click", { slug: "e2e-live-nophoto" }]);

    // «Смотреть туры: …» opens the catalog too.
    await open(page, "/");
    await clickChip(page, "Озёра");
    await page.getByRole("link", { name: "Смотреть туры: Озёра" }).click();
    await expect(page).toHaveURL(new RegExp(`/tours\\?category=${LAKES}$`));
    sql(`delete from public.categories where slug = 'e2e-live-nophoto'`);
  });

  test("the pause button stops both rows and is remembered for the session", async ({ page }) => {
    await setUp(page);
    await open(page, "/");
    const rows = page.locator(".marquee");
    await page.getByRole("button", { name: "Остановить ленты категорий" }).click();
    await expect(rows.nth(0)).not.toHaveAttribute("data-running", "true");
    await expect(rows.nth(1)).not.toHaveAttribute("data-running", "true");
    await open(page, "/");
    await expect(page.getByRole("button", { name: "Запустить ленты категорий" })).toBeVisible();
    await expect(rows.nth(0)).not.toHaveAttribute("data-running", "true");
    await page.getByRole("button", { name: "Запустить ленты категорий" }).click();
    await expect(rows.nth(0)).toHaveAttribute("data-running", "true");
  });

  test("live: categories and the background follow the admin without a reload", async ({
    page,
  }) => {
    await setUp(page);
    await open(page, "/");
    // Let the page subscribe (one channel for the hero).
    await page.waitForTimeout(1500);

    sql(`insert into public.categories (name_ru, name_en, slug, sort_order)
         values ('Живая категория', 'Live category', 'e2e-live-new', 0)`);
    await expect(chip(page, "Живая категория")).toBeAttached({ timeout: 5_000 });

    sql(`update public.categories set name_ru = 'Переименована' where slug = 'e2e-live-new'`);
    await expect(chip(page, "Переименована")).toBeAttached({ timeout: 5_000 });
    await expect(chip(page, "Живая категория")).toHaveCount(0);

    sql(`update public.categories set is_active = false where slug = 'e2e-live-new'`);
    await expect(chip(page, "Переименована")).toHaveCount(0, { timeout: 5_000 });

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

  test("reduced motion: one copy of the chips in a list that scrolls sideways", async ({
    browser,
  }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", locale: "ru-RU" });
    const page = await context.newPage();
    await setUp(page);
    await open(page, "/");
    const top = page.getByRole("group", { name: TOP, exact: true });
    await expect(top).toHaveAttribute("data-static", "true");
    const categories = Number(sql("select count(*) from public.categories where is_active"));
    await expect(top.locator("button[data-chip]")).toHaveCount(categories);
    expect(await top.evaluate((el) => getComputedStyle(el).overflowX)).toBe("auto");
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
    search: "Куда поедем?",
    hint: "Иссык-Куль, Сон-Куль, Ала-Арча…",
    go: "Смотреть туры",
    categories: "Категории туров",
    catalog: "/tours",
  },
  en: {
    path: "/en",
    slogan: "Local guides • ratings • reviews.\nDirect, no middlemen.",
    search: "Where to?",
    hint: "Issyk-Kul, Son-Kul, Ala-Archa…",
    go: "Browse tours",
    categories: "Tour categories",
    catalog: "/en/tours",
  },
  ky: {
    path: "/ky",
    slogan: "Жергиликтүү гиддер • рейтингдер • пикирлер.\nТүз — ортомчусуз.",
    search: "Кайда барабыз?",
    hint: "Ысык-Көл, Соң-Көл, Ала-Арча…",
    go: "Турларды көрүү",
    categories: "Турлардын категориялары",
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

      // One search: «Куда поедем?» over the hint, a 16px field, a round button.
      const search = page.getByRole("search");
      await expect(search).toHaveCount(1);
      const pill = (await search.boundingBox())!;
      expect(Math.round(pill.height)).toBe(56);
      // Bottom left: 24px of photo under it.
      expect(Math.round(box.y + box.height - (pill.y + pill.height))).toBe(24);
      const field = search.getByRole("searchbox", { name: x.search, exact: true });
      await expect(field).toHaveAttribute("placeholder", x.hint);
      await expect(field).toHaveCSS("font-size", "16px");
      const go = search.getByRole("button", { name: x.go, exact: true });
      const goBox = (await go.boundingBox())!;
      expect([Math.round(goBox.width), Math.round(goBox.height)]).toEqual([42, 42]);

      // Nothing else in the hero: no rows, no pause, no category button, no caption.
      await expect(hero.getByRole("button")).toHaveCount(1);
      await expect(hero.getByRole("link")).toHaveCount(0);
      await expect(hero.getByRole("group")).toHaveCount(0);

      // The categories right under it: white icons in solid teal round buttons, 44px+ to tap, 20px from the edge.
      const strip = page.getByRole("navigation", { name: x.categories, exact: true });
      const stripBox = (await strip.boundingBox())!;
      expect(Math.round(stripBox.y)).toBe(Math.round(box.y + box.height));
      const icon = strip.locator("svg").first();
      await expect(icon).toHaveCSS("width", "22px");
      await expect(icon).toHaveCSS("stroke-width", "1.75px");
      const dot = strip.locator(".neon-dot").first();
      await expect(dot).toHaveCSS("width", "46px");
      await expect(dot).toHaveCSS("border-radius", "9999px");
      await expect(dot).not.toHaveCSS("box-shadow", "none");
      // The logo's teal, no green: #168A91 → #0F6E74, white icon.
      await expect(dot).toHaveCSS("background-image", /rgb\(22, 138, 145\)/);
      await expect(dot).toHaveCSS("color", "rgb(255, 255, 255)");
      const first = (await strip.getByRole("link").first().boundingBox())!;
      expect(first.x).toBeGreaterThanOrEqual(20);
      expect(first.width).toBeGreaterThanOrEqual(44);
      expect(first.height).toBeGreaterThanOrEqual(44);

      // The search opens the catalog with the words typed.
      await field.fill("Ала-Арча");
      await go.tap();
      await expect(page).toHaveURL((u) => u.pathname === x.catalog);
      expect(new URL(page.url()).searchParams.get("q")).toBe("Ала-Арча");
      await context.close();
    });
  }
}

/* ---------------- video ---------------- */

test.describe("home hero video", () => {
  test.afterAll(resetHero);

  test("the poster first, then the video; its button pauses it; Save-Data gets the poster only", async ({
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

    // A category's photo pauses it too (and the video goes once the photo is in).
    await clickChip(page, "Озёра");
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...document.querySelectorAll<HTMLVideoElement>("section video")].every((v) => v.paused),
        ),
      )
      .toBe(true);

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
  });
});
