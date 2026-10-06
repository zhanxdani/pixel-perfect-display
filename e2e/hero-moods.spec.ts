import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { HERO_MOODS } from "../src/config/heroMoods";
import { open } from "./support/helpers";

// The home hero with four moods (src/config/heroMoods.ts): hover, tap and
// keyboard selection, the catalog filters they open, autoplay and analytics.

const mood = (key: string) => HERO_MOODS.find((m) => m.key === key)!;
const CARDS = "main ul li a[href^='/tours/']";

// Unsplash is not reachable from the test machine: every mood photo is the demo photo.
const photo = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));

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
  return async (prefix = "hero_") =>
    (await page.evaluate(() => (window as unknown as { __events: Captured }).__events)).filter(
      ([e]) => e.startsWith(prefix),
    );
}

/** The mood photo on screen: the only hero photo with alt text. */
const background = (page: Page, key: string) => page.getByRole("img", { name: mood(key).imageAlt });

test.describe("home hero moods", () => {
  test("desktop: hover changes the photo and the place, click and keyboard open the catalog", async ({
    page,
  }) => {
    const events = await setUp(page);
    await open(page, "/");
    const moods = page.getByRole("group", { name: "Настроение поездки" });
    await expect(moods.getByRole("button")).toHaveCount(4);
    await expect(moods.getByRole("button", { name: /Горы/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(background(page, "mountains")).toBeAttached();

    const lakes = moods.getByRole("button", { name: /Озёра/ });
    await lakes.hover();
    await expect(lakes).toHaveAttribute("aria-pressed", "true");
    await expect(background(page, "lakes")).toBeAttached();
    await expect(background(page, "mountains")).toHaveCount(0);
    await expect(page.getByRole("link", { name: mood("lakes").placeLabel })).toBeVisible();

    // Hovering the same mood again sends nothing new.
    await page.mouse.move(0, 0);
    await lakes.hover();
    await page.waitForTimeout(300);
    expect(await events()).toEqual([["hero_mood_select", { mood: "lakes", method: "hover" }]]);

    await lakes.click();
    await expect(page).toHaveURL(new RegExp(`/tours\\?${mood("lakes").catalogQuery}$`));
    await expect(page.locator(CARDS)).toHaveCount(1);
    await expect(page.locator(CARDS).locator("h3")).toHaveText(["Конный тур у Иссык-Куля"]);
    expect(await events()).toContainEqual(["hero_mood_click", { mood: "lakes" }]);

    // Back on the home page (a new page view, same tab): the select event is sent again.
    await page.mouse.move(0, 0);
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await page
      .getByRole("group", { name: "Настроение поездки" })
      .getByRole("button", { name: /Озёра/ })
      .hover();
    await expect
      .poll(async () => (await events()).filter(([e]) => e === "hero_mood_select").length)
      .toBe(2);

    // Keyboard only: focus selects a mood, Enter opens its tours.
    await open(page, "/");
    const oneDay = page
      .getByRole("group", { name: "Настроение поездки" })
      .getByRole("button", { name: /Один день/ });
    await oneDay.focus();
    await expect(oneDay).toHaveAttribute("aria-pressed", "true");
    await expect(background(page, "oneday")).toBeAttached();
    // A visible focus ring (an outline outside the button).
    expect(await oneDay.evaluate((b) => getComputedStyle(b).outlineStyle)).not.toBe("none");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/tours\?max_hours=24$/);
    await expect(page.locator(CARDS).first()).toBeVisible();
    expect(await events()).toEqual([
      ["hero_mood_select", { mood: "oneday", method: "focus" }],
      ["hero_mood_click", { mood: "oneday" }],
    ]);
  });

  test("mobile: a chip shows «Смотреть туры», the chips row doesn't block vertical scroll", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
      locale: "ru-RU",
    });
    const page = await context.newPage();
    const events = await setUp(page);
    await open(page, "/");
    const chips = page.getByRole("group", { name: "Настроение поездки" });
    await expect(chips.getByRole("button")).toHaveCount(4);

    // A vertical swipe that starts on the chips scrolls the page (and selects nothing).
    const box = (await chips.boundingBox())!;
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
    await expect(page.getByRole("button", { name: /^Смотреть туры:/ })).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 0));

    const nomad = chips.getByRole("button", { name: /Кочевая жизнь/ });
    await nomad.tap();
    await expect(nomad).toHaveAttribute("aria-pressed", "true");
    await expect(background(page, "nomad")).toBeAttached();
    const cta = page.getByRole("button", { name: "Смотреть туры: Кочевая жизнь" });
    await expect(cta).toBeVisible();
    await cta.tap();
    await expect(page).toHaveURL(new RegExp(`/tours\\?${mood("nomad").catalogQuery}$`));
    await expect(page.locator(CARDS).locator("h3")).toHaveText(["Конный тур в Чон-Кемин"]);
    expect(await events()).toEqual([
      ["hero_mood_select", { mood: "nomad", method: "tap" }],
      ["hero_mood_click", { mood: "nomad" }],
    ]);
    await context.close();
  });

  test("focusing the search stops autoplay; autoplay sends no events", async ({ page }) => {
    test.setTimeout(60_000);
    const events = await setUp(page);
    await open(page, "/");
    // Autoplay moves on by itself after 7 s…
    await expect(background(page, "lakes")).toBeAttached({ timeout: 10_000 });
    expect(await events()).toEqual([]);

    // …and stops for good once the search box is focused.
    await page.getByRole("searchbox").focus();
    await page.waitForTimeout(10_000);
    await expect(background(page, "lakes")).toBeAttached();
    expect(await events()).toEqual([]);
  });

  test("reduced motion: no autoplay, no zoom", async ({ browser }) => {
    test.setTimeout(60_000);
    const context = await browser.newContext({
      reducedMotion: "reduce",
      locale: "ru-RU",
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    await setUp(page);
    await open(page, "/");
    const img = background(page, "mountains");
    expect(await img.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
    await page.waitForTimeout(9_000);
    await expect(img).toBeAttached();
    await expect(
      page.getByRole("group", { name: "Настроение поездки" }).getByRole("button", { name: /Горы/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await context.close();
  });
});
