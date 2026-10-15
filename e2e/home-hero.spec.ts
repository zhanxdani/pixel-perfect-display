import { readFileSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { open, signIn, sql, SUPABASE_URL } from "./support/helpers";

// The home hero (docs/living-home.md): the admin's background, two moving rows
// of categories, a category's photo and its button, the way back, the pause
// buttons, live changes (the local Realtime stand-in), the video rules and
// reduced motion.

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
    await expect(page.getByRole("link", { name: "Ала-Арча, Чуйская область" })).toBeVisible();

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

  test("mobile: a vertical swipe on the rows scrolls the page, a tap shows the photo", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 375, height: 667 },
      isMobile: true,
      hasTouch: true,
      locale: "ru-RU",
    });
    const page = await context.newPage();
    const events = await setUp(page);
    await open(page, "/");
    const top = page.getByRole("group", { name: TOP, exact: true });
    const box = (await top.boundingBox())!;
    const cdp = await context.newCDPSession(page);
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height / 2);
    const touch = (type: string, yy: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y: yy }],
      });
    await touch("touchStart", y);
    for (let i = 1; i <= 10; i++) await touch("touchMove", y - i * 30);
    await touch("touchEnd", 0);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    expect(await events()).toEqual([]);
    // A touch stops the rows for 3 s (and so does being scrolled away).
    await expect(top).not.toHaveAttribute("data-running", "true");
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(top).toHaveAttribute("data-running", "true", { timeout: 6_000 });

    await chip(page, "Озёра").tap({ force: true });
    await expect(background(page, "Озеро для теста")).toBeVisible();
    await expect(page.getByRole("link", { name: "Смотреть туры: Озёра" })).toBeVisible();
    await context.close();
  });

  test("signed in on a phone: the hero ends above the tab bar", async ({ browser }) => {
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
    const bar = await page.getByRole("navigation", { name: "Основная навигация" }).boundingBox();
    const caption = await page
      .getByRole("link", { name: "Ала-Арча, Чуйская область" })
      .boundingBox();
    expect(bar && caption).toBeTruthy();
    expect(caption!.y + caption!.height).toBeLessThanOrEqual(bar!.y);
    await context.close();
  });
});

/* ---------------- video ---------------- */

/**
 * A short 1080p clip recorded in the browser (the test Chromium has no H.264):
 * WebM, uploaded to the storage stand-in as the hero's MP4 and WebM.
 */
async function uploadClip(page: Page): Promise<string> {
  const b64 = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1920;
    canvas.height = 1080;
    const ctx = canvas.getContext("2d")!;
    const recorder = new MediaRecorder(canvas.captureStream(15), { mimeType: "video/webm" });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((r) => (recorder.onstop = r));
    recorder.start();
    const started = performance.now();
    await new Promise<void>((resolve) => {
      const draw = () => {
        const t = (performance.now() - started) / 1500;
        ctx.fillStyle = `hsl(${180 + t * 60}, 40%, 45%)`;
        ctx.fillRect(0, 0, 1920, 1080);
        if (t < 1) requestAnimationFrame(draw);
        else resolve();
      };
      draw();
    });
    recorder.stop();
    await stopped;
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  });
  const res = await page.request.post(
    `${SUPABASE_URL}/storage/v1/object/site-media/hero/e2e-clip.webm`,
    {
      data: Buffer.from(b64, "base64"),
      headers: { "content-type": "video/webm" },
    },
  );
  expect(res.ok()).toBe(true);
  return `${SUPABASE_URL}/storage/v1/object/public/site-media/hero/e2e-clip.webm`;
}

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
