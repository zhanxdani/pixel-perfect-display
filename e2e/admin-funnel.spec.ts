import { expect, test, type Page } from "@playwright/test";
import { open, PASSWORD, signIn, sql } from "./support/helpers";

// The business funnel (docs/funnel.md): /admin/funnel shows an admin the
// period's five numbers, the weeks on two charts and a table by the chosen
// grouping; a moderator is sent away and never calls admin_funnel.

const id = (n: number) => `fa000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const ORG_USER = { id: id(1), email: "funnel-org@e2e.kg" };
const MOD = { id: id(2), email: "funnel-moderator@e2e.kg" };
const ORG = { id: id(3), name: "Воронка Е2Е" };
const TOUR = id(4);
const TODAY = "(now() at time zone 'Asia/Bishkek')::date";

function cleanup() {
  sql(`
    delete from public.bookings where tour_id = '${TOUR}';
    delete from public.tours where id = '${TOUR}';
    delete from public.organizer_profiles where id = '${ORG.id}';
    delete from auth.users where id in ('${ORG_USER.id}', '${MOD.id}');
  `);
}

/** The value of one of the five numbers: «1 234» → 1234. */
async function kpi(page: Page, key: string): Promise<number> {
  const text = await page.getByTestId(`funnel-kpi-${key}`).locator("[data-value]").innerText();
  return Number(text.replace(/\D/g, ""));
}

test.describe("Business funnel", () => {
  test.beforeAll(() => {
    cleanup();
    sql(`
      insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at) values
        ('${ORG_USER.id}', '${ORG_USER.email}', '${PASSWORD}', '{"name": "Гид воронки"}', now()),
        ('${MOD.id}', '${MOD.email}', '${PASSWORD}', '{"name": "Модератор воронки"}', now());
      update public.profiles set is_moderator = true where id = '${MOD.id}';
      insert into public.organizer_profiles (id, user_id, display_name)
        values ('${ORG.id}', '${ORG_USER.id}', '${ORG.name}');
      insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
        duration_hours, max_participants, status, published_at)
        values ('${TOUR}', '${ORG.id}', 'funnel-e2e', 'Тур воронки', 'Коротко', 'Подробно', 3000, 8, 10,
          'published', now());
      insert into public.tour_daily_stats (tour_id, day, views, clicks, whatsapp)
        values ('${TOUR}', ${TODAY}, 37, 5, 2);
      insert into public.bookings (tour_id, contact_name, contact_phone, desired_date, status)
        values ('${TOUR}', 'Гость А', '+996555300001', current_date + 30, 'new'),
               ('${TOUR}', 'Гость Б', '+996555300002', current_date + 30, 'new');
      update public.bookings set status = 'accepted', status_changed_at = now()
        where tour_id = '${TOUR}' and contact_name = 'Гость А';
    `);
  });
  test.afterAll(cleanup);

  test("an admin sees the numbers, the weeks and the table; the grouping changes the table", async ({
    page,
  }) => {
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/funnel");
    await expect(page.getByRole("heading", { level: 1, name: "Воронка" })).toBeVisible();

    // Five numbers, each against the previous period.
    const kpis = page.getByTestId("funnel-kpis");
    await expect(kpis.getByTestId(/^funnel-kpi-/)).toHaveCount(5);
    await expect(page.getByTestId("funnel-kpi-bookings")).toContainText("заявок на 100 просмотров");
    await expect(page.getByTestId("funnel-kpi-response")).toContainText("Медиана ответа");

    // Two charts over 12 weeks (the hidden tables repeat their numbers).
    for (const chart of ["funnel-chart-traffic", "funnel-chart-bookings"]) {
      const fig = page.getByTestId(chart);
      await expect(fig.locator(".recharts-line").first()).toBeVisible();
      await expect(fig.locator("table tbody tr")).toHaveCount(12);
    }

    // By week first: the newest week on top.
    const table = page.getByTestId("funnel-table");
    await expect(table.locator("thead th").first()).toHaveText(/Неделя/);
    await expect(table.getByTestId("funnel-row")).toHaveCount(12);

    // By organizer: this tour's organizer with its numbers.
    await page.getByRole("tab", { name: "По организаторам" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "По организаторам" })).toBeVisible();
    await expect(table.locator("thead th").first()).toHaveText(/Организатор/);
    const row = table.getByTestId("funnel-row").filter({ hasText: ORG.name });
    await expect(row.getByRole("cell")).toHaveText([
      ORG.name,
      "37",
      "5",
      "2",
      "2",
      "5,4",
      "1",
      "50",
      "0",
      "0",
      "0",
      /^\d+ мин$/,
    ]);

    // By region: a tour without places is «Без региона».
    await page.getByRole("tab", { name: "По регионам" }).click();
    await expect(table.locator("thead th").first()).toHaveText(/Регион/);
    await expect(table.getByTestId("funnel-row").filter({ hasText: "Без региона" })).toBeVisible();

    // Sorting by a column.
    await table.getByRole("button", { name: "Просмотры", exact: true }).click();
    await expect(table.locator("thead th").nth(1)).toHaveAttribute("aria-sort", "descending");

    // Another period: four weeks.
    const period = await page.getByTestId("funnel-period").innerText();
    await page.getByRole("tab", { name: "4 нед." }).click();
    await expect(page.getByTestId("funnel-period")).not.toHaveText(period);
    await expect(page.getByTestId("funnel-chart-traffic").locator("table tbody tr")).toHaveCount(4);

    // The numbers follow the data: 10 more views today.
    const views = await kpi(page, "views");
    sql(`update public.tour_daily_stats set views = views + 10
      where tour_id = '${TOUR}' and day = ${TODAY}`);
    await page.reload();
    await page.getByRole("tab", { name: "4 нед." }).click();
    await expect.poll(() => kpi(page, "views")).toBe(views + 10);
  });

  test("a moderator is sent away and never asks for the numbers", async ({ page }) => {
    const calls: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/rest/v1/rpc/admin_funnel")) calls.push(r.url());
    });
    await signIn(page, MOD.email);
    await open(page, "/admin/moderation");
    await expect(page.getByRole("link", { name: "Воронка" })).toHaveCount(0);
    await open(page, "/admin/funnel");
    await expect(page).toHaveURL(/\/admin\/moderation/);
    await expect(page.getByText("Этот раздел доступен только администратору.")).toBeVisible();
    expect(calls).toEqual([]);
  });
});
