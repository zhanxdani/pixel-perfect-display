import { expect, test } from "@playwright/test";
import { PASSWORD, open, rpcAs, signIn, signOut, sql } from "./support/helpers";

// Experience for the staff (docs/xp.md, «Персонал»): a moderator opens the
// traveller's card, awards 200 XP with a reason and a comment — the row is in
// the card, in «Журнал опыта» and in the admin's general log; 600 at once is
// refused with the limit in words. The admin reverses the award from the
// ledger: the total is back to what it was and the row says «отменено». The
// moderator does not reach the settings; a traveller cannot read anyone's
// experience through staff_xp_user — not even his own ledger.

const id = (n: number) => `e9a70000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const MOD = { id: id(1), email: "xpadm-mod@e2e.kg", name: "Модератор Опыта" };
const ADMIN = { id: id(2), email: "xpadm-admin@e2e.kg", name: "Админ Опыта" };
const AIDA = {
  id: id(3),
  email: "xpadm-aida@e2e.kg",
  name: "Аида Путешественница",
  nick: "aida_xp_e2e",
};
const PEOPLE = [MOD, ADMIN, AIDA];
const ids = PEOPLE.map((p) => `'${p.id}'`).join(", ");
const COMMENT = "Помогла новичкам собрать рюкзак в чате";

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ${PEOPLE.map((p) => `('${p.id}', '${p.email}', '${PASSWORD}', '{"name": "${p.name}"}', now(), now() - interval '60 days')`).join(", ")};
    ${PEOPLE.map((p) => `update public.profiles set name = '${p.name}' where id = '${p.id}';`).join("\n")}
    update public.profiles set username = '${AIDA.nick}' where id = '${AIDA.id}';
    update public.profiles set is_moderator = true where id = '${MOD.id}';
    update public.profiles set is_admin = true where id = '${ADMIN.id}';
    -- Aida already has 50 XP from a tour (through the core, as the site would).
    select public.xp_award('${AIDA.id}', 50, 'booking', 'xpadm-booking', 'tour_completed');
  `);
});

test.afterAll(() => {
  sql(`
    delete from public.admin_audit_log where admin_id in (${ids}) or entity_id in (${ids});
    delete from auth.users where id in (${ids});
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test("1) the moderator awards 200 from the card; 600 is refused with the limit in words", async ({
  page,
}) => {
  await signIn(page, MOD.email);
  await open(page, `/admin/users?card=${AIDA.id}`);
  const card = page.getByTestId("user-card");
  const xp = card.getByTestId("user-card-xp");
  await expect(xp.getByTestId("xp-total")).toHaveText("50");
  await expect(xp.getByTestId("xp-limits")).toContainText(
    "до 500 за раз, сегодня осталось 2000 из 2000",
  );

  await xp.getByRole("button", { name: "Начислить" }).click();
  const dialog = page.getByTestId("xp-adjust-dialog");
  await expect(dialog.getByRole("heading", { name: "Начислить опыт" })).toBeVisible();
  await dialog.getByLabel("Сколько").fill("200");
  await dialog.getByLabel("Причина").selectOption({ label: "Помощь сообществу" });
  await dialog.getByLabel("Комментарий").fill(COMMENT);
  await dialog.getByRole("button", { name: "Начислить" }).click();
  await expect(dialog).toBeHidden();

  await expect(xp.getByTestId("xp-total")).toHaveText("250");
  const row = xp.getByTestId("xp-card-row").first();
  await expect(row).toContainText("+200");
  await expect(row).toContainText("Вручную");
  await expect(row).toContainText("Помощь сообществу");
  await expect(row).toContainText(COMMENT);
  await expect(row).toContainText(MOD.name);
  await expect(xp.getByTestId("xp-limits")).toContainText("сегодня осталось 1800 из 2000");

  // 600 at once: the database refuses, the dialog says why, nothing changes.
  await xp.getByRole("button", { name: "Начислить" }).click();
  await dialog.getByLabel("Сколько").fill("600");
  await dialog.getByLabel("Причина").selectOption({ label: "Акция Tourricon" });
  await dialog.getByLabel("Комментарий").fill("Слишком щедро");
  await dialog.getByRole("button", { name: "Начислить" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Больше предела: модератор начисляет или снимает не больше 500 опыта за одно действие.",
  );
  await dialog.getByRole("button", { name: "Отмена" }).click();
  await expect(xp.getByTestId("xp-total")).toHaveText("250");

  // «Весь журнал» — the ledger filtered by Aida, with her block on top.
  await xp.getByRole("link", { name: /Весь журнал/ }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/xp/ledger\\?user=${AIDA.id}`));
  await expect(page.getByTestId("xp-filter-person")).toContainText(AIDA.name);
  const rows = page.getByTestId("xp-ledger-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("+200");
  await expect(rows.first()).toContainText(`@${AIDA.nick}`);
  // Names, not only nicks: the moderator has none and is not «без ника».
  await expect(rows.first()).toContainText(AIDA.name);
  await expect(rows.first()).toContainText(MOD.name);
  await expect(rows.first()).not.toContainText("без ника");
  await expect(rows.first()).toContainText(COMMENT);
  await expect(rows.nth(1)).toContainText("+50");
  await expect(rows.nth(1)).toContainText("Тур");
  await expect(rows.nth(1)).toContainText("система");
  // The source filter: only the tour.
  await page.getByLabel("Источник").selectOption({ label: "Тур" });
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("+50");

  // The moderator's nav has the ledger; the settings and the summary are the admin's.
  const nav = page.getByRole("navigation", { name: "Разделы админ-панели" }).first();
  await expect(nav.getByRole("link", { name: "Журнал опыта" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Опыт: сводка" })).toHaveCount(0);
  await open(page, "/admin/xp/settings");
  await expect(page).toHaveURL(/\/admin\/moderation$/);
  await signOut(page);
});

test("2) the admin sees it in the general log and reverses it: the total is back", async ({
  page,
}) => {
  await signIn(page, ADMIN.email);
  await open(page, "/admin/log?action=xp");
  const logRow = page.getByRole("row").filter({ hasText: "Опыт начислен или снят вручную" });
  await expect(logRow).toHaveCount(1);
  await expect(logRow).toContainText(MOD.name);
  await expect(logRow).toContainText(COMMENT);
  await expect(logRow.getByRole("link", { name: "Карточка пользователя" })).toHaveAttribute(
    "href",
    new RegExp(`card=${AIDA.id}`),
  );

  await open(page, `/admin/xp/ledger?user=${AIDA.id}`);
  await expect(page.getByTestId("xp-total")).toHaveText("250");
  const row = page.getByTestId("xp-ledger-row").filter({ hasText: "+200" });
  await row.getByRole("button", { name: "Отменить" }).click();
  const dialog = page.getByTestId("xp-reverse-dialog");
  await dialog.getByLabel("Причина").selectOption({ label: "Исправление ошибки" });
  await dialog.getByLabel("Комментарий").fill("Начислено не тому человеку");
  await dialog.getByRole("button", { name: "Отменить строку" }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByTestId("xp-total")).toHaveText("50");
  const rows = page.getByTestId("xp-ledger-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("−200");
  await expect(rows.first()).toContainText("Исправление ошибки");
  await expect(rows.filter({ hasText: COMMENT })).toContainText("отменено");
  expect(sql(`select total from public.traveller_xp where user_id = '${AIDA.id}'`)).toBe("50");

  // The summary and the settings open for the admin.
  await open(page, "/admin/xp");
  // The week counts what stands (Aida's tour); a reversed row is not «awarded» —
  // cc_xp_admin_test.sql checks the sums, other specs may add rows here.
  await expect(page.getByTestId("xp-summary-week")).toContainText("Тур");
  await open(page, "/admin/xp/settings");
  await page.getByRole("tab", { name: "Лиги" }).click();
  const leagues = page.getByTestId("xp-settings-leagues");
  await expect(leagues.locator("[data-league]")).toHaveCount(6);
  // Only what the site and the apps take from here: the names, the colours, the
  // frame and «Опытный турист» are in their code.
  await expect(leagues.getByRole("textbox")).toHaveCount(0);
  await expect(leagues.getByRole("checkbox", { name: "Скидки организаторов" })).toHaveCount(6);
  await expect(leagues.getByRole("checkbox")).toHaveCount(6);
  // A threshold emptied cannot be saved; a new one is shown before it is saved
  // (Aida with 50 would be silver), and «Отмена» writes nothing.
  const silver = leagues.getByLabel("Серебро: Опыт от");
  const save = page.getByRole("button", { name: "Сохранить", exact: true });
  await silver.fill("");
  await expect(page.getByText("Заполните пустые числа.")).toBeVisible();
  await expect(save).toBeDisabled();
  await silver.fill("40");
  await save.click();
  const confirm = page.getByTestId("xp-league-confirm");
  await expect(confirm).toContainText("Лига сразу изменится у");
  await expect(confirm).toContainText("Пересчёт тихий");
  await confirm.getByRole("button", { name: "Отмена" }).click();
  await expect(confirm).toBeHidden();
  expect(sql(`select threshold from public.xp_leagues where code = 'silver'`)).toBe("300");
  // Leaving the tab with the change asks first.
  page.once("dialog", (d) => void d.dismiss());
  await page.getByRole("tab", { name: "Достижения" }).click();
  await expect(silver).toHaveValue("40");
  await silver.fill("300");
  // A perk is saved, and only it.
  const discount = leagues.locator('[data-league="silver"]').getByLabel("eSIM, %");
  const percent = await discount.inputValue();
  await discount.fill("7");
  await save.click();
  await expect
    .poll(() => sql(`select perks ->> 'esim_percent' from public.xp_leagues where code = 'silver'`))
    .toBe("7");
  await discount.fill(percent);
  await save.click();
  await expect
    .poll(() => sql(`select perks ->> 'esim_percent' from public.xp_leagues where code = 'silver'`))
    .toBe(percent);
  await signOut(page);
});

test("3) a traveller cannot read the ledger through staff_xp_user, not even his own", async () => {
  const other = await rpcAs(AIDA.email, "staff_xp_user", { p_user: MOD.id });
  expect(other.status).toBe(403);
  const own = await rpcAs(AIDA.email, "staff_xp_user", { p_user: AIDA.id });
  expect(own.status).toBe(403);
  expect(JSON.stringify(own.body)).toContain("moderator_only");
  expect(JSON.stringify(own.body)).not.toContain(COMMENT);
});
