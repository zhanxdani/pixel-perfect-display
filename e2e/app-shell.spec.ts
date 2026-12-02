import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, completeProfileSql, open, signIn, sql } from "./support/helpers";

// The bottom tab bar on a phone (docs/app-shell.md): both modes, the active
// tab, badges, the compact header, layers that hide the bar, the mode sheet.

const TOURIST = {
  id: "e9a00000-0000-0000-0000-000000000001",
  email: "tabbar-tourist@e2e.kg",
  name: "Асель",
};
const ORGANIZER = {
  id: "e9a00000-0000-0000-0000-000000000002",
  email: "tabbar-organizer@e2e.kg",
  name: "Тимур",
};
const ORG_PROFILE = "e9a00000-0000-0000-0000-0000000000a1";
const ORG_TOUR = "e9a00000-0000-0000-0000-0000000000b1";
const TRIP = "e9a00000-0000-0000-0000-0000000000c1";
const REQUEST = "e9a00000-0000-0000-0000-0000000000c2";

test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

const tabBar = (page: Page) => page.getByRole("navigation", { name: "Основная навигация" });
const tab = (page: Page, name: string | RegExp) => tabBar(page).getByRole("link", { name });

/** The tabs, in order, by their accessible names. */
async function expectTabs(page: Page, names: (string | RegExp)[]) {
  const links = tabBar(page).getByRole("link");
  await expect(links).toHaveCount(names.length);
  for (const [i, name] of names.entries()) await expect(links.nth(i)).toHaveAccessibleName(name);
}

/** Holds the pointer on «Профиль» for longer than the long press. */
async function longPressProfile(page: Page) {
  const box = await tab(page, /^Профиль/).boundingBox();
  if (!box) throw new Error("no «Профиль» tab");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
}

test.describe("App shell: the bottom tab bar", () => {
  test.beforeAll(() => {
    sql(`
      insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at)
      values
        ('${TOURIST.id}', '${TOURIST.email}', '${PASSWORD}', '{"name": "${TOURIST.name}"}', now()),
        ('${ORGANIZER.id}', '${ORGANIZER.email}', '${PASSWORD}', '{"name": "${ORGANIZER.name}"}', now());
      insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
      values ('${ORG_PROFILE}', '${ORGANIZER.id}', 'Тимур Тур', 'individual',
        'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 700 800');
      update public.profiles set active_mode = 'organizer' where id = '${ORGANIZER.id}';
      insert into public.tours (id, organizer_id, slug, title, short_description, price_kgs,
        duration_hours, max_participants, format, status, published_at)
      values ('${ORG_TOUR}', '${ORG_PROFILE}', 'tabbar-tour', 'Тур для панели', 'Короткое описание.',
        3000, 8, 8, 'group', 'published', now());
      insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status)
      values
        ('${TRIP}', 'e5000000-0000-0000-0000-000000000001', '${TOURIST.id}', '${TOURIST.name}',
          '+996 555 111 222', current_date + 20, 'new'),
        ('${REQUEST}', '${ORG_TOUR}', '${TOURIST.id}', '${TOURIST.name}',
          '+996 555 111 222', current_date + 25, 'new');
    `);
  });

  test.afterAll(() => {
    sql(`
      delete from public.booking_status_history where booking_id in ('${TRIP}', '${REQUEST}');
      delete from public.bookings where id in ('${TRIP}', '${REQUEST}');
      delete from public.tours where id = '${ORG_TOUR}';
      delete from public.organizer_profiles where id = '${ORG_PROFILE}';
      delete from auth.users where id in ('${TOURIST.id}', '${ORGANIZER.id}');
    `);
  });

  test("traveller: tabs, header, layers, scroll, the «Поездки» badge", async ({ page }) => {
    await signIn(page, TOURIST.email);

    await test.step("home: five tabs, «Главная» active, no burger, room for the bar", async () => {
      await open(page, "/");
      await expect(tabBar(page)).toBeVisible();
      await expectTabs(page, ["Главная", "Поиск", "Поездки", "Конкурсы", "Профиль"]);
      await expect(tab(page, "Главная")).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("button", { name: "Открыть меню" })).toHaveCount(0);
      await expect(page.locator("html")).toHaveClass(/has-tabbar/);
      const padding = await page.evaluate(() => getComputedStyle(document.body).paddingBottom);
      expect(padding).toBe("88px");
      // The bar floats 12px above the bottom edge, 64px tall.
      const box = (await tabBar(page).boundingBox())!;
      expect(Math.round(box.height)).toBe(64);
      expect(Math.round(812 - box.y - box.height)).toBe(12);
    });

    await test.step("«Поиск» → the catalog; a tour page keeps «Поиск» and gets a back arrow", async () => {
      await tab(page, "Поиск").click();
      await expect(page).toHaveURL(/\/tours$/);
      await expect(tab(page, "Поиск")).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("button", { name: "Назад" })).toHaveCount(0);

      await open(page, "/tours/chon-kemin-horse");
      await expect(tab(page, "Поиск")).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("button", { name: "Назад" })).toBeVisible();
      await expect(page.getByRole("banner")).toContainText("Конный тур в Чон-Кемин");
    });

    await test.step("the photo lightbox hides the bar; closing brings it back", async () => {
      await page.getByRole("button", { name: "Фото 1" }).first().click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.locator(".app-tabbar")).toHaveAttribute("data-hidden", "true");
      await expect(tabBar(page)).toBeHidden();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(tabBar(page)).toBeVisible();
    });

    await test.step("tapping the active tab scrolls to the top; a tab keeps its scroll", async () => {
      await tab(page, "Поиск").click();
      await expect(page).toHaveURL(/\/tours$/);
      // A move inside the app: networkidle is already there, so wait for the catalog
      // itself and for the router to put it at the top, then scroll.
      await expect(
        page.getByRole("heading", { level: 1, name: "Туры по Кыргызстану и за рубеж" }),
      ).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" }));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);

      await tab(page, "Конкурсы").click();
      await expect(page).toHaveURL(/\/contests$/);
      await tab(page, "Поиск").click();
      await expect(page).toHaveURL(/\/tours$/);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);

      await tab(page, "Поиск").click();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    });

    await test.step("«Поездки» shows answered bookings until the page is opened", async () => {
      await open(page, "/");
      await expect(tab(page, "Поездки")).toHaveAccessibleName("Поездки");
      sql(
        `update public.bookings set status = 'accepted', status_changed_at = now() + interval '1 second' where id = '${TRIP}'`,
      );
      await page.reload();
      await expect(tab(page, "Поездки")).toHaveAccessibleName("Поездки, обновлений: 1");
      await expect(tab(page, "Поездки").locator(".app-tab-badge")).toHaveText("1");

      await tab(page, "Поездки").click();
      await expect(page).toHaveURL(/\/account\/bookings$/);
      await expect(tab(page, "Поездки")).toHaveAttribute("aria-current", "page");
      // Only one tab is current, though /account/bookings is also inside «Профиль» (/account).
      await expect(tabBar(page).locator('[aria-current="page"]')).toHaveCount(1);
      await expect(tab(page, "Поездки")).toHaveAccessibleName("Поездки");
    });

    await test.step("«Профиль»: the account's two sides and the sections (ProfileHub)", async () => {
      await tab(page, "Профиль").click();
      await expect(page).toHaveURL(/\/account$/);
      const hub = page.getByTestId("profile-hub");
      await expect(hub.getByRole("link", { name: "Завершённые туры" })).toBeVisible();
      await expect(hub.getByRole("link", { name: /^Стать организатором/ })).toBeVisible();
      // «Выйти» is in «Настройки» now.
      await expect(hub.getByRole("button", { name: "Выйти" })).toHaveCount(0);
      await expect(page.getByRole("navigation", { name: "Разделы кабинета" })).toBeHidden();

      await hub.getByRole("link", { name: "Мои отзывы" }).click();
      await expect(page).toHaveURL(/\/account\/reviews$/);
      await expect(page.getByRole("banner")).toContainText("Мои отзывы");
      await expect(tab(page, "Профиль")).toHaveAttribute("aria-current", "page");
      await page.getByRole("button", { name: "Назад" }).click();
      await expect(page).toHaveURL(/\/account$/);
    });

    await test.step("no bar on the organizer onboarding, nor on wide screens", async () => {
      await open(page, "/organizer/onboarding");
      await expect(tabBar(page)).toHaveCount(0);
      await expect(page.locator("html")).not.toHaveClass(/has-tabbar/);

      await open(page, "/");
      await page.setViewportSize({ width: 1280, height: 900 });
      await expect(tabBar(page)).toBeHidden();
      expect(await page.evaluate(() => getComputedStyle(document.body).paddingBottom)).toBe("0px");
      await page.setViewportSize({ width: 375, height: 812 });
    });

    await test.step("English pages keep English tabs and links", async () => {
      await open(page, "/en/tours");
      await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
      const explore = page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", {
        name: "Explore",
      });
      await expect(explore).toHaveAttribute("aria-current", "page");
      await expect(explore).toHaveAttribute("href", "/en/tours");
    });
  });

  test("organizer: the organizer set, the requests badge, switching sides in «Профиль»", async ({
    page,
  }) => {
    await signIn(page, ORGANIZER.email);

    await test.step("the organizer set with «Заявки» counting new bookings", async () => {
      await open(page, "/organizer");
      await expectTabs(page, ["Сводка", "Туры", /^Заявки/, "Отзывы", "Профиль"]);
      await expect(tab(page, "Сводка")).toHaveAttribute("aria-current", "page");
      await expect(tab(page, /^Заявки/)).toHaveAccessibleName("Заявки, новых: 1");
      // The old fixed cabinet navigation is gone: one bottom navigation.
      await expect(page.getByRole("navigation", { name: "Разделы кабинета" })).toBeHidden();
    });

    await test.step("«Профиль» → the two sides; the operator's form and «Тарифы» stay under it", async () => {
      await tab(page, /^Профиль/).click();
      await expect(page).toHaveURL(/\/account$/);
      const hub = page.getByTestId("profile-hub");
      await expect(hub.locator('[aria-current="true"]')).toContainText("Организатор");
      await hub.getByRole("link", { name: "Профиль организатора" }).click();
      await expect(page).toHaveURL(/\/organizer\/profile$/);
      await expect(tab(page, /^Профиль/)).toHaveAttribute("aria-current", "page");
      await page.getByRole("button", { name: "Назад" }).click();
      await expect(page).toHaveURL(/\/account$/);

      await hub.getByRole("link", { name: "Настройки" }).click();
      await expect(page).toHaveURL(/\/account\/settings$/);
      await page.getByTestId("settings-plan").click();
      await expect(page).toHaveURL(/\/organizer\/plan$/);
      await expect(tab(page, /^Профиль/)).toHaveAttribute("aria-current", "page");
      await expect(tabBar(page).locator('[aria-current="page"]')).toHaveCount(1);
      await expect(page.getByRole("banner")).toContainText("Тариф");
    });

    await test.step("no mode sheet on a long press any more", async () => {
      await longPressProfile(page);
      await expect(page.getByRole("menu", { name: "Режим" })).toHaveCount(0);
      await expect(page).toHaveURL(/\/account$/);
    });

    await test.step("the «Путешественник» card → traveller tabs, still on «Профиль»", async () => {
      const hub = page.getByTestId("profile-hub");
      await hub.getByRole("button", { name: /^Путешественник/ }).click();
      await expect(tab(page, "Главная")).toBeVisible();
      await expect(page).toHaveURL(/\/account$/);
      await expect(tab(page, "Профиль")).toHaveAttribute("aria-current", "page");
      await expect(hub.locator('[aria-current="true"]')).toContainText("Путешественник");
      expect(sql(`select active_mode from public.profiles where id = '${ORGANIZER.id}'`)).toBe(
        "tourist",
      );
    });

    await test.step("and back with the «Организатор» card → «Сводка» in the bar", async () => {
      await page
        .getByTestId("profile-hub")
        .getByRole("button", { name: /^Организатор/ })
        .click();
      await expect(tab(page, "Сводка")).toBeVisible();
      await expect(page).toHaveURL(/\/account$/);
    });

    await test.step("the tour wizard has no bar", async () => {
      // A new tour needs a complete profile (else «Расскажите о себе», which has the bar).
      completeProfileSql(ORGANIZER.email, "tabbar_organizer");
      await open(page, "/organizer/tours/new");
      await expect(page.getByRole("heading", { level: 1, name: "Новый тур" })).toBeVisible();
      await expect(tabBar(page)).toHaveCount(0);
    });
  });

  test("phone header like an app: the menu on the left, the logo in the middle, the language on the right", async ({
    page,
  }) => {
    const header = page.getByRole("banner");
    const logo = header.getByRole("link", { name: "Tourricon", exact: true });
    const language = header.getByRole("button", { name: /^Язык:/ });
    // How far the logo's middle is from the screen's (375 px wide).
    const offCentre = async () => {
      const b = (await logo.boundingBox())!;
      return Math.abs(b.x + b.width / 2 - 375 / 2);
    };

    // A guest: the burger at the left edge, the logo in the middle, the language at the right edge.
    for (const path of ["/", "/tours"]) {
      await open(page, path);
      const menu = (await header.getByRole("button", { name: "Открыть меню" }).boundingBox())!;
      expect(Math.round(menu.x)).toBe(20);
      await expect(logo).toHaveCount(1);
      expect(await offCentre()).toBeLessThanOrEqual(1);
      const lang = (await language.boundingBox())!;
      expect(Math.round(lang.x + lang.width)).toBe(375 - 20);
      expect(menu.x + menu.width).toBeLessThan((await logo.boundingBox())!.x);
    }
    // The menu still opens under the header.
    await header.getByRole("button", { name: "Открыть меню" }).click();
    await expect(header.getByRole("link", { name: "Войти" })).toBeVisible();
    await header.getByRole("button", { name: "Закрыть меню" }).click();

    // Signed in: no burger (the tab bar replaces it), the logo stays in the middle.
    await signIn(page, TOURIST.email);
    await open(page, "/tours");
    await expect(header.getByRole("button", { name: "Открыть меню" })).toHaveCount(0);
    expect(await offCentre()).toBeLessThanOrEqual(1);
    const lang = (await language.boundingBox())!;
    expect(Math.round(lang.x + lang.width)).toBe(375 - 20);

    // A nested page: «Назад» and the screen's title instead of the logo.
    await open(page, "/tours/chon-kemin-horse");
    await expect(header.getByRole("button", { name: "Назад" })).toBeVisible();
    await expect(logo).toBeHidden();
  });
});

// A dialog taller than the phone's screen (src/components/ui/dialog.tsx): it
// fits the screen and its body scrolls, the cross stays in sight and closes it.
// «Telegram на Tourricon» is the tallest one a traveller can open.
for (const viewport of [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
]) {
  test.describe(`App shell: a tall dialog at ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport });

    test("«Telegram на Tourricon» fits the screen, scrolls to the last step, the cross closes it", async ({
      page,
    }) => {
      await signIn(page, "nurbek@e2e.kg");
      await open(page, "/account/profile#telegram");
      await page.getByRole("button", { name: "Как это работает" }).click();
      const dialog = page.getByRole("dialog", { name: "Telegram на Tourricon" });
      await expect(dialog).toBeVisible();
      // The opening zoom changes the box: measure after it.
      await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      const box = (await dialog.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);

      const title = dialog.getByRole("heading", { name: "Telegram на Tourricon" });
      const close = dialog.getByRole("button", { name: "Close" });
      await expect(title).toBeInViewport({ ratio: 1 });
      await expect(close).toBeInViewport({ ratio: 1 });

      // The end of the body is reached by scrolling inside the dialog; the title and the cross stay.
      const privacy = dialog.getByText("Бот видит только ваш Telegram id, имя и никнейм.");
      await privacy.scrollIntoViewIfNeeded();
      await expect(privacy).toBeInViewport({ ratio: 1 });
      await expect(dialog.getByText("Готово", { exact: true })).toBeInViewport({ ratio: 1 });
      await expect(title).toBeInViewport({ ratio: 1 });
      await expect(close).toBeInViewport({ ratio: 1 });

      await close.click();
      await expect(dialog).toBeHidden();
    });
  });
}
