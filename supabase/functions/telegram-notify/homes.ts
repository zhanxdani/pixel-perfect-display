// Telegram messages of «Дом кочевника» (docs/nomad-homes.md). They go through
// the shop's queue (telegram_shop_notifications, telegram_shop_claim): shop.ts
// asks for these kinds too and hands them here.
//
//   * home_application_new — a new application «Сдавать дом»: to the staff, in Russian;
//   * home_application_result — the decision: to the applicant, in the form's language;
//   * home_reviewed — the moderation of a home or of its changes: to the host, in Russian;
//   * home_request_new / home_request_cancelled — a guest's request, its cancellation: to the host;
//   * home_request_status — the host's answer: to the guest, in the request's language,
//     with the address and the host's WhatsApp once accepted;
//   * home_review_new — a guest's review: to the host.

import {
  appButton,
  escapeHtml,
  type InlineButton,
  type InlineKeyboard,
} from "../_shared/telegram-api.ts";
import { formatDate } from "./templates.ts";

type Lang = "ru" | "en" | "ky";

export const HOME_KINDS = [
  "home_application_new",
  "home_application_result",
  "home_reviewed",
  "home_request_new",
  "home_request_status",
  "home_request_cancelled",
  "home_review_new",
] as const;
export type HomeKind = (typeof HOME_KINDS)[number];

export const isHomeKind = (kind: string): kind is HomeKind =>
  (HOME_KINDS as readonly string[]).includes(kind);

export type HomeJob = {
  kind: HomeKind;
  chat_id: number;
  lang: Lang;
  site_url: string;
  data: {
    application_id?: string;
    place?: string | null;
    region?: string | null;
    account?: string | null;
    approved?: boolean;
    reason?: string | null;
    home_title?: string;
    home_slug?: string | null;
    edit?: boolean;
    request_id?: string;
    check_in?: string;
    check_out?: string;
    nights?: number;
    guests?: number;
    total?: number;
    name?: string;
    phone?: string;
    comment?: string | null;
    status?: "accepted" | "rejected" | "cancelled";
    message?: string | null;
    address?: string | null;
    whatsapp?: string | null;
    was?: "new" | "accepted";
    rating?: number;
    text?: string | null;
  };
};

const base = (siteUrl: string) => siteUrl.replace(/\/+$/, "");
const prefix = (lang: Lang) => (lang === "ru" ? "" : `/${lang}`);
const money = (n: number | null | undefined) =>
  String(Math.round(Number(n ?? 0))).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const button = (text: string, url: string): InlineButton => appButton(text, url);

/** Digits for wa.me (as wa_digits() in the database); null — not a phone number. */
function waDigits(value: string | null | undefined): string | null {
  const d = (value ?? "").replace(/\D/g, "");
  if (/^0\d{9}$/.test(d)) return `996${d.slice(1)}`;
  if (/^\d{9}$/.test(d)) return `996${d}`;
  if (/^\d{10,15}$/.test(d)) return d;
  return null;
}

/** The guest's messages, in the language of the request. */
const G: Record<
  Lang,
  {
    accepted: string;
    rejected: string;
    cancelled: string;
    stay: (from: string, to: string, nights: number, guests: number) => string;
    total: (sum: string) => string;
    address: string;
    host: string;
    payNote: string;
    writeHost: string;
    openHome: string;
    openMine: string;
    appApproved: string;
    appApprovedText: string;
    appRejected: string;
    reason: string;
    openApplication: string;
    openHomes: string;
  }
> = {
  ru: {
    accepted: "✅ <b>Хозяин ждёт вас</b>",
    rejected: "❌ <b>Хозяин не может принять вас в эти даты</b>",
    cancelled: "❌ <b>Хозяин отменил бронь</b>",
    stay: (from, to, nights, guests) => `${from} — ${to} · ночей: ${nights} · гостей: ${guests}`,
    total: (sum) => `Сумма: ${sum} сом`,
    address: "Адрес",
    host: "Хозяин пишет",
    payNote: "Оплата — хозяину на месте.",
    writeHost: "Написать хозяину в WhatsApp",
    openHome: "Открыть дом",
    openMine: "Мои заявки",
    appApproved: "🏕 <b>Заявка одобрена: вы можете сдавать дома кочевника</b>",
    appApprovedText: "Добавьте дом в кабинете организатора: после проверки он появится на сайте.",
    appRejected: "❌ <b>Заявку «Сдавать дом кочевника» не приняли</b>",
    reason: "Причина",
    openApplication: "Открыть заявку",
    openHomes: "Мои дома",
  },
  en: {
    accepted: "✅ <b>The host is expecting you</b>",
    rejected: "❌ <b>The host cannot take you on these dates</b>",
    cancelled: "❌ <b>The host cancelled the booking</b>",
    stay: (from, to, nights, guests) => `${from} — ${to} · nights: ${nights} · guests: ${guests}`,
    total: (sum) => `Total: ${sum} som`,
    address: "Address",
    host: "The host writes",
    payNote: "You pay the host on the spot.",
    writeHost: "Message the host on WhatsApp",
    openHome: "Open the home",
    openMine: "My requests",
    appApproved: "🏕 <b>Your application is approved: you can rent out nomad homes</b>",
    appApprovedText: "Add a home in your organizer account: it appears on the site after a review.",
    appRejected: "❌ <b>Your application to rent out a nomad home was not accepted</b>",
    reason: "Reason",
    openApplication: "Open the application",
    openHomes: "My homes",
  },
  ky: {
    accepted: "✅ <b>Үй ээси сизди күтөт</b>",
    rejected: "❌ <b>Үй ээси бул күндөрү кабыл ала албайт</b>",
    cancelled: "❌ <b>Үй ээси брондоону жокко чыгарды</b>",
    stay: (from, to, nights, guests) => `${from} — ${to} · түн: ${nights} · конок: ${guests}`,
    total: (sum) => `Суммасы: ${sum} сом`,
    address: "Дареги",
    host: "Үй ээси жазат",
    payNote: "Төлөм — үй ээсине жеринде.",
    writeHost: "Үй ээсине WhatsApp'тан жазуу",
    openHome: "Үйдү ачуу",
    openMine: "Менин өтүнмөлөрүм",
    appApproved: "🏕 <b>Өтүнмө жактырылды: көчмөн үйүн ижарага бере аласыз</b>",
    appApprovedText: "Уюштуруучунун кабинетине үй кошуңуз: текшерүүдөн кийин ал сайтка чыгат.",
    appRejected: "❌ <b>«Көчмөн үйүн ижарага берүү» өтүнмөсү кабыл алынган жок</b>",
    reason: "Себеби",
    openApplication: "Өтүнмөнү ачуу",
    openHomes: "Менин үйлөрүм",
  },
};

export function renderHomeMessage(job: HomeJob): { text: string; reply_markup?: InlineKeyboard } {
  const lang: Lang = G[job.lang] ? job.lang : "ru";
  const d = job.data ?? {};
  const e = (v: string | number | null | undefined) => escapeHtml(String(v ?? "—"));
  const site = base(job.site_url);
  // The host's messages are in Russian, like the organizer's account.
  const dates = (l: Lang) =>
    G[l].stay(
      formatDate(d.check_in, l),
      formatDate(d.check_out, l),
      Number(d.nights ?? 0),
      Number(d.guests ?? 0),
    );

  if (job.kind === "home_application_new") {
    return {
      text: [
        "🏕 <b>Новая заявка «Сдавать дом кочевника»</b>",
        `${e(d.place)}${d.region ? ` · ${e(d.region)}` : ""}`,
        d.account ? `Аккаунт: ${e(d.account)}` : null,
        "Посмотрите фото и описание: одобрить или отклонить с причиной.",
      ]
        .filter(Boolean)
        .join("\n"),
      reply_markup: {
        inline_keyboard: [[button("Открыть заявки", `${site}/admin/homes?tab=applications`)]],
      },
    };
  }

  if (job.kind === "home_application_result") {
    const g = G[lang];
    if (d.approved) {
      return {
        text: [g.appApproved, g.appApprovedText].join("\n"),
        reply_markup: { inline_keyboard: [[button(g.openHomes, `${site}/organizer/homes`)]] },
      };
    }
    return {
      text: [g.appRejected, d.reason ? `${g.reason}: ${e(d.reason)}` : null]
        .filter(Boolean)
        .join("\n"),
      reply_markup: {
        inline_keyboard: [[button(g.openApplication, `${site}/organizer/homes/apply`)]],
      },
    };
  }

  if (job.kind === "home_reviewed") {
    const title = d.edit
      ? d.approved
        ? "✅ <b>Правки дома приняты</b>"
        : "❌ <b>Правки дома отклонены — дом снят с сайта</b>"
      : d.approved
        ? "✅ <b>Дом опубликован</b>"
        : "❌ <b>Дом не прошёл проверку</b>";
    const text = d.approved
      ? d.edit
        ? "Сайт показывает новую версию."
        : "Он на сайте: гости могут оставлять заявки."
      : "Исправьте его в «Моих домах» и отправьте снова.";
    return {
      text: [
        title,
        `«${e(d.home_title)}»`,
        !d.approved && d.reason ? `Причина: ${e(d.reason)}` : null,
        text,
      ]
        .filter(Boolean)
        .join("\n"),
      reply_markup: {
        inline_keyboard: [
          [
            d.approved && d.home_slug
              ? button("Открыть дом", `${site}/nomad-homes/${d.home_slug}`)
              : button("Мои дома", `${site}/organizer/homes`),
          ],
        ],
      },
    };
  }

  if (job.kind === "home_request_new") {
    const rows: InlineButton[][] = [];
    const wa = waDigits(d.phone);
    if (wa) rows.push([{ text: "Написать гостю в WhatsApp", url: `https://wa.me/${wa}` }]);
    rows.push([button("Ответить на заявку", `${site}/organizer/bookings?tab=homes`)]);
    return {
      text: [
        "🏕 <b>Новая заявка на дом</b>",
        `«${e(d.home_title)}»`,
        dates("ru"),
        G.ru.total(money(d.total)),
        `Гость: ${e(d.name)}, ${e(d.phone)}`,
        d.comment ? `Комментарий: ${e(d.comment)}` : null,
      ]
        .filter(Boolean)
        .join("\n"),
      reply_markup: { inline_keyboard: rows },
    };
  }

  if (job.kind === "home_request_cancelled") {
    return {
      text: [
        "↩️ <b>Гость отменил заявку</b>",
        `«${e(d.home_title)}» · ${e(d.name)}`,
        `${formatDate(d.check_in, "ru")} — ${formatDate(d.check_out, "ru")}`,
        d.was === "accepted" ? "Эти ночи снова свободны." : null,
      ]
        .filter(Boolean)
        .join("\n"),
      reply_markup: {
        inline_keyboard: [[button("Заявки", `${site}/organizer/bookings?tab=homes`)]],
      },
    };
  }

  if (job.kind === "home_review_new") {
    const stars = Math.min(Math.max(Math.round(Number(d.rating ?? 0)), 1), 5);
    const body = (d.text ?? "").length > 600 ? `${(d.text ?? "").slice(0, 600)}…` : (d.text ?? "");
    return {
      text: [
        "⭐ <b>Новый отзыв о доме</b>",
        `${"★".repeat(stars)}${"☆".repeat(5 - stars)} · «${e(d.home_title)}»`,
        body ? e(body) : null,
        "Ответить на отзыв можно один раз.",
      ]
        .filter(Boolean)
        .join("\n"),
      reply_markup: {
        inline_keyboard: [[button("Открыть отзывы", `${site}/organizer/reviews?tab=homes`)]],
      },
    };
  }

  // home_request_status: to the guest.
  const g = G[lang];
  const status = d.status === "rejected" || d.status === "cancelled" ? d.status : "accepted";
  const lines = [g[status], `«${e(d.home_title)}»`, dates(lang), g.total(money(d.total))];
  const rows: InlineButton[][] = [];
  if (status === "accepted") {
    if (d.address) lines.push(`${g.address}: ${e(d.address)}`);
    lines.push(g.payNote);
    const wa = waDigits(d.whatsapp);
    if (wa) rows.push([{ text: g.writeHost, url: `https://wa.me/${wa}` }]);
  }
  if (d.message) lines.push(`${g.host}: ${e(d.message)}`);
  if (status === "accepted" && d.home_slug) {
    rows.push([button(g.openHome, `${site}${prefix(lang)}/nomad-homes/${d.home_slug}`)]);
  }
  rows.push([button(g.openMine, `${site}${prefix(lang)}/account/bookings?tab=homes`)]);
  return { text: lines.join("\n"), reply_markup: { inline_keyboard: rows } };
}
