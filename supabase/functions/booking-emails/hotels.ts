// The letters of «Отели» (docs/hotels.md, «Письма и уведомления»). They go through
// the bookings' outbox (booking_emails), written by
// 20261224100000_cc_hotels_answers.sql:
//
//   * hotel_request_new, hotel_request_reminder, hotel_request_cancelled — to
//     the owner, in Russian, like their cabinet;
//   * hotel_request_status — the answer: to the guest, in the request's
//     language, with the address and the WhatsApp once accepted.

import { base, money, prefix, waDigits, type Lang } from "../_shared/message-format.ts";
import { STAY_TEXTS, type StayAnswer } from "../_shared/stay-texts.ts";
import { formatDate, layout, type RenderedEmail } from "./templates.ts";

export type HotelEmailKind =
  | "hotel_request_new"
  | "hotel_request_reminder"
  | "hotel_request_cancelled"
  | "hotel_request_status";

export type HotelEmailJob = {
  id: string;
  kind: HotelEmailKind;
  dedupe_key: string;
  to: string;
  lang: Lang;
  site_url: string;
  /** _hotel_request_data() and what its caller adds; `name`, `phone` — the guest's. */
  data: {
    hotel_title?: string;
    unit_title?: string;
    check_in?: string;
    check_out?: string;
    nights?: number;
    quantity?: number;
    guests?: number;
    total?: number;
    name?: string;
    phone?: string;
    comment?: string | null;
    was?: "new" | "accepted";
    status?: StayAnswer;
    message?: string | null;
    address?: string | null;
    whatsapp?: string | null;
  };
};

export const isHotelEmail = (job: { kind: string }): job is HotelEmailJob =>
  job.kind.startsWith("hotel_request_");

const T = {
  ru: {
    unit: "Место",
    checkIn: "Заезд",
    checkOut: "Выезд",
    nights: "Ночей",
    guests: "Гостей",
    total: "Сумма",
    som: "сом",
    footer: "Tourricon — жильё и туры в Кыргызстане",
  },
  en: {
    unit: "Place",
    checkIn: "Check-in",
    checkOut: "Check-out",
    nights: "Nights",
    guests: "Guests",
    total: "Total",
    som: "som",
    footer: "Tourricon — places to stay and tours in Kyrgyzstan",
  },
  ky: {
    unit: "Орун",
    checkIn: "Келүү",
    checkOut: "Кетүү",
    nights: "Түн",
    guests: "Конок",
    total: "Суммасы",
    som: "сом",
    footer: "Tourricon — Кыргызстандагы турак жайлар жана турлар",
  },
} as const;

type HotelData = HotelEmailJob["data"];
/** The letters to the owner: the subject without the property, the first lines. */
const OWNER: Record<
  Exclude<HotelEmailKind, "hotel_request_status">,
  { subject: string; lead: (d: HotelData) => string; hint: (d: HotelData) => string | null }
> = {
  hotel_request_new: {
    subject: "Новая заявка на жильё",
    lead: (d) => `${d.name ?? "Гость"} хочет остановиться у вас: «${d.hotel_title ?? "—"}».`,
    hint: () =>
      "Ответьте в кабинете: примите заявку или отклоните. Адрес и ваш WhatsApp гость увидит, когда вы её примете.",
  },
  hotel_request_reminder: {
    subject: "Гость ждёт ответа больше суток",
    lead: (d) => `${d.name ?? "Гость"} ждёт ответа на заявку: «${d.hotel_title ?? "—"}».`,
    hint: () => "Примите заявку или отклоните: в день заезда заявка закроется сама.",
  },
  hotel_request_cancelled: {
    subject: "Гость отменил заявку на жильё",
    lead: (d) => `${d.name ?? "Гость"} не приедет: «${d.hotel_title ?? "—"}».`,
    hint: (d) => (d.was === "accepted" ? "Эти места снова свободны." : null),
  },
};

export function renderHotelEmail(job: HotelEmailJob): RenderedEmail {
  const toGuest = job.kind === "hotel_request_status";
  const lang: Lang = toGuest && T[job.lang] ? job.lang : "ru";
  const t = T[lang];
  const d = job.data ?? {};
  const hotel = d.hotel_title ?? "—";
  const facts: [string, string][] = [
    [t.unit, `${d.unit_title ?? "—"}${Number(d.quantity ?? 1) > 1 ? ` × ${d.quantity}` : ""}`],
    [t.checkIn, formatDate(d.check_in, lang)],
    [t.checkOut, formatDate(d.check_out, lang)],
    [t.nights, String(d.nights ?? "—")],
    [t.guests, String(d.guests ?? "—")],
    [t.total, `${money(d.total)} ${t.som}`],
  ];
  const letter = (
    subject: string,
    lines: (string | null)[],
    button: { label: string; url: string },
  ): RenderedEmail => ({
    subject,
    ...layout(
      lang,
      subject,
      lines.filter((x): x is string => !!x),
      facts,
      button,
      t.footer,
    ),
  });

  if (job.kind === "hotel_request_status") {
    const say = STAY_TEXTS[lang];
    const status: StayAnswer = d.status ?? "accepted";
    if (status === "accepted") {
      if (d.address) facts.push([say.address, d.address]);
      const phone = waDigits(d.whatsapp);
      if (phone) facts.push(["WhatsApp", `+${phone}`]);
    }
    return letter(
      `${say.title[status]} — ${hotel}`,
      [
        `${say.title[status]}: «${hotel}».`,
        d.message ? `${say.owner}: ${d.message}` : null,
        say.after[status],
      ],
      {
        label: say.openMine,
        url: `${base(job.site_url)}${prefix(lang)}/account/bookings?tab=hotels`,
      },
    );
  }

  const k = OWNER[job.kind];
  if (job.kind !== "hotel_request_cancelled") {
    if (d.phone) facts.push(["Телефон гостя", d.phone]);
    if (d.comment) facts.push(["Комментарий", d.comment]);
  }
  return letter(`${k.subject}: ${hotel}`, [k.lead(d), k.hint(d)], {
    label: "Открыть заявки",
    url: `${base(job.site_url)}/hotel-cabinet?tab=requests`,
  });
}
