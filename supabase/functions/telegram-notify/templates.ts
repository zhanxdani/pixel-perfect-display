// Telegram messages about bookings (docs/telegram.md): short, in the
// recipient's language, the same facts as the emails
// (supabase/functions/booking-emails/templates.ts), a button to the right
// page. The organizer's «new booking» has «Подтвердить» / «Отклонить».
// «Модератор поправил тур» (tour_edited, docs/moderators.md): what changed,
// the moderator's comment, a button to the tour's form. «Новый вход через
// WhatsApp» (whatsapp_login, docs/whatsapp.md): the person learns of a sign-in
// by a message, which nobody could ask them to confirm; a button to the profile.
// The ram (docs/kochkor-helper.md, «В Telegram»): «Заявка подтверждена» and
// «Завтра поездка» (trip_reminder, the evening before) carry the organizer's
// «Что взять с собой» and a button to the ram's full list on the tour page.
// «Заявка ждёт ответа» (booking_reminder, docs/booking-emails.md,
// «Напоминания»): 12 and 36 hours after a request nobody answered, the same
// facts and buttons as «Новая заявка».
// The moderation's answer (tour_published, tour_rejected, docs/moderators.md,
// «Причины отказа»): «Тур опубликован» with «Открыть тур», «Тур не прошёл
// модерацию» with the reasons, the moderator's note and «Исправить».
// «Турист отметил тур состоявшимся» (xp_tourist_completed, docs/xp.md): the
// organizer can dispute it until the date, a button «Оспорить» to the requests.

import {
  appButton,
  escapeHtml,
  type InlineButton,
  type InlineKeyboard,
} from "../_shared/telegram-api.ts";
import { groupFact, type BookingGroup } from "./social.ts";
import { fixTourUrl, rejectionTitles } from "../_shared/tour-rejection.ts";
import { leagueDiscountLines, type LeagueDiscountData } from "../_shared/league-discount.ts";

export type Lang = "ru" | "en" | "ky";

export type TelegramJob = {
  id: string;
  kind:
    | "booking_new"
    | "booking_reminder"
    | "booking_accepted"
    | "booking_rejected"
    | "booking_cancelled_by_tourist"
    | "booking_cancelled_by_organizer"
    | "booking_completed"
    | "tour_edited"
    | "whatsapp_login"
    | "trip_reminder"
    | "seat_free"
    | "tour_purge_soon"
    | "tour_published"
    | "tour_rejected"
    | "xp_tourist_completed"
    | "test";
  dedupe_key: string;
  chat_id: number;
  lang: Lang;
  booking_id: string | null;
  user_id: string | null;
  site_url: string;
  data: {
    tour_title?: string;
    organizer_name?: string;
    tourist_name?: string;
    desired_date?: string;
    participants?: number;
    comment?: string | null;
    tourist_phone?: string | null;
    tourist_email?: string | null;
    tourist_lang?: string | null;
    phone?: string | null;
    whatsapp?: string | null;
    telegram?: string | null;
    reason?: string | null;
    /** tour_edited: the tour, the parts of the form that changed, the comment. */
    tour_id?: string;
    fields?: string[];
    note?: string | null;
    /** A booking of a group trip (docs/social.md): first names, no contacts. */
    group?: BookingGroup;
    /** booking_new, booking_reminder: the booking's league discount (docs/xp.md, «Награды»). */
    league_discount?: LeagueDiscountData;
    /** booking_reminder: 1 — the first reminder (12 h), 2 — the second (36 h); how long the traveller waits. */
    step?: number;
    hours?: number;
    /** xp_tourist_completed: until when the organizer can dispute the mark (timestamptz). */
    award_after?: string;
    /** The ram: the tour's page and the organizer's «Что взять с собой». */
    tour_slug?: string;
    what_to_bring?: string[];
    /** seat_free (docs/departures.md): the departure and the seats free on it. */
    departure_id?: string;
    seats_left?: number;
    /** tour_purge_soon (docs/trash.md): the deleted tour, when it is wiped out, who deleted it. */
    title?: string;
    purge_after?: string;
    by_owner?: boolean;
    /** Who deleted it: the author, the team, or nobody known (a tour deleted before the trash). */
    by?: "owner" | "staff" | "unknown";
    /** tour_rejected: the reasons (codes of _tour_rejection_codes()); the note is `reason`. */
    codes?: string[];
  };
};

/** The parts of the tour's form a moderator's edit names (admin_save_tour). */
export type TourEditField =
  | "title"
  | "short_description"
  | "description"
  | "kind"
  | "places"
  | "world"
  | "photos"
  | "details"
  | "program"
  | "lists";

const LOCALE: Record<Lang, string> = { ru: "ru-RU", en: "en-US", ky: "ky-KG" };

export function formatDate(value: string | undefined, lang: Lang) {
  if (!value) return "—";
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return value;
  try {
    return new Intl.DateTimeFormat(LOCALE[lang], {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return value;
  }
}

/** «13 октября 2026, 14:05» (Bishkek time) from a timestamptz. */
export function formatDateTime(value: string | undefined, lang: Lang) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try {
    return new Intl.DateTimeFormat(LOCALE[lang], {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Bishkek",
    }).format(date);
  } catch {
    return value;
  }
}

export const T = {
  ru: {
    date: "Дата",
    people: "Человек",
    comment: "Комментарий",
    reason: "Причина",
    contacts: "Контакты организатора",
    tourist_contacts: "Контакты туриста",
    accept: "✅ Подтвердить",
    reject: "❌ Отклонить",
    open: "Открыть заявки",
    myTrips: "Мои поездки",
    tours: "Смотреть туры",
    review: "Оставить отзыв",
    booking_new: (name: string, tour: string) =>
      `🆕 <b>Новая заявка</b>\n${name} хочет поехать с вами: «${tour}».`,
    xp_tourist_completed: (name: string, tour: string) =>
      `🏁 <b>Турист отметил тур состоявшимся</b>\n${name}: «${tour}».`,
    xpDispute: "Оспорить",
    xpDisputeUntil: "Оспорить до",
    xpHint:
      "После этого срока участники получат за тур опыт Tourricon. Тура не было — нажмите «Оспорить» в заявке.",
    booking_reminder: (step: number, name: string, tour: string) =>
      step > 1
        ? `⏰ <b>Турист всё ещё ждёт ответа</b>\n${name} оставил заявку на «${tour}», и ответа пока нет.`
        : `⏰ <b>Заявка ждёт ответа</b>\n${name} хочет поехать с вами: «${tour}».`,
    waiting: (hours: number) => `Ждёт ответа: ${hours} ч`,
    answerHint:
      "Подтвердите или отклоните заявку: без ответа турист уходит к другим организаторам.",
    booking_accepted: (org: string, tour: string) =>
      `✅ <b>Заявка подтверждена</b>\n${org} подтвердил вашу заявку на тур «${tour}». Свяжитесь с организатором, чтобы договориться о деталях.`,
    booking_rejected: (org: string, tour: string) =>
      `❌ <b>Заявка отклонена</b>\n${org} не смог принять вашу заявку на тур «${tour}».`,
    booking_cancelled_by_tourist: (name: string, tour: string) =>
      `↩️ <b>Турист отменил заявку</b>\n${name} отменил заявку на тур «${tour}».`,
    booking_cancelled_by_organizer: (org: string, tour: string) =>
      `↩️ <b>Поездка отменена</b>\n${org} отменил вашу поездку «${tour}».`,
    booking_completed: (org: string, tour: string) =>
      `🏁 <b>Как прошла поездка?</b>\nПоездка «${tour}» с ${org} отмечена как состоявшаяся. Оставьте отзыв: на это есть 60 дней.`,
    test: "👋 Это тестовое сообщение от Tourricon. Уведомления о заявках будут приходить сюда.",
    tour_edited: (tour: string, fields: string) =>
      `✏️ <b>Модератор поправил тур</b>\nВ туре «${tour}» изменено: ${fields}. Цена не менялась.`,
    note: "Комментарий модератора",
    openTour: "Открыть тур",
    bring: "🎒 Что взять",
    packButton: "🎒 Что взять с собой",
    trip_reminder: (tour: string) =>
      `⏰ <b>Завтра поездка</b>\n«${tour}». Проверьте, всё ли собрано, и сохраните контакты организатора.`,
    seat_free: (tour: string) =>
      `🎉 <b>Освободилось место</b>\nНа «${tour}» снова можно записаться — пока место не заняли.`,
    seatsFree: "Свободно мест",
    tour_purge_soon: (tour: string, date: string) =>
      `🗑 <b>Удалённый тур скоро сотрётся насовсем</b>\nТур «${tour}» сотрётся вместе с фото ${date}.`,
    purgeOwn: "Если удалили по ошибке, верните его: «Мои туры» → «Удалённые».",
    purgeStaff: "Тур удалила команда Tourricon. Если это ошибка, напишите нам.",
    purgeUnknown: "Если тур нужен, напишите нам: вернём.",
    openDeleted: "Открыть «Удалённые»",
    writeUs: "Написать нам",
    bookNow: "Записаться",
    whatsapp_login:
      "🔐 <b>Новый вход в Tourricon через WhatsApp</b>\nВ ваш аккаунт только что вошли, отправив сообщение с нашего сайта. Если это были не вы — отвяжите WhatsApp в профиле и напишите нам: support@tourricon.com.",
    openProfile: "Открыть профиль",
    tour_published: (tour: string) =>
      `✅ <b>Тур опубликован</b>\n«${tour}» прошёл модерацию и уже виден туристам в каталоге.`,
    tour_rejected: (tour: string) =>
      `❌ <b>Тур не прошёл модерацию</b>\n«${tour}» вернули на доработку.`,
    whatToFix: "Что исправить",
    moderatorNote: "Пояснение модератора",
    fixHint: "Исправьте тур и нажмите «Опубликовать» снова.",
    fixTour: "✏️ Исправить",
    fields: {
      title: "название",
      short_description: "краткое описание",
      description: "описание",
      kind: "вид тура",
      places: "места",
      world: "маршрут",
      photos: "фото",
      details: "условия",
      program: "программа по дням",
      lists: "что входит и что взять",
    },
    status: {
      accepted: "✅ Подтверждена",
      rejected: "❌ Отклонена",
      cancelled: "↩️ Отменена",
      completed: "🏁 Состоялась",
      new: "🆕 Новая",
    },
  },
  en: {
    date: "Date",
    people: "People",
    comment: "Comment",
    reason: "Reason",
    contacts: "Operator's contacts",
    tourist_contacts: "Traveller's contacts",
    accept: "✅ Accept",
    reject: "❌ Decline",
    open: "Open requests",
    myTrips: "My trips",
    tours: "Browse tours",
    review: "Write a review",
    booking_new: (name: string, tour: string) =>
      `🆕 <b>New request</b>\n${name} wants to go with you: “${tour}”.`,
    xp_tourist_completed: (name: string, tour: string) =>
      `🏁 <b>A traveller marked the tour as done</b>\n${name}: “${tour}”.`,
    xpDispute: "Dispute",
    xpDisputeUntil: "Dispute until",
    xpHint:
      "After this date the participants get Tourricon experience for the tour. If it did not take place, press “Dispute” on the request.",
    booking_reminder: (step: number, name: string, tour: string) =>
      step > 1
        ? `⏰ <b>The traveller is still waiting</b>\n${name} asked for “${tour}” and has no answer yet.`
        : `⏰ <b>A request is waiting for your answer</b>\n${name} wants to go with you: “${tour}”.`,
    waiting: (hours: number) => `Waiting: ${hours} h`,
    answerHint:
      "Accept or decline the request: without an answer the traveller goes to other operators.",
    booking_accepted: (org: string, tour: string) =>
      `✅ <b>Request accepted</b>\n${org} accepted your request for “${tour}”. Get in touch with the operator to agree on the details.`,
    booking_rejected: (org: string, tour: string) =>
      `❌ <b>Request declined</b>\n${org} could not accept your request for “${tour}”.`,
    booking_cancelled_by_tourist: (name: string, tour: string) =>
      `↩️ <b>The traveller cancelled</b>\n${name} cancelled the request for “${tour}”.`,
    booking_cancelled_by_organizer: (org: string, tour: string) =>
      `↩️ <b>Trip cancelled</b>\n${org} cancelled your trip “${tour}”.`,
    booking_completed: (org: string, tour: string) =>
      `🏁 <b>How was the trip?</b>\nYour trip “${tour}” with ${org} is marked as done. Leave a review: you have 60 days.`,
    test: "👋 This is a test message from Tourricon. Booking updates will arrive here.",
    tour_edited: (tour: string, fields: string) =>
      `✏️ <b>A moderator edited your tour</b>\nChanged in “${tour}”: ${fields}. The price is the same.`,
    note: "The moderator's comment",
    openTour: "Open the tour",
    bring: "🎒 What to bring",
    packButton: "🎒 What to bring",
    trip_reminder: (tour: string) =>
      `⏰ <b>Your trip is tomorrow</b>\n“${tour}”. Check that you have packed everything and keep the operator's contacts at hand.`,
    seat_free: (tour: string) =>
      `🎉 <b>A seat is free</b>\n“${tour}” can be booked again — before someone else takes the seat.`,
    seatsFree: "Seats free",
    tour_purge_soon: (tour: string, date: string) =>
      `🗑 <b>A deleted tour will be erased soon</b>\nThe tour “${tour}” will be erased for good, with its photos, on ${date}.`,
    purgeOwn:
      "If you deleted it by mistake, restore it: “Мои туры” → “Удалённые” (the cabinet is in Russian).",
    purgeStaff: "The Tourricon team deleted this tour. If it is a mistake, write to us.",
    purgeUnknown: "If you need the tour, write to us and we will bring it back.",
    openDeleted: "Open deleted tours",
    writeUs: "Write to us",
    bookNow: "Book",
    whatsapp_login:
      "🔐 <b>New sign-in to Tourricon via WhatsApp</b>\nSomeone just signed in to your account by sending a message from our site. If it was not you, unlink WhatsApp in your profile and write to us: support@tourricon.com.",
    openProfile: "Open the profile",
    tour_published: (tour: string) =>
      `✅ <b>Your tour is published</b>\n“${tour}” passed moderation and travellers can see it in the catalog.`,
    tour_rejected: (tour: string) =>
      `❌ <b>Your tour did not pass moderation</b>\n“${tour}” was sent back for changes.`,
    whatToFix: "What to fix",
    moderatorNote: "The moderator's note",
    fixHint: "Fix the tour and press “Publish” again.",
    fixTour: "✏️ Fix the tour",
    fields: {
      title: "title",
      short_description: "short description",
      description: "description",
      kind: "tour type",
      places: "places",
      world: "route",
      photos: "photos",
      details: "details",
      program: "day-by-day program",
      lists: "what's included and what to bring",
    },
    status: {
      accepted: "✅ Accepted",
      rejected: "❌ Declined",
      cancelled: "↩️ Cancelled",
      completed: "🏁 Done",
      new: "🆕 New",
    },
  },
  ky: {
    date: "Күнү",
    people: "Адам саны",
    comment: "Комментарий",
    reason: "Себеби",
    contacts: "Уюштуруучунун байланыштары",
    tourist_contacts: "Туристтин байланыштары",
    accept: "✅ Ырастоо",
    reject: "❌ Четке кагуу",
    open: "Өтүнмөлөрдү ачуу",
    myTrips: "Менин сапарларым",
    tours: "Турларды көрүү",
    review: "Пикир жазуу",
    booking_new: (name: string, tour: string) =>
      `🆕 <b>Жаңы өтүнмө</b>\n${name} сиз менен барууну каалайт: «${tour}».`,
    xp_tourist_completed: (name: string, tour: string) =>
      `🏁 <b>Турист турду өттү деп белгиледи</b>\n${name}: «${tour}».`,
    xpDispute: "Талашуу",
    xpDisputeUntil: "Талашуу мөөнөтү",
    xpHint:
      "Бул мөөнөттөн кийин катышуучулар тур үчүн Tourricon тажрыйбасын алышат. Тур болбосо, өтүнмөдөгү «Талашуу» баскычын басыңыз.",
    booking_reminder: (step: number, name: string, tour: string) =>
      step > 1
        ? `⏰ <b>Турист дагы эле жооп күтүп жатат</b>\n${name} «${tour}» турга өтүнмө калтырган, жооп али жок.`
        : `⏰ <b>Өтүнмө жооп күтүп жатат</b>\n${name} сиз менен барууну каалайт: «${tour}».`,
    waiting: (hours: number) => `Жооп күтүүдө: ${hours} саат`,
    answerHint:
      "Өтүнмөнү ырастаңыз же четке кагыңыз: жооп болбосо турист башка уюштуруучуларга кетет.",
    booking_accepted: (org: string, tour: string) =>
      `✅ <b>Өтүнмө ырасталды</b>\n${org} «${tour}» турга өтүнмөңүздү ырастады. Деталдарды макулдашуу үчүн уюштуруучу менен байланышыңыз.`,
    booking_rejected: (org: string, tour: string) =>
      `❌ <b>Өтүнмө четке кагылды</b>\n${org} «${tour}» турга өтүнмөңүздү кабыл ала алган жок.`,
    booking_cancelled_by_tourist: (name: string, tour: string) =>
      `↩️ <b>Турист өтүнмөнү жокко чыгарды</b>\n${name} «${tour}» турга өтүнмөнү жокко чыгарды.`,
    booking_cancelled_by_organizer: (org: string, tour: string) =>
      `↩️ <b>Сапар жокко чыгарылды</b>\n${org} «${tour}» сапарыңызды жокко чыгарды.`,
    booking_completed: (org: string, tour: string) =>
      `🏁 <b>Сапар кандай өттү?</b>\n${org} менен «${tour}» сапарыңыз өттү деп белгиленди. Пикир калтырыңыз: буга 60 күн бар.`,
    test: "👋 Бул Tourricon'дон сыноо билдирүүсү. Өтүнмөлөр тууралуу билдирүүлөр ушул жерге келет.",
    tour_edited: (tour: string, fields: string) =>
      `✏️ <b>Модератор туруңузду оңдоду</b>\n«${tour}» турунда өзгөртүлдү: ${fields}. Баасы өзгөргөн жок.`,
    note: "Модератордун комментарийи",
    openTour: "Турду ачуу",
    bring: "🎒 Эмне алуу керек",
    packButton: "🎒 Эмне алып алуу керек",
    trip_reminder: (tour: string) =>
      `⏰ <b>Эртең сапар</b>\n«${tour}». Баары жыйналганын текшерип, уюштуруучунун байланыштарын сактап коюңуз.`,
    seat_free: (tour: string) =>
      `🎉 <b>Орун бошоду</b>\n«${tour}» турга кайра жазылса болот — орунду башка бирөө ээлегенге чейин.`,
    seatsFree: "Бош орун",
    tour_purge_soon: (tour: string, date: string) =>
      `🗑 <b>Өчүрүлгөн тур жакында биротоло жок болот</b>\n«${tour}» туру сүрөттөрү менен ${date} биротоло өчүрүлөт.`,
    purgeOwn: "Жаңылыштык менен өчүрсөңүз, кайтарыңыз: «Мои туры» → «Удалённые».",
    purgeStaff: "Бул турду Tourricon командасы өчүргөн. Ката болсо, бизге жазыңыз.",
    purgeUnknown: "Тур керек болсо, бизге жазыңыз: кайтарабыз.",
    openDeleted: "Өчүрүлгөндөрдү ачуу",
    writeUs: "Бизге жазуу",
    bookNow: "Жазылуу",
    whatsapp_login:
      "🔐 <b>Tourricon'го WhatsApp аркылуу жаңы кирүү</b>\nАккаунтуңузга азыр эле биздин сайттан билдирүү жөнөтүп киришти. Эгер бул сиз болбосоңуз — профилде WhatsApp'ты ажыратып, бизге жазыңыз: support@tourricon.com.",
    openProfile: "Профилди ачуу",
    tour_published: (tour: string) =>
      `✅ <b>Тур жарыяланды</b>\n«${tour}» модерациядан өттү, туристтер аны каталогдон көрө алышат.`,
    tour_rejected: (tour: string) =>
      `❌ <b>Тур модерациядан өткөн жок</b>\n«${tour}» оңдоо үчүн кайтарылды.`,
    whatToFix: "Эмнени оңдоо керек",
    moderatorNote: "Модератордун түшүндүрмөсү",
    fixHint: "Турду оңдоп, кайра «Жарыялоо» баскычын басыңыз.",
    fixTour: "✏️ Оңдоо",
    fields: {
      title: "аталышы",
      short_description: "кыскача сүрөттөмөсү",
      description: "сүрөттөмөсү",
      kind: "тур түрү",
      places: "жерлер",
      world: "маршрут",
      photos: "сүрөттөр",
      details: "шарттар",
      program: "күн боюнча программа",
      lists: "эмне кирет жана эмне алуу керек",
    },
    status: {
      accepted: "✅ Ырасталды",
      rejected: "❌ Четке кагылды",
      cancelled: "↩️ Жокко чыгарылды",
      completed: "🏁 Өттү",
      new: "🆕 Жаңы",
    },
  },
} as const;

const base = (siteUrl: string) => siteUrl.replace(/\/+$/, "");
const prefix = (lang: Lang) => (lang === "ru" ? "" : `/${lang}`);
export const urls = {
  myTrips: (s: string, l: Lang) => `${base(s)}${prefix(l)}/account/bookings`,
  completed: (s: string, l: Lang) => `${base(s)}${prefix(l)}/account/completed`,
  tours: (s: string, l: Lang) => `${base(s)}${prefix(l)}/tours`,
  profile: (s: string, l: Lang) => `${base(s)}${prefix(l)}/account/profile`,
  // The tour page opens the ram with this tour's list (?pack=1, docs/kochkor-helper.md).
  tourPack: (s: string, l: Lang, slug: string) =>
    `${base(s)}${prefix(l)}/tours/${encodeURIComponent(slug)}?pack=1`,
  // «Освободилось место»: the tour page opens the form with this departure (docs/departures.md).
  tourDeparture: (s: string, l: Lang, slug: string, id: string) =>
    `${base(s)}${prefix(l)}/tours/${encodeURIComponent(slug)}?departure=${encodeURIComponent(id)}`,
  organizerBookings: (s: string) => `${base(s)}/organizer/bookings`,
  /** One request opened in the cabinet (its panel is kept in the address). */
  organizerBooking: (s: string, bookingId: string | null) =>
    `${base(s)}/organizer/bookings${bookingId ? `?id=${encodeURIComponent(bookingId)}` : ""}`,
  // «Тур опубликован»: the tour's page in the organizer's language.
  tourPage: (s: string, l: Lang, slug: string) =>
    `${base(s)}${prefix(l)}/tours/${encodeURIComponent(slug)}`,
  // The organizer's cabinet is in Russian only.
  organizerTour: (s: string, id: string) =>
    `${base(s)}/organizer/tours/${encodeURIComponent(id)}/edit`,
  // «Удалённые» are at the bottom of «Мои туры» (docs/trash.md).
  organizerTours: (s: string) => `${base(s)}/organizer/tours`,
  contacts: (s: string, l: Lang) => `${base(s)}${prefix(l)}/about#contacts`,
};

/**
 * «🎒 Что взять: …» — up to six of the organizer's items — and a button to the
 * ram's full list on the tour page. A plain link, not the Mini App: the ram
 * lives on the site, not inside Telegram.
 */
function packFacts(job: TelegramJob, facts: string[], rows: InlineKeyboard["inline_keyboard"]) {
  const lang: Lang = job.lang in T ? job.lang : "ru";
  const t = T[lang];
  const items = (job.data.what_to_bring ?? []).filter((x) => typeof x === "string" && x.trim());
  if (items.length) {
    const shown = items.slice(0, 6).map((x) => escapeHtml(x.trim()));
    facts.push(`${t.bring}: ${shown.join(", ")}${items.length > 6 ? "…" : ""}`);
  }
  if (job.data.tour_slug)
    rows.push([{ text: t.packButton, url: urls.tourPack(job.site_url, lang, job.data.tour_slug) }]);
}

/** callback_data of the organizer's buttons: «b:a:<uuid>» accept, «b:r:<uuid>» reject (≤ 64 bytes). */
export const callbackData = (action: "a" | "r", bookingId: string) => `b:${action}:${bookingId}`;

export function renderMessage(job: TelegramJob): { text: string; reply_markup?: InlineKeyboard } {
  const lang: Lang = job.lang in T ? job.lang : "ru";
  const t = T[lang];
  const d = job.data;
  const e = (v: string | number | null | undefined) => escapeHtml(String(v ?? "—"));
  if (job.kind === "test") return { text: t.test };
  if (job.kind === "whatsapp_login") {
    return {
      text: t.whatsapp_login,
      reply_markup: {
        inline_keyboard: [[{ text: t.openProfile, url: urls.profile(job.site_url, lang) }]],
      },
    };
  }
  // «Удалённый тур скоро сотрётся» (docs/trash.md): two days before.
  if (job.kind === "tour_purge_soon") {
    const date = formatDate(d.purge_after?.slice(0, 10), lang);
    return {
      text: [
        t.tour_purge_soon(e(d.title), e(date)),
        d.by_owner ? t.purgeOwn : d.by === "unknown" ? t.purgeUnknown : t.purgeStaff,
      ].join("\n"),
      reply_markup: {
        inline_keyboard: [
          [
            d.by_owner
              ? appButton(t.openDeleted, urls.organizerTours(job.site_url))
              : { text: t.writeUs, url: urls.contacts(job.site_url, lang) },
          ],
        ],
      },
    };
  }
  // The moderation's answer (docs/moderators.md, «Причины отказа»).
  if (job.kind === "tour_published") {
    return {
      text: t.tour_published(e(d.tour_title)),
      ...(d.tour_slug
        ? {
            reply_markup: {
              inline_keyboard: [
                [appButton(t.openTour, urls.tourPage(job.site_url, lang, d.tour_slug))],
              ],
            },
          }
        : {}),
    };
  }
  if (job.kind === "tour_rejected") {
    const reasons = rejectionTitles(d.codes, lang);
    const lines = [t.tour_rejected(e(d.tour_title))];
    if (reasons.length) lines.push("", `${t.whatToFix}:`, ...reasons.map((r) => `• ${e(r)}`));
    if (d.reason) lines.push("", `${t.moderatorNote}: ${e(d.reason)}`);
    lines.push("", t.fixHint);
    return {
      text: lines.join("\n"),
      ...(d.tour_id
        ? {
            reply_markup: {
              inline_keyboard: [
                [appButton(t.fixTour, fixTourUrl(job.site_url, d.tour_id, d.codes))],
              ],
            },
          }
        : {}),
    };
  }
  if (job.kind === "tour_edited") {
    const names = (d.fields ?? [])
      .map((f) => t.fields[f as TourEditField])
      .filter(Boolean)
      .join(", ");
    const lines = [t.tour_edited(e(d.tour_title), names || "—")];
    if (d.note) lines.push("", `${t.note}: ${e(d.note)}`);
    return {
      text: lines.join("\n"),
      ...(d.tour_id
        ? {
            reply_markup: {
              inline_keyboard: [
                [appButton(t.openTour, urls.organizerTour(job.site_url, d.tour_id))],
              ],
            },
          }
        : {}),
    };
  }
  const tour = e(d.tour_title);
  const org = e(d.organizer_name);
  const tourist = e(d.tourist_name);
  const facts: string[] = [
    `${t.date}: ${formatDate(d.desired_date, lang)}`,
    `${t.people}: ${e(d.participants ?? 1)}`,
  ];
  let head: string;
  // A page of the site: opened as the Mini App, inside Telegram (docs/telegram-mini-app.md).
  let button: InlineButton;
  let keyboardRows: InlineKeyboard["inline_keyboard"] = [];
  switch (job.kind) {
    case "booking_new":
    case "booking_reminder": {
      head =
        job.kind === "booking_reminder"
          ? t.booking_reminder(d.step ?? 1, tourist, tour)
          : t.booking_new(tourist, tour);
      if (job.kind === "booking_reminder" && d.hours) facts.unshift(t.waiting(d.hours));
      if (d.comment) facts.push(`${t.comment}: ${e(d.comment)}`);
      const contacts = [d.tourist_phone, d.tourist_email]
        .filter(Boolean)
        .map((v) => e(v as string))
        .join(", ");
      if (contacts) facts.push(`${t.tourist_contacts}: ${contacts}`);
      // «Группа друзей»: one request for everyone, the members' first names.
      const group = groupFact(d.group, lang);
      if (group) facts.push(group);
      // The league discount: a line per person with it, a total for a group.
      for (const line of leagueDiscountLines(d.league_discount, lang)) facts.push(`🏷 ${e(line)}`);
      button = appButton(t.open, urls.organizerBookings(job.site_url));
      if (job.booking_id) {
        keyboardRows = [
          [
            { text: t.accept, callback_data: callbackData("a", job.booking_id) },
            { text: t.reject, callback_data: callbackData("r", job.booking_id) },
          ],
        ];
      }
      break;
    }
    case "booking_accepted": {
      head = t.booking_accepted(org, tour);
      const contacts = [
        d.phone,
        d.whatsapp ? `WhatsApp ${d.whatsapp}` : null,
        d.telegram ? `Telegram ${d.telegram}` : null,
      ]
        .filter(Boolean)
        .map((v) => e(v as string))
        .join(", ");
      if (contacts) facts.push(`${t.contacts}: ${contacts}`);
      packFacts(job, facts, keyboardRows);
      button = appButton(t.myTrips, urls.myTrips(job.site_url, lang));
      break;
    }
    case "trip_reminder": {
      head = t.trip_reminder(tour);
      const contacts = [
        d.phone,
        d.whatsapp ? `WhatsApp ${d.whatsapp}` : null,
        d.telegram ? `Telegram ${d.telegram}` : null,
      ]
        .filter(Boolean)
        .map((v) => e(v as string))
        .join(", ");
      if (contacts) facts.push(`${t.contacts} (${org}): ${contacts}`);
      packFacts(job, facts, keyboardRows);
      button = appButton(t.myTrips, urls.myTrips(job.site_url, lang));
      break;
    }
    case "seat_free": {
      head = t.seat_free(tour);
      // The date and the seats free, not the people of a booking.
      facts.length = 1;
      facts.push(`${t.seatsFree}: ${e(d.seats_left ?? 1)}`);
      button =
        d.tour_slug && d.departure_id
          ? appButton(
              t.bookNow,
              urls.tourDeparture(job.site_url, lang, d.tour_slug, d.departure_id),
            )
          : appButton(t.tours, urls.tours(job.site_url, lang));
      break;
    }
    case "booking_rejected":
      head = t.booking_rejected(org, tour);
      if (d.reason) facts.push(`${t.reason}: ${e(d.reason)}`);
      button = appButton(t.tours, urls.tours(job.site_url, lang));
      break;
    case "xp_tourist_completed":
      head = t.xp_tourist_completed(tourist, tour);
      facts.push(`${t.xpDisputeUntil}: ${formatDateTime(d.award_after, lang)}`);
      button = appButton(t.xpDispute, urls.organizerBooking(job.site_url, job.booking_id));
      break;
    case "booking_cancelled_by_tourist":
      head = t.booking_cancelled_by_tourist(tourist, tour);
      if (d.reason) facts.push(`${t.reason}: ${e(d.reason)}`);
      button = appButton(t.open, urls.organizerBookings(job.site_url));
      break;
    case "booking_cancelled_by_organizer":
      head = t.booking_cancelled_by_organizer(org, tour);
      if (d.reason) facts.push(`${t.reason}: ${e(d.reason)}`);
      button = appButton(t.tours, urls.tours(job.site_url, lang));
      break;
    case "booking_completed":
    default:
      head = t.booking_completed(org, tour);
      button = appButton(t.review, urls.completed(job.site_url, lang));
      break;
  }
  keyboardRows.push([button]);
  const tail =
    job.kind === "booking_reminder"
      ? `\n\n${t.answerHint}`
      : job.kind === "xp_tourist_completed"
        ? `\n\n${t.xpHint}`
        : "";
  return {
    text: `${head}\n\n${facts.join("\n")}${tail}`,
    reply_markup: { inline_keyboard: keyboardRows },
  };
}
