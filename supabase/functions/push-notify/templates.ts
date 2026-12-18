// The texts of the browser notifications (docs/push.md): short, in the
// language of the browser's subscription. The kyrgyz texts follow the Telegram
// ones (telegram-notify/templates.ts) and want a native speaker's reading.
// Experience events (kind «xp», docs/xp.md) take theirs from _shared/xp-texts.ts.

import { xpEventText, xpLang, type XpEventData } from "../_shared/xp-texts.ts";

export type Lang = "ru" | "en" | "ky";

export type PushKind =
  | "booking_new"
  | "booking_accepted"
  | "booking_rejected"
  | "booking_cancelled"
  | "chat_message"
  | "trip_reminder"
  | "seat_free"
  | "test"
  | "xp";

/**
 * push_notifications.data, as the triggers of 20261202110000_cc_web_push.sql
 * and 20261207223200_cc_push_devices.sql write it.
 */
export type PushData = {
  /** The tour's title in each language. */
  tour?: Partial<Record<Lang, string | null>> | null;
  organizer?: string | null;
  sender?: string | null;
  /** yyyy-mm-dd */
  date?: string | null;
  booking_id?: string;
  /** For the app's route (_shared/apns.ts): the side a chat message is for, the tour, the departure. */
  to_role?: string | null;
  slug?: string | null;
  departure_id?: string | null;
  /** The page, without the language prefix. */
  path?: string;
  /** Add the language prefix (/en, /ky): false for the organizer's cabinet (Russian only). */
  localized?: boolean;
} & XpEventData;

export type PushJob = { id: string; kind: PushKind; data: PushData };

/** What the service worker gets (public/sw.js): the text and the page, nothing else. */
export type PushPayload = { title: string; body: string; path: string; tag: string };

const LOCALE: Record<Lang, string> = { ru: "ru-RU", en: "en-GB", ky: "ky-KG" };

/** «5 декабря» — the day and the month; the year is clear from the context. */
export function formatDay(value: string | null | undefined, lang: Lang): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  if (!m) return "";
  try {
    return new Intl.DateTimeFormat(LOCALE[lang], {
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))));
  } catch {
    return value ?? "";
  }
}

type Texts = Record<
  Exclude<PushKind, "xp">,
  (d: { tour: string; who: string; date: string }) => [string, string]
>;

const T: Record<Lang, Texts> = {
  ru: {
    booking_new: ({ tour, who, date }) => [
      "Новая заявка",
      `${who} · «${tour}»${date ? `, ${date}` : ""}. Ответьте, пока турист ждёт.`,
    ],
    booking_accepted: ({ tour, who, date }) => [
      "Заявка подтверждена",
      `${who} подтвердил вашу заявку на «${tour}»${date ? `, ${date}` : ""}.`,
    ],
    booking_rejected: ({ tour, who }) => [
      "Заявка отклонена",
      `${who} не смог принять вашу заявку на «${tour}».`,
    ],
    booking_cancelled: ({ tour, date }) => [
      "Поездка отменена",
      `Поездка «${tour}»${date ? ` ${date}` : ""} отменена. Причина — в заявке.`,
    ],
    chat_message: ({ tour, who }) => ["Новое сообщение по заявке", `${who} · «${tour}»`],
    trip_reminder: ({ tour }) => [
      "Завтра поездка",
      `«${tour}». Проверьте, всё ли собрано, и сохраните контакты организатора.`,
    ],
    seat_free: ({ tour, date }) => [
      "Освободилось место",
      `На «${tour}»${date ? ` ${date}` : ""} снова можно записаться — пока место не заняли.`,
    ],
    test: () => [
      "Уведомления включены",
      "Так будут выглядеть уведомления Tourricon на этом устройстве.",
    ],
  },
  en: {
    booking_new: ({ tour, who, date }) => [
      "A new booking request",
      `${who} · “${tour}”${date ? `, ${date}` : ""}. Answer while the traveller is waiting.`,
    ],
    booking_accepted: ({ tour, who, date }) => [
      "Request accepted",
      `${who} accepted your request for “${tour}”${date ? `, ${date}` : ""}.`,
    ],
    booking_rejected: ({ tour, who }) => [
      "Request declined",
      `${who} could not accept your request for “${tour}”.`,
    ],
    booking_cancelled: ({ tour, date }) => [
      "Trip cancelled",
      `Your trip “${tour}”${date ? ` on ${date}` : ""} is cancelled. The reason is in your booking.`,
    ],
    chat_message: ({ tour, who }) => ["A new message about your booking", `${who} · “${tour}”`],
    trip_reminder: ({ tour }) => [
      "Your trip is tomorrow",
      `“${tour}”. Check that you have packed everything and keep the operator's contacts at hand.`,
    ],
    seat_free: ({ tour, date }) => [
      "A seat is free",
      `“${tour}”${date ? ` on ${date}` : ""} can be booked again — before someone else takes the seat.`,
    ],
    test: () => [
      "Notifications are on",
      "This is how Tourricon notifications look on this device.",
    ],
  },
  ky: {
    booking_new: ({ tour, who, date }) => [
      "Жаңы өтүнмө",
      `${who} · «${tour}»${date ? ` (${date})` : ""}. Турист күтүп жатканда жооп бериңиз.`,
    ],
    booking_accepted: ({ tour, who, date }) => [
      "Өтүнмө ырасталды",
      `${who} «${tour}» турга өтүнмөңүздү ырастады${date ? ` (${date})` : ""}.`,
    ],
    booking_rejected: ({ tour, who }) => [
      "Өтүнмө четке кагылды",
      `${who} «${tour}» турга өтүнмөңүздү кабыл ала алган жок.`,
    ],
    booking_cancelled: ({ tour, date }) => [
      "Сапар жокко чыгарылды",
      `«${tour}»${date ? ` (${date})` : ""} сапарыңыз жокко чыгарылды. Себеби — өтүнмөдө.`,
    ],
    chat_message: ({ tour, who }) => ["Өтүнмө боюнча жаңы билдирүү", `${who} · «${tour}»`],
    trip_reminder: ({ tour }) => [
      "Эртең сапар",
      `«${tour}». Баары жыйналганын текшерип, уюштуруучунун байланыштарын сактап коюңуз.`,
    ],
    seat_free: ({ tour, date }) => [
      "Орун бошоду",
      `«${tour}»${date ? ` (${date})` : ""} турга кайра жазылса болот — орунду башка бирөө ээлегенге чейин.`,
    ],
    test: () => ["Билдирүүлөр күйгүзүлдү", "Tourricon билдирүүлөрү бул түзмөктө ушундай көрүнөт."],
  },
};

const FALLBACK_WHO: Record<Lang, string> = {
  ru: "Организатор",
  en: "The operator",
  ky: "Уюштуруучу",
};

/** Who sent a new booking, when the booking has no name. */
const FALLBACK_TRAVELLER: Record<Lang, string> = {
  ru: "Турист",
  en: "A traveller",
  ky: "Турист",
};

export const asLang = (value: unknown): Lang => (value === "en" || value === "ky" ? value : "ru");

/** The page in the browser's language: /account/bookings → /en/account/bookings. */
export function pagePath(data: PushData, lang: Lang): string {
  const path =
    data.path && data.path.startsWith("/") && !data.path.startsWith("//") ? data.path : "/";
  if (data.localized === false || lang === "ru") return path;
  return path === "/" ? `/${lang}` : `/${lang}${path}`;
}

export function renderPush(job: PushJob, lang: Lang): PushPayload {
  const d = job.data ?? {};
  if (job.kind === "xp") {
    const [title, body] = xpEventText(d, xpLang(lang));
    return { title, body, path: pagePath(d, lang), tag: `xp:${job.id}` };
  }
  const tour = (d.tour?.[lang] || d.tour?.ru || "Tourricon").trim();
  const who = (
    d.sender ||
    d.organizer ||
    (job.kind === "booking_new" ? FALLBACK_TRAVELLER[lang] : FALLBACK_WHO[lang])
  ).trim();
  const [title, body] = T[lang][job.kind]({ tour, who, date: formatDay(d.date, lang) });
  // One notification per chat in the tray: a new one replaces the last.
  const tag =
    job.kind === "chat_message" && d.booking_id ? `chat:${d.booking_id}` : `${job.kind}:${job.id}`;
  return { title, body, path: pagePath(d, lang), tag };
}
