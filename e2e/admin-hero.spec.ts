import { expect, test } from "@playwright/test";
import { open, rpcFromPage, signIn, sql } from "./support/helpers";

// The home hero's title and subtitle in the admin panel (docs/home-hero.md);
// the background and the categories are «Главная страница»
// (living-home.spec.ts, home-hero.spec.ts). Saved slides of the earlier hero
// stay as they are.

const clearHero = () =>
  sql(
    `delete from public.home_hero_slides where true; delete from public.home_hero_settings where true;`,
  );

test.describe("Home hero titles in the admin panel", () => {
  test.beforeAll(clearHero);
  // Other specs see the site's own titles.
  test.afterAll(clearHero);

  test("an admin changes the title; both languages show it; saved slides are kept", async ({
    page,
  }) => {
    sql(`insert into public.home_hero_slides (key, sort_order, is_active, image_url, label_ru)
         values ('kept', 1, true, '/demo/kyrgyzstan.jpg', 'Слайд')`);
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/hero");
    await expect(page.getByRole("heading", { level: 1, name: "Главная: заголовок" })).toBeVisible();
    await expect(page.getByRole("link", { name: "«Главная страница»" })).toHaveAttribute(
      "href",
      "/admin/home",
    );

    await page.getByLabel("Заголовок (RU)", { exact: true }).fill("Горы зовут");
    await page.getByLabel("Подзаголовок (EN)", { exact: true }).fill("Mountains are calling");
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Сохранено. Главная уже показывает новую версию.")).toBeVisible();

    expect(sql(`select title_ru || '|' || subtitle_en from public.home_hero_settings`)).toBe(
      "Горы зовут|Mountains are calling",
    );
    expect(sql(`select string_agg(key || ':' || label_ru, ',') from public.home_hero_slides`)).toBe(
      "kept:Слайд",
    );
    expect(sql(`select count(*) from public.admin_audit_log where action = 'hero.update'`)).toBe(
      "1",
    );

    await open(page, "/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Горы зовут");
    await open(page, "/en");
    // No English title saved: the site's own; the English subtitle is there.
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tours in Kyrgyzstan");
    await expect(page.getByText("Mountains are calling")).toBeVisible();
  });

  test("only admins can open the editor or save the hero", async ({ page }) => {
    await signIn(page, "aigul@e2e.kg");
    await open(page, "/admin/hero");
    await expect(page.getByRole("heading", { name: "Главная: заголовок" })).toHaveCount(0);
    const res = await rpcFromPage(page, "admin_save_home_hero", { p_data: { slides: [] } });
    expect(String(res.body?.["message"])).toMatch(/^admin_only:/);
  });
});
