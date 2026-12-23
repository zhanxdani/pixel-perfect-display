import { expect, test, type Page } from "@playwright/test";
import { open, PASSWORD, rpcFromPage, signIn, signOut, sql } from "./support/helpers";

// The moderator role (docs/moderators.md): the admin grants it in /admin/users;
// the moderator gets the reduced panel and moderates tours, reviews, contest
// comments and users; admin-only sections redirect; the admin revokes the role.

const MOD = {
  id: "ed000000-0000-0000-0000-000000000001",
  email: "moderator@e2e.kg",
  name: "Айгерим",
};
const VICTIM = {
  id: "ed000000-0000-0000-0000-000000000002",
  email: "spammer@e2e.kg",
  name: "Спамер",
};
const AUTHOR = {
  id: "ed000000-0000-0000-0000-000000000003",
  email: "author@e2e.kg",
  name: "Автор",
};
const CONTEST = { id: "ed100000-0000-0000-0000-000000000001", slug: "mod-contest" };
const ENTRY = "ed200000-0000-0000-0000-000000000001";
const COMMENT = "ed300000-0000-0000-0000-000000000001";
const PENDING_TOUR = "e5000000-0000-0000-0000-000000000002"; // «Скитур в Караколе» (seed)
const PUBLISHED_TOUR = "e5000000-0000-0000-0000-000000000001"; // «Поход в ущелье Ала-Арча» (seed)

const ADMIN_RPCS = [
  "admin_overview_stats",
  "admin_esim_waiting",
  "admin_list_audit_log",
  "admin_audit_admins",
];

/** Failing RPC responses and console errors while the page is used. */
function watch(page: Page) {
  const failures: string[] = [];
  page.on("response", (r) => {
    if (r.url().includes("/rest/v1/rpc/") && r.status() >= 400) {
      failures.push(`${r.status()} ${new URL(r.url()).pathname.split("/").pop()}`);
    }
  });
  page.on("console", (m) => {
    if (m.type() === "error") failures.push(`console: ${m.text().slice(0, 120)}`);
  });
  const requested: string[] = [];
  page.on("request", (r) => {
    const m = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(r.url());
    if (m) requested.push(m[1]!);
  });
  return { failures, requested };
}

const actionsOf = (page: Page, text: string) =>
  page
    .getByRole("row")
    .filter({ hasText: text })
    .getByRole("button", { name: "Действия с пользователем" });

test.describe.configure({ mode: "serial" });

test.describe("Moderators", () => {
  test.beforeAll(() => {
    sql(`
      insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at) values
        ('${MOD.id}', '${MOD.email}', '${PASSWORD}', '{"name": "${MOD.name}"}', now()),
        ('${VICTIM.id}', '${VICTIM.email}', '${PASSWORD}', '{"name": "${VICTIM.name}"}', now()),
        ('${AUTHOR.id}', '${AUTHOR.email}', '${PASSWORD}', '{"name": "${AUTHOR.name}"}', now());
      insert into public.contests (id, slug, title, status, entries_open_at, entries_close_at, voting_open_at, voting_close_at)
      values ('${CONTEST.id}', '${CONTEST.slug}', 'Конкурс модерации', 'accepting',
        now() - interval '1 day', now() + interval '10 days', now() + interval '2 days', now() + interval '20 days');
      insert into public.contest_entries (id, contest_id, user_id, photo_url, photo_width, photo_height, title, status)
      values ('${ENTRY}', '${CONTEST.id}', '${AUTHOR.id}', 'https://example.com/e.jpg', 2400, 1600, 'Горы на рассвете', 'approved');
      insert into public.contest_comments (id, contest_id, entry_id, user_id, text, status)
      values ('${COMMENT}', '${CONTEST.id}', '${ENTRY}', '${VICTIM.id}', 'Купите подписчиков дёшево', 'pending');
    `);
  });

  test.afterAll(() => {
    sql(`
      update public.tours set status = 'pending_review', published_at = null, admin_hidden_reason = null,
        edited_after_review = false where id = '${PENDING_TOUR}';
      update public.tours set status = 'published', admin_hidden_reason = null where id = '${PUBLISHED_TOUR}';
      update public.reviews set status = 'published' where true;
      update public.review_reports set status = 'new' where status = 'resolved';
      delete from public.contests where id = '${CONTEST.id}';
      delete from public.admin_audit_log where admin_id in ('${MOD.id}') or entity_id in ('${MOD.id}', '${VICTIM.id}');
      delete from auth.users where id in ('${MOD.id}', '${VICTIM.id}', '${AUTHOR.id}');
    `);
  });

  test("1) the admin grants the role in /admin/users", async ({ page }) => {
    await signIn(page, "admin@e2e.kg");
    await open(page, `/admin/users?q=${encodeURIComponent(MOD.email)}`);
    await expect(page.getByTestId("admin-panel-title")).toHaveText("Пульт");
    await actionsOf(page, MOD.email).click();
    await page.getByRole("menuitem", { name: "Сделать модератором" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByRole("heading", { name: "Сделать модератором?" })).toBeVisible();
    await expect(dialog).toContainText("публиковать, отклонять и скрывать туры");
    await dialog.getByRole("button", { name: "Сделать модератором" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("moderator-badge")).toBeVisible();
    expect(sql(`select is_moderator from public.profiles where id = '${MOD.id}'`)).toBe("t");
    expect(
      sql(
        `select new_value ->> 'is_moderator' from public.admin_audit_log where action = 'user.moderator' and entity_id = '${MOD.id}'`,
      ),
    ).toBe("true");

    // The filter «Модераторы» finds them; an admin has no moderator action.
    await open(page, "/admin/users?role=moderator");
    await expect(page.getByRole("row").filter({ hasText: MOD.email })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "admin@e2e.kg" })).toHaveCount(0);
    await open(page, "/admin/users?q=altyn");
    await actionsOf(page, "altyn@e2e.kg").click();
    await expect(page.getByRole("menuitem", { name: "Сделать модератором" })).toBeVisible();
    await page.keyboard.press("Escape");
    await signOut(page);
  });

  test("2) the moderator: the reduced panel, no forbidden calls, the link in the menu", async ({
    page,
  }) => {
    const { failures, requested } = watch(page);
    await signIn(page, MOD.email);
    await open(page, "/admin");
    await expect(page.getByRole("heading", { level: 1, name: "Пульт" })).toBeVisible();
    await expect(page.getByTestId("admin-panel-title")).toHaveText("Модерация");
    const nav = page.getByRole("navigation", { name: "Разделы админ-панели" }).first();
    // «Пульт»: the groups' tiles, the moderator's sections only (docs/moderators.md).
    await expect(nav.getByRole("link")).toHaveText([
      // «Модерация»
      /Туры на проверке/,
      /Отзывы и жалобы/,
      /Конкурсы/,
      // Deleted tours and shop items (docs/trash.md).
      "Корзина",
      // «Туры и каталог»: no «Справочники»
      "Все туры",
      "Выделение",
      "Направления",
      // «Заявки и общение»: reports about chats, the filter's signals and word list (docs/chat-safety.md).
      /Переписка/,
      // «Люди и опыт»: the ledger of experience, manual awards, closed access (docs/xp.md, «Персонал»).
      "Пользователи",
      "Журнал опыта",
      // «Магазин и партнёры»: the staff are moderators too (docs/shop.md, «Режим магазина»).
      /Снаряжение/,
      // Owners' applications and properties, guests' requests (docs/hotels-plan.md, О4).
      /Отели/,
      // Requests from /partnership (docs/partners.md, «Стать партнёром»).
      /Заявки партнёров/,
    ]);
    await expect(page.getByTestId("moderator-overview")).toContainText("Туры на проверке");
    await expect(page.getByText("Telegram-бот")).toHaveCount(0);

    // The site header's user menu says «Модерация» (the panel has its own bar).
    await open(page, "/");
    await page.getByRole("button", { name: "Меню пользователя" }).click();
    await expect(page.getByRole("menuitem", { name: "Модерация" })).toHaveAttribute(
      "href",
      "/admin",
    );
    await page.keyboard.press("Escape");

    // Admin-only sections redirect to the queue.
    await open(page, "/admin/bookings");
    await expect(page).toHaveURL(/\/admin\/moderation$/);
    await expect(page.getByText("Этот раздел доступен только администратору.")).toBeVisible();
    await open(page, "/admin/log");
    await expect(page).toHaveURL(/\/admin\/moderation$/);
    await open(page, `/admin/contests/${CONTEST.id}/edit`);
    await expect(page).toHaveURL(/\/admin\/moderation$/);

    expect(requested.filter((r) => ADMIN_RPCS.includes(r))).toEqual([]);
    expect(failures).toEqual([]);
  });

  test("3) the moderator publishes, hides and unhides tours; no delete button", async ({
    page,
  }) => {
    const { failures } = watch(page);
    await signIn(page, MOD.email);
    await open(page, `/admin/moderation/${PENDING_TOUR}`);
    // The admin screen and the tour view each have an h1 with the title.
    await expect(
      page.getByRole("heading", { level: 1, name: "Скитур в Караколе" }).first(),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Удалить" })).toHaveCount(0);
    await page.getByRole("button", { name: "Опубликовать" }).first().click();
    await expect(page.getByText("Тур опубликован и появился в каталоге.")).toBeVisible();
    expect(sql(`select status from public.tours where id = '${PENDING_TOUR}'`)).toBe("published");

    await open(page, `/admin/tours/${PUBLISHED_TOUR}`);
    await expect(page.getByRole("button", { name: "Удалить" })).toHaveCount(0);
    await page.getByRole("button", { name: "Скрыть", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: "Жалобы туристов" }).click();
    await dialog.getByRole("button", { name: "Подтвердить" }).click();
    await expect(dialog).toBeHidden();
    expect(
      sql(
        `select status || ' ' || admin_hidden_reason from public.tours where id = '${PUBLISHED_TOUR}'`,
      ),
    ).toBe("hidden Жалобы туристов");
    await page.getByRole("button", { name: "Показать", exact: true }).click();
    await expect
      .poll(() => sql(`select status from public.tours where id = '${PUBLISHED_TOUR}'`))
      .toBe("published");

    // The list has no delete buttons either.
    await open(page, "/admin/tours");
    await expect(page.getByRole("row").nth(1)).toBeVisible();
    await expect(page.getByRole("button", { name: "Удалить" })).toHaveCount(0);

    expect(
      sql(
        `select string_agg(action, ',' order by created_at) from public.admin_audit_log where admin_id = '${MOD.id}' and action like 'tour.%'`,
      ),
    ).toBe("tour.publish,tour.hide,tour.show");
    expect(failures).toEqual([]);
  });

  test("4) the moderator hides a review and a contest comment", async ({ page }) => {
    const { failures } = watch(page);
    await signIn(page, MOD.email);
    await open(page, "/admin/reviews?tab=all");
    const row = page.getByRole("row").filter({ hasText: "Интересная поездка к Буране" });
    await row.getByRole("button", { name: "Скрыть отзыв" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name: "Скрыть", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect
      .poll(() =>
        sql(`select status from public.reviews where text like 'Интересная поездка к Буране%'`),
      )
      .toBe("hidden");

    await open(page, `/admin/contests/${CONTEST.id}?tab=comments`);
    await expect(page.getByRole("heading", { level: 1, name: "Конкурс модерации" })).toBeVisible();
    await expect(page.getByRole("tab")).toHaveText([/Модерация/, /Комментарии/]);
    await expect(page.getByRole("link", { name: "Настройки" })).toHaveCount(0);
    const comment = page.getByRole("listitem").filter({ hasText: "Купите подписчиков дёшево" });
    await comment.getByRole("button", { name: "Скрыть" }).click();
    await expect
      .poll(() => sql(`select status from public.contest_comments where id = '${COMMENT}'`))
      .toBe("hidden");

    // The list has no «Создать конкурс»; an admin tab in the link falls back to moderation.
    await open(page, "/admin/contests");
    await expect(page.getByRole("link", { name: "Создать конкурс" })).toHaveCount(0);
    await open(page, `/admin/contests/${CONTEST.id}?tab=votes`);
    await expect(page.getByRole("tab", { name: /Модерация/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(failures).toEqual([]);
  });

  test("5) the moderator blocks a tourist with a reason, never an admin", async ({ page }) => {
    const { failures } = watch(page);
    await signIn(page, MOD.email);
    await open(page, `/admin/users?q=${encodeURIComponent(VICTIM.email)}`);
    await actionsOf(page, VICTIM.email).click();
    await expect(page.getByRole("menuitem", { name: "Сделать админом" })).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Заблокировать" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name: "Заблокировать" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Укажите причину");
    await dialog.getByLabel("Причина *").fill("Спам в комментариях");
    await dialog.getByRole("button", { name: "Заблокировать" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("row").filter({ hasText: VICTIM.email })).toContainText(
      "Заблокирован",
    );
    expect(
      sql(`select p.status || ' ' || (l.new_value ->> 'reason') from public.profiles p
           join public.admin_audit_log l on l.entity_id = p.id and l.action = 'user.block' and l.admin_id = '${MOD.id}'
           where p.id = '${VICTIM.id}'`),
    ).toBe("blocked Спам в комментариях");

    // Admins and moderators have no actions for a moderator.
    await open(page, "/admin/users?q=admin@e2e.kg");
    await expect(actionsOf(page, "admin@e2e.kg")).toBeDisabled();
    expect(failures).toEqual([]);
  });

  test("6) a 390 px phone: the overview and the users screen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, MOD.email);
    await open(page, "/admin");
    await expect(page.getByRole("heading", { level: 1, name: "Пульт" })).toBeVisible();
    await expect(page.getByTestId("moderator-overview")).toBeVisible();
    await open(page, "/admin/users");
    await expect(page.getByRole("heading", { level: 1, name: "Пользователи" })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test("7) editing tours is a right the admin gives and takes back", async ({ page }) => {
    // A moderator made in 1) has the role, not the right (docs/moderators.md, «Право править
    // туры»): no «Править» on the tour, no form on its address, and the database refuses.
    await signIn(page, MOD.email);
    await open(page, `/admin/tours/${PUBLISHED_TOUR}`);
    await expect(page.getByTestId("tour-edit-no-right")).toContainText(
      "это право даёт администратор",
    );
    await expect(page.getByRole("link", { name: "Править" })).toHaveCount(0);
    await open(page, `/admin/tours/${PUBLISHED_TOUR}/edit`);
    await expect(page.getByTestId("tour-edit-no-right")).toBeVisible();
    await expect(page.getByRole("button", { name: "Сохранить правки" })).toHaveCount(0);
    const refused = await rpcFromPage(page, "admin_save_tour", {
      _tour_id: PUBLISHED_TOUR,
      _data: { title: "Правка без права" },
    });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(refused.body)).toContain("tour_edit_forbidden");
    expect(sql(`select title from public.tours where id = '${PUBLISHED_TOUR}'`)).toBe(
      "Поход в ущелье Ала-Арча",
    );
    await signOut(page);

    // The admin gives the right: a dialog that says what it allows, the badge, the log.
    await signIn(page, "admin@e2e.kg");
    await open(page, `/admin/users?q=${encodeURIComponent(MOD.email)}`);
    await expect(page.getByTestId("moderator-badge")).toBeVisible();
    await expect(page.getByTestId("tour-editor-badge")).toHaveCount(0);
    await actionsOf(page, MOD.email).click();
    await page.getByRole("menuitem", { name: "Разрешить править туры" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByRole("heading", { name: "Разрешить править туры?" })).toBeVisible();
    await expect(dialog).toContainText("убирать фото");
    await expect(dialog).toContainText("Цену меняет только организатор");
    await dialog.getByRole("button", { name: "Разрешить править туры" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("tour-editor-badge")).toHaveText("Правит туры");
    expect(sql(`select can_edit_tours from public.profiles where id = '${MOD.id}'`)).toBe("t");
    expect(
      sql(
        `select new_value ->> 'can_edit_tours' from public.admin_audit_log where action = 'user.tour_editor' and entity_id = '${MOD.id}'`,
      ),
    ).toBe("true");
    // Only a moderator can have it: a traveller's row offers nothing of the kind.
    await open(page, "/admin/users?q=altyn");
    await actionsOf(page, "altyn@e2e.kg").click();
    await expect(page.getByRole("menuitem", { name: "Сделать модератором" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Разрешить править туры" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await signOut(page);

    // Now the moderator has «Править» and the form.
    await signIn(page, MOD.email);
    await open(page, `/admin/tours/${PUBLISHED_TOUR}`);
    await expect(page.getByTestId("tour-edit-no-right")).toHaveCount(0);
    await page.getByRole("link", { name: "Править" }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/tours/${PUBLISHED_TOUR}/edit`));
    await expect(page.getByRole("button", { name: "Сохранить правки" })).toBeVisible();
    await signOut(page);

    // The admin takes it back; the role stays.
    await signIn(page, "admin@e2e.kg");
    await open(page, `/admin/users?q=${encodeURIComponent(MOD.email)}`);
    await actionsOf(page, MOD.email).click();
    await page.getByRole("menuitem", { name: "Запретить править туры" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Запретить править туры" })
      .click();
    await expect(page.getByTestId("tour-editor-badge")).toHaveCount(0);
    await expect(page.getByTestId("moderator-badge")).toBeVisible();
    expect(
      sql(`select is_moderator, can_edit_tours from public.profiles where id = '${MOD.id}'`),
    ).toBe("t|f");
    await signOut(page);
  });

  test("8) the admin revokes the role; the panel is gone on the next load", async ({ page }) => {
    await signIn(page, "admin@e2e.kg");
    await open(page, `/admin/users?q=${encodeURIComponent(MOD.email)}`);
    await actionsOf(page, MOD.email).click();
    await page.getByRole("menuitem", { name: "Снять модератора" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Снять модератора" }).click();
    await expect(page.getByTestId("moderator-badge")).toHaveCount(0);
    expect(sql(`select is_moderator from public.profiles where id = '${MOD.id}'`)).toBe("f");
    await signOut(page);

    await signIn(page, MOD.email);
    await open(page, "/admin");
    await expect(page).toHaveURL(/\/account$/);
    await page.getByRole("button", { name: "Меню пользователя" }).click();
    await expect(page.getByRole("menuitem", { name: "Модерация" })).toHaveCount(0);
  });
});
