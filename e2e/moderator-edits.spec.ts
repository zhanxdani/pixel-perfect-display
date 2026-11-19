import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import { PASSWORD, SUPABASE_URL, open, signIn, sql } from "./support/helpers";

// A moderator edits an organizer's tour — everything but the price
// (docs/moderators.md, «Правка тура модератором»): the tour stays published,
// the organizer gets a Telegram message and sees what changed in the cabinet.

const id = (n: number) => `e9d00000-0000-0000-0000-00000000000${n}`;
const MOD = { id: id(1), email: "edit-moderator@e2e.kg" };
const ORG_USER = { id: id(2), email: "edit-organizer@e2e.kg" };
const ORG = id(3);
const TOUR = id(4);
const CHAT = 700042;

type Call = {
  method: string;
  chat_id?: number;
  text?: string;
  reply_markup?: {
    inline_keyboard?: { text: string; url?: string; web_app?: { url: string } }[][];
  };
};
const telegramCalls = async () =>
  ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram;

/** One run of telegram-notify, as a scheduler calls it. */
async function runNotify() {
  const secret = sql("select cron_secret from public.telegram_settings");
  const res = await fetch(`${SUPABASE_URL}/functions/v1/telegram-notify`, {
    method: "POST",
    headers: { "x-cron-secret": secret, "content-type": "application/json" },
    body: "{}",
  });
  expect(res.status).toBe(200);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  sql(`
    delete from public.telegram_notifications where id is not null;
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${MOD.id}', '${MOD.email}', '${PASSWORD}', '{"name": "Айгуль"}', now(), now() - interval '30 days'),
      ('${ORG_USER.id}', '${ORG_USER.email}', '${PASSWORD}', '{"name": "Бакыт", "initial_mode": "organizer"}',
        now(), now() - interval '30 days');
    -- The right to edit is given apart from the role (docs/moderators.md, «Право править туры»).
    update public.profiles set is_moderator = true, can_edit_tours = true where id = '${MOD.id}';
    update public.profiles set first_name = 'Бакыт', last_name = 'Осмонов', username = 'bakyt_tours',
      avatar_url = '/demo/kyrgyzstan.jpg', active_mode = 'organizer' where id = '${ORG_USER.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${ORG_USER.id}', 'Бакыт Тур', 'individual',
      'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 900 200');
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
    values ('${ORG_USER.id}', ${CHAT}, ${CHAT}, true);
    insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
      duration_hours, max_participants, format, status, published_at)
    values ('${TOUR}', '${ORG}', 'moderator-edit-tour', 'Поход к водопаду', 'Коротко.', 'Подробно.',
      4200, 8, 12, 'group', 'published', now());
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

test("a moderator edits the tour but the price; it stays published; the organizer gets a Telegram message", async ({
  page,
}) => {
  await signIn(page, MOD.email);
  await open(page, `/admin/tours/${TOUR}`);
  await page.getByRole("link", { name: "Править" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/tours/${TOUR}/edit$`));
  await expect(page.getByRole("heading", { level: 1, name: "Правка тура" })).toBeVisible();

  // The price is the organizer's: shown, locked.
  await expect(page.locator("#tr-price")).toHaveValue("4200");
  await expect(page.locator("#tr-price")).toBeDisabled();
  await expect(page.getByText("Цену меняет только организатор.", { exact: true })).toBeVisible();
  // No moderation buttons in the moderator's form.
  await expect(page.getByRole("button", { name: "Опубликовать", exact: true })).toHaveCount(0);

  // The same data saved again: nothing to tell the organizer.
  await page.getByRole("button", { name: "Сохранить правки" }).click();
  await expect(page.getByText("Изменений нет — сохранять нечего.")).toBeVisible();

  await page.locator("#tr-title").fill("Поход к водопаду Кегеты");
  await page
    .getByRole("radiogroup", { name: "Вид тура" })
    .getByRole("radio", { name: "Горные туры" })
    .click();
  await page.getByLabel("Комментарий для организатора").fill("Это горный тур, а не поход.");
  await page.getByRole("button", { name: "Сохранить правки" }).click();
  await expect(
    page.getByText(
      "Правки сохранены: название, вид тура. Организатор увидит их в кабинете и получит сообщение в Telegram.",
    ),
  ).toBeVisible();
  expect(
    sql(`select t.title || ' · ' || t.status || ' · ' || t.price_kgs || ' · ' || string_agg(c.slug, ',')
      from public.tours t join public.tour_categories tc on tc.tour_id = t.id
      join public.categories c on c.id = tc.category_id where t.id = '${TOUR}' group by t.id`),
  ).toBe("Поход к водопаду Кегеты · published · 4200 · mountain-tours");
  expect(
    sql(`select array_to_string(fields, ',') || ' · ' || note from public.tour_moderation_edits
      where tour_id = '${TOUR}'`),
  ).toBe("title,kind · Это горный тур, а не поход.");

  // Telegram: «Модератор поправил тур» with what changed, the comment and a button to the form.
  await runNotify();
  const message = (await telegramCalls()).find(
    (c) => c.method === "sendMessage" && c.chat_id === CHAT,
  );
  expect(message?.text).toContain("Модератор поправил тур");
  expect(message?.text).toContain(
    "В туре «Поход к водопаду Кегеты» изменено: название, вид тура. Цена не менялась.",
  );
  expect(message?.text).toContain("Комментарий модератора: Это горный тур, а не поход.");
  // A link on an http site, the Mini App (web_app) on https (appButton, docs/telegram-mini-app.md).
  const button = message?.reply_markup?.inline_keyboard?.[0]?.[0];
  expect(button?.url ?? button?.web_app?.url).toMatch(new RegExp(`/organizer/tours/${TOUR}/edit$`));

  // The tour's admin page: the latest edit, not seen yet.
  await page.getByRole("link", { name: "К туру" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/tours/${TOUR}$`));
  await expect(page.getByText(/Правка модерации .*: название, вид тура\./)).toBeVisible();
  await expect(page.getByText("Организатор ещё не видел.")).toBeVisible();
});

test("the organizer sees what moderation changed and presses «Понятно»", async ({ page }) => {
  await signIn(page, ORG_USER.email);
  await open(page, "/organizer/tours");
  await page
    .getByRole("link", { name: "Модератор поправил тур — посмотрите, что изменено" })
    .click();
  await expect(page).toHaveURL(new RegExp(`/organizer/tours/${TOUR}/edit$`));
  const notice = page.getByTestId("moderation-edits");
  await expect(notice).toContainText("Модератор поправил тур");
  await expect(notice).toContainText("название, вид тура.");
  await expect(notice).toContainText("Комментарий: «Это горный тур, а не поход.»");
  // The organizer's own form: the price is theirs to change.
  // A published tour opens its steps as tabs (docs/tour-wizard.md): the price is on its own.
  await page.getByTestId("step-price").click();
  await expect(page.locator("#tr-price")).toBeEnabled();

  await notice.getByRole("button", { name: "Понятно" }).click();
  await expect(notice).toHaveCount(0);
  expect(
    sql(
      `select count(*) from public.tour_moderation_edits where tour_id = '${TOUR}' and seen_at is null`,
    ),
  ).toBe("0");
  await open(page, "/organizer/tours");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Модератор поправил тур — посмотрите, что изменено" }),
  ).toHaveCount(0);
});
