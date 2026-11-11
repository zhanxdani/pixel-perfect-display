// Telegram messages about bookings (docs/telegram.md): short, in the
// recipient's language, the same facts as the emails
// (supabase/functions/booking-emails/templates.ts), a button to the right
// page. The organizer's «new booking» has «Подтвердить» / «Отклонить».
// «Модератор поправил тур» (tour_edited, docs/moderators.md): what changed,
// the moderator's comment, a button to the tour's form. «Новый вход через
// WhatsApp» (whatsapp_login, docs/whatsapp.md): the person learns of a sign-in
// by a message, which nobody could ask them to confirm; a button to the profile.

import {
  appButton,
  escapeHtml,
  type InlineButton,
  type InlineKeyboard,
} from "../_shared/telegram-api.ts";
import { groupFact, type BookingGroup } from "./social.ts";

export type Lang = "ru" | "en" | "ky";

export type TelegramJob = {
  id: string;
  kind:
    | "booking_new"
    | "booking_accepted"
    | "booking_rejected"
    | "booking_cancelled_by_tourist"
    | "booking_cancelled_by_organizer"
    | "booking_completed"
    | "tour_edited"
    | "whatsapp_login"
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
    whatsapp_login:
      "🔐 <b>Новый вход в Tourricon через WhatsApp</b>\nВ ваш аккаунт только что вошли, отправив сообщение с нашего сайта. Если это были не вы — отвяжите WhatsApp в профиле и напишите нам: support@tourricon.app.",
    openProfile: "Открыть профиль",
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
    whatsapp_login:
      "🔐 <b>New sign-in to Tourricon via WhatsApp</b>\nSomeone just signed in to your account by sending a message from our site. If it was not you, unlink WhatsApp in your profile and write to us: support@tourricon.app.",
    openProfile: "Open the profile",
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
    whatsapp_login:
      "🔐 <b>Tourricon'го WhatsApp аркылуу жаңы кирүү</b>\nАккаунтуңузга азыр эле биздин сайттан билдирүү жөнөтүп киришти. Эгер бул сиз болбосоңуз — профилде WhatsApp'ты ажыратып, бизге жазыңыз: support@tourricon.app.",
    openProfile: "Профилди ачуу",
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
  organizerBookings: (s: string) => `${base(s)}/organizer/bookings`,
  // The organizer's cabinet is in Russian only.
  organizerTour: (s: string, id: string) =>
    `${base(s)}/organizer/tours/${encodeURIComponent(id)}/edit`,
};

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
    case "booking_new": {
      head = t.booking_new(tourist, tour);
      if (d.comment) facts.push(`${t.comment}: ${e(d.comment)}`);
      const contacts = [d.tourist_phone, d.tourist_email]
        .filter(Boolean)
        .map((v) => e(v as string))
        .join(", ");
      if (contacts) facts.push(`${t.tourist_contacts}: ${contacts}`);
      // «Группа друзей»: one request for everyone, the members' first names.
      const group = groupFact(d.group, lang);
      if (group) facts.push(group);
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
      button = appButton(t.myTrips, urls.myTrips(job.site_url, lang));
      break;
    }
    case "booking_rejected":
      head = t.booking_rejected(org, tour);
      if (d.reason) facts.push(`${t.reason}: ${e(d.reason)}`);
      button = appButton(t.tours, urls.tours(job.site_url, lang));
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
  return {
    text: `${head}\n\n${facts.join("\n")}`,
    reply_markup: { inline_keyboard: keyboardRows },
  };
}
