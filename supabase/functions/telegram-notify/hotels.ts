// Telegram messages of «Отели» (docs/hotels.md). They go through the
// shop's queue (telegram_shop_notifications, telegram_shop_claim): shop.ts asks
// for these kinds too and hands them here. The database puts them there
// (20261223040000_cc_hotels.sql, 20261224100000_cc_hotels_answers.sql).
//
//   * hotel_application_new — a new application «Отельный бизнес»: to the team;
//   * hotel_application_result — the decision: to the applicant, in the form's language;
//   * hotel_submitted — a property sent for review: to the team;
//   * hotel_reviewed — the review of a property or of its changes: to the owner;
//   * hotel_request_new / hotel_request_cancelled — a guest's request and its
//     cancellation: to the owner; to the team when the owner will not see it
//     (`for_staff`: neither Telegram nor an address for letters, a blocked
//     account, a cabinet switched off);
//   * hotel_request_reminder — a day without an answer: to the same people, once;
//   * hotel_request_status — the answer: to the guest, in the request's
//     language, with the address and the WhatsApp once accepted;
//   * hotel_review_new — a guest's review: to the owner.
//
// The team and the owner are written to in Russian, like their pages.

import {
  appButton,
  escapeHtml,
  type InlineButton,
  type InlineKeyboard,
} from "../_shared/telegram-api.ts";
import { base, money, prefix, waDigits, type Lang } from "../_shared/message-format.ts";
import { STAY_TEXTS, type StayAnswer } from "../_shared/stay-texts.ts";
import { formatDate } from "./templates.ts";

export const HOTEL_KINDS = [
  "hotel_application_new",
  "hotel_application_result",
  "hotel_submitted",
  "hotel_reviewed",
  "hotel_request_new",
  "hotel_request_reminder",
  "hotel_request_status",
  "hotel_request_cancelled",
  "hotel_review_new",
] as const;
export type HotelKind = (typeof HOTEL_KINDS)[number];

export const isHotelKind = (kind: string): kind is HotelKind =>
  (HOTEL_KINDS as readonly string[]).includes(kind);

export type HotelJob = {
  kind: HotelKind;
  lang: Lang;
  site_url: string;
  data: {
    /** The application: who, what they have and where. */
    name?: string;
    kind?: string;
    place?: string | null;
    region?: string | null;
    account?: string | null;
    approved?: boolean;
    reason?: string | null;
    /** The property; `edit` — it was on the site already. */
    hotel_title?: string;
    host_name?: string;
    edit?: boolean;
    /** The request: `name` is the guest's. */
    unit_title?: string;
    check_in?: string;
    check_out?: string;
    nights?: number;
    quantity?: number;
    guests?: number;
    total?: number;
    phone?: string;
    comment?: string | null;
    for_staff?: boolean;
    host_whatsapp?: string | null;
    was?: "new" | "accepted";
    status?: StayAnswer;
    message?: string | null;
    address?: string | null;
    whatsapp?: string | null;
    hotel_slug?: string | null;
    /** The review. */
    rating?: number;
    text?: string | null;
  };
};

/** What a property is, for the team (ru.hotels.kinds). */
const KINDS: Record<string, string> = {
  hotel: "Отель",
  guest_house: "Гостевой дом",
  hostel: "Хостел",
  resort: "База отдыха",
  yurts: "Юрты",
  house: "Дом целиком",
  glamping: "Глэмпинг",
  campsite: "Кемпинг",
};

const ICON: Record<StayAnswer, string> = {
  accepted: "✅",
  rejected: "❌",
  cancelled: "❌",
  expired: "⌛",
};

/** The messages to the applicant and to the guest: in their language. */
const T: Record<
  Lang,
  {
    stay: (nights: number, guests: number) => string;
    total: (sum: string) => string;
    writeOwner: string;
    openHotel: string;
    approved: string;
    approvedText: string;
    rejected: string;
    rejectedText: string;
    reason: string;
    openCabinet: string;
    openApplication: string;
  }
> = {
  ru: {
    stay: (nights, guests) => `ночей: ${nights} · гостей: ${guests}`,
    total: (sum) => `Сумма: ${sum} сом`,
    writeOwner: "Написать владельцу в WhatsApp",
    openHotel: "Открыть объект",
    approved: "🏨 <b>Анкета одобрена: «Отельный бизнес» открыт</b>",
    approvedText: "Добавьте жильё, места и цены. После проверки оно появится на сайте.",
    rejected: "❌ <b>Анкету «Отельный бизнес» не приняли</b>",
    rejectedText: "Исправьте анкету и отправьте её ещё раз.",
    reason: "Причина",
    openCabinet: "Открыть кабинет",
    openApplication: "Открыть анкету",
  },
  en: {
    stay: (nights, guests) => `nights: ${nights} · guests: ${guests}`,
    total: (sum) => `Total: ${sum} som`,
    writeOwner: "Message the owner on WhatsApp",
    openHotel: "Open the property",
    approved: "🏨 <b>Your application is approved: “Hotel business” is open</b>",
    approvedText:
      "Add your property, its places and prices. It appears on the site after a review.",
    rejected: "❌ <b>Your “Hotel business” application was not accepted</b>",
    rejectedText: "Correct the application and send it again.",
    reason: "Reason",
    openCabinet: "Open the cabinet",
    openApplication: "Open the application",
  },
  ky: {
    stay: (nights, guests) => `түн: ${nights} · конок: ${guests}`,
    total: (sum) => `Суммасы: ${sum} сом`,
    writeOwner: "Ээсине WhatsApp'тан жазуу",
    openHotel: "Объектти ачуу",
    approved: "🏨 <b>Анкета жактырылды: «Мейманкана бизнеси» ачык</b>",
    approvedText:
      "Турак жайды, орундарды жана бааларды кошуңуз. Текшерүүдөн кийин ал сайтка чыгат.",
    rejected: "❌ <b>«Мейманкана бизнеси» анкетасы кабыл алынган жок</b>",
    rejectedText: "Анкетаны оңдоп, кайра жөнөтүңүз.",
    reason: "Себеби",
    openCabinet: "Кабинетти ачуу",
    openApplication: "Анкетаны ачуу",
  },
};

type Message = { text: string; reply_markup?: InlineKeyboard };
const compose = (
  lines: (string | null | undefined | false)[],
  rows: InlineButton[][],
): Message => ({
  text: lines.filter(Boolean).join("\n"),
  reply_markup: { inline_keyboard: rows },
});

export function renderHotelMessage(job: HotelJob): Message {
  const lang: Lang = T[job.lang] ? job.lang : "ru";
  const d = job.data ?? {};
  const e = (v: string | number | null | undefined) => escapeHtml(String(v ?? "—"));
  const site = base(job.site_url);
  /** A page of the site; the chats here are people's, so it opens as the Mini App. */
  const page = (text: string, path: string): InlineButton => appButton(text, `${site}${path}`);
  const wa = (text: string, phone: string | null | undefined): InlineButton[][] => {
    const digits = waDigits(phone);
    return digits ? [[{ text, url: `https://wa.me/${digits}` }]] : [];
  };
  /** Where, when and for how much: the same lines for the owner, the team and the guest. */
  const stay = (l: Lang) => [
    `«${e(d.hotel_title)}»`,
    `${e(d.unit_title)}${Number(d.quantity ?? 1) > 1 ? ` × ${d.quantity}` : ""}`,
    `${formatDate(d.check_in, l)} — ${formatDate(d.check_out, l)} · ${T[l].stay(Number(d.nights ?? 0), Number(d.guests ?? 0))}`,
    T[l].total(money(d.total)),
  ];
  /** For the team: whose guest it is and why the team is asked. */
  const owner = d.for_staff ? `Владелец: ${e(d.host_name)}, WhatsApp ${e(d.host_whatsapp)}` : null;
  const requests = page(
    "Открыть заявки",
    d.for_staff ? "/admin/hotels?tab=requests" : "/hotel-cabinet?tab=requests",
  );

  switch (job.kind) {
    case "hotel_application_new":
      return compose(
        [
          "🏨 <b>Новая анкета «Отельный бизнес»</b>",
          `${e(d.name)} · ${e(KINDS[d.kind ?? ""] ?? d.kind)}`,
          [d.place, d.region].filter(Boolean).map(e).join(" · "),
          d.account && `Аккаунт: ${e(d.account)}`,
        ],
        [[page("Открыть анкеты", "/admin/hotels")]],
      );

    case "hotel_application_result": {
      const t = T[lang];
      return d.approved
        ? compose(
            [t.approved, `«${e(d.name)}»`, t.approvedText],
            [[page(t.openCabinet, "/hotel-cabinet")]],
          )
        : compose(
            [
              t.rejected,
              `«${e(d.name)}»`,
              d.reason && `${t.reason}: ${e(d.reason)}`,
              t.rejectedText,
            ],
            [[page(t.openApplication, `${prefix(lang)}/hotel-business`)]],
          );
    }

    case "hotel_submitted":
      return compose(
        [
          "🏨 <b>Объект ждёт проверки</b>",
          `«${e(d.hotel_title)}» · ${e(KINDS[d.kind ?? ""] ?? d.kind)}`,
          [d.host_name, d.region].filter(Boolean).map(e).join(" · "),
        ],
        [[page("Проверить", "/admin/hotels?tab=items")]],
      );

    case "hotel_reviewed":
      return compose(
        [
          d.approved
            ? d.edit
              ? "✅ <b>Изменения объекта приняты</b>"
              : "✅ <b>Объект опубликован</b>"
            : d.edit
              ? "❌ <b>Объект снят с сайта</b>"
              : "❌ <b>Объект не прошёл проверку</b>",
          `«${e(d.hotel_title)}»`,
          !d.approved && d.reason && `Причина: ${e(d.reason)}`,
          d.approved
            ? d.edit
              ? "Делать больше ничего не нужно."
              : "Заявки гостей придут сюда и в кабинет."
            : "Исправьте объект и отправьте его на проверку снова.",
        ],
        [[page("Открыть кабинет", "/hotel-cabinet")]],
      );

    case "hotel_request_new":
    case "hotel_request_reminder":
      return compose(
        [
          job.kind === "hotel_request_new"
            ? "🛏 <b>Новая заявка на жильё</b>"
            : "⏰ <b>Гость ждёт ответа больше суток</b>",
          ...stay("ru"),
          `Гость: ${e(d.name)}, ${e(d.phone)}`,
          d.comment && `Комментарий: ${e(d.comment)}`,
          owner,
          d.for_staff
            ? "Владелец не ответит сам: свяжитесь с ним и ответьте гостю в админке."
            : job.kind === "hotel_request_reminder" &&
              "Примите заявку или отклоните: в день заезда она закроется сама.",
        ],
        [
          ...wa("Написать гостю в WhatsApp", d.phone),
          ...(d.for_staff ? wa("Написать владельцу в WhatsApp", d.host_whatsapp) : []),
          [requests],
        ],
      );

    case "hotel_request_cancelled":
      return compose(
        [
          "↩️ <b>Гость отменил заявку на жильё</b>",
          ...stay("ru").slice(0, 3),
          `Гость: ${e(d.name)}`,
          d.was === "accepted" && "Эти места снова свободны.",
          owner,
        ],
        [...(d.for_staff ? wa("Написать владельцу в WhatsApp", d.host_whatsapp) : []), [requests]],
      );

    case "hotel_review_new": {
      const stars = Math.min(Math.max(Math.round(Number(d.rating ?? 0)), 1), 5);
      const text = d.text ?? "";
      return compose(
        [
          "⭐ <b>Новый отзыв о жилье</b>",
          `${"★".repeat(stars)}${"☆".repeat(5 - stars)} · «${e(d.hotel_title)}»`,
          text && e(text.length > 600 ? `${text.slice(0, 600)}…` : text),
          "Ответить на отзыв можно один раз.",
        ],
        [[page("Открыть отзывы", "/hotel-cabinet?tab=reviews")]],
      );
    }

    case "hotel_request_status": {
      const t = T[lang];
      const say = STAY_TEXTS[lang];
      const status: StayAnswer = d.status ?? "accepted";
      const accepted = status === "accepted";
      return compose(
        [
          `${ICON[status]} <b>${say.title[status]}</b>`,
          ...stay(lang),
          accepted && d.address && `${say.address}: ${e(d.address)}`,
          d.message && `${say.owner}: ${e(d.message)}`,
          say.after[status],
        ],
        [
          ...(accepted ? wa(t.writeOwner, d.whatsapp) : []),
          ...(d.hotel_slug && accepted
            ? [[page(t.openHotel, `${prefix(lang)}/hotels/${d.hotel_slug}`)]]
            : []),
          [page(say.openMine, `${prefix(lang)}/account/bookings?tab=hotels`)],
        ],
      );
    }
  }
}
