// Telegram messages about bookings (docs/telegram.md): short, in the
// recipient's language, the same facts as the emails
// (supabase/functions/booking-emails/templates.ts), a button to the right
// page. The organizer's «new booking» has «Подтвердить» / «Отклонить».
// «Модератор поправил тур» (tour_edited, docs/moderators.md): what changed,
// the moderator's comment, a button to the tour's form.

import { escapeHtml, type InlineKeyboard } from "../_shared/telegram-api.ts";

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
    | "test"
    // Friends and group trips (docs/social.md): claimed by telegram_social_claim.
    | "friend_request"
    | "trip_invite"
    | "trip_join_request"
    | "trip_member_joined"
    | "trip_status";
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
    /** Friends and group trips: who did it, the tour, the trip's link code. */
    actor_name?: string | null;
    trip_code?: string | null;
    status?: string | null;
    /** A booking of a group trip: first names, no contacts. */
    group?: { names?: string[]; without_account?: number } | null;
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
    group: "Группа друзей",
    groupWithout: (n: number) => `+${n} без аккаунта`,
    friend_request: (name: string) =>
      `👋 <b>Заявка в друзья</b>\n${name} хочет добавить вас в друзья на Tourricon.`,
    trip_invite: (name: string, tour: string) =>
      `🧭 <b>Приглашение в поездку</b>\n${name} зовёт вас в поездку «${tour}». Одна заявка организатору на всех.`,
    trip_join_request: (name: string, tour: string) =>
      `🙋 <b>Просятся в поездку</b>\n${name} хочет поехать с вами: «${tour}». Возьмите или откажите на странице поездки.`,
    trip_member_joined: (name: string, tour: string) =>
      `✅ <b>${name} в деле</b>\nПоездка «${tour}».`,
    trip_status: {
      accepted: (tour: string) =>
        `✅ <b>Поездка подтверждена</b>\nОрганизатор подтвердил поездку «${tour}».`,
      rejected: (tour: string) =>
        `❌ <b>Поездку не приняли</b>\nОрганизатор не смог принять поездку «${tour}».`,
      completed: (tour: string) =>
        `🏁 <b>Поездка состоялась</b>\n«${tour}». Оставьте отзыв: на это есть 60 дней.`,
      cancelled: (tour: string) => `↩️ <b>Поездка отменена</b>\n«${tour}».`,
      approved: (tour: string) => `✅ <b>Вас взяли в поездку</b>\n«${tour}».`,
    } as Record<string, (tour: string) => string>,
    openFriends: "Открыть друзей",
    openTrip: "Открыть поездку",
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
    group: "Group of friends",
    groupWithout: (n: number) => `+${n} without an account`,
    friend_request: (name: string) =>
      `👋 <b>Friend request</b>\n${name} wants to add you as a friend on Tourricon.`,
    trip_invite: (name: string, tour: string) =>
      `🧭 <b>Trip invitation</b>\n${name} invites you on the trip “${tour}”. One request to the tour operator for everyone.`,
    trip_join_request: (name: string, tour: string) =>
      `🙋 <b>Someone asks to join</b>\n${name} wants to go with you: “${tour}”. Accept or decline on the trip's page.`,
    trip_member_joined: (name: string, tour: string) =>
      `✅ <b>${name} is in</b>\nThe trip “${tour}”.`,
    trip_status: {
      accepted: (tour: string) =>
        `✅ <b>Trip accepted</b>\nThe tour operator accepted the trip “${tour}”.`,
      rejected: (tour: string) =>
        `❌ <b>Trip declined</b>\nThe tour operator could not accept the trip “${tour}”.`,
      completed: (tour: string) =>
        `🏁 <b>The trip took place</b>\n“${tour}”. Leave a review: you have 60 days.`,
      cancelled: (tour: string) => `↩️ <b>Trip cancelled</b>\n“${tour}”.`,
      approved: (tour: string) => `✅ <b>You are in the trip</b>\n“${tour}”.`,
    } as Record<string, (tour: string) => string>,
    openFriends: "Open friends",
    openTrip: "Open the trip",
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
    group: "Достор тобу",
    groupWithout: (n: number) => `+${n} аккаунтсуз`,
    friend_request: (name: string) =>
      `👋 <b>Достукка өтүнмө</b>\n${name} сизди Tourricon'до досторго кошкусу келет.`,
    trip_invite: (name: string, tour: string) =>
      `🧭 <b>Сапарга чакыруу</b>\n${name} сизди «${tour}» сапарына чакырат. Уюштуруучуга баарыңыз үчүн бир өтүнмө.`,
    trip_join_request: (name: string, tour: string) =>
      `🙋 <b>Сапарга кошулууну суранышат</b>\n${name} сиз менен баргысы келет: «${tour}». Сапардын барагында кабыл алыңыз же баш тартыңыз.`,
    trip_member_joined: (name: string, tour: string) =>
      `✅ <b>${name} барат</b>\n«${tour}» сапары.`,
    trip_status: {
      accepted: (tour: string) =>
        `✅ <b>Сапар ырасталды</b>\nУюштуруучу «${tour}» сапарын ырастады.`,
      rejected: (tour: string) =>
        `❌ <b>Сапар кабыл алынган жок</b>\nУюштуруучу «${tour}» сапарын кабыл ала алган жок.`,
      completed: (tour: string) =>
        `🏁 <b>Сапар өттү</b>\n«${tour}». Пикир калтырыңыз: буга 60 күн бар.`,
      cancelled: (tour: string) => `↩️ <b>Сапар жокко чыгарылды</b>\n«${tour}».`,
      approved: (tour: string) => `✅ <b>Сизди сапарга алышты</b>\n«${tour}».`,
    } as Record<string, (tour: string) => string>,
    openFriends: "Досторду ачуу",
    openTrip: "Сапарды ачуу",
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
  friends: (s: string, l: Lang) => `${base(s)}${prefix(l)}/account/friends?tab=friends`,
  trip: (s: string, l: Lang, code: string) =>
    `${base(s)}${prefix(l)}/trips/${encodeURIComponent(code)}`,
  completed: (s: string, l: Lang) => `${base(s)}${prefix(l)}/account/completed`,
  tours: (s: string, l: Lang) => `${base(s)}${prefix(l)}/tours`,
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
  // Friends and group trips (docs/social.md).
  if (job.kind === "friend_request") {
    return {
      text: t.friend_request(e(d.actor_name)),
      reply_markup: {
        inline_keyboard: [[{ text: t.openFriends, url: urls.friends(job.site_url, lang) }]],
      },
    };
  }
  if (
    job.kind === "trip_invite" ||
    job.kind === "trip_join_request" ||
    job.kind === "trip_member_joined" ||
    job.kind === "trip_status"
  ) {
    const tourName = e(d.tour_title);
    const text =
      job.kind === "trip_status"
        ? (t.trip_status[d.status ?? ""] ?? t.trip_status["accepted"]!)(tourName)
        : t[job.kind](e(d.actor_name), tourName);
    return {
      text,
      ...(d.trip_code
        ? {
            reply_markup: {
              inline_keyboard: [
                [{ text: t.openTrip, url: urls.trip(job.site_url, lang, d.trip_code) }],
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
                [{ text: t.openTour, url: urls.organizerTour(job.site_url, d.tour_id) }],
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
  let button: { text: string; url: string };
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
      if (d.group) {
        const names = (d.group.names ?? []).map((n) => e(n)).join(", ");
        const extra = d.group.without_account ? t.groupWithout(d.group.without_account) : "";
        facts.push(`${t.group}: ${[names, extra].filter(Boolean).join(" ") || "—"}`);
      }
      button = { text: t.open, url: urls.organizerBookings(job.site_url) };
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
      button = { text: t.myTrips, url: urls.myTrips(job.site_url, lang) };
      break;
    }
    case "booking_rejected":
      head = t.booking_rejected(org, tour);
      if (d.reason) facts.push(`${t.reason}: ${e(d.reason)}`);
      button = { text: t.tours, url: urls.tours(job.site_url, lang) };
      break;
    case "booking_cancelled_by_tourist":
      head = t.booking_cancelled_by_tourist(tourist, tour);
      if (d.reason) facts.push(`${t.reason}: ${e(d.reason)}`);
      button = { text: t.open, url: urls.organizerBookings(job.site_url) };
      break;
    case "booking_cancelled_by_organizer":
      head = t.booking_cancelled_by_organizer(org, tour);
      if (d.reason) facts.push(`${t.reason}: ${e(d.reason)}`);
      button = { text: t.tours, url: urls.tours(job.site_url, lang) };
      break;
    case "booking_completed":
    default:
      head = t.booking_completed(org, tour);
      button = { text: t.review, url: urls.completed(job.site_url, lang) };
      break;
  }
  keyboardRows.push([button]);
  return {
    text: `${head}\n\n${facts.join("\n")}`,
    reply_markup: { inline_keyboard: keyboardRows },
  };
}
