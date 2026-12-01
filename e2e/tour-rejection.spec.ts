import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import {
  PASSWORD,
  SUPABASE_URL,
  open,
  rpcAs,
  runMailer,
  runNotify,
  signIn,
  sql,
} from "./support/helpers";

// Reasons a tour is rejected, and the organizer learns the answer
// (docs/moderators.md, «Причины отказа»; docs/telegram.md; docs/booking-emails.md):
// a moderator rejects with two reasons and a note → the organizer gets a
// Telegram message and an email and sees both reasons with hints in the form;
// a reason's button opens the step where it is fixed. Then the tour is sent
// again and published: «Тур опубликован».

const id = (n: number) => `e9e00000-0000-0000-0000-00000000000${n}`;
const MOD = { id: id(1), email: "reject-moderator@e2e.kg" };
const ORG_USER = { id: id(2), email: "reject-organizer@e2e.kg" };
const ORG = id(3);
const TOUR = id(4);
const CHAT = 700043;
const NOTE = "На фото 2 — другой маршрут.";

type Call = {
  method: string;
  chat_id?: number;
  text?: string;
  reply_markup?: {
    inline_keyboard?: { text: string; url?: string; web_app?: { url: string } }[][];
  };
};
type Email = { to: string; subject: string; text: string };
const state = async () =>
  (await mock("/__mock/state")) as unknown as { telegram: Call[]; emails: Email[] };
const messages = async () =>
  (await state()).telegram.filter((c) => c.method === "sendMessage" && c.chat_id === CHAT);
const emails = async () => (await state()).emails.filter((e) => e.to === ORG_USER.email);
const buttonUrl = (c: Call | undefined) => {
  const b = c?.reply_markup?.inline_keyboard?.[0]?.[0];
  return b?.url ?? b?.web_app?.url ?? "";
};

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  sql(`
    delete from public.telegram_notifications where id is not null;
    delete from public.booking_emails where id is not null;
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${MOD.id}', '${MOD.email}', '${PASSWORD}', '{"name": "Айгуль"}', now(), now() - interval '30 days'),
      ('${ORG_USER.id}', '${ORG_USER.email}', '${PASSWORD}', '{"name": "Бакыт", "initial_mode": "organizer"}',
        now(), now() - interval '30 days');
    update public.profiles set is_moderator = true where id = '${MOD.id}';
    update public.profiles set first_name = 'Бакыт', last_name = 'Осмонов', username = 'bakyt_reject',
      avatar_url = '/demo/kyrgyzstan.jpg', active_mode = 'organizer' where id = '${ORG_USER.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${ORG_USER.id}', 'Бакыт Трек', 'individual',
      'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 900 300');
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
    values ('${ORG_USER.id}', ${CHAT}, ${CHAT}, true);
    insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
      duration_hours, max_participants, format, status)
    values ('${TOUR}', '${ORG}', 'reject-reasons-tour', 'Поход к озеру', 'Коротко.', 'Подробно.',
      4200, 48, 12, 'group', 'pending_review');
    insert into public.tour_media (tour_id, url, is_cover, sort_order)
    values ('${TOUR}', '${SUPABASE_URL}/storage/v1/object/public/tour-media/${ORG_USER.id}/cover.jpg', true, 0);
    insert into public.tour_locations (tour_id, location_id)
    values ('${TOUR}', 'e2000000-0000-0000-0000-000000000001');
    insert into public.tour_categories (tour_id, category_id)
    values ('${TOUR}', 'e3000000-0000-0000-0000-000000000001');
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from public.telegram_notifications where user_id = '${ORG_USER.id}';
    delete from public.tours where organizer_id = '${ORG}';
    delete from auth.users where id in ('${MOD.id}', '${ORG_USER.id}');
  `);
});

test("a moderator rejects with two reasons and a note; the organizer gets a message and an email", async ({
  page,
}) => {
  await signIn(page, MOD.email);
  await open(page, `/admin/moderation/${TOUR}`);
  await page.getByRole("button", { name: "Отклонить" }).first().click();
  const form = page.getByTestId("reject-tour-form");
  await expect(form.getByRole("checkbox")).toHaveCount(12);

  // Nothing ticked: the dialog asks for a reason.
  await form.getByRole("button", { name: "Отклонить" }).click();
  await expect(form.getByText("Выберите хотя бы одну причину.")).toBeVisible();
  // «Другое» needs a note.
  await form.getByRole("checkbox", { name: "Другое" }).check();
  await form.getByRole("button", { name: "Отклонить" }).click();
  await expect(form.getByText("Для «Другое» напишите пояснение.")).toBeVisible();
  await form.getByRole("checkbox", { name: "Другое" }).uncheck();

  await form.getByRole("checkbox", { name: "Мало фото или они плохого качества" }).check();
  await form.getByRole("checkbox", { name: "Нет программы по дням" }).check();
  await form.getByLabel("Пояснение для организатора").fill(NOTE);
  await form.getByRole("button", { name: "Отклонить" }).click();
  await expect(form).toHaveCount(0);

  expect(
    sql(`select status || ' · ' || array_to_string(rejection_codes, ',') || ' · ' || rejection_reason
      from public.tours where id = '${TOUR}'`),
  ).toBe(`rejected · no_program,photos · ${NOTE}`);
  // The tour's admin page shows the reasons.
  await open(page, `/admin/tours/${TOUR}`);
  await expect(
    page.getByText("Причины отказа: Нет программы по дням; Мало фото или они плохого качества"),
  ).toBeVisible();
  // The journal: one entry with the codes.
  expect(
    sql(`select new_value -> 'codes' from public.admin_audit_log
      where action = 'tour.reject' and entity_id = '${TOUR}'`),
  ).toBe('["no_program", "photos"]');

  // Telegram: «Тур не прошёл модерацию» with both reasons, the note and «Исправить».
  await runNotify();
  const sent = await messages();
  expect(sent).toHaveLength(1);
  const message = sent[0];
  expect(message?.text).toContain("Тур не прошёл модерацию");
  expect(message?.text).toContain("«Поход к озеру» вернули на доработку.");
  expect(message?.text).toContain("• Нет программы по дням");
  expect(message?.text).toContain("• Мало фото или они плохого качества");
  expect(message?.text).toContain(`Пояснение модератора: ${NOTE}`);
  expect(message?.reply_markup?.inline_keyboard?.[0]?.[0]?.text).toBe("✏️ Исправить");
  // The form at the step of the first reason.
  expect(buttonUrl(message)).toMatch(new RegExp(`/organizer/tours/${TOUR}/edit\\?step=program$`));

  // The email, the same facts.
  await runMailer();
  const mail = (await emails()).find((e) => e.subject.startsWith("Тур не прошёл модерацию"));
  expect(mail?.subject).toBe("Тур не прошёл модерацию: Поход к озеру");
  expect(mail?.text).toContain(
    "Что исправить: Нет программы по дням; Мало фото или они плохого качества",
  );
  expect(mail?.text).toContain(`Пояснение модератора: ${NOTE}`);

  // Once: another run sends nothing more.
  await runNotify();
  expect(await messages()).toHaveLength(1);
});

test("the organizer sees both reasons in the form and goes to the step", async ({ page }) => {
  await signIn(page, ORG_USER.email);
  await open(page, "/organizer/tours");
  await page.getByTestId("tour-rejection-codes").click();
  await expect(page).toHaveURL(new RegExp(`/organizer/tours/${TOUR}/edit$`));

  const notice = page.getByTestId("tour-rejection");
  await expect(notice).toContainText("Тур не прошёл модерацию. Что исправить:");
  await expect(notice.getByTestId("rejection-no_program")).toContainText("Нет программы по дням");
  await expect(notice.getByTestId("rejection-no_program")).toContainText("Опишите каждый день");
  await expect(notice.getByTestId("rejection-photos")).toContainText(
    "Мало фото или они плохого качества",
  );
  await expect(notice).toContainText(`Пояснение модератора: ${NOTE}`);

  // «Перейти: Фото» opens the photos tab.
  await notice
    .getByTestId("rejection-photos")
    .getByRole("button", { name: "Перейти: Фото" })
    .click();
  await expect(page.getByTestId("step-photos")).toHaveAttribute("aria-current", "step");
});

test("sent again and published: «Тур опубликован»", async () => {
  sql(`update public.tours set status = 'pending_review' where id = '${TOUR}'`);
  expect((await rpcAs(MOD.email, "admin_publish_tour", { _tour_id: TOUR })).status).toBeLessThan(
    300,
  );
  expect(
    sql(
      `select status || ' · ' || cardinality(rejection_codes) from public.tours where id = '${TOUR}'`,
    ),
  ).toBe("published · 0");
  await runNotify();
  const sent = await messages();
  expect(sent).toHaveLength(2);
  expect(sent[1]?.text).toContain("Тур опубликован");
  expect(sent[1]?.reply_markup?.inline_keyboard?.[0]?.[0]?.text).toBe("Открыть тур");
  expect(buttonUrl(sent[1])).toMatch(/\/tours\/reject-reasons-tour$/);
});
