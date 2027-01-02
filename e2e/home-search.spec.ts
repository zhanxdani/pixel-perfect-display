import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { open } from "./support/helpers";

// The home page's search line (docs/search.md): hints that type themselves, a
// line that runs round the field, the compass button with the number of tours,
// the results under the field, the keyboard, reduced motion, phones and the
// other two languages. What a query means is tested in
// support/smart-search.test.mjs, the catalog's own search in catalog.spec.ts.

// Unsplash is not reachable from the test machine.
const photo = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));

async function openHome(page: Page, path = "/") {
  await page.route("https://images.unsplash.com/**", (route) =>
    route.fulfill({ body: photo, contentType: "image/jpeg" }),
  );
  await open(page, path);
}

const line = (page: Page) => page.getByRole("search");
const field = (page: Page) => line(page).getByRole("searchbox");
const hint = (page: Page) => page.getByTestId("search-hint");
const panel = (page: Page, name = "Результаты поиска") =>
  line(page).getByRole("region", { name, exact: true });
const button = (page: Page, name: string) => line(page).getByRole("button", { name, exact: true });
/** What is seen on the button: the phone's and the computer's words are both in it. */
const SEEN = { useInnerText: true } as const;
const rows = (page: Page) => panel(page).locator("a[href^='/tours/'] strong");
/** Where the compass's needle points, in whole degrees from the north (0–359). */
const needle = (page: Page) =>
  page.getByTestId("compass-needle").evaluate((el) => {
    const deg = Number(
      /rotate\((-?[\d.]+)deg\)/.exec((el as unknown as SVGElement).style.transform)![1],
    );
    return Math.round(((deg % 360) + 360) % 360);
  });
/** All degrees the needle has turned so far. */
const turned = (page: Page) =>
  page
    .getByTestId("compass-needle")
    .evaluate((el) =>
      Number(/rotate\((-?[\d.]+)deg\)/.exec((el as unknown as SVGElement).style.transform)![1]),
    );

/** Whether a click in the middle of the element meets it, and not something that lies over it. */
const reachable = (el: Locator) =>
  el.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const on = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!on && (node.contains(on) || on.contains(node));
  });

test.describe("the search line on a computer", () => {
  test("the hints type themselves, stop in the field and with the pause button", async ({
    page,
    request,
  }) => {
    // The first hint is in the server's page.
    const html = await (await request.get("/")).text();
    expect(html).toContain("На лошадях к Сон-Кулю");

    await openHome(page);
    await expect(field(page)).toHaveAccessibleName(
      "Куда поедем? Место, вид отдыха, срок или бюджет",
    );
    // One after another; the compass turns to each hint's place.
    await expect(hint(page)).toHaveText("На лошадях к Сон-Кулю");
    expect(await needle(page)).toBe(159);
    await expect(hint(page)).toHaveText("Рядом с Бишкеком на 1 день", { timeout: 10_000 });
    expect(await needle(page)).toBe(0);

    // In the field: the whole hint, still.
    await field(page).focus();
    const still = await hint(page).textContent();
    await page.waitForTimeout(2500);
    await expect(hint(page)).toHaveText(still!);
    await field(page).blur();

    await page.getByRole("button", { name: "Остановить подсказки" }).click();
    const paused = await hint(page).textContent();
    await page.waitForTimeout(2500);
    await expect(hint(page)).toHaveText(paused!);
    await page.getByRole("button", { name: "Включить подсказки" }).click();
    await expect(hint(page)).not.toHaveText(paused!);
  });

  test("the button is one colour; the outline runs round the field while it is used", async ({
    page,
  }) => {
    await openHome(page);
    const go = button(page, "Найти туры");
    await expect(go).toHaveCSS("background-image", "none");
    await expect(go).toHaveText("Найти", SEEN);
    const ring = page.getByTestId("search-ring");
    await expect(ring).toHaveCSS("stroke-dashoffset", "100px");
    await expect(ring).toHaveCSS("opacity", "0");
    await field(page).focus();
    await expect(ring).toHaveCSS("stroke-dashoffset", "0px");
    await expect(ring).toHaveCSS("opacity", "1");
    // Into the results: it stays. Out of the search: it goes.
    await panel(page).getByRole("button").first().focus();
    await expect(ring).toHaveCSS("stroke-dashoffset", "0px");
    await page.locator("header").getByRole("link", { name: "Войти" }).focus();
    await expect(ring).toHaveCSS("opacity", "0");
    await expect(panel(page)).toHaveCount(0);
  });

  test("typing: what was understood, the tours, their number on the button and the same number in the catalog", async ({
    page,
  }) => {
    await openHome(page);
    await field(page).click();
    // Nothing typed yet: what can be asked.
    await expect(panel(page)).toContainText("Можно спросить так");
    await expect(panel(page).getByRole("button")).toHaveCount(4);

    await field(page).fill("на лошадях до 10 000 сом");
    await expect(hint(page)).toBeHidden();
    await expect(panel(page)).toContainText("Ищем:");
    await expect(panel(page)).toContainText("Конные туры");
    await expect(panel(page)).toContainText("до 10 000 сом");
    await expect(rows(page)).toHaveText(["Конный тур в Чон-Кемин"]);
    await expect(panel(page)).toContainText("8 часов, 6 000 сом");
    await expect(line(page).getByRole("status")).toHaveText("1 тур");
    await expect(button(page, "Показать 1 тур")).toHaveText("1 тур", SEEN);

    await field(page).fill("на 1 день");
    const go = button(page, "Показать 5 туров");
    await expect(go).toHaveText("5 туров", SEEN);
    // Three of them here, the rest behind «Показать все».
    await expect(rows(page)).toHaveCount(3);
    await expect(panel(page).getByRole("link", { name: "Показать все 5 туров" })).toBeVisible();
    await go.click();
    await expect(page).toHaveURL((u) => u.pathname === "/tours");
    expect(new URL(page.url()).searchParams.get("q")).toBe("на 1 день");
    await expect(page.locator("#catalog-results")).toHaveText("5 туров");
  });

  test("the button with an empty field looks for the hint", async ({ page }) => {
    await openHome(page);
    await page.getByRole("button", { name: "Остановить подсказки" }).click();
    const before = await turned(page);
    await button(page, "Найти туры").click();
    await expect(field(page)).toHaveValue("На лошадях к Сон-Кулю");
    // The compass goes round (a whole turn, less the way to the place found), then the results.
    expect((await turned(page)) - before).toBeGreaterThan(180);
    await expect(panel(page)).toContainText("Точно таких нет, вот самые близкие");
    await expect(rows(page)).toHaveText(["Конный тур в Чон-Кемин", "Конный тур у Иссык-Куля"]);
    await expect(page).toHaveURL((u) => u.pathname === "/");

    // A second press opens the catalog with them.
    await button(page, "Найти туры").click();
    await expect(page).toHaveURL((u) => u.pathname === "/tours");
    expect(new URL(page.url()).searchParams.get("q")).toBe("На лошадях к Сон-Кулю");
  });

  test("the compass shows the place; a wrong keyboard is put right; nothing found — what can be asked", async ({
    page,
  }) => {
    await openHome(page);
    await field(page).click();
    await field(page).fill("rfhfrjk");
    await expect(panel(page)).toContainText("Исправили раскладку:");
    await expect(panel(page)).toContainText("Каракол");
    await expect(rows(page).first()).toHaveText("Каракол за один день");
    // No coordinates in the seed: the middle of the Issyk-Kul region.
    await expect.poll(() => needle(page)).toBe(97);

    await field(page).fill("жираф");
    await expect(panel(page)).toContainText("Таких туров нет. Можно спросить так");
    await button(page, "Найти туры").click();
    await page.waitForTimeout(900);
    await expect(page).toHaveURL((u) => u.pathname === "/");
    // A suggestion is a search of its own.
    await panel(page).getByRole("button", { name: "Рядом с Бишкеком на 1 день" }).click();
    await expect(field(page)).toHaveValue("Рядом с Бишкеком на 1 день");
    await expect(button(page, "Показать 4 тура")).toBeVisible();
    await expect(rows(page)).toHaveCount(3);
  });

  test("the keyboard: Enter, Escape, Tab; a click outside; «Очистить»; a tour of the list", async ({
    page,
  }) => {
    await openHome(page);
    await field(page).click();
    await page.keyboard.type("бурана");
    await expect(rows(page)).toHaveText(["Башня Бурана за один день"]);
    // Escape closes the results and keeps the text; typing opens them again.
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(field(page)).toHaveValue("бурана");
    await expect(field(page)).toBeFocused();
    await page.keyboard.press("Backspace");
    await expect(rows(page)).toHaveText(["Башня Бурана за один день"]);
    // «Очистить», the button, the results.
    await page.keyboard.press("Tab");
    await expect(button(page, "Очистить")).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(panel(page).getByRole("link").first()).toBeFocused();
    await page.mouse.click(1200, 300);
    await expect(panel(page)).toHaveCount(0);

    await button(page, "Очистить").click();
    await expect(field(page)).toHaveValue("");
    await expect(field(page)).toBeFocused();
    await expect(button(page, "Очистить")).toHaveCount(0);

    await field(page).fill("бурана");
    await rows(page).first().click();
    await expect(page).toHaveURL(/\/tours\/burana-day$/);

    await openHome(page);
    await field(page).fill("бурана");
    await field(page).press("Enter");
    await expect(page).toHaveURL((u) => u.pathname === "/tours");
  });

  for (const [width, height] of [
    [1366, 768],
    [1024, 768],
  ] as const)
    test(`everything under the field can be clicked, ${width} × ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openHome(page);
      await field(page).click();
      const suggestions = await panel(page).getByRole("button").all();
      expect(suggestions).toHaveLength(4);
      for (const el of suggestions) expect(await reachable(el)).toBe(true);
      await panel(page).getByRole("button", { name: "Лыжи в Караколе" }).click();
      await expect(field(page)).toHaveValue("Лыжи в Караколе");
      await field(page).fill("на 1 день");
      await expect(rows(page)).toHaveCount(3);
      for (const el of await panel(page).getByRole("link").all())
        expect(await reachable(el)).toBe(true);
    });

  test("text typed before the page has come alive stays, and the hint is not under it", async ({
    page,
  }) => {
    let release = () => {};
    const alive = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/*", async (route) => {
      if (route.request().resourceType() === "script") await alive;
      await route.fallback();
    });
    await page.route("https://images.unsplash.com/**", (route) =>
      route.fulfill({ body: photo, contentType: "image/jpeg" }),
    );
    await page.goto("/", { waitUntil: "commit" });
    await field(page).fill("бурана");
    await expect(hint(page)).toBeHidden();
    release();
    await expect(button(page, "Показать 1 тур")).toBeVisible({ timeout: 15_000 });
    await expect(field(page)).toHaveValue("бурана");
    await expect(hint(page)).toBeHidden();
  });

  test("a range of prices and «from 3 hours» are said as they were understood", async ({
    page,
  }) => {
    await openHome(page);
    await field(page).fill("от 3000 до 7000 сом");
    await expect(panel(page)).toContainText("3 000–7 000 сом");
    await field(page).fill("от 3 часов");
    await expect(panel(page)).toContainText("от 3 часов");
  });

  test("a press is taken back: Escape, a click outside", async ({ page }) => {
    await openHome(page);
    // The tours take their time: the press waits for them.
    await page.route("**/rest/v1/**", async (route) => {
      await new Promise((done) => setTimeout(done, 1500));
      await route.fallback();
    });
    const search = async () => {
      await field(page).fill("каракол");
      await field(page).press("Enter");
      await expect(page.getByTestId("compass-needle")).toHaveAttribute("data-busy", "true");
    };
    await search();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("compass-needle")).not.toHaveAttribute("data-busy", "true");
    await page.waitForTimeout(2500);
    await expect(page).toHaveURL((u) => u.pathname === "/");

    await openHome(page);
    await search();
    await page.mouse.click(1200, 300);
    await page.waitForTimeout(2500);
    await expect(page).toHaveURL((u) => u.pathname === "/");
    await expect(panel(page)).toHaveCount(0);
  });

  test("a suggestion chosen with the keyboard: the focus is in the field, Escape closes", async ({
    page,
  }) => {
    await openHome(page);
    await field(page).click();
    await panel(page).getByRole("button", { name: "Рядом с Бишкеком на 1 день" }).focus();
    await page.keyboard.press("Enter");
    await expect(rows(page)).toHaveCount(3);
    await expect(field(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
  });

  test("the tours cannot be loaded: the button still opens the catalog, which says so", async ({
    page,
  }) => {
    await openHome(page);
    await page.route("**/rest/v1/**", (route) =>
      route.fulfill({ status: 400, json: { message: "no" } }),
    );
    await field(page).fill("каракол");
    await field(page).press("Enter");
    await expect(page).toHaveURL((u) => u.pathname === "/tours");
    expect(new URL(page.url()).searchParams.get("q")).toBe("каракол");
    await expect(page.getByRole("button", { name: "Повторить" })).toBeVisible({ timeout: 20_000 });
  });

  test("only the list of places cannot be loaded: the search does without it", async ({ page }) => {
    await openHome(page);
    await page.route("**/rest/v1/locations?**", (route) => route.abort());
    await field(page).fill("бурана");
    await expect(rows(page)).toHaveText(["Башня Бурана за один день"], { timeout: 6000 });
  });

  test("reduced motion: the hint and the compass stand still, nothing to pause", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: "ru-RU",
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    await openHome(page);
    await page.waitForTimeout(3000);
    await expect(hint(page)).toHaveText("На лошадях к Сон-Кулю");
    await expect(page.getByRole("button", { name: "Остановить подсказки" })).toHaveCount(0);
    await expect(page.getByTestId("compass-needle")).toHaveCSS("transition-duration", "0s");
    await field(page).focus();
    await expect(page.getByTestId("search-ring")).toHaveCSS("transition-duration", "0s");
    await expect(page.getByTestId("search-ring")).toHaveCSS("opacity", "1");
    await context.close();
  });
});

for (const width of [390, 360]) {
  test(`the search line on a phone, ${width} px: the field goes up, the results are on top and fit`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width, height: 740 },
      isMobile: true,
      hasTouch: true,
      locale: "ru-RU",
    });
    const page = await context.newPage();
    await openHome(page);
    await field(page).tap();
    // Room for the keyboard: the field right under the header.
    const top = () => field(page).evaluate((el) => el.getBoundingClientRect().top);
    await expect.poll(top).toBeLessThan(110);
    expect(await top()).toBeGreaterThan(63);
    await field(page).fill("на 1 день");
    await expect(rows(page)).toHaveCount(3);
    // Only the number fits on the button.
    const go = button(page, "Показать 5 туров");
    await expect(go).toHaveText("5", SEEN);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
    // Every row and the last link are above whatever follows the hero.
    const all = panel(page).getByRole("link", { name: "Показать все 5 туров" });
    for (const el of [rows(page).first(), rows(page).last(), all]) {
      await el.scrollIntoViewIfNeeded();
      expect(await reachable(el)).toBe(true);
    }
    for (const el of await panel(page).getByRole("link").all())
      expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await all.tap();
    await expect(page).toHaveURL((u) => u.pathname === "/tours");
    await context.close();
  });
}

for (const x of [
  {
    path: "/en",
    hint: "Horse riding to Son-Kul",
    query: "horse under 10000",
    go: "Show 1 tour",
    results: "Search results",
    chip: "up to 10,000 som",
  },
  {
    path: "/ky",
    hint: "Соң-Көлгө атчан",
    query: "атчан 10000 сомго чейин",
    go: "1 тур көрсөтүү",
    results: "Издөөнүн жыйынтыгы",
    chip: "10 000 сомго чейин",
  },
]) {
  test(`the search line, ${x.path}: hints, the results and the catalog in the language`, async ({
    page,
  }) => {
    await openHome(page, x.path);
    await expect(hint(page)).toHaveText(x.hint);
    await field(page).fill(x.query);
    await expect(button(page, x.go)).toBeVisible();
    await expect(panel(page, x.results)).toContainText(x.chip);
    await button(page, x.go).click();
    await expect(page).toHaveURL((u) => u.pathname === `${x.path}/tours`);
    await expect(page.locator(`main section ul li a[href^='${x.path}/tours/'] h3`)).toHaveCount(1);
  });
}

test("a price in dollars: in som by the day's rate, with the sum as it was asked", async ({
  page,
}) => {
  await openHome(page, "/en");
  await field(page).fill("Ala-Archa under $50");
  const results = panel(page, "Search results");
  await expect(results).toContainText("up to 4,400 som ($50)");
  await expect(results.getByRole("link").first()).toContainText("2,500 som ≈ $29");
  await field(page).fill("under 1000 dollars");
  await expect(results).toContainText("up to 87,500 som ($1,000)");
  await expect(results).not.toContainText("Keyboard layout corrected");
  await expect(results.getByRole("link").first()).toBeVisible();
});

test("the rates do not come: the sum in dollars is left out, the rest of the query works", async ({
  page,
}) => {
  await page.route("**/api/rates", (route) => route.fulfill({ status: 503 }));
  await openHome(page, "/en");
  await field(page).fill("Ala-Archa under $1");
  const results = panel(page, "Search results");
  await expect(results.getByRole("link").first()).toContainText("2,500 som");
  await expect(results).not.toContainText("$1");
});

test("English: the server is asked once the typing stops, not at every letter", async ({
  page,
}) => {
  await openHome(page, "/en");
  let asked = 0;
  page.on("request", (r) => {
    if (r.url().includes("/rpc/search_tours")) asked++;
  });
  // The reference data first: the server is not asked before it is here.
  await field(page).fill("horse");
  await expect.poll(() => asked).toBe(1);
  await field(page).pressSequentially(" riding tours", { delay: 40 });
  await expect(panel(page, "Search results").getByRole("link").first()).toBeVisible();
  await page.waitForTimeout(600);
  expect(asked).toBeLessThanOrEqual(3);
});
