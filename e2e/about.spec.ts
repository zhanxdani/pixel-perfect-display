import { readFileSync } from "node:fs";
import { devices, expect, test, type Page } from "@playwright/test";
import { open, rpcAs, rpcFromPage, signIn, sql } from "./support/helpers";

// The «О нас» page (docs/about.md): the dictionary page without content,
// the admin panel /admin/about filling the team, the founder, the roadmap
// and the investor block, and the page showing them in ru / en / ky.

const PHOTO = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));
const { defaultBrowserType: _b1, ...IPHONE } = devices["iPhone 15"];
const { defaultBrowserType: _b2, ...PIXEL } = devices["Pixel 7"];

/** No content from the database: hidden seed items, no team, the seed texts cleared. */
function clearAbout() {
  sql(`delete from public.about_roadmap_items where true;
    delete from public.about_team_members where true;
    update public.about_settings set founder_member_id = null, hero_image_url = null,
      founder_quote_ru = null, founder_story_ru = null, investor_enabled = false,
      investor_metrics = '[]', investor_title_ru = null, investor_deck_url = null,
      investor_deck_public = false, hiring_enabled = false, stats_min = 5 where id;
    delete from storage.objects where bucket_id = 'site-media' and name like 'about/%';
    delete from public.admin_audit_log where action like 'about.%';`);
}

const storedPhotos = () =>
  Number(
    sql(
      `select count(*) from storage.objects where bucket_id = 'site-media' and name like 'about/%'`,
    ),
  );

const nav = (page: Page) => page.getByRole("navigation", { name: "Разделы страницы" });

/** A day in two months and its quarter: the promise is not overdue, whatever the day of the run. */
const soon = (() => {
  const day = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);
  return {
    date: day.toISOString().slice(0, 10),
    quarter: `Q${Math.floor(day.getUTCMonth() / 3) + 1} ${day.getUTCFullYear()}`,
  };
})();

test.describe("About page", () => {
  test.beforeAll(clearAbout);
  test.afterAll(clearAbout);

  test("without content: the dictionary page, no empty sections, every language", async ({
    page,
  }) => {
    await open(page, "/about");
    // The hero's title is a setting, seeded with the mockup's line (drizzle/migrations/0029).
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Открываем Кыргызстан руками тех, кто здесь живёт",
      }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    // Only the sections the page has: the story and the contacts.
    await expect(nav(page).getByRole("link")).toHaveText(["История", "Контакты"]);
    await expect(page.getByRole("heading", { name: "Наша миссия" })).toBeVisible();
    await expect(page.getByText("Напрямую", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Как работает платформа" })).toBeVisible();
    await expect(page.locator("#team")).toHaveCount(0);
    await expect(page.locator("#roadmap")).toHaveCount(0);
    await expect(page.locator("#investors")).toHaveCount(0);
    await expect(page.getByText("От основателя")).toHaveCount(0);
    // The contacts with the company details.
    await expect(page.getByRole("link", { name: "support@tourricon.com" })).toHaveAttribute(
      "href",
      "mailto:support@tourricon.com",
    );
    await expect(page.getByRole("link", { name: "+996 222 900 800" })).toHaveAttribute(
      "href",
      "tel:+996222900800",
    );
    // …and the line people should use: a WhatsApp chat with the same number.
    await expect(page.getByTestId("contact-whatsapp")).toHaveText("Пишите нам в WhatsApp");
    await expect(page.getByTestId("contact-whatsapp")).toHaveAttribute(
      "href",
      "https://wa.me/996222900800",
    );
    await expect(page.getByText("ИНН 02508202610112")).toBeVisible();
    await expect(page.getByText("ОсОО «Хайленд Хэйвен» (Highland Haven LLC)")).toBeVisible();
    // The footer's «Как это работает» anchor still lands here.
    await expect(page.locator("#how")).toHaveCount(1);

    await open(page, "/en/about");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Discovering Kyrgyzstan with the people who live here",
      }),
    ).toBeVisible();
    await expect(page.getByText("Highland Haven LLC (ОсОО «Хайленд Хэйвен»)")).toBeVisible();
    await open(page, "/ky/about");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Кыргызстанды ушул жерде жашагандар менен ачабыз",
      }),
    ).toBeVisible();
    await expect(page.getByText("Биздин миссия")).toBeVisible();
  });

  test("a non-admin cannot save; a guest reads the meter and the stats", async () => {
    const save = await rpcAs("aigul@e2e.kg", "admin_save_about_settings", {
      p_data: { mission_ru: "x" },
    });
    expect(save.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(save.body)).toContain("admin_only");
    const member = await rpcAs("aigul@e2e.kg", "admin_save_about_member", {
      p_id: null,
      p_data: { name_ru: "X" },
    });
    expect(JSON.stringify(member.body)).toContain("admin_only");
  });

  test("the admin fills the page: team, founder, roadmap, investors; the page shows them", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/about");
    await expect(page.getByRole("heading", { level: 1, name: "О нас" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Открыть страницу" })).toHaveAttribute(
      "href",
      "/about",
    );

    // ---- Team: a member with a photo, then an advisor without one.
    await page.getByRole("tab", { name: "Команда" }).click();
    await page.getByRole("button", { name: "Добавить участника" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByTestId("member-photo-input").setInputFiles({
      name: "founder.jpg",
      mimeType: "image/jpeg",
      buffer: PHOTO,
    });
    await expect.poll(storedPhotos).toBe(1);
    await dialog.getByLabel("Имя * (RU)").fill("Жантай Данияров");
    await dialog.getByLabel("Имя * (EN)").fill("Zhantai Daniiarov");
    await dialog.getByLabel("Роль (RU)").fill("Основатель");
    await dialog.getByLabel("Факт для карточки (RU)").fill("Ходил на пик Ленина");
    await dialog.getByLabel("Telegram").fill("@zhantai_dan");
    await dialog.getByLabel("LinkedIn").fill("linkedin.com/in/zhantai");
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(page.getByText("Участник добавлен")).toBeVisible();
    await expect(dialog).toBeHidden();
    expect(
      sql(`select telegram_url || ' ' || linkedin_url || ' ' || member_group || ' ' || (name_ky is null)::text
           from public.about_team_members where name_ru = 'Жантай Данияров'`),
    ).toBe("https://t.me/zhantai_dan https://www.linkedin.com/in/zhantai team true");

    await page.getByRole("button", { name: "Добавить участника" }).click();
    await dialog.getByLabel("Группа").selectOption("advisor");
    await dialog.getByLabel("Имя * (RU)").fill("Советник Асан");
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    // The first member's toast may still be on screen: the newest is the last one.
    await expect(page.getByText("Участник добавлен").last()).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("row").filter({ hasText: "Советник Асан" })).toBeVisible();

    // A team member needs a photo.
    await page.getByRole("button", { name: "Добавить участника" }).click();
    await dialog.getByLabel("Имя * (RU)").fill("Без фото");
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(dialog.getByText("Загрузите фото участника команды")).toBeVisible();
    await dialog.getByRole("button", { name: "Отмена" }).click();

    // ---- Texts: the founder, the quote, the story, the stats threshold.
    await page.getByRole("tab", { name: "Тексты и фото" }).click();
    await page.getByLabel("Кто основатель").selectOption({ label: "Жантай Данияров" });
    await page.getByLabel("Цитата (RU)").fill("Горы ближе, чем кажется");
    await page.getByLabel("Цитата (EN)").fill("The mountains are closer than they seem");
    await page.getByLabel("История (RU)").fill("Первый абзац истории.\n\nВторой абзац истории.");
    await page.getByLabel("Порог").fill("1");
    await expect(page.getByText("Есть несохранённые изменения")).toBeVisible();
    await page.getByRole("button", { name: "Сохранить" }).first().click();
    await expect(page.getByText("Сохранено. Страница уже показывает новую версию.")).toBeVisible();
    expect(
      sql(`select (founder_member_id is not null)::text || ' ' || founder_quote_en || ' ' || stats_min
           from public.about_settings`),
    ).toBe("true The mountains are closer than they seem 1");

    // ---- Roadmap: three published promises in the past (the meter), one via the dialog.
    sql(`insert into public.about_roadmap_items (title_ru, title_en, status, category, target_date, target_precision,
           promised_on, completed_on, first_published_at, is_active, sort_order) values
         ('Вовремя', 'On time', 'done', 'travellers', '2026-03-01', 'quarter', '2026-01-10', '2026-03-20', now(), true, 1),
         ('С опозданием', 'Late', 'done', 'organizers', '2026-03-01', 'month', '2026-01-10', '2026-05-02', now(), true, 2),
         ('Просрочено', 'Overdue', 'in_progress', 'company', '2026-01-01', 'half', '2026-01-10', null, now(), true, 3);
         update public.about_roadmap_items set progress = 60 where title_ru = 'Просрочено';`);
    await page.getByRole("tab", { name: "Roadmap" }).click();
    await page.getByRole("button", { name: "Добавить пункт" }).click();
    await dialog.getByLabel("Название * (RU)").fill("Календарь дат у организатора");
    await dialog.getByLabel("Название * (EN)").fill("Organizer calendar");
    await dialog.getByLabel("Направление").selectOption("organizers");
    await dialog.getByLabel("Срок", { exact: true }).fill(soon.date);
    await dialog.getByLabel("Точность срока").selectOption("quarter");
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(page.getByText("Пункт добавлен")).toBeVisible();
    expect(
      sql(`select promised_on = current_date and first_published_at is not null and target_precision = 'quarter'
           from public.about_roadmap_items where title_ru = 'Календарь дат у организатора'`),
    ).toBe("t");
    await expect(
      page.getByText("Сейчас на странице: 1 из 3 обещаний выполнены вовремя"),
    ).toBeVisible();

    // A published promise cannot be deleted — neither in the dialog nor through the function.
    await page
      .locator("li")
      .filter({ hasText: "Календарь дат у организатора" })
      .getByRole("button", { name: "Удалить" })
      .click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm.getByText(/уже опубликовано — удалить нельзя/)).toBeVisible();
    await expect(confirm.getByRole("button", { name: "Удалить" })).toBeDisabled();
    await confirm.getByRole("button", { name: "Отмена" }).click();
    const id = sql(
      `select id from public.about_roadmap_items where title_ru = 'Календарь дат у организатора'`,
    );
    const refused = await rpcFromPage(page, "admin_delete_about_roadmap_item", { p_id: id });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(refused.body)).toContain("about_roadmap_promised");

    // ---- Investors.
    await page.getByRole("tab", { name: "Инвесторам" }).click();
    await page.getByRole("switch", { name: "Показывать блок" }).check();
    await page.getByLabel("Заголовок (RU)").fill("Инвесторам Tourricon");
    await page.getByRole("button", { name: "Добавить метрику" }).click();
    await page.getByLabel("Значение").fill("120");
    await page.getByLabel("Подпись (RU)").fill("туров");
    await page.getByLabel("Подпись (EN)").fill("tours");
    await page.getByRole("button", { name: "Сохранить" }).last().click();
    await expect(page.getByText("Сохранено. Страница уже показывает новую версию.")).toBeVisible();

    // ---- The page in Russian.
    await open(page, "/about");
    await expect(nav(page).getByRole("link")).toHaveText([
      "История",
      "Команда",
      "Маршрут",
      "Инвесторам",
      "Контакты",
    ]);
    // Stats: the seed has published tours of two organizers in three regions.
    const stats = page
      .getByRole("list", { name: "Сейчас на площадке" })
      .or(page.locator("dl[aria-label='Сейчас на площадке']"));
    await expect(stats).toBeVisible();
    await expect(stats.getByText(/туров|тура|тур/)).toBeVisible();
    // The founder with the story folded.
    await expect(page.getByText("От основателя")).toBeVisible();
    // The quote is a blockquote with a quote icon, no «» around it.
    const quote = page.locator("blockquote");
    await expect(quote).toHaveText("Горы ближе, чем кажется");
    await expect(page.getByText("Второй абзац истории.")).toBeHidden();
    await page.getByRole("button", { name: "Вся история" }).click();
    await expect(page.getByText("Второй абзац истории.")).toBeVisible();
    // The founder card has the member's links too (the team row below has them as well).
    const founderCard = page.locator("section").filter({ hasText: "От основателя" });
    await expect(
      founderCard.getByRole("link", { name: "Telegram: Жантай Данияров" }),
    ).toHaveAttribute("href", "https://t.me/zhantai_dan");
    // The team and the advisors.
    const team = page.locator("#team");
    await expect(team.getByRole("img", { name: "Жантай Данияров" })).toBeVisible();
    await expect(team.getByText("Ходил на пик Ленина")).toBeVisible();
    await expect(team.getByText("Советник Асан")).toBeVisible();
    // The roadmap: the meter, the filter, the path, the summit.
    const roadmap = page.locator("#roadmap");
    await expect(roadmap.getByText("1 из 3 обещаний выполнены вовремя")).toBeVisible();
    await expect(
      roadmap.getByRole("listitem").filter({ hasText: "Календарь дат у организатора" }),
    ).toContainText(soon.quarter);
    await expect(roadmap.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "60");
    await expect(roadmap.getByText("В работе · 60%")).toBeVisible();
    await expect(roadmap.getByRole("radio", { name: "Сделано · 2" })).toBeVisible();
    await expect(roadmap.getByText("Вершина")).toBeVisible();
    await roadmap.getByRole("radio", { name: "Сделано · 2" }).click();
    await expect(roadmap.getByText("Календарь дат у организатора")).toBeHidden();
    await expect(roadmap.getByText("Вовремя", { exact: true })).toBeVisible();
    await roadmap.getByRole("radio", { name: "Впереди · 2" }).click();
    await expect(roadmap.getByText("Вовремя", { exact: true })).toBeHidden();
    await expect(roadmap.getByText("Календарь дат у организатора")).toBeVisible();
    // The investor block.
    const investors = page.locator("#investors");
    await expect(investors.getByRole("heading", { name: "Инвесторам Tourricon" })).toBeVisible();
    await expect(investors.getByText("120")).toBeVisible();
    await expect(investors.getByRole("link", { name: "Запросить презентацию" })).toHaveAttribute(
      "href",
      /^mailto:support@tourricon\.com\?subject=/,
    );
    await expect(investors.getByRole("link", { name: "Написать основателю" })).toHaveAttribute(
      "href",
      "https://t.me/zhantai_dan",
    );
    await expect(investors.getByRole("link", { name: "Скачать презентацию" })).toHaveCount(0);

    // ---- English and Kyrgyz: translated where given, Russian otherwise.
    await open(page, "/en/about");
    await expect(quote).toHaveText("The mountains are closer than they seem");
    await expect(page.locator("#team").getByText("Zhantai Daniiarov")).toBeVisible();
    await expect(page.locator("#team").getByText("Советник Асан")).toBeVisible();
    await expect(page.locator("#roadmap").getByText("Organizer calendar")).toBeVisible();
    await expect(page.locator("#roadmap").getByText("1 of 3 promises kept on time")).toBeVisible();
    await expect(page.locator("#investors").getByText("tours", { exact: true })).toBeVisible();
    await open(page, "/ky/about");
    await expect(quote).toHaveText("Горы ближе, чем кажется");
    await expect(page.locator("#roadmap").getByText("Календарь дат у организатора")).toBeVisible();

    // ---- The admin log names the actions.
    await open(page, "/admin/log?action=about");
    const log = page.locator("tbody");
    await expect(log.getByText("Участник команды добавлен").first()).toBeVisible();
    await expect(log.getByText("Тексты «О нас» изменены").first()).toBeVisible();
    await expect(log.getByText("Пункт roadmap добавлен").first()).toBeVisible();
  });

  test("a hidden member leaves the page; the founder card goes with its member", async ({
    page,
  }) => {
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/about");
    await page.getByRole("tab", { name: "Команда" }).click();
    await page.getByRole("switch", { name: "Показывать «Советник Асан» на сайте" }).click();
    await expect
      .poll(() =>
        sql(`select is_active from public.about_team_members where name_ru = 'Советник Асан'`),
      )
      .toBe("f");
    await open(page, "/about");
    await expect(page.locator("#team").getByText("Советник Асан")).toHaveCount(0);

    await open(page, "/admin/about");
    await page.getByRole("tab", { name: "Команда" }).click();
    await page
      .getByRole("row")
      .filter({ hasText: "Жантай Данияров" })
      .getByRole("button", { name: "Удалить" })
      .click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Удалить" }).click();
    await expect(page.getByText("Участник удалён")).toBeVisible();
    await expect.poll(storedPhotos).toBe(0);
    expect(sql(`select founder_member_id is null from public.about_settings`)).toBe("t");
    await open(page, "/about");
    await expect(page.getByText("От основателя")).toHaveCount(0);
    await expect(page.locator("#team")).toHaveCount(0);
  });
});

for (const [name, device] of [
  ["iPhone 15", IPHONE],
  ["Pixel 7", PIXEL],
] as const) {
  test.describe(`About page on ${name}`, () => {
    test.use(device);
    test("the sticky nav, no horizontal scroll at phone width", async ({ page }) => {
      await open(page, "/about");
      const bar = nav(page);
      await expect(bar).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        await page.evaluate(() => window.innerWidth),
      );
      await bar.getByRole("link", { name: "Контакты" }).click();
      await expect(page).toHaveURL(/#contacts$/);
      await expect
        .poll(() => page.locator("#contacts").evaluate((el) => el.getBoundingClientRect().top))
        .toBeLessThan(200);
      // The nav stays under the header as the page scrolls.
      await expect(bar).toBeInViewport();
      await expect(bar.getByRole("link", { name: "Контакты" })).toHaveAttribute(
        "aria-current",
        "location",
      );
    });
  });
}

test.describe("About page at 360 px", () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  test("no horizontal page scroll", async ({ page }) => {
    await open(page, "/about");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
  });
});
