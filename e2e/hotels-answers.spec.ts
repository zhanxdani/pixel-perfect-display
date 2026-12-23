import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import {
  PASSWORD,
  bishkekDay as day,
  mockPushBrowser,
  open,
  pushReceived,
  rpcAs,
  runMailer,
  runNotify,
  runPush,
  signIn,
  sql,
} from "./support/helpers";
import { message, sentTo, target } from "./support/telegram";

// Requests for a stay without Telegram (docs/hotels-plan.md, О6): the letters to
// the owner — a new request, a reminder after a day, a cancellation — and the
// answer to the guest by letter and as a notification of the browser. Nothing
// leaves the stand: the letters go to the Resend stand-in, the notifications to
// the push service one, the messages to the Telegram one.

const id = (n: number) => `e9e00000-0000-0000-0000-0000000000${n}`;
const TEAM = { id: id(41), email: "stay-team@e2e.kg", chat: 600_601 };
const HOST = { id: id(42), email: "stay-owner@e2e.kg" };
const GUEST = { id: id(43), email: "stay-guest@e2e.kg" };
const USERS = `'${TEAM.id}', '${HOST.id}', '${GUEST.id}'`;
/** The owner with an account and an address; one without an account: the team answers. */
const OWN = { host: id(51), hotel: id(52), unit: id(53) };
const LONE = { host: id(54), hotel: id(55), unit: id(56) };
const CHUY = "e1000000-0000-0000-0000-000000000001";

function clean() {
  sql(`
    delete from public.telegram_shop_notifications where kind like 'hotel_%';
    delete from public.booking_emails where hotel_request_id is not null;
    delete from public.push_notifications where kind = 'hotel_request_status';
    delete from public.hotel_requests where hotel_id in ('${OWN.hotel}', '${LONE.hotel}');
    delete from public.hotels where id in ('${OWN.hotel}', '${LONE.hotel}');
    delete from public.hotel_hosts where id in ('${OWN.host}', '${LONE.host}');
    delete from public.telegram_accounts where telegram_id = ${TEAM.chat};
    delete from auth.users where id in (${USERS});
  `);
}

async function as(who: { email: string }, fn: string, args: Record<string, unknown>) {
  const res = await rpcAs(who.email, fn, args);
  expect(res.status, `${fn}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
  return res.body as string;
}
const request = (unit: string, from: number, lang: string, more: Record<string, unknown> = {}) =>
  as(GUEST, "submit_hotel_request", {
    p_unit: unit,
    p_check_in: day(from),
    p_check_out: day(from + 2),
    p_quantity: 2,
    p_guests: 3,
    p_total: 12_000,
    p_name: "Анна <Б>",
    p_phone: "+996 555 300 603",
    p_comment: null,
    p_lang: lang,
    ...more,
  });
const answer = (request: string, status: string, text: string | null = null) =>
  as(HOST, "host_answer_hotel_request", { p_id: request, p_status: status, p_message: text });

/** The letters sent since the last look, oldest first. */
async function letters() {
  await mock("/__mock/reset", {});
  await runMailer();
  return (await mock("/__mock/state")).emails;
}
const longDay = (n: number, lang: string) =>
  new Intl.DateTimeFormat(lang, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day(n)}T00:00:00Z`));

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  clean();
  sql(`
    update public.site_flags set audience = 'all', percent = null, langs = null where key in ('hotels', 'web_push');
    update public.push_notifications set status = 'failed' where status in ('pending', 'sending');
    update public.booking_emails set status = 'failed' where status in ('pending', 'sending');
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${TEAM.id}', '${TEAM.email}', '${PASSWORD}', '{"name": "Жылдыз"}', now(), now() - interval '30 days'),
      ('${HOST.id}', '${HOST.email}', '${PASSWORD}', '{"name": "Токтогул"}', now(), now() - interval '30 days'),
      ('${GUEST.id}', '${GUEST.email}', '${PASSWORD}', '{"name": "Анна"}', now(), now() - interval '30 days');
    update public.profiles set is_moderator = true, username = 'stay_team' where id = '${TEAM.id}';
    update public.profiles set username = 'stay_owner' where id = '${HOST.id}';
    update public.profiles set username = 'stay_guest' where id = '${GUEST.id}';
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
      values ('${TEAM.id}', ${TEAM.chat}, ${TEAM.chat}, true);
    insert into public.hotel_hosts (id, user_id, name, whatsapp, region_id) values
      ('${OWN.host}', '${HOST.id}', 'Токтогул', '996700300602', '${CHUY}'),
      ('${LONE.host}', null, 'Э2Э Бермет', '996700300604', '${CHUY}');
    insert into public.hotels (id, host_id, kind, title, title_en, slug, description, region_id, place, address, photos, status, is_active) values
      ('${OWN.hotel}', '${OWN.host}', 'yurts', 'Юрты «Бриз»', 'Breeze yurts', 'e2e-yurty-briz',
        'Пять юрт у воды, свой причал, баня и завтраки из печи каждое утро.', '${CHUY}', 'Токтогул', 'Берег, 3-я стоянка',
        '{/demo/kyrgyzstan.jpg}', 'published', true),
      ('${LONE.hotel}', '${LONE.host}', 'house', 'Дом у реки', null, 'e2e-dom-u-reki',
        'Дом целиком: две спальни, кухня, баня и сад с яблонями у самой реки.', '${CHUY}', 'Ала-Арча', null,
        '{/demo/kyrgyzstan.jpg}', 'published', true);
    insert into public.hotel_units (id, hotel_id, kind, title, title_en, quantity, max_guests, price) values
      ('${OWN.unit}', '${OWN.hotel}', 'yurt', 'Юрта на четверых', 'Yurt for four', 5, 4, 3000),
      ('${LONE.unit}', '${LONE.hotel}', 'house', 'Весь дом', null, 2, 6, 3000);
  `);
});

test.afterAll(() => {
  clean();
  sql(`update public.site_flags set audience = 'off' where key in ('hotels', 'web_push')`);
});

test("the owner without Telegram gets a letter about a request, one more a day later, and the guest's change of mind", async () => {
  const stay = await request(OWN.unit, 20, "en", { p_comment: "Приедем поздно" });
  const [fresh, ...more] = await letters();
  expect(more).toHaveLength(0);
  expect(fresh!.to).toBe(HOST.email);
  expect(fresh!.subject).toBe("Новая заявка на жильё: Юрты «Бриз»");
  for (const part of [
    "Анна <Б> хочет остановиться у вас: «Юрты «Бриз»».",
    "Место: Юрта на четверых × 2",
    `Заезд: ${longDay(20, "ru")}`,
    `Выезд: ${longDay(22, "ru")}`,
    "Ночей: 2",
    "Гостей: 3",
    "Сумма: 12 000 сом",
    "Телефон гостя: +996 555 300 603",
    "Комментарий: Приедем поздно",
  ])
    expect(fresh!.text).toContain(part);
  expect(fresh!.text).toMatch(/Открыть заявки: http\S+\/hotel-cabinet\?tab=requests/);
  expect(fresh!.html).toContain("Анна &lt;Б&gt;");
  // The owner has been told: the team is not asked to answer for them.
  await runNotify();
  expect(await sentTo(TEAM.chat)).toHaveLength(0);

  sql(`update public.hotel_requests set created_at = now() - interval '25 hours' where id = '${stay}';
    select public.hotels_remind()`);
  const [reminder, ...rest] = await letters();
  expect(rest).toHaveLength(0);
  expect(reminder!.to).toBe(HOST.email);
  expect(reminder!.subject).toBe("Гость ждёт ответа больше суток: Юрты «Бриз»");
  expect(reminder!.text).toContain("Телефон гостя: +996 555 300 603");
  expect(reminder!.text).toContain("заявка закроется сама");

  await as(GUEST, "cancel_hotel_request", { p_id: stay });
  const [gone] = await letters();
  expect(gone!.to).toBe(HOST.email);
  expect(gone!.subject).toBe("Гость отменил заявку на жильё: Юрты «Бриз»");
  expect(gone!.text).not.toContain("+996 555 300 603");
  expect(gone!.text).not.toContain("снова свободны");
});

test("the guest without Telegram gets the answer by letter in the request's language and on the phone in the phone's", async () => {
  const phone = await mockPushBrowser();
  sql(`insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, lang)
    values ('${GUEST.id}', '${phone.endpoint}', '${phone.p256dh}', '${phone.auth}', 'ky')`);
  const news = async () => {
    await runPush();
    return (await pushReceived(phone)).at(-1)!.payload!;
  };

  const stay = await request(OWN.unit, 20, "en");
  await answer(stay, "accepted", "Встретим у моста");
  const accepted = (await letters()).find((x) => x.to === GUEST.email)!;
  expect(accepted.subject).toBe("You are expected: your stay request is accepted — Breeze yurts");
  for (const part of [
    "Place: Yurt for four × 2",
    `Check-in: ${longDay(20, "en-US")}`,
    "Total: 12 000 som",
    "Address: Берег, 3-я стоянка",
    "WhatsApp: +996700300602",
    "The owner writes: Встретим у моста",
    "You pay the owner on the spot.",
  ])
    expect(accepted.text).toContain(part);
  expect(accepted.text).toMatch(/My requests: http\S+\/en\/account\/bookings\?tab=hotels/);

  const first = await news();
  expect(first.title).toBe("Сизди күтүшөт: турак жайга өтүнмөңүз кабыл алынды");
  expect(first.body).toContain("Юрты «Бриз»");
  expect(first.path).toBe("/ky/account/bookings?tab=hotels");
  // What a locked screen shows does not say where the guest will live.
  expect(JSON.stringify(first)).not.toMatch(/стоянка|996700300602/);

  await answer(stay, "cancelled", "Прорвало трубу");
  const cancelled = (await letters()).find((x) => x.to === GUEST.email)!;
  expect(cancelled.subject).toBe("The owner cancelled your stay request — Breeze yurts");
  expect(cancelled.text).toContain("The owner writes: Прорвало трубу");
  expect(cancelled.text).not.toContain("Берег");
  expect((await news()).title).toBe("Ээси турак жайга өтүнмөңүздү жокко чыгарды");

  const no = await request(OWN.unit, 30, "ky");
  await answer(no, "rejected", "Бош орун жок");
  const rejected = (await letters()).find((x) => x.to === GUEST.email)!;
  expect(rejected.subject).toBe("Турак жайга өтүнмөңүз кабыл алынган жок — Юрты «Бриз»");
  expect(rejected.text).toContain("Ээси жазат: Бош орун жок");
  expect((await news()).title).toBe("Турак жайга өтүнмөңүз кабыл алынган жок");

  // Nobody answered before the day of arrival.
  const late = await request(OWN.unit, 40, "ru");
  sql(`update public.hotel_requests set check_in = '${day(0)}', check_out = '${day(2)}' where id = '${late}';
    select public.hotels_expire()`);
  const expired = (await letters()).find((x) => x.to === GUEST.email)!;
  expect(expired.subject).toBe("Владелец не ответил на заявку на жильё — Юрты «Бриз»");
  expect(expired.text).toContain("Попробуйте другое жильё.");
  expect((await news()).title).toBe("Ээси турак жайга өтүнмөңүзгө жооп берген жок");
});

test("an owner without an account: the bot reminds the team", async () => {
  const stay = await request(LONE.unit, 20, "ru");
  await runNotify();
  expect((await message(TEAM.chat, "Новая заявка на жильё")).text).toContain("Э2Э Бермет");
  sql(`update public.hotel_requests set created_at = now() - interval '25 hours' where id = '${stay}';
    select public.hotels_remind()`);
  await runNotify();
  const reminder = await message(TEAM.chat, "Гость ждёт ответа больше суток");
  expect(reminder.text).toContain("«Дом у реки»");
  expect(reminder.text).toContain("Гость: Анна &lt;Б&gt;, +996 555 300 603");
  expect(reminder.text).toContain("Владелец: Э2Э Бермет");
  expect(target(reminder, "Написать владельцу в WhatsApp")).toBe("https://wa.me/996700300604");
  expect(target(reminder, "Открыть заявки")).toMatch(/\/admin\/hotels\?tab=requests$/);
});

test("the page that answers starts all three: the letters, the bot and the notifications", async ({
  page,
}) => {
  await request(OWN.unit, 50, "ru");
  await signIn(page, HOST.email);
  await open(page, "/hotel-cabinet?tab=requests");
  const started = ["booking-emails", "telegram-notify", "push-notify"].map((fn) =>
    page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith(`/functions/v1/${fn}`)),
  );
  await page.getByRole("button", { name: "Принять" }).first().click();
  await Promise.all(started);
});
