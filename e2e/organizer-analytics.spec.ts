import { expect, test } from "@playwright/test";
import { open, PASSWORD, rpcAs, signIn, sql } from "./support/helpers";

// An organizer's tour statistics (docs/funnel.md, «Аналитика тура для
// организатора»): a guest opens the tour (TourPage → track_tour 'view'), and
// the organizer sees that view on the cabinet's home card and on the tour's
// statistics page with its charts and hints. Behind the flag
// organizer_analytics; another organizer never sees the tour's numbers.

const id = (n: number) => `0a300000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const ORG_USER = { id: id(1), email: "analytics-org@e2e.kg" };
const ORG = { id: id(2), name: "Аналитика Е2Е" };
const TOUR = { id: id(3), slug: "analytics-e2e", title: "Тур для статистики" };
const OTHER = "altyn@e2e.kg";

const setFlag = (audience: "all" | "off") =>
  sql(`update public.site_flags set audience = '${audience}', percent = null, langs = null
    where key = 'organizer_analytics'`);

function cleanup() {
  sql(`
    delete from public.bookings where tour_id = '${TOUR.id}';
    delete from public.tours where id = '${TOUR.id}';
    delete from public.organizer_profiles where id = '${ORG.id}';
    delete from auth.users where id = '${ORG_USER.id}';
  `);
}

const views = () =>
  Number(
    sql(`select coalesce(sum(views), 0) from public.tour_daily_stats where tour_id = '${TOUR.id}'`),
  );

test.describe("Tour statistics for an organizer", () => {
  test.beforeAll(() => {
    cleanup();
    sql(`
      insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at) values
        ('${ORG_USER.id}', '${ORG_USER.email}', '${PASSWORD}',
          '{"name": "Гид статистики", "initial_mode": "organizer"}', now());
      insert into public.organizer_profiles (id, user_id, display_name)
        values ('${ORG.id}', '${ORG_USER.id}', '${ORG.name}');
      insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
        duration_hours, max_participants, status, published_at)
        values ('${TOUR.id}', '${ORG.id}', '${TOUR.slug}', '${TOUR.title}', 'Коротко', 'Подробно', 3000, 8, 10,
          'published', now());
      insert into public.bookings (tour_id, contact_name, contact_phone, desired_date, status)
        values ('${TOUR.id}', 'Гость статистики', '+996555400001', current_date + 30, 'new');
    `);
    setFlag("all");
  });
  test.afterAll(() => {
    setFlag("off");
    cleanup();
  });

  test("a guest's view reaches the organizer's card and the tour's statistics", async ({
    browser,
    page,
  }) => {
    // A guest opens the tour: track_tour counts one view.
    const guest = await browser.newContext();
    const guestPage = await guest.newPage();
    await open(guestPage, `/tours/${TOUR.slug}`);
    await expect(guestPage.getByRole("heading", { level: 1, name: TOUR.title })).toBeVisible();
    await expect.poll(views).toBe(1);
    await guest.close();

    // The organizer's home: «Просмотры и заявки за 30 дней».
    await signIn(page, ORG_USER.email);
    await open(page, "/organizer");
    const card = page.getByTestId("tour-stats-card");
    await expect(
      card.getByRole("heading", { name: "Просмотры и заявки за 30 дней" }),
    ).toBeVisible();
    await expect(card.getByTestId("tour-stats-card-views")).toHaveText("1");
    await expect(card).toContainText(TOUR.title);

    // «Мои туры» → «Статистика».
    await open(page, "/organizer/tours");
    await page.getByTestId("tour-stats-link").click();
    await expect(page).toHaveURL(new RegExp(`/organizer/tours/${TOUR.id}/stats`));
    await expect(page.getByRole("heading", { level: 1, name: "Статистика тура" })).toBeVisible();
    const kpi = (key: string) => page.getByTestId(`tour-stats-kpi-${key}`).locator("[data-value]");
    await expect(kpi("views")).toHaveText("1");
    await expect(kpi("bookings")).toHaveText("1");
    await expect(kpi("conversion")).toHaveText("100");

    // Two charts by day: 30 days, then 7.
    for (const chart of ["tour-stats-chart-traffic", "tour-stats-chart-bookings"]) {
      const fig = page.getByTestId(chart);
      await expect(fig.locator(".recharts-line").first()).toBeVisible();
      await expect(fig.locator("table tbody tr")).toHaveCount(30);
    }
    await expect(
      page.getByTestId("tour-stats-chart-traffic").locator("table tbody tr").last(),
    ).toContainText("1");

    // One view in 30 days and no cover: the hint about the cover photo.
    await expect(page.getByTestId("tour-stats-hints").locator("[data-hint]")).toHaveAttribute(
      "data-hint",
      "few_views_cover",
    );
    await expect(page.getByTestId("tour-stats-hints")).toContainText("добавьте фото на обложку");

    await page.getByRole("tab", { name: "7 дней" }).click();
    await expect(
      page.getByTestId("tour-stats-chart-traffic").locator("table tbody tr"),
    ).toHaveCount(7);
    await expect(kpi("views")).toHaveText("1");
  });

  test("another organizer cannot read the tour's numbers", async ({ page }) => {
    const daily = await rpcAs(OTHER, "my_tour_stats_daily", { p_tour_id: TOUR.id, p_days: 30 });
    expect(daily.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(daily.body)).toContain("tour_not_found");
    const stats = await rpcAs(OTHER, "my_tour_stats", { p_days: 30 });
    expect(stats.status).toBe(200);
    expect(JSON.stringify(stats.body)).not.toContain(TOUR.id);

    await signIn(page, OTHER);
    await open(page, `/organizer/tours/${TOUR.id}/stats`);
    await expect(page.getByRole("heading", { level: 1, name: "Тур не найден." })).toBeVisible();
  });

  test("with the flag off there is no card, no link and no page", async ({ page }) => {
    setFlag("off");
    try {
      await signIn(page, ORG_USER.email);
      await open(page, "/organizer");
      await expect(page.getByRole("heading", { level: 1, name: "Главная" })).toBeVisible();
      await expect(page.getByTestId("tour-stats-card")).toHaveCount(0);
      await open(page, "/organizer/tours");
      await expect(page.getByRole("heading", { level: 2, name: TOUR.title })).toBeVisible();
      await expect(page.getByTestId("tour-stats-link")).toHaveCount(0);
      await open(page, `/organizer/tours/${TOUR.id}/stats`);
      await expect(
        page.getByRole("heading", { level: 1, name: "Статистика туров пока недоступна." }),
      ).toBeVisible();
    } finally {
      setFlag("all");
    }
  });
});
