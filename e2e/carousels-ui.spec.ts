import { expect, test, type Locator, type Page } from "@playwright/test";
import { open, sql } from "./support/helpers";

// The carousels UI on top of the data layer (docs/carousels.md): the home
// page's blocks (tours in tabs, destinations that open in place), card photos
// in carousels and in the catalog grid, the tour page gallery with its
// lightbox, and the analytics events they send.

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

const TOURS = "Туры на Tourricon";

/** «Туры на Tourricon» on the home page. */
const toursBlock = (page: Page) => page.getByRole("region", { name: TOURS, exact: true });

/** A home tours tab: choose it, then its carousel (named by the section's full title). */
async function tourTab(page: Page, tab: string, title: string) {
  const block = toursBlock(page);
  await block.scrollIntoViewIfNeeded();
  await block.getByRole("tab", { name: tab, exact: true }).click();
  const region = block.getByRole("region", { name: title, exact: true });
  await expect(region).toBeVisible();
  return region;
}

/** Records every data-phase a home tab panel takes (to see the switch's steps). */
async function recordPhases(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __phases: string[] };
    w.__phases = [];
    new MutationObserver((records) => {
      for (const r of records) {
        const v = (r.target as Element).getAttribute("data-phase");
        if (v && w.__phases.at(-1) !== v) w.__phases.push(v);
      }
    }).observe(document.body, { subtree: true, attributeFilter: ["data-phase"] });
  });
  return () => page.evaluate(() => (window as unknown as { __phases: string[] }).__phases);
}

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
  test("home: tabs, arrows, «Смотреть все», analytics", async ({ page }) => {
    const events = await captureEvents(page);
    await open(page, "/");

    // Three blocks: tours (a tab per feed section), destinations, the life of Tourricon.
    for (const title of [TOURS, "Популярные направления", "Что происходит на Tourricon"]) {
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    }
    const tours = toursBlock(page);
    await expect(tours.getByRole("tab")).toHaveText([
      "Рекомендуем",
      "Новые",
      "На 1 день",
      "Рядом с Бишкеком",
    ]);
    await expect(tours.getByRole("tab", { name: "Рекомендуем" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(tours.getByRole("region", { name: "Рекомендуем", exact: true })).toBeVisible();

    // Each carousel is a labelled region announced as a carousel.
    const newTours = await tourTab(page, "Новые", "Новые на Tourricon");
    await expect(newTours).toHaveAttribute("aria-roledescription", "carousel");

    // Desktop arrows move the carousel and disable at the ends (6 tours, 4 visible).
    // The block's arrows come first; cards with several photos have their own.
    const prev = tours.getByRole("button", { name: "Назад", exact: true }).first();
    const next = tours.getByRole("button", { name: "Вперёд", exact: true }).first();
    await expect(prev).toBeDisabled();
    const x0 = await firstSlideX(newTours);
    await next.click();
    await expect.poll(() => firstSlideX(newTours)).toBeLessThan(x0 - 50);
    await expect(prev).toBeEnabled();
    for (let i = 0; i < 6 && (await next.isEnabled()); i++) await next.click();
    await expect(next).toBeDisabled();

    // Keyboard: the carousel is focusable, arrow keys move it.
    await newTours.focus();
    const atEnd = await settledSlideX(newTours);
    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => firstSlideX(newTours)).toBeGreaterThan(atEnd + 50);

    // Analytics: one carousel_view per tab shown and per block, with items_count; one
    // carousel_scroll for the carousel that moved; home_tab_select for the user's choice only.
    await page.getByRole("region", { name: "Популярные направления" }).scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(500);
    const sent = await events();
    const views = sent.filter(([e]) => e === "carousel_view");
    expect(views.filter(([, p]) => p["section"] === "new")).toEqual([
      ["carousel_view", { section: "new", items_count: 6 }],
    ]);
    expect(views.map(([, p]) => p["section"])).toEqual(
      expect.arrayContaining(["recommended", "new", "destinations", "reviews"]),
    );
    expect(new Set(views.map(([, p]) => p["section"])).size).toBe(views.length);
    expect(sent.filter(([e]) => e === "carousel_scroll")).toEqual([
      ["carousel_scroll", { section: "new" }],
    ]);
    expect(sent.filter(([e]) => e === "home_tab_select")).toEqual([
      ["home_tab_select", { block: "tours", key: "new" }],
    ]);

    // A click on a card (no scrolling) is a tour_card_click, not a carousel_scroll.
    const oneDay = await tourTab(page, "На 1 день", "Однодневные поездки");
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

    // Back from the tour: the same tab, restored without a home_tab_select.
    await page.goBack();
    await expect(toursBlock(page).getByRole("tab", { name: "На 1 день" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(
      toursBlock(page).getByRole("region", { name: "Однодневные поездки", exact: true }),
    ).toBeVisible();
    expect((await events()).filter(([e]) => e === "home_tab_select")).toEqual([
      ["home_tab_select", { block: "tours", key: "new" }],
      ["home_tab_select", { block: "tours", key: "one_day" }],
    ]);

    // «Смотреть все» opens the catalog with the chosen tab's filters and order.
    await open(page, "/");
    await tourTab(page, "Рядом с Бишкеком", "Рядом с Бишкеком");
    await toursBlock(page).getByRole("link", { name: "Смотреть все" }).click();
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

  test("home tabs: the cards and «Смотреть все» follow the tab; every tour is in the HTML; the pill slides", async ({
    page,
  }) => {
    // Every tab's tours are links in the server's HTML (the hidden tabs as plain links).
    const html = await (await page.request.get("/")).text();
    for (const slug of [
      "burana-day",
      "chon-kemin-horse",
      "ala-archa-hike",
      "bishkek-city-walk",
      "karakol-day",
    ]) {
      expect(html).toContain(`href="/tours/${slug}"`);
    }

    await open(page, "/");
    const tours = toursBlock(page);
    await tours.scrollIntoViewIfNeeded();
    const seeAll = tours.getByRole("link", { name: "Смотреть все" });
    await expect(seeAll).toHaveAttribute("href", "/tours?promoted=1&sort=rating");
    await expect(tours.locator("[role=tabpanel][hidden]")).toHaveCount(3);

    // The switch: the new panel crossfades in at once (no «out» phase), the block keeps its place.
    const phases = await recordPhases(page);
    const near = await tourTab(page, "Рядом с Бишкеком", "Рядом с Бишкеком");
    await expect(tours.getByRole("region", { name: "Рекомендуем", exact: true })).toHaveCount(0);
    await expect(near.getByRole("link").first()).toContainText("Конный тур в Чон-Кемин");
    await expect(seeAll).toHaveAttribute("href", /^\/tours\?region=.+&sort=rating$/);
    await expect.poll(phases).toEqual(["in", "idle"]);
    // The carousel starts from its first card.
    expect(await firstSlideX(near)).toBeLessThan(400);

    // The solid pill stands under the chosen tab.
    const chosen = tours.getByRole("tab", { name: "Рядом с Бишкеком" });
    const pill = tours.locator(".home-tabs-pill");
    await expect
      .poll(async () => {
        const [a, b] = [(await chosen.boundingBox())!, (await pill.boundingBox())!];
        return Math.abs(a.x - b.x) < 1 && Math.abs(a.width - b.width) < 1;
      })
      .toBe(true);
    await expect(pill).toHaveCSS("background-color", "oklch(0.483 0.069 200)");
    await expect(chosen).toHaveCSS("color", "oklch(1 0 0)");

    // Keyboard: arrows move between the tabs and choose them.
    await chosen.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(tours.getByRole("tab", { name: "На 1 день" })).toBeFocused();
    await expect(tours.getByRole("tab", { name: "На 1 день" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(tours.getByRole("region", { name: "Однодневные поездки" })).toBeVisible();
    await expect(seeAll).toHaveAttribute("href", "/tours?max_hours=24&sort=rating");
  });

  test("home: «Показать все направления» opens and closes the grid, by keyboard too", async ({
    page,
  }) => {
    const events = await captureEvents(page);
    await open(page, "/");
    const block = page.getByRole("region", { name: "Популярные направления" });
    await block.scrollIntoViewIfNeeded();
    const count = Number(sql(`select jsonb_array_length(public.get_home_feed()->'destinations')`));
    expect(count).toBeGreaterThan(4);
    // The first four; the rest are in the HTML but out of reach.
    await expect(block.getByRole("link")).toHaveCount(4);
    await expect(block.locator("a[href^='/tours?q=']")).toHaveCount(count);
    const button = block.locator("button[aria-controls]");
    await expect(button).toHaveText(`Показать все направления (${count})`);
    await expect(button).toHaveAttribute("aria-expanded", "false");
    const more = page.locator(`[id="${await button.getAttribute("aria-controls")}"]`);
    await expect(more).toHaveAttribute("aria-hidden", "true");

    await button.focus();
    await page.keyboard.press("Enter");
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(button).toHaveText("Свернуть");
    await expect(block.getByRole("link")).toHaveCount(count);
    await expect(more).not.toHaveAttribute("aria-hidden", "true");
    // The fifth tile can be reached with Tab now.
    await block.getByRole("link").nth(4).focus();
    await expect(block.getByRole("link").nth(4)).toBeFocused();

    await button.focus();
    await page.keyboard.press(" ");
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(block.getByRole("link")).toHaveCount(4);
    await expect(button).toBeInViewport();

    const sent = await events();
    expect(sent.filter(([e]) => e === "home_destinations_expand")).toEqual([
      ["home_destinations_expand", {}],
    ]);
    expect(
      sent.filter(([e, p]) => e === "carousel_view" && p["section"] === "destinations"),
    ).toEqual([["carousel_view", { section: "destinations", items_count: count }]]);
  });

  test("home tabs with reduced motion: the switch is instant", async ({ browser }) => {
    const context = await browser.newContext({ locale: "ru-RU", reducedMotion: "reduce" });
    const page = await context.newPage();
    await open(page, "/");
    const phases = await recordPhases(page);
    const tours = toursBlock(page);
    await tours.scrollIntoViewIfNeeded();
    await tours.getByRole("tab", { name: "Новые" }).click();
    // At once: the new carousel is there and the old one gone, without a fade.
    expect(
      await tours.evaluate(
        (el) =>
          el.querySelectorAll("[role=tabpanel]:not([hidden]) [aria-roledescription='carousel']")
            .length,
      ),
    ).toBe(1);
    await expect(tours.getByRole("region", { name: "Новые на Tourricon" })).toBeVisible();
    expect(await phases()).not.toContain("out");
    await expect(tours.locator(".home-tabs-pill")).toHaveCSS("transition-duration", "0s");
    await context.close();
  });

  test("mobile: a swipe moves the carousel, not the card photos", async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "touch swipes go through CDP");
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
      locale: "ru-RU",
    });
    const page = await context.newPage();
    await open(page, "/");
    const oneDay = await tourTab(page, "На 1 день", "Однодневные поездки");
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
