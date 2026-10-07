import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { open, rpcFromPage, signIn, sql } from "./support/helpers";

// The home hero edited in the admin panel (docs/home-hero.md): titles,
// photo timing, up to 5 slides with uploaded photos; the home page in both
// languages shows them and the photos change by themselves.

const photo = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));

async function photosOk(page: Page) {
  // Unsplash (built-in moods) and uploaded files (the storage emulator keeps none).
  await page.route("https://images.unsplash.com/**", (r) =>
    r.fulfill({ body: photo, contentType: "image/jpeg" }),
  );
  await page.route("**/storage/v1/object/public/site-media/**", (r) =>
    r.fulfill({ body: photo, contentType: "image/jpeg" }),
  );
}

const clearHero = () =>
  sql(`delete from public.home_hero_slides; delete from public.home_hero_settings;`);

test.describe("Home hero in the admin panel", () => {
  test.beforeAll(clearHero);
  // Other specs see the built-in hero.
  test.afterAll(clearHero);

  test("an admin edits the hero; the home page shows it and rotates the photos", async ({
    page,
  }) => {
    await photosOk(page);
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/hero");
    await expect(page.getByRole("heading", { level: 1, name: "Главная: Hero" })).toBeVisible();
    await expect(page.getByText("Сейчас на сайте стандартный Hero")).toBeVisible();
    // The form starts from the built-in moods.
    await expect(page.getByRole("group", { name: /^Слайд \d$/ })).toHaveCount(4);
    await expect(
      page.getByRole("group", { name: "Слайд 1" }).getByLabel("Название (RU)", { exact: true }),
    ).toHaveValue("Горы");

    await page.getByLabel("Заголовок (RU)", { exact: true }).fill("Горы зовут");
    await page.getByLabel("Смена фото, секунд").fill("3");

    // A fifth slide with an uploaded photo; then no more can be added.
    await page.getByRole("button", { name: "Добавить слайд" }).click();
    const fifth = page.getByRole("group", { name: "Слайд 5" });
    await fifth.locator("input[type=file]").setInputFiles({
      name: "canyon.jpg",
      mimeType: "image/jpeg",
      buffer: photo,
    });
    await expect(fifth.getByLabel("Или ссылка на фото")).toHaveValue(
      /\/storage\/v1\/object\/public\/site-media\/hero\/.+\.(webp|jpg)$/,
    );
    await expect(page.getByRole("button", { name: "Добавить слайд" })).toBeDisabled();

    // Without a button label the form says which slide is wrong.
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Слайд 5: укажите название кнопки")).toBeVisible();

    await fifth.getByLabel("Название (RU)", { exact: true }).fill("Каньоны");
    await fifth.getByLabel("Подпись (RU)").fill("Красные скалы");
    await fifth.getByLabel("Поиск", { exact: true }).fill("Сказка");
    // The fifth slide goes first; the second (Озёра) is hidden.
    await fifth.getByRole("button", { name: "Выше" }).click();
    await page
      .getByRole("group", { name: "Слайд 4" })
      .getByRole("button", { name: "Выше" })
      .click();
    await page
      .getByRole("group", { name: "Слайд 3" })
      .getByRole("button", { name: "Выше" })
      .click();
    await page
      .getByRole("group", { name: "Слайд 2" })
      .getByRole("button", { name: "Выше" })
      .click();
    await expect(
      page.getByRole("group", { name: "Слайд 1" }).getByLabel("Название (RU)", { exact: true }),
    ).toHaveValue("Каньоны");
    await page.getByRole("group", { name: "Слайд 3" }).getByLabel("Показывать").uncheck();
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Сохранено. Главная уже показывает новую версию.")).toBeVisible();

    expect(
      sql(
        `select string_agg(label_ru || ':' || is_active, ',' order by sort_order) from public.home_hero_slides`,
      ),
    ).toBe("Каньоны:true,Горы:true,Озёра:false,Кочевая жизнь:true,Один день:true");
    expect(sql(`select title_ru || ' ' || autoplay_seconds from public.home_hero_settings`)).toBe(
      "Горы зовут 3",
    );
    expect(sql(`select count(*) from public.admin_audit_log where action = 'hero.update'`)).toBe(
      "1",
    );

    // The home page: the new title, 4 shown slides in order, rotating by themselves.
    await open(page, "/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Горы зовут");
    const moods = page.getByRole("group", { name: "Настроение поездки" }).getByRole("button");
    await expect(moods).toHaveText([/Каньоны/, /Горы/, /Кочевая жизнь/, /Один день/]);
    await expect(moods.nth(0)).toHaveAttribute("aria-pressed", "true");
    await expect(moods.nth(1)).toHaveAttribute("aria-pressed", "true", { timeout: 6000 });
    await expect(moods.nth(2)).toHaveAttribute("aria-pressed", "true", { timeout: 6000 });

    // The slide's button opens the catalog with its search.
    await moods.nth(0).click();
    await expect(page).toHaveURL(/\/tours\?q=/);
    expect(new URL(page.url()).searchParams.get("q")).toBe("Сказка");

    // English: the default English title, the Russian label where no English one is given.
    await open(page, "/en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tours in Kyrgyzstan");
    await expect(
      page.getByRole("group", { name: "Trip mood" }).getByRole("button").first(),
    ).toContainText("Каньоны");
    await expect(
      page.getByRole("group", { name: "Trip mood" }).getByRole("button").nth(1),
    ).toContainText("Mountains");

    // Opening the editor again shows what is saved.
    await open(page, "/admin/hero");
    await expect(page.getByText("Сейчас на сайте стандартный Hero")).toHaveCount(0);
    await expect(page.getByRole("group", { name: /^Слайд \d$/ })).toHaveCount(5);
    await expect(page.getByLabel("Заголовок (RU)", { exact: true })).toHaveValue("Горы зовут");
  });

  test("only admins can open the editor or save the hero", async ({ page }) => {
    await signIn(page, "aigul@e2e.kg");
    await open(page, "/admin/hero");
    await expect(page.getByRole("heading", { name: "Главная: Hero" })).toHaveCount(0);
    const res = await rpcFromPage(page, "admin_save_home_hero", { p_data: { slides: [] } });
    expect(String(res.body?.["message"])).toMatch(/^admin_only:/);
  });
});
