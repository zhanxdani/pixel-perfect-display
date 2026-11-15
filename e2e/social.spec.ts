import { expect, test, type Page } from "@playwright/test";
import { mock } from "./support/esim";
import { PASSWORD, SUPABASE_URL, open, rpcAs, signIn, signOut, sql } from "./support/helpers";

// Friends, the traveller profile, «Хочу поехать», group trips (docs/social.md):
// two travellers become friends through search; Асель hides «Пройденные»;
// a 👍 match; «Поеду с тобой»; a trip from the match with one request for
// both; the organizer sees the group and completes it; Бакыт gets the tour in
// «Пройденные» and reviews it; a stranger with the link asks to join and, let
// in, makes the host update the request; a block hides both profiles; the
// phone screens with the tab bar; a friend request reaches the Telegram bot
// (the stand-in of support/transitpay-mock.mjs) from its own queue.

const id = (n: number) => `e9a00000-0000-0000-0000-00000000000${n}`;
const A = { id: id(1), email: "asel-social@e2e.kg", username: "asel_trips", name: "Асель" };
const B = { id: id(2), email: "bakyt-social@e2e.kg", username: "bakyt_go", name: "Бакыт" };
const C = { id: id(3), email: "chyngyz-social@e2e.kg", username: "chyngyz_k", name: "Чынгыз" };
const PEOPLE = [A, B, C];
const ORGANIZER = "trek@e2e.kg"; // owns the horse tours and Burana (seed)
const HORSE = {
  id: "e5000000-0000-0000-0000-000000000003",
  slug: "chon-kemin-horse",
  title: "Конный тур в Чон-Кемин",
};
const LAKE = { id: "e5000000-0000-0000-0000-000000000004", slug: "issyk-kul-horse" };
const BURANA = { id: "e5000000-0000-0000-0000-000000000007", title: "Башня Бурана за один день" };
const DONE_BOOKING = "e9b00000-0000-0000-0000-000000000001";

/** Yesterday in Bishkek: «the day has come» for the server and for the browser alike. */
const yesterday = () => sql(`select (now() at time zone 'Asia/Bishkek')::date - 1`);

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ${PEOPLE.map((p) => `('${p.id}', '${p.email}', '${PASSWORD}', '{"name": "${p.name}"}', now(), now() - interval '30 days')`).join(", ")};
    ${PEOPLE.map(
      (
        p,
      ) => `update public.profiles set first_name = '${p.name}', last_name = 'Тестова', name = '${p.name} Тестова', username = '${p.username}',
        avatar_url = '/demo/kyrgyzstan.jpg', profile_completed_at = now() where id = '${p.id}';`,
    ).join("\n")}
    -- Асель has a tour done: «Пройденные» has something to hide.
    insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date,
      participants_count, status, status_changed_at, is_demo)
    values ('${DONE_BOOKING}', '${BURANA.id}', '${A.id}', 'Асель', '+996555000101',
      (now() at time zone 'Asia/Bishkek')::date - 20, 1, 'completed', now() - interval '19 days', true);
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from public.reviews where tourist_id in ('${PEOPLE.map((p) => p.id).join("','")}');
    delete from public.group_trips where host_id in ('${PEOPLE.map((p) => p.id).join("','")}');
    delete from public.bookings where tourist_id in ('${PEOPLE.map((p) => p.id).join("','")}');
    delete from public.tour_likes where user_id in ('${PEOPLE.map((p) => p.id).join("','")}');
    delete from auth.users where id in ('${PEOPLE.map((p) => p.id).join("','")}');
  `);
});

/** «Твой профиль путешественника»: shown once; «Готово» keeps the defaults. */
async function finishOnboarding(page: Page) {
  const dialog = page.getByTestId("social-onboarding");
  await expect(dialog).toBeVisible();
  await dialog.getByTestId("social-onboarding-done").click();
  await expect(dialog).toBeHidden();
}

async function pickFirstDay(page: Page) {
  await page
    .locator("[data-radix-popper-content-wrapper] button:not([disabled])")
    .filter({ hasText: /^\d{1,2}$/ })
    .first()
    .click();
}

test("two travellers become friends through search", async ({ page }) => {
  await signIn(page, A.email);
  await open(page, "/account/friends");
  await finishOnboarding(page);
  // Nobody yet: one invite card with the link.
  await expect(page.getByTestId("invite-card")).toBeVisible();
  await page.getByLabel("Найти по @нику или имени").fill("@bakyt");
  const row = page.getByTestId("friend-search-results").getByTestId(`person-${B.username}`);
  await row.getByTestId("add-friend").click();
  await expect(page.getByText("Заявка в друзья отправлена")).toBeVisible();
  await expect(row.getByText("Заявка отправлена")).toBeVisible();

  await signOut(page);
  await signIn(page, B.email);
  await open(page, "/account/friends");
  await finishOnboarding(page);
  const requests = page.getByTestId("friend-requests");
  await expect(requests.getByText(`${A.name} Тестова`)).toBeVisible();
  await requests.getByRole("button", { name: "Принять" }).click();
  await expect(page.getByTestId("friends-list").getByText(`${A.name} Тестова`)).toBeVisible();
  expect(
    sql(
      `select status from public.friendships where user_low = '${A.id}' and user_high = '${B.id}'`,
    ),
  ).toBe("accepted");
});

test("Асель shows «Пройденные» only to herself: Бакыт does not see them", async ({ page }) => {
  await signIn(page, B.email);
  await open(page, `/u/${A.username}`);
  await expect(page.getByRole("tab", { name: /^Пройденные/ })).toBeVisible();
  await expect(page.getByText(BURANA.title)).toBeVisible();
  await signOut(page);

  await signIn(page, A.email);
  await open(page, `/u/${A.username}`);
  await page.getByRole("tab", { name: /^Пройденные/ }).click();
  const chip = page.getByTestId("section-visibility");
  await expect(chip).toHaveAttribute("data-value", "friends");
  await chip.click();
  await expect(page.getByText("Теперь видят: только вы")).toBeVisible();
  await expect(chip).toHaveAttribute("data-value", "only_me");
  // «Как видят другие»: no «Пройденные».
  await page.getByTestId("profile-preview").click();
  await expect(page.getByRole("tab", { name: /^Пройденные/ })).toHaveCount(0);
  await signOut(page);

  await signIn(page, B.email);
  await open(page, `/u/${A.username}`);
  await expect(page.getByTestId("traveller-profile")).toBeVisible();
  await expect(page.getByRole("tab", { name: /^Пройденные/ })).toHaveCount(0);
  await expect(page.getByText(BURANA.title)).toHaveCount(0);
  await expect(page.getByTestId("counter-completed")).toHaveCount(0);
});

test("Асель 👍 a tour Бакыт already 👍: both see the match", async ({ page }) => {
  expect((await rpcAs(B.email, "set_tour_like", { p_tour_id: HORSE.id })).status).toBe(200);
  await signIn(page, A.email);
  await open(page, `/tours/${HORSE.slug}`);
  // Бакыт wants it: the pill next to 👍.
  await expect(page.getByTestId("tour-friends")).toContainText(`${B.name} тоже хочет сюда`);
  await page.getByTestId("like-button").click();
  await expect(page.getByText("Добавлено в «Хочу поехать»")).toBeVisible();
  const sheet = page.getByTestId("wish-match-sheet");
  await expect(sheet).toContainText(`Совпадение: ${B.name} тоже хочет сюда`);
  await sheet.getByRole("button", { name: "Позже" }).click();
  await expect(sheet).toBeHidden();
  await signOut(page);

  await signIn(page, B.email);
  await open(page, "/");
  await page.locator("[data-testid=notifications-bell]:visible").click();
  await expect(
    page.getByTestId("notification").filter({ hasText: `Совпадение: ${A.name} тоже хочет` }),
  ).toBeVisible();
});

test("Бакыт presses «Поеду с тобой» on Асель's «Хочу поехать»", async ({ page }) => {
  await signIn(page, B.email);
  await open(page, `/u/${A.username}`);
  await page.getByRole("tab", { name: /^Хочу поехать/ }).click();
  const item = page.getByTestId("social-tour-row").filter({ hasText: HORSE.title });
  await item.getByTestId("go-with").click();
  await expect(item.getByTestId("go-with")).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(() =>
      sql(
        `select count(*) from public.social_notifications where recipient_id = '${A.id}' and kind = 'go_with_you'`,
      ),
    )
    .toBe("1");
});

test("Асель gathers a trip from the match, invites Бакыт, he joins, she sends one request", async ({
  page,
}) => {
  await signIn(page, A.email);
  await open(page, "/");
  await page.locator("[data-testid=notifications-bell]:visible").click();
  const match = page.getByTestId("notification").filter({ hasText: "Совпадение" });
  await match.getByRole("button", { name: "Собрать поездку" }).click();
  const form = page.getByRole("dialog").filter({ hasText: "Поездка вместе" });
  await form.getByTestId("trip-date").click();
  await pickFirstDay(page);
  await form.getByLabel("Заметка для друзей").fill("Едем верхом!");
  await form.getByRole("button", { name: "Собрать поездку" }).click();
  await expect(page).toHaveURL(/\/trips\/[a-f0-9]{20}$/);
  const code = page.url().split("/trips/")[1]!;

  await page.getByTestId("trip-invite").click();
  const invite = page.getByRole("dialog").filter({ hasText: "Позвать в поездку" });
  await invite.getByTestId(`invite-${B.username}`).check();
  await invite.getByTestId("invite-send").click();
  await expect(page.getByText("Приглашения отправлены")).toBeVisible();
  await expect(page.getByTestId("trip-members")).toContainText("Приглашение");
  await signOut(page);

  await signIn(page, B.email);
  await open(page, "/account/bookings");
  const together = page.getByTestId("trips-together");
  await expect(together).toContainText(`${A.name} зовёт в поездку`);
  await together.getByTestId("trip-invite-accept").click();
  await expect(page).toHaveURL(new RegExp(`/trips/${code}$`));
  await expect(page.getByTestId("trip-members").getByText("В деле")).toHaveCount(2);
  await signOut(page);

  await signIn(page, A.email);
  await open(page, `/trips/${code}`);
  await page.getByTestId("trip-send").click();
  const send = page.getByRole("dialog").filter({ hasText: "Одна заявка на всех" });
  await send.getByLabel("Телефон").fill("+996 555 000 101");
  await send.getByRole("button", { name: "Отправить" }).click();
  await expect(page.getByText("Заявка отправлена организатору")).toBeVisible();
  await expect
    .poll(() =>
      sql(`select participants_count || ':' || (group_trip_id is not null)::text from public.bookings
           where tourist_id = '${A.id}' and tour_id = '${HORSE.id}'`),
    )
    .toBe("2:true");
  // Sent: nothing to send again while the trip has the same people.
  await expect(page.getByTestId("trip-send")).toHaveCount(0);
  await expect(page.getByTestId("trip-resend")).toHaveCount(0);
});

test("the organizer sees «Группа друзей» with first names, accepts and completes it", async ({
  page,
}) => {
  await signIn(page, ORGANIZER);
  await open(page, "/organizer/bookings");
  const row = page
    .getByRole("button")
    .filter({ hasText: A.name })
    .filter({ hasText: HORSE.title })
    .first();
  await expect(row.getByTestId("organizer-group-badge")).toHaveText("Группа друзей · 2 чел.");
  await row.click();
  const panel = page.getByRole("dialog");
  await expect(panel.getByTestId("organizer-group")).toContainText(`${A.name}, ${B.name}`);
  await panel.getByRole("button", { name: "Принять" }).click();
  await expect(panel.getByText("Подтверждена").first()).toBeVisible();
  await expect
    .poll(() =>
      sql(
        `select status from public.group_trips where host_id = '${A.id}' and tour_id = '${HORSE.id}'`,
      ),
    )
    .toBe("accepted");

  // The day has come.
  sql(`update public.bookings set desired_date = '${yesterday()}' where tourist_id = '${A.id}' and tour_id = '${HORSE.id}';
       update public.group_trips set desired_date = '${yesterday()}' where host_id = '${A.id}' and tour_id = '${HORSE.id}';`);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await page.getByRole("dialog").getByRole("button", { name: "Тур проведён" }).click();
  await expect
    .poll(() =>
      sql(
        `select status from public.group_trips where host_id = '${A.id}' and tour_id = '${HORSE.id}'`,
      ),
    )
    .toBe("completed");
});

test("Бакыт has the tour in «Пройденные» and reviews it", async ({ page }) => {
  await signIn(page, B.email);
  await open(page, `/u/${B.username}`);
  await page.getByRole("tab", { name: /^Пройденные/ }).click();
  await expect(page.getByTestId("profile-section-completed")).toContainText(HORSE.title);

  await open(page, "/account/completed");
  const row = page.getByTestId("social-tour-row").filter({ hasText: HORSE.title });
  await row.getByRole("button", { name: "Оставить отзыв" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /^5/ }).click();
  await dialog.locator("textarea").fill("Ездили с друзьями на лошадях, всё прошло отлично!");
  await dialog.getByRole("button", { name: "Опубликовать отзыв" }).click();
  await expect
    .poll(() =>
      sql(
        `select count(*) from public.reviews where tourist_id = '${B.id}' and tour_id = '${HORSE.id}'`,
      ),
    )
    .toBe("1");
});

test("a stranger with the trip link asks to join; a guest is asked to sign in", async ({
  page,
}) => {
  const created = await rpcAs(A.email, "create_group_trip", {
    p_tour_id: LAKE.id,
    p_desired_date: sql(`select ((now() at time zone 'Asia/Bishkek')::date + 30)::text`),
  });
  const code = (created.body as { code: string }).code;

  await open(page, `/trips/${code}`);
  await expect(page.getByTestId("group-trip")).toContainText(`${A.name} собирает поездку`);
  await expect(page.getByRole("link", { name: "Войдите, чтобы присоединиться" })).toBeVisible();

  await signIn(page, C.email);
  await open(page, `/trips/${code}`);
  await expect(page.getByTestId("trip-members")).toHaveCount(0);
  await page.getByRole("button", { name: "Запросить участие" }).click();
  await expect(page.getByText("Запрос отправлен — собирающий решит").first()).toBeVisible();
  expect(
    sql(`select m.status from public.group_trip_members m join public.group_trips g on g.id = m.trip_id
         where g.code = '${code}' and m.user_id = '${C.id}'`),
  ).toBe("requested");
});

test("more people before the organizer answers: the host updates the request", async ({ page }) => {
  const trip = sql(
    `select id from public.group_trips where host_id = '${A.id}' and tour_id = '${LAKE.id}'`,
  );
  await rpcAs(A.email, "approve_trip_member", {
    p_trip_id: trip,
    p_user_id: C.id,
    p_approve: true,
  });
  await rpcAs(A.email, "send_trip_booking", {
    p_trip_id: trip,
    contact_name: A.name,
    contact_phone: "+996 555 000 101",
  });
  await rpcAs(C.email, "set_trip_seats", { p_trip_id: trip, p_seats: 2 });
  const people = () =>
    sql(
      `select participants_count from public.bookings where tourist_id = '${A.id}' and tour_id = '${LAKE.id}'`,
    );
  expect(people()).toBe("2");

  await signIn(page, A.email);
  await open(page, `/trips/${sql(`select code from public.group_trips where id = '${trip}'`)}`);
  await expect(page.getByTestId("trip-send")).toHaveCount(0);
  await expect(page.getByText("В заявке 2 человека, а в поездке уже 3 человека")).toBeVisible();
  await page.getByTestId("trip-resend").click();
  await expect(page.getByText("Заявка обновлена")).toBeVisible();
  await expect.poll(people).toBe("3");
  await expect(page.getByTestId("trip-resend")).toHaveCount(0);
});

test("nothing social for a guest on the home page and the tour page", async ({ page }) => {
  await open(page, "/");
  await expect(page.getByTestId("notifications-bell")).toHaveCount(0);
  await expect(page.getByTestId("home-friends")).toHaveCount(0);
  await expect(page.getByTestId("card-friends")).toHaveCount(0);
  await open(page, `/tours/${HORSE.slug}`);
  await expect(page.getByTestId("tour-friends")).toHaveCount(0);
  // The one exception: «Поехать с друзьями» signs in first.
  await page.getByTestId("go-with-friends").click();
  const signInFirst = page.getByRole("dialog");
  await expect(signInFirst.getByRole("link", { name: "Войти" })).toBeVisible();
  await expect(signInFirst.getByRole("link", { name: "Войти" })).toHaveAttribute(
    "href",
    new RegExp(`/login\\?redirect=.*${HORSE.slug}`),
  );
});

test("phones, 390 px: the profile, friends and the trip with the tab bar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, A.email);
  const code = sql(
    `select code from public.group_trips where host_id = '${A.id}' and tour_id = '${LAKE.id}'`,
  );
  for (const path of [`/u/${A.username}`, "/account/friends", `/trips/${code}`]) {
    await open(page, path);
    await expect(page.getByRole("navigation", { name: "Основная навигация" })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `${path}: no horizontal scroll`).toBeLessThanOrEqual(0);
  }
  // The bell on a phone opens the page.
  await page.locator("[data-testid=notifications-bell]:visible").click();
  await expect(page).toHaveURL(/\/account\/notifications$/);
});

test("a block hides both profiles", async ({ page }) => {
  await signIn(page, A.email);
  await open(page, `/u/${B.username}`);
  await page.getByTestId("profile-friend-menu").click();
  await page.getByRole("menuitem", { name: "Заблокировать" }).click();
  await page.getByTestId("profile-confirm-action").click();
  await expect(page.getByText("Заблокировано")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Профиль не найден" })).toBeVisible();
  await signOut(page);

  await signIn(page, B.email);
  await open(page, `/u/${A.username}`);
  await expect(page.getByRole("heading", { name: "Профиль не найден" })).toBeVisible();
  expect(
    sql(
      `select count(*) from public.friendships where user_low = '${A.id}' and user_high = '${B.id}'`,
    ),
  ).toBe("0");
});

test("Telegram: a friend request reaches the bot from its own queue", async () => {
  const CHAT = 700003;
  sql(`insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
       values ('${C.id}', ${CHAT}, ${CHAT}, true)`);
  await rpcAs(A.email, "send_friend_request", { target: C.id });
  const state = () =>
    sql(`select status from public.telegram_social_notifications
         where user_id = '${C.id}' and kind = 'friend_request'`);
  expect(state()).toBe("pending");
  expect(sql(`select count(*) from public.telegram_notifications where user_id = '${C.id}'`)).toBe(
    "0",
  );

  // One run of telegram-notify, as the scheduler calls it.
  const res = await fetch(`${SUPABASE_URL}/functions/v1/telegram-notify`, {
    method: "POST",
    headers: {
      "x-cron-secret": sql("select cron_secret from public.telegram_settings"),
      "content-type": "application/json",
    },
    body: "{}",
  });
  expect(res.status).toBe(200);
  type Call = {
    method: string;
    chat_id?: number;
    text?: string;
    reply_markup?: { inline_keyboard?: { url?: string; web_app?: { url: string } }[][] };
  };
  const calls = ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram;
  const sent = calls.find((c) => c.method === "sendMessage" && c.chat_id === CHAT);
  expect(sent?.text).toContain("Заявка в друзья");
  expect(sent?.text).toContain(A.name);
  // A link on an http site, the Mini App (web_app) on https (appButton).
  const button = sent?.reply_markup?.inline_keyboard?.[0]?.[0];
  expect(button?.url ?? button?.web_app?.url).toMatch(/\/account\/friends\?tab=friends$/);
  expect(state()).toBe("sent");
});
