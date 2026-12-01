import { expect, test, type Page } from "@playwright/test";
import { APP_URL, open, PASSWORD, signIn, sql } from "./support/helpers";

// The moderation queue's «взять в работу» (docs/moderators.md, «Кто проверяет
// тур»): opening a tour from the queue claims it; a second moderator sees
// «Проверяет …» in the queue and a note on the tour, «Следующий» skips the
// claimed tour, publishing it asks first; leaving and publishing release the
// claim; waiting longer than 24 and 48 hours is yellow and red.

const MOD_A = {
  id: "ec000000-0000-0000-0000-000000000001",
  email: "claim-a@e2e.kg",
  name: "Айгерим",
};
const MOD_B = {
  id: "ec000000-0000-0000-0000-000000000002",
  email: "claim-b@e2e.kg",
  name: "Бакыт",
};
const ORGANIZER = "e4000000-0000-0000-0000-000000000001"; // «Алтын Тоо» (seed)
const LOCATION = "e2000000-0000-0000-0000-000000000001"; // seed
// Waiting 50, 30 and 2 hours.
const OLD = { id: "ec100000-0000-0000-0000-000000000001", title: "Очередь: давний тур", hours: 50 };
const MID = {
  id: "ec100000-0000-0000-0000-000000000002",
  title: "Очередь: вчерашний тур",
  hours: 30,
};
const NEW = { id: "ec100000-0000-0000-0000-000000000003", title: "Очередь: свежий тур", hours: 2 };
const TOURS = [OLD, MID, NEW];
const ids = TOURS.map((t) => `'${t.id}'`).join(", ");

const claimedBy = (id: string) =>
  sql(`select coalesce(review_claimed_by::text, '') from public.tours where id = '${id}'`);
const queueRow = (page: Page, title: string) => page.getByRole("row").filter({ hasText: title });

test.describe.configure({ mode: "serial" });

test.describe("Moderation queue claims", () => {
  test.beforeAll(() => {
    sql(`
      insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at) values
        ('${MOD_A.id}', '${MOD_A.email}', '${PASSWORD}', '{"name": "${MOD_A.name}"}', now()),
        ('${MOD_B.id}', '${MOD_B.email}', '${PASSWORD}', '{"name": "${MOD_B.name}"}', now());
      update public.profiles set is_moderator = true where id in ('${MOD_A.id}', '${MOD_B.id}');
      insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
        duration_hours, min_participants, max_participants, format, difficulty, start_point, end_point, status)
      values
      ${TOURS.map(
        (
          t,
          i,
        ) => `('${t.id}', '${ORGANIZER}', 'claim-queue-${i + 1}', '${t.title}', 'Коротко о туре.',
          'Описание тура для очереди.', 3000, 8, 1, 10, 'group', 'easy', 'Бишкек', 'Бишкек', 'pending_review')`,
      ).join(",\n")};
      ${TOURS.map(
        (t) =>
          `update public.tours set submitted_at = now() - interval '${t.hours} hours' where id = '${t.id}';`,
      ).join("\n")}
      insert into public.tour_media (tour_id, url, is_cover, sort_order)
      select id, '/demo/kyrgyzstan.jpg', true, 0 from public.tours where id in (${ids});
      insert into public.tour_locations (tour_id, location_id)
      select id, '${LOCATION}' from public.tours where id in (${ids});
    `);
  });

  test.afterAll(() => {
    sql(`
      delete from public.tours where id in (${ids});
      delete from public.admin_audit_log where admin_id in ('${MOD_A.id}', '${MOD_B.id}');
      delete from auth.users where id in ('${MOD_A.id}', '${MOD_B.id}');
    `);
  });

  test("1) two moderators: the claim, «Проверяет», «Следующий» and publishing with a question", async ({
    page,
    browser,
  }) => {
    // Moderator A opens the oldest tour from the queue: it is claimed.
    await signIn(page, MOD_A.email);
    await open(page, "/admin/moderation");
    await expect(queueRow(page, OLD.title)).toBeVisible();
    await queueRow(page, OLD.title).getByRole("link", { name: OLD.title }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/moderation/${OLD.id}`));
    await expect.poll(() => claimedBy(OLD.id)).toBe(MOD_A.id);
    await expect(page.getByText(/Тур проверяет/)).toHaveCount(0);

    // Moderator B, at the same time, in another browser.
    const context = await browser.newContext({ baseURL: APP_URL, locale: "ru-RU" });
    const other = await context.newPage();
    try {
      await signIn(other, MOD_B.email);
      await open(other, "/admin/moderation");
      await expect(other.getByRole("columnheader", { name: "Проверяет" })).toBeVisible();
      await expect(queueRow(other, OLD.title)).toContainText(/Айгерим · \d+ мин/);
      await expect(queueRow(other, MID.title)).not.toContainText("мин");
      // Waiting: red after 48 hours, yellow after 24, plain before.
      await expect(queueRow(other, OLD.title).locator("[data-wait]")).toHaveAttribute(
        "data-wait",
        "destructive",
      );
      await expect(queueRow(other, OLD.title)).toContainText("Ждёт больше 48 часов");
      await expect(queueRow(other, MID.title).locator("[data-wait]")).toHaveAttribute(
        "data-wait",
        "warning",
      );
      await expect(queueRow(other, NEW.title).locator("[data-wait]")).toHaveCount(0);

      // B publishes the tour of yesterday; «Следующий» is not A's tour.
      await queueRow(other, MID.title).getByRole("link", { name: MID.title }).click();
      await expect.poll(() => claimedBy(MID.id)).toBe(MOD_B.id);
      await other.getByRole("button", { name: "Опубликовать" }).first().click();
      await expect(other.getByText("Тур опубликован и появился в каталоге.")).toBeVisible();
      const next = other.getByRole("link", { name: /Следующий в очереди/ });
      await expect(next).toBeVisible();
      await expect(next).not.toContainText(OLD.title);
      expect(
        sql(
          `select status || ' ' || coalesce(review_claimed_by::text, '-') from public.tours where id = '${MID.id}'`,
        ),
      ).toBe("published -");

      // B opens A's tour: a note, and publishing asks first.
      await open(other, `/admin/moderation/${OLD.id}`);
      await expect(other.getByText("Тур проверяет Айгерим.")).toBeVisible();
      expect(claimedBy(OLD.id)).toBe(MOD_A.id);
      await other.getByRole("button", { name: "Опубликовать" }).first().click();
      const dialog = other.getByRole("alertdialog");
      await expect(dialog).toContainText("Тур проверяет Айгерим — всё равно опубликовать?");
      await dialog.getByRole("button", { name: "Отмена" }).click();
      await expect(dialog).toBeHidden();
      expect(sql(`select status from public.tours where id = '${OLD.id}'`)).toBe("pending_review");

      await other.getByRole("button", { name: "Опубликовать" }).first().click();
      await other.getByRole("alertdialog").getByRole("button", { name: "Опубликовать" }).click();
      await expect(other.getByText("Тур опубликован и появился в каталоге.")).toBeVisible();
      expect(
        sql(
          `select status || ' ' || coalesce(review_claimed_by::text, '-') from public.tours where id = '${OLD.id}'`,
        ),
      ).toBe("published -");
    } finally {
      await context.close();
    }
  });

  test("2) leaving the tour releases the claim", async ({ page }) => {
    await signIn(page, MOD_A.email);
    await open(page, "/admin/moderation");
    await queueRow(page, NEW.title).getByRole("link", { name: NEW.title }).click();
    await expect.poll(() => claimedBy(NEW.id)).toBe(MOD_A.id);
    await page.getByRole("link", { name: "Очередь модерации" }).click();
    await expect(page).toHaveURL(/\/admin\/moderation$/);
    await expect.poll(() => claimedBy(NEW.id)).toBe("");
    await expect(queueRow(page, NEW.title)).not.toContainText("мин");
  });
});
