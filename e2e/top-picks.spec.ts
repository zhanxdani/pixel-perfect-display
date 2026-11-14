import { expect, test } from "@playwright/test";
import { open, PASSWORD, rpcAs, signIn, sql } from "./support/helpers";

// «Топ-выбор» and golden categories, step 1 (docs/top-picks.md): a moderator
// marks a category gold in /admin/featured and a tour as «Топ-выбор» on its
// admin page; the site shows a gold ring, an orange ring with «ТОП-ВЫБОР» in
// the category stories under the hero (phone and computer), gold and
// orange rims on the catalog's chips, an orange mark on the tour's card. A tour page counts once.

const MOD = {
  id: "ef000000-0000-0000-0000-000000000001",
  email: "top-moderator@e2e.kg",
  name: "Модератор топа",
};
const TOUR = {
  id: "e5000000-0000-0000-0000-000000000001",
  slug: "ala-archa-hike",
  title: "Поход в ущелье Ала-Арча",
};
/** A category of TOUR: it gets the orange ring. */
const MOUNTAINS = { id: "998c3112-6685-4a03-b5ca-c1c606977e6b", name: "Горные туры" };
/** Marked gold by the moderator. */
const LAKES = { id: "82b6b7c4-a376-48a7-a066-45b8c9b20e9b", name: "Озёра", slug: "lakes" };

const inDays = (n: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bishkek" }).format(
    new Date(Date.now() + n * 86_400_000),
  );

function reset() {
  sql(`
    update public.categories set is_gold = false, gold_until = null where is_gold;
    update public.tours set is_top_pick = false, top_pick_until = null where is_top_pick;
    delete from public.tour_daily_stats;
    delete from public.tour_stat_hits;
  `);
}

test.describe.serial("«Топ-выбор» and golden categories", () => {
  test.beforeAll(() => {
    sql(`
      insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at)
      values ('${MOD.id}', '${MOD.email}', '${PASSWORD}', '{"name": "${MOD.name}"}', now())
      on conflict (id) do nothing;
      update public.profiles set is_moderator = true where id = '${MOD.id}';
    `);
    reset();
  });

  test.afterAll(() => {
    reset();
    sql(`
      delete from public.admin_audit_log where admin_id = '${MOD.id}';
      delete from auth.users where id = '${MOD.id}';
    `);
  });

  test("a moderator marks a category gold and a tour as «Топ-выбор»", async ({ page }) => {
    await signIn(page, MOD.email);
    await open(page, "/admin");
    await page
      .getByRole("navigation", { name: "Разделы админ-панели" })
      .first()
      .getByRole("link", { name: "Выделение" })
      .click();
    await expect(page).toHaveURL(/\/admin\/featured$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Выделение");

    // Gold for «Озёра», then until a date a week ahead.
    const row = page.locator(`[data-testid="gold-row"][data-slug="${LAKES.slug}"]`);
    await row.getByRole("switch", { name: `Золото: ${LAKES.name}` }).click();
    await expect(row).toContainText("Горит");
    await expect(row).toContainText("без срока");
    await row.getByLabel("До").fill(inDays(7));
    await expect(row).not.toContainText("без срока");
    expect(
      sql(
        `select is_gold and gold_until > now() + interval '6 days' from public.categories where id = '${LAKES.id}'`,
      ),
    ).toBe("t");

    // «Топ-выбор» on the tour's admin page.
    await open(page, `/admin/tours/${TOUR.id}`);
    await page.getByRole("button", { name: "Топ-выбор", exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByRole("heading")).toHaveText("«Топ-выбор» для тура");
    await dialog.getByRole("button", { name: "Включить" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: "Топ-выбор: включён" })).toBeVisible();

    await open(page, "/admin/featured");
    const top = page.getByTestId("top-row").filter({ hasText: TOUR.title });
    await expect(top).toContainText("Видно");
    expect(
      sql(
        `select count(*) from public.admin_audit_log where admin_id = '${MOD.id}' and action in ('category.gold', 'tour.top_pick')`,
      ),
    ).toBe("3");
  });

  test("a tourist cannot mark anything", async () => {
    const res = await rpcAs("aigul@e2e.kg", "staff_set_tour_top_pick", {
      p_tour_id: TOUR.id,
      p_on: true,
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(res.body)).toContain("moderator_only");
  });

  test.describe("phone 390", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("stories: gold ring, orange ring with «ТОП-ВЫБОР»; the catalog's chips and the card", async ({
      page,
    }) => {
      await open(page, "/");
      const strip = page.getByRole("navigation", { name: "Категории туров" });
      const item = (name: string) =>
        strip
          .getByRole("listitem")
          .filter({ has: page.getByRole("link", { name: new RegExp(`^${name},`) }) });

      const lakes = item(LAKES.name).locator(".story-ring");
      await expect(lakes).toHaveAttribute("data-gold", "");
      await expect(lakes).toHaveCSS("background-image", /conic-gradient/);

      const mountains = item(MOUNTAINS.name);
      await expect(mountains.locator(".story-ring")).toHaveAttribute("data-top", "");
      await expect(mountains.locator(".story-ring")).not.toHaveAttribute("data-gold", "");
      await expect(mountains.locator(".story-new")).toHaveText("Топ-выбор");
      await expect(mountains.locator(".story-new")).toHaveCSS("text-transform", "uppercase");
      await expect(mountains.getByRole("link")).toHaveAccessibleName(/, есть Топ-выбор$/);

      // The catalog: gold and orange rims on the type chips, the mark on the card.
      await open(page, "/tours");
      const types = page.getByRole("group", { name: "Тип тура" }).first();
      await expect(types.getByRole("button", { name: new RegExp(`^${LAKES.name}`) })).toHaveClass(
        /gold-rim/,
      );
      await expect(
        types.getByRole("button", { name: new RegExp(`^${MOUNTAINS.name}`) }),
      ).toHaveClass(/top-rim/);
      const card = page.getByRole("link").filter({ hasText: TOUR.title }).first();
      await expect(card).toContainText("Топ-выбор");
      const others = page.getByRole("link").filter({ hasText: "Топ-выбор" });
      await expect(others).toHaveCount(1);
    });
  });

  test("desktop: the stories under the hero have the same gold and orange rings", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, "/");
    const strip = page.getByRole("navigation", { name: "Категории туров" });
    const ring = (name: string) =>
      strip
        .getByRole("listitem")
        .filter({ has: page.getByRole("link", { name: new RegExp(`^${name},`) }) })
        .locator(".story-ring");
    await expect(ring(LAKES.name)).toHaveAttribute("data-gold", "");
    await expect(ring(MOUNTAINS.name)).toHaveAttribute("data-top", "");
    await expect(ring(MOUNTAINS.name)).toHaveCSS("width", "84px");
  });

  test("a tour page counts once a day; the moderator sees it", async ({ browser }) => {
    sql(`delete from public.tour_daily_stats; delete from public.tour_stat_hits;`);
    for (let i = 0; i < 2; i++) {
      const context = await browser.newContext();
      const page = await context.newPage();
      await open(page, `/tours/${TOUR.slug}`);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Ала-Арча");
      await expect
        .poll(() =>
          sql(
            `select coalesce(sum(views), 0) from public.tour_daily_stats where tour_id = '${TOUR.id}'`,
          ),
        )
        .toBe("1");
      await context.close();
    }

    const context = await browser.newContext();
    const page = await context.newPage();
    await signIn(page, MOD.email);
    await open(page, "/admin/featured");
    const row = page.getByTestId("popular-row").filter({ hasText: TOUR.title });
    await expect(row.locator("td").nth(1)).toHaveText("1");
    await context.close();
  });
});
