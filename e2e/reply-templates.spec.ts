import { expect, test } from "@playwright/test";
import { PASSWORD, open, signIn, signOut, sql, setFlag } from "./support/helpers";

// Reply templates of the organizer (docs/booking-chat.md, «Шаблоны ответов»):
// behind the flag reply_templates; «Шаблоны» above the chat's input shows the
// starter set, a click puts the template into the input with the booking's
// name, tour, date and meeting point — nothing is sent; a booking in another
// language is marked; the first change on «Шаблоны ответов» saves the set,
// and a new English template fills {name}.

const id = (n: number) => `e9b20000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const TOURIST = { id: id(1), email: "templates-tourist@e2e.kg" };
const ORG_USER = { id: id(2), email: "templates-organizer@e2e.kg" };
const ORG = id(3);
const TOUR = id(4);
const BOOKING = id(5);

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${TOURIST.id}', '${TOURIST.email}', '${PASSWORD}', '{"name": "Emma"}', now(), now() - interval '30 days'),
      ('${ORG_USER.id}', '${ORG_USER.email}', '${PASSWORD}', '{"name": "Бакыт", "initial_mode": "organizer"}',
        now(), now() - interval '30 days');
    update public.profiles set first_name = 'Emma', username = 'emma_templates', preferred_language = 'en'
      where id = '${TOURIST.id}';
    update public.profiles set first_name = 'Бакыт', username = 'bakyt_templates', active_mode = 'organizer'
      where id = '${ORG_USER.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${ORG_USER.id}', 'Шаблон Тур', 'individual',
      'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 900 271');
    insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
      duration_hours, max_participants, format, status, published_at, start_point)
    values ('${TOUR}', '${ORG}', 'templates-son-kul', 'Озеро Сон-Куль', 'Коротко.', 'Подробно.',
      12000, 48, 12, 'group', 'published', now(), 'Бишкек, Западный автовокзал');
    insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date,
      participants_count, status, status_changed_at, language)
    values ('${BOOKING}', '${TOUR}', '${TOURIST.id}', 'Emma Stone', '+996555000071', '2027-06-14', 2,
      'new', now(), 'en');
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  setFlag("reply_templates", "off");
  sql(`
    delete from public.bookings where id = '${BOOKING}';
    delete from public.tours where id = '${TOUR}';
    delete from public.organizer_profiles where id = '${ORG}';
    delete from auth.users where id in ('${TOURIST.id}', '${ORG_USER.id}');
  `);
});

test("flag off: no «Шаблоны» in the chat, the page says it is not available", async ({ page }) => {
  setFlag("reply_templates", "off");
  await signIn(page, ORG_USER.email);
  await open(page, `/organizer/bookings?chat=${BOOKING}`);
  const chat = page.getByTestId("booking-chat");
  await expect(chat.getByTestId("chat-input")).toBeVisible();
  await expect(chat.getByTestId("reply-templates-open")).toHaveCount(0);
  await open(page, "/organizer/templates");
  await expect(page.getByTestId("reply-templates-off")).toBeVisible();
  await signOut(page);
});

test("«Шаблоны» did not load: the chat works without them", async ({ page }) => {
  setFlag("reply_templates", "all");
  let asked = 0;
  await page.route(/\/booking\/ReplyTemplates\.tsx/, (r) => {
    asked++;
    return r.abort("internetdisconnected");
  });
  await signIn(page, ORG_USER.email);
  await open(page, `/organizer/bookings?chat=${BOOKING}`);
  const input = page.getByTestId("booking-chat").getByTestId("chat-input");
  await expect.poll(() => asked).toBeGreaterThan(0);
  await page.waitForTimeout(1_500);
  await expect(page.getByText("Страница не загрузилась")).toHaveCount(0);
  await input.fill("Здравствуйте!");
  await expect(input).toHaveValue("Здравствуйте!");
  await expect(page.getByTestId("reply-templates-open")).toHaveCount(0);
  await signOut(page);
});

test("the organizer inserts a starter template: the booking's data in place, not sent", async ({
  page,
}) => {
  setFlag("reply_templates", "all");
  await signIn(page, ORG_USER.email);
  await open(page, `/organizer/bookings?chat=${BOOKING}`);
  const chat = page.getByTestId("booking-chat");
  await chat.getByTestId("reply-templates-open").click();
  const menu = chat.getByTestId("reply-templates");
  // The starter set, in Russian; the traveller booked in English.
  await expect(menu.getByTestId("reply-template")).toHaveCount(5);
  await expect(menu.getByTestId("reply-templates-lang")).toHaveText("Турист пишет по-английски");
  await menu.getByTestId("reply-template").filter({ hasText: "Подтверждение заявки" }).click();

  const input = chat.getByTestId("chat-input");
  await expect(input).toHaveValue(
    "Здравствуйте, Emma Stone! Подтверждаю вашу заявку на тур «Озеро Сон-Куль» 14 июня. " +
      "Место сбора: Бишкек, Западный автовокзал. Если появятся вопросы — пишите сюда.",
  );
  await expect(menu).toHaveCount(0);
  // Inserted, not sent; the starter set is still not in the database.
  await expect(chat.getByTestId("chat-message")).toHaveCount(0);
  expect(
    sql(`select count(*) from public.organizer_reply_templates where organizer_id = '${ORG}'`),
  ).toBe("0");

  // A second template goes in at the cursor, after the first text.
  await input.press("End");
  await input.press("Shift+Enter");
  await chat.getByTestId("reply-templates-open").click();
  await menu.getByTestId("reply-template").filter({ hasText: "Как добраться" }).click();
  await expect(input).toHaveValue(/пишите сюда\.\nEmma Stone, встречаемся 14 июня здесь: Бишкек/);
  await input.press("Enter");
  await expect(chat.getByTestId("chat-message")).toHaveCount(1);
  await expect(chat.getByTestId("chat-message")).toContainText("Подтверждаю вашу заявку");
  await signOut(page);
});

test("«Шаблоны ответов»: the first change saves the set; an English template fills {name}", async ({
  page,
}) => {
  setFlag("reply_templates", "all");
  await signIn(page, ORG_USER.email);
  await open(page, "/organizer/bookings");
  await page.getByTestId("reply-templates-link").click();
  await expect(page).toHaveURL(/\/organizer\/templates$/);
  await expect(page.getByTestId("reply-templates-starter")).toBeVisible();
  await expect(page.getByTestId("reply-template-item")).toHaveCount(5);
  await expect(page.getByTestId("reply-templates-count")).toHaveText("5 из 30");

  await page.getByTestId("reply-template-add").click();
  const form = page.getByTestId("reply-template-form");
  await form.getByLabel("Название").fill("Welcome");
  await form.getByLabel("Текст").fill("Hi {name}! See you on {date} for {tour}.");
  await form.getByLabel("Язык шаблона").selectOption("en");
  await form.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("reply-template-item")).toHaveCount(6);
  await expect(page.getByTestId("reply-templates-starter")).toHaveCount(0);
  expect(
    sql(`select count(*) from public.organizer_reply_templates where organizer_id = '${ORG}'`),
  ).toBe("6");

  // Up one place, then delete the starter «Погода и одежда».
  const welcome = page.getByTestId("reply-template-item").filter({ hasText: "Welcome" });
  await welcome.getByRole("button", { name: "Выше" }).click();
  await expect(page.getByTestId("reply-template-item").nth(4)).toContainText("Welcome");
  await page
    .getByTestId("reply-template-item")
    .filter({ hasText: "Погода и одежда" })
    .getByRole("button", { name: "Удалить" })
    .click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Удалить" }).click();
  await expect(page.getByTestId("reply-template-item")).toHaveCount(5);

  // In the chat: the English template first (the traveller's language), {name} filled.
  await open(page, `/organizer/bookings?chat=${BOOKING}`);
  const chat = page.getByTestId("booking-chat");
  await chat.getByTestId("reply-templates-open").click();
  const items = chat.getByTestId("reply-templates").getByTestId("reply-template");
  await expect(items).toHaveCount(5);
  await expect(items.first()).toContainText("Welcome");
  await items.first().click();
  await expect(chat.getByTestId("chat-input")).toHaveValue(
    "Hi Emma Stone! See you on June 14 for Озеро Сон-Куль.",
  );
  await signOut(page);
});
