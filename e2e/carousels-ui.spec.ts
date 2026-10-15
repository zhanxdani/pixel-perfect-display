import { expect, test, type Locator, type Page } from "@playwright/test";
import { open } from "./support/helpers";

// The carousels UI on top of the data layer (docs/carousels.md): home
// carousels, card photos in carousels and in the catalog grid, the tour page
// gallery with its lightbox, and the analytics events they send.

type Captured = [string, Record<string, unknown>][];

/** Catches analytics events: src/lib/analytics.ts sends to window.posthog when it is there. */
async function captureEvents(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __events: unknown[]; posthog: unknown };
    w.__events = [];
    w.posthog = { capture: (event: string, props: unknown) => w.__events.push([event, props]) };
  });
  return () => page.evaluate(() => (window as unknown as { __events: Captured }).__events);
}

const carousel = (page: Page, title: string) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

/** The x position of the first slide: changes when the carousel moves. */
const firstSlideX = async (section: Locator) =>
  (await section.locator("[aria-roledescription='slide']").first().boundingBox())!.x;

/**
 * The first slide's x once the carousel has stopped: the arrows switch off as
 * soon as the last slide is the target, before the scroll there has ended.
 */
const settledSlideX = async (section: Locator) => {
  let last = NaN;
  await expect
    .poll(
      async () => {
        const x = await firstSlideX(section);
        const still = x === last;
        last = x;
        return still;
      },
      { intervals: [150] },
    )
    .toBe(true);
  return last;
};

test.describe("carousels UI", () => {
  test("home: sections, arrows, «Смотреть все», analytics", async ({ page }) => {
    const events = await captureEvents(page);
    await open(page, "/");

    for (const title of [
      "Рекомендуем",
      "Однодневные поездки",
      "Популярные направления",
      "Что говорят путешественники",
      "Рядом с Бишкеком",
      "Новые на Tourricon",
    ]) {
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    }

    // Each carousel is a labelled region announced as a carousel.
    const newTours = carousel(page, "Новые на Tourricon");
    const region = newTours.getByRole("region", { name: "Новые на Tourricon" });
    await expect(region).toHaveAttribute("aria-roledescription", "carousel");

    // Desktop arrows move the carousel and disable at the ends (6 tours, 4 visible).
    await newTours.scrollIntoViewIfNeeded();
    // The section arrows come first; cards with several photos have their own.
    const prev = newTours.getByRole("button", { name: "Назад", exact: true }).first();
    const next = newTours.getByRole("button", { name: "Вперёд", exact: true }).first();
    await expect(prev).toBeDisabled();
    const x0 = await firstSlideX(newTours);
    await next.click();
    await expect.poll(() => firstSlideX(newTours)).toBeLessThan(x0 - 50);
    await expect(prev).toBeEnabled();
    for (let i = 0; i < 6 && (await next.isEnabled()); i++) await next.click();
    await expect(next).toBeDisabled();

    // Keyboard: the carousel is focusable, arrow keys move it.
    await region.focus();
    const atEnd = await settledSlideX(newTours);
    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => firstSlideX(newTours)).toBeGreaterThan(atEnd + 50);

    // Analytics: one carousel_view per section with items_count, one carousel_scroll
    // for the carousel that moved, none for the others.
    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(500);
    const sent = await events();
    const views = sent.filter(([e]) => e === "carousel_view");
    expect(views.filter(([, p]) => p["section"] === "new")).toEqual([
      ["carousel_view", { section: "new", items_count: 6 }],
    ]);
    expect(new Set(views.map(([, p]) => p["section"])).size).toBe(views.length);
    expect(sent.filter(([e]) => e === "carousel_scroll")).toEqual([
      ["carousel_scroll", { section: "new" }],
    ]);

    // A click on a card (no scrolling) is a tour_card_click, not a carousel_scroll.
    const oneDay = carousel(page, "Однодневные поездки");
    await oneDay.scrollIntoViewIfNeeded();
    await oneDay.getByRole("link").filter({ hasText: "Башня Бурана за один день" }).click();
    await expect(page).toHaveURL(/\/tours\/burana-day$/);
    const afterClick = await events();
    expect(
      afterClick.filter(([e, p]) => e === "carousel_scroll" && p["section"] === "one_day"),
    ).toEqual([]);
    expect(afterClick.filter(([e]) => e === "tour_card_click")).toEqual([
      [
        "tour_card_click",
        {
          tour_id: "e5000000-0000-0000-0000-000000000007",
          source: "carousel:one_day",
          position: 2,
        },
      ],
    ]);

    // «Смотреть все» opens the catalog with the section's filters and order.
    await open(page, "/");
    const near = carousel(page, "Рядом с Бишкеком");
    await near.getByRole("link", { name: "Смотреть все" }).click();
    await expect(page).toHaveURL(/\/tours\?region=[0-9a-f-]{36}(%2C|,)[0-9a-f-]{36}&sort=rating/);
    const cards = page.locator("main ul li a[href^='/tours/']");
    await expect(cards).toHaveCount(4);
    // Chuy and Bishkek, best rated first (the tours without reviews follow in any order).
    const titles = await cards.locator("h3").allTextContents();
    expect(titles.slice(0, 2)).toEqual(["Конный тур в Чон-Кемин", "Башня Бурана за один день"]);
    expect([...titles].sort()).toEqual(
      [
        "Башня Бурана за один день",
        "Конный тур в Чон-Кемин",
        "Поход в ущелье Ала-Арча",
        "Прогулка по Бишкеку",
      ].sort(),
    );
  });

  test("mobile: a swipe moves the carousel, not the card photos", async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
      locale: "ru-RU",
    });
    const page = await context.newPage();
    await open(page, "/");
    const oneDay = carousel(page, "Однодневные поездки");
    await oneDay.scrollIntoViewIfNeeded();
    // The first card (Чон-Кемин) has 3 photos; on a touch screen in a carousel they don't swipe.
    const card = oneDay.getByRole("link").filter({ hasText: "Конный тур в Чон-Кемин" });
    const dots = card.getByRole("button", { name: /^Фото \d$/ });
    await expect(dots).toHaveCount(3);
    await expect(dots.first()).toHaveAttribute("aria-current", "true");

    const box = (await card.boundingBox())!;
    const x0 = await firstSlideX(oneDay);
    const cdp = await context.newCDPSession(page);
    const y = box.y + box.height * 0.3;
    const touch = (type: string, x: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y }],
      });
    await touch("touchStart", box.x + box.width * 0.8);
    for (let i = 1; i <= 10; i++) await touch("touchMove", box.x + box.width * 0.8 - i * 25);
    await touch("touchEnd", 0);

    await expect.poll(() => firstSlideX(oneDay)).toBeLessThan(x0 - 100);
    await expect(dots.first()).toHaveAttribute("aria-current", "true");
    await expect(page).toHaveURL(/\/$/);
    await context.close();
  });

  test("catalog grid: the photo arrow changes the photo, the photo opens the tour", async ({
    page,
  }) => {
    await open(page, "/tours");
    const card = page
      .locator("main ul li a[href^='/tours/']")
      .filter({ hasText: "Конный тур в Чон-Кемин" });
    await card.hover();
    const dots = card.getByRole("button", { name: /^Фото \d$/ });
    await expect(dots.first()).toHaveAttribute("aria-current", "true");

    await card.getByRole("button", { name: "Вперёд" }).click();
    await expect(dots.nth(1)).toHaveAttribute("aria-current", "true");
    await expect(page).toHaveURL(/\/tours$/);
    // The second photo is loaded now that the card is in use.
    await expect(card.locator("img").nth(1)).toHaveAttribute("src", /photo=2/);

    await card.locator("img").nth(1).click();
    await expect(page).toHaveURL(/\/tours\/chon-kemin-horse$/);
  });

  test("tour page: lightbox and similar tours", async ({ page }) => {
    await open(page, "/tours/chon-kemin-horse");
    const firstPhoto = page
      .getByRole("button", { name: "Фото 1" })
      .filter({ visible: true })
      .first();
    await firstPhoto.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("1 / 3")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(dialog.getByText("2 / 3")).toBeVisible();
    await expect(dialog.locator("img")).toHaveAttribute("src", /photo=2/);
    await page.keyboard.press("ArrowLeft");
    await expect(dialog.getByText("1 / 3")).toBeVisible();
    // Focus stays inside while open.
    for (let i = 0; i < 5; i++) await page.keyboard.press("Tab");
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(firstPhoto).toBeFocused();

    const similar = carousel(page, "Похожие туры");
    await similar.scrollIntoViewIfNeeded();
    const links = similar.locator("a[href^='/tours/']");
    await expect(links.first()).toBeVisible();
    const hrefs = await links.evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs).not.toContain("/tours/chon-kemin-horse");
  });
});
