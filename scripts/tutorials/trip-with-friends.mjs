#!/usr/bin/env node
// Lesson 8 — «Как поехать в тур с друзьями» (docs/tutorials-videos-plan.md, «Промпт 8»).
// Aigul gathers a trip and calls Nurbek (they are friends on the stand); Nurbek
// joins from his own phone; Aigul sends one request for everyone.
//
//   node scripts/tutorials/trip-with-friends.mjs   →   tutorial-videos/08-trip-with-friends/
import { open, sql, tutorial } from "./lib.mjs";

const AIGUL = "e0000000-0000-0000-0000-000000000003";
const NURBEK = "e0000000-0000-0000-0000-000000000005";
// Recording again on the same stand: the trip and the request of the take before are gone.
sql(`delete from public.bookings where tourist_id = '${AIGUL}';
     delete from public.group_trips where host_id = '${AIGUL}';
     delete from public.social_notifications where recipient_id in ('${AIGUL}', '${NURBEK}')`);
// The departure of Son-Kul with free seats: the trip is gathered for its day.
const DEPARTURE = new Date(
  sql(
    "select starts_on from public.tour_departures where id = 'f7000000-0000-0000-0000-000000000001'",
  ),
);
const DAY = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
})
  .format(DEPARTURE)
  .replace(/\s*г\.$/, "");

const closeNotice = (page) =>
  page
    .getByRole("button", { name: "Понятно" })
    .click({ timeout: 4000 })
    .catch(() => {});

await tutorial({
  number: 8,
  slug: "trip-with-friends",
  audience: "tourist",
  title: {
    ru: "Как поехать в тур с друзьями",
    en: "How to go on a tour with friends",
    ky: "Турга достор менен кантип баруу керек",
  },
  description: {
    ru: "На странице тура нажмите «Поехать с друзьями», выберите дату и соберите поездку. Позовите друзей из списка или отправьте им ссылку — друг нажимает «Я в деле». Когда все собрались, нажмите «Отправить заявку организатору»: он получит одну заявку на всю компанию. Друзей на Tourricon находят по никнейму в «Профиле» → «Друзья».",
    en: "On a tour page tap “Go with friends”, choose a date and gather the trip. Invite friends from your list or send them the link — a friend taps “I'm in”. When everyone is in, tap “Send the request to the tour operator”: they get one request for the whole group. You find friends on Tourricon by nickname in “Profile” → “Friends”.",
    ky: "Турдун бетинде «Достор менен баруу» баскычын басып, күндү тандап, сапарды чогултуңуз. Досторду тизмеден чакырыңыз же аларга шилтеме жөнөтүңүз — дос «Мен барам» баскычын басат. Баары чогулганда «Уюштуруучуга өтүнмө жөнөтүү» баскычын басыңыз: ал бүт топко бир өтүнмө алат. Tourricon'до досторду «Профиль» → «Достор» бөлүмүнөн никнейм боюнча табышат.",
  },
  user: "aigul@example.com",
  warm: ["/account", "/account/friends"],
  start: "/tours/son-kul-yurts",
  async record(t) {
    const aigul = t.page;
    await aigul.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await t.cut(() => closeNotice(aigul));

    t.scene("Страница тура → «Поехать с друзьями» → «Поездка вместе»: дата → «Собрать поездку»");
    const withFriends = aigul.getByRole("button", { name: "Поехать с друзьями" });
    await t.pause(500);
    await t.scrollTo(withFriends, { at: 0.42, pause: 300 });
    await t.caption("Соберите друзей\nв одну заявку", { at: "top" });
    await t.pause(1500);
    await t.tap(withFriends, { pause: 1300 });
    let dialog = aigul.getByRole("dialog");
    await t.tap(dialog.locator("#trip-date"), { pause: 900 });
    const day = aigul.getByRole("button", { name: new RegExp(DAY) });
    if (!(await day.isVisible()))
      await t.tap(aigul.getByRole("button", { name: "Go to the Next Month" }), { pause: 500 });
    await t.caption(null);
    await t.tap(day, { pause: 1100 });
    await t.tap(dialog.getByRole("button", { name: "Собрать поездку" }), { pause: 300 });
    await aigul.waitForURL(/\/trips\//);
    await t.pause(1700);

    t.scene("«Позвать друзей» → Нурбек; «Скопировать ссылку»");
    const invite = aigul.getByRole("button", { name: "Позвать друзей" });
    await t.scrollTo(invite, { at: 0.42, pause: 300 });
    await t.caption("Позовите друзей\nиз своего списка");
    await t.pause(2300);
    await t.caption(null);
    await t.tap(invite, { pause: 1100 });
    dialog = aigul.getByRole("dialog");
    await t.tap(dialog.getByText("Нурбек Алиев"), { pause: 800 });
    await t.tap(dialog.getByRole("button", { name: "Позвать друзей" }), { pause: 1300 });
    await t.caption("Или отправьте им ссылку");
    await t.tap(aigul.getByRole("button", { name: "Скопировать ссылку" }), { pause: 2200 });
    await t.caption(null);

    t.scene("Так видит друг: Нурбек открывает ссылку → «Я в деле»");
    const nurbek = await t.newPage("nurbek@example.com");
    await closeNotice(nurbek);
    await open(nurbek, new URL(aigul.url()).pathname);
    await t.use(nurbek);
    await t.caption("Так видит друг", { at: "top" });
    await t.pause(1900);
    const imIn = nurbek.getByRole("button", { name: "Я в деле" });
    await t.scrollTo(imIn, { at: 0.5, pause: 700 });
    await t.tap(imIn, { pause: 2000 });
    await t.caption(null);

    t.scene("Снова Айгуль: участники, «Сколько вас» → «Отправить заявку организатору»");
    await aigul.reload();
    const send = aigul.getByRole("button", { name: "Отправить заявку организатору" });
    await send.waitFor();
    await aigul.getByText("Участники").scrollIntoViewIfNeeded();
    await t.use(aigul);
    await t.scrollTo(aigul.getByRole("heading", { name: "Участники" }), { at: 0.14, pause: 300 });
    await t.caption("Одна заявка\nна всю компанию");
    await t.poster();
    await t.pause(1800);
    await t.scrollTo(send, { at: 0.5, pause: 500 });
    await t.caption(null);
    await t.tap(send, { pause: 1900 });
    await t.tap(aigul.getByRole("dialog").getByRole("button", { name: "Отправить" }), {
      pause: 2600,
    });

    t.scene("«Профиль» → «Друзья»: «Найти по @нику или имени»");
    await t.tap(aigul.getByRole("link", { name: "Профиль" }).last(), { pause: 900 });
    await t.tap(aigul.getByRole("link", { name: "Друзья" }), { pause: 900 });
    await t.tap(aigul.locator("main button", { hasText: /^Друзья/ }), { pause: 500 });
    await t.caption("Друзей на Tourricon находят\nпо никнейму или по ссылке");
    await t.pause(3000);
  },
});
