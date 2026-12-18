import { expect, test } from "@playwright/test";
import { mock, resetEsim, runWorker } from "./support/esim";
import {
  newTraveller,
  open,
  rpcAs,
  runMailer,
  runNotify,
  signIn,
  signOut,
  sql,
} from "./support/helpers";

// The rewards of the leagues (docs/xp.md, «Награды»; task 10 of the XP plan):
// the organizer gives Gold and up −7% in «Скидки по лигам», the tour page shows
// it and a Gold traveller sees his own price, the booking keeps a snapshot of
// the discount, the organizer reads «Скидка лиги Золото −7%: 2 325 сом вместо
// 2 500» in the cabinet, the email and Telegram; the eSIM checkout shows
// «−5% · Золото» and the order keeps it, the admin sees it at the order.
// The flag league_discounts is turned on here and off again after.

const ORGANIZER = {
  email: "altyn@e2e.kg",
  id: "e0000000-0000-0000-0000-000000000002",
  chat: 500_301,
};
const ORG_PROFILE = "e4000000-0000-0000-0000-000000000001";
const HIKE = { id: "e5000000-0000-0000-0000-000000000001", slug: "ala-archa-hike" };
const GOLD = "league-gold@e2e.kg";
const CLOSED =
  "sales_enabled = false, markup_percent = 0, payment_instructions_ru = null, install_video_url = null";

/** «2 325» as Intl gives it in Russian: a no-break space between the thousands. */
const num = (s: string) => new RegExp(s.replace(/ /g, "[\\s\\u00a0\\u202f]"));

type Call = { method: string; chat_id?: number; text?: string };
const toOrganizer = async () =>
  ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram.filter(
    (c) => c.method === "sendMessage" && c.chat_id === ORGANIZER.chat,
  );

const goldId = () => sql(`select id from auth.users where email = '${GOLD}'`);

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  newTraveller(GOLD, "league_gold", "Жибек");
  sql(`
    insert into public.traveller_xp (user_id, total, league_code)
    values ((select id from auth.users where email = '${GOLD}'), 1200, 'gold');
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
    values ('${ORGANIZER.id}', ${ORGANIZER.chat}, ${ORGANIZER.chat}, true)
    on conflict (user_id) do update set chat_id = excluded.chat_id, telegram_id = excluded.telegram_id,
      bot_can_message = true;
    delete from public.organizer_league_discounts where organizer_id = '${ORG_PROFILE}';
    update public.site_flags set audience = 'all', percent = null, langs = null where key = 'league_discounts';
    update public.booking_email_settings set last_run_at = null where id;
    update public.telegram_settings set last_run_at = null where id;
  `);
});

test.afterAll(async () => {
  const id = goldId();
  sql(`
    update public.site_flags set audience = 'off', percent = null, langs = null where key = 'league_discounts';
    delete from public.organizer_league_discounts where organizer_id = '${ORG_PROFILE}';
    delete from public.telegram_notifications where booking_id in (select id from public.bookings where tourist_id = '${id}')
      or user_id = '${ORGANIZER.id}';
    delete from public.booking_emails where booking_id in (select id from public.bookings where tourist_id = '${id}');
    delete from public.bookings where tourist_id = '${id}';
    delete from public.telegram_accounts where user_id = '${ORGANIZER.id}';
  `);
  await resetEsim(CLOSED);
  sql(`delete from public.traveller_xp where user_id = '${id}';
    delete from auth.users where id = '${id}';`);
});

test("the organizer gives Gold and up −7% on every tour", async ({ page }) => {
  await signIn(page, ORGANIZER.email);
  await open(page, "/organizer/tours");
  await page.getByTestId("league-discounts-link").click();
  await expect(page).toHaveURL(/\/organizer\/discounts$/);
  await expect(page.getByRole("heading", { level: 1, name: "Скидки по лигам" })).toBeVisible();

  const form = page.getByTestId("discount-all");
  await form.locator("select[name=min_league]").selectOption("gold");
  await form.locator("input[name=percent]").fill("31");
  await expect(form.getByRole("button", { name: "Сохранить" })).toBeDisabled();
  await form.locator("input[name=percent]").fill("7");
  await expect(form).toContainText(num("2 500 сом → 2 325 сом"));
  await form.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Скидка сохранена")).toBeVisible();
  await expect(page.getByTestId("discount-all")).toContainText("−7% для лиги «Золото» и выше");
  expect(
    sql(`select min_league || ' ' || percent from public.organizer_league_discounts
      where organizer_id = '${ORG_PROFILE}' and tour_id is null`),
  ).toBe("gold 7");
});

test("the tour page: «−7% для Золота и выше», a Gold traveller sees his price", async ({
  page,
}) => {
  await open(page, `/tours/${HIKE.slug}`);
  const box = page.getByTestId("tour-league-discount").first();
  await expect(box).toContainText("Скидка лиги −7% для Золота и выше");
  await expect(box.getByRole("link", { name: /Войдите/ })).toBeVisible();

  await signIn(page, GOLD);
  await open(page, `/tours/${HIKE.slug}`);
  await expect(page.getByTestId("tour-league-price").first()).toContainText(
    num("Ваша цена: 2 325 сом вместо 2 500"),
  );
});

test("the booking keeps the discount: cabinet, email and Telegram say it", async ({ page }) => {
  const inTen = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  const created = await rpcAs(GOLD, "create_booking", {
    tour_id: HIKE.id,
    contact_name: "Жибек",
    contact_phone: "+996 700 555 010",
    contact_email: "",
    desired_date: inTen,
    participants_count: 1,
    comment: "",
  });
  expect(created.status).toBe(200);
  const bookingId = created.body as string;
  expect(
    sql(`select (league_discount ->> 'percent') || ' ' || (league_discount ->> 'total_discounted_kgs')
      from public.bookings where id = '${bookingId}'`),
  ).toBe("7 2325");

  // A changed discount does not touch the booking made before.
  await rpcAs(ORGANIZER.email, "organizer_save_league_discount", {
    p_tour: null,
    p_min_league: "gold",
    p_percent: 10,
  });
  expect(
    sql(
      `select league_discount ->> 'total_discounted_kgs' from public.bookings where id = '${bookingId}'`,
    ),
  ).toBe("2325");

  const line = num("Скидка лиги Золото −7%: 2 325 сом вместо 2 500");
  await runMailer();
  const email = (
    (await mock("/__mock/state")).emails as { to: string; text: string; subject: string }[]
  )
    // This booking's letter: other specs book with the same organizer, and the
    // mailer sends theirs in the same run.
    .find(
      (e) =>
        e.to === ORGANIZER.email && e.subject.includes("Новая заявка") && e.text.includes("Жибек"),
    );
  expect(email?.text).toMatch(line);

  await runNotify();
  const message = (await toOrganizer()).find((c) => c.text?.includes("Новая заявка"));
  expect(message?.text).toMatch(line);

  await signIn(page, ORGANIZER.email);
  await open(page, "/organizer/bookings");
  await expect(page.getByTestId("league-discount").first()).toContainText(line);
  await signOut(page);
});

test("eSIM: the checkout shows «−5% · Золото», the order and the admin keep it", async ({
  page,
}) => {
  await resetEsim("sales_enabled = true, markup_percent = 20");
  await runWorker(); // the catalogue
  await signIn(page, GOLD);
  await open(page, "/esim?to=GE");
  await page.locator("article").first().getByRole("button", { name: "Купить" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("esim-league-discount")).toContainText("−5% · Золото");
  const shown = (await dialog.textContent()) ?? "";
  await dialog.getByRole("button", { name: "Заказать" }).click();
  await expect(page).toHaveURL(/\/account\/esim\?id=/);
  const [league, price, list] = sql(
    `select league_code || ' ' || league_percent || '|' || price_usd || '|' || price_list_usd
      from public.esim_orders where user_id = '${goldId()}' order by created_at desc limit 1`,
  ).split("|");
  expect(league).toBe("gold 5");
  expect(Number(price)).toBeLessThan(Number(list));
  // The checkout said the price the order got, and the price without the discount.
  expect(shown).toContain(`$${Number(price).toFixed(2)}`);
  expect(shown).toContain(`$${Number(list).toFixed(2)}`);

  await signOut(page);
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/esim");
  await expect(page.getByTestId("esim-league-switch")).toBeVisible();
  await expect(
    page
      .getByRole("row", { name: new RegExp(GOLD.replace(".", "\\.")) })
      .getByTestId("esim-order-league"),
  ).toContainText("−5% · Золото");
});
