// Telegram messages of «Всё для туристов» (docs/shop.md): their own queue
// (telegram_shop_claim / telegram_shop_mark), so a version of this function
// without these templates never gets them, and the common queue (templates.ts)
// stays as it is. «Новая заявка» goes to the shop and to the admins;
// «Статус заявки» to the traveller, in the language of their request.
// The shop mode (docs/shop.md, «Режим магазина»): the result of «Стать
// продавцом» goes to the applicant in the language of the form, the result of
// a thing's moderation — to the shop's account, in Russian like its cabinet.
// «Новый отзыв» (docs/shop.md, «Рейтинг и отзывы») goes to the shop too.

import {
  appButton,
  escapeHtml,
  type InlineButton,
  type InlineKeyboard,
} from "../_shared/telegram-api.ts";
import { formatDate } from "./templates.ts";
import { HOME_KINDS, isHomeKind, renderHomeMessage, type HomeJob } from "./homes.ts";

type Lang = "ru" | "en" | "ky";

/** The messages this version can write: telegram_shop_claim gives only these. */
export const SHOP_KINDS = [
  "shop_request_new",
  "shop_request_status",
  "shop_application_result",
  "shop_application_new",
  "shop_item_reviewed",
  "shop_review_new",
  "shop_item_purge_soon",
  "shop_deleted",
  "shop_purge_soon",
  // «Дом кочевника» (docs/nomad-homes.md): the same queue, templates in homes.ts.
  ...HOME_KINDS,
] as const;
type ShopKind = (typeof SHOP_KINDS)[number];

export type ShopJob = {
  id: string;
  /** Set by telegram_shop_claim: marked with telegram_shop_mark. */
  shop: true;
  kind: ShopKind;
  dedupe_key: string;
  chat_id: number;
  lang: Lang;
  user_id: string | null;
  site_url: string;
  data: {
    request_id?: string;
    item_title?: string;
    seller_name?: string;
    mode?: "rent" | "buy";
    date_from?: string | null;
    date_to?: string | null;
    quantity?: number;
    size?: string | null;
    total?: number;
    deposit?: number | null;
    /** shop_request_new: who it goes to and the traveller's contacts. */
    to?: "seller" | "admin";
    name?: string;
    phone?: string;
    comment?: string | null;
    /** shop_request_status: the new status, the shop's message, where to pick up. */
    status?: "accepted" | "rejected" | "done" | "cancelled" | "new";
    note?: string | null;
    address?: string | null;
    hours?: string | null;
    whatsapp?: string | null;
    /** shop_application_result: the shop's name in the form; the shop it became. */
    approved?: boolean;
    /** shop_item_purge_soon (docs/trash.md): the deleted thing, when it is wiped out, who deleted it. */
    title?: string;
    purge_after?: string;
    by_owner?: boolean;
    by?: "owner" | "staff" | "unknown";
    /** shop_application_new: what the shop is, its city and the applicant's account. */
    kind?: "shop" | "rental" | "both";
    city?: string | null;
    account?: string | null;
    reason?: string | null;
    seller_slug?: string | null;
    /** shop_item_reviewed: a new thing or the changes (`edit`) of a published one. */
    edit?: boolean;
    item_slug?: string | null;
    /** shop_review_new: the stars (1–5) and the text, if there is one. */
    rating?: number;
    text?: string | null;
  };
};

/** The shop mode's messages. */
const M: Record<
  Lang,
  {
    appApproved: string;
    appApprovedText: (name: string) => string;
    appRejected: string;
    appRejectedText: string;
    reason: string;
    openCabinet: string;
    openApplication: string;
    itemApproved: string;
    itemApprovedText: string;
    itemRejected: string;
    itemRejectedText: string;
    editApproved: string;
    editApprovedText: string;
    editRejected: string;
    editRejectedText: string;
    openItem: string;
  }
> = {
  ru: {
    appApproved: "🏪 <b>Заявка одобрена: у вас есть магазин</b>",
    appApprovedText: (name) =>
      `«${name}» теперь на Tourricon. Добавьте товары в разделе «Мой магазин»: после проверки они появятся на сайте.`,
    appRejected: "❌ <b>Заявку «Стать продавцом» не приняли</b>",
    appRejectedText: "Исправьте и отправьте заявку ещё раз.",
    reason: "Причина",
    openCabinet: "Мой магазин",
    openApplication: "Открыть заявку",
    itemApproved: "✅ <b>Товар опубликован</b>",
    itemApprovedText: "Он на сайте: туристы могут оставлять заявки.",
    itemRejected: "❌ <b>Товар не прошёл проверку</b>",
    itemRejectedText: "Исправьте его в «Моём магазине» и отправьте снова.",
    editApproved: "✅ <b>Правки приняты</b>",
    editApprovedText: "Сайт показывает новую версию товара.",
    editRejected: "❌ <b>Правки отклонены</b>",
    editRejectedText: "На сайте осталась прежняя версия.",
    openItem: "Открыть товар",
  },
  en: {
    appApproved: "🏪 <b>Your application is approved: you have a shop</b>",
    appApprovedText: (name) =>
      `“${name}” is on Tourricon now. Add items in “My shop”: they appear on the site after a review.`,
    appRejected: "❌ <b>Your seller application was not accepted</b>",
    appRejectedText: "Correct it and send the application again.",
    reason: "Reason",
    openCabinet: "My shop",
    openApplication: "Open the application",
    itemApproved: "✅ <b>The item is published</b>",
    itemApprovedText: "It is on the site: travellers can send requests.",
    itemRejected: "❌ <b>The item did not pass the review</b>",
    itemRejectedText: "Correct it in “My shop” and send it again.",
    editApproved: "✅ <b>The changes are accepted</b>",
    editApprovedText: "The site shows the new version of the item.",
    editRejected: "❌ <b>The changes were rejected</b>",
    editRejectedText: "The site keeps the previous version.",
    openItem: "Open the item",
  },
  ky: {
    appApproved: "🏪 <b>Өтүнмө жактырылды: сизде дүкөн бар</b>",
    appApprovedText: (name) =>
      `«${name}» эми Tourricon'до. «Менин дүкөнүм» бөлүмүнө товарларды кошуңуз: текшерүүдөн кийин алар сайтка чыгат.`,
    appRejected: "❌ <b>«Сатуучу болуу» өтүнмөсү кабыл алынган жок</b>",
    appRejectedText: "Оңдоп, өтүнмөнү кайра жөнөтүңүз.",
    reason: "Себеби",
    openCabinet: "Менин дүкөнүм",
    openApplication: "Өтүнмөнү ачуу",
    itemApproved: "✅ <b>Товар жарыяланды</b>",
    itemApprovedText: "Ал сайтта: туристтер өтүнмө калтыра алышат.",
    itemRejected: "❌ <b>Товар текшерүүдөн өткөн жок</b>",
    itemRejectedText: "Аны «Менин дүкөнүм» бөлүмүнөн оңдоп, кайра жөнөтүңүз.",
    editApproved: "✅ <b>Өзгөртүүлөр кабыл алынды</b>",
    editApprovedText: "Сайт товардын жаңы версиясын көрсөтөт.",
    editRejected: "❌ <b>Өзгөртүүлөр четке кагылды</b>",
    editRejectedText: "Сайтта мурунку версия калды.",
    openItem: "Товарды ачуу",
  },
};

const S: Record<
  Lang,
  {
    newTitle: string;
    status: Record<"accepted" | "rejected" | "done", string>;
    rent: (from: string, to: string, days: number) => string;
    buy: string;
    pieces: (n: number) => string;
    size: (s: string) => string;
    total: (sum: string) => string;
    deposit: (sum: string) => string;
    tourist: string;
    comment: string;
    pickup: string;
    note: string;
    payNote: string;
    openAdmin: string;
    openMine: string;
    writeTourist: string;
    writeShop: string;
  }
> = {
  ru: {
    newTitle: "🎒 <b>Новая заявка на снаряжение</b>",
    status: {
      accepted: "✅ <b>Заявка на снаряжение подтверждена</b>",
      rejected: "❌ <b>Заявку на снаряжение не приняли</b>",
      done: "🏁 <b>Вещь выдана</b>",
    },
    rent: (from, to, days) => `Прокат: ${from} — ${to} (дней: ${days})`,
    buy: "Покупка",
    pieces: (n) => `${n} шт.`,
    size: (s) => `размер ${s}`,
    total: (sum) => `Сумма: ${sum} сом`,
    deposit: (sum) => `залог ${sum} сом`,
    tourist: "Турист",
    comment: "Комментарий",
    pickup: "Где забрать",
    note: "Магазин пишет",
    payNote: "Оплата при получении в магазине.",
    openAdmin: "Открыть заявки",
    openMine: "Мои заявки",
    writeTourist: "Написать туристу в WhatsApp",
    writeShop: "Написать в магазин",
  },
  en: {
    newTitle: "🎒 <b>New gear request</b>",
    status: {
      accepted: "✅ <b>Your gear request is confirmed</b>",
      rejected: "❌ <b>Your gear request was declined</b>",
      done: "🏁 <b>The item was handed over</b>",
    },
    rent: (from, to, days) => `Rent: ${from} — ${to} (days: ${days})`,
    buy: "Purchase",
    pieces: (n) => `${n} pcs`,
    size: (s) => `size ${s}`,
    total: (sum) => `Total: ${sum} som`,
    deposit: (sum) => `deposit ${sum} som`,
    tourist: "Traveller",
    comment: "Comment",
    pickup: "Where to pick up",
    note: "The shop writes",
    payNote: "You pay at the shop when you pick up.",
    openAdmin: "Open the requests",
    openMine: "My requests",
    writeTourist: "Message the traveller on WhatsApp",
    writeShop: "Message the shop",
  },
  ky: {
    newTitle: "🎒 <b>Жабдууга жаңы өтүнмө</b>",
    status: {
      accepted: "✅ <b>Жабдууга өтүнмөңүз ырасталды</b>",
      rejected: "❌ <b>Жабдууга өтүнмөңүз кабыл алынган жок</b>",
      done: "🏁 <b>Буюм берилди</b>",
    },
    rent: (from, to, days) => `Ижара: ${from} — ${to} (күн: ${days})`,
    buy: "Сатып алуу",
    pieces: (n) => `${n} даана`,
    size: (s) => `өлчөм ${s}`,
    total: (sum) => `Суммасы: ${sum} сом`,
    deposit: (sum) => `күрөө ${sum} сом`,
    tourist: "Турист",
    comment: "Комментарий",
    pickup: "Кайдан алуу керек",
    note: "Дүкөн жазат",
    payNote: "Төлөм дүкөндөн алганда.",
    openAdmin: "Өтүнмөлөрдү ачуу",
    openMine: "Менин өтүнмөлөрүм",
    writeTourist: "Туристке WhatsApp'тан жазуу",
    writeShop: "Дүкөнгө жазуу",
  },
};

const base = (siteUrl: string) => siteUrl.replace(/\/+$/, "");
const prefix = (lang: Lang) => (lang === "ru" ? "" : `/${lang}`);
const money = (n: number | null | undefined) =>
  String(Math.round(Number(n ?? 0))).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

/** Both days count: «12–14 июля» is three days. */
function days(from: string | null | undefined, to: string | null | undefined): number {
  if (!from || !to) return 0;
  const d = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5);
  return Number.isFinite(d) && d >= 0 ? d + 1 : 0;
}

/** Digits for wa.me (as wa_digits() in the database); null — not a phone number. */
function waDigits(value: string | null | undefined): string | null {
  const d = (value ?? "").replace(/\D/g, "");
  if (/^0\d{9}$/.test(d)) return `996${d.slice(1)}`;
  if (/^\d{9}$/.test(d)) return `996${d}`;
  if (/^\d{10,15}$/.test(d)) return d;
  return null;
}

/** A page of the site: the Mini App in a private chat, an ordinary link in a group (chat ids below zero). */
const pageButton = (job: ShopJob, text: string, url: string): InlineButton =>
  job.chat_id < 0 ? { text, url } : appButton(text, url);

export const isShopJob = (job: object): job is ShopJob =>
  "shop" in job && (job as { shop?: unknown }).shop === true;

export function renderShopMessage(job: ShopJob): { text: string; reply_markup?: InlineKeyboard } {
  if (isHomeKind(job.kind)) {
    return renderHomeMessage({ ...job, kind: job.kind, data: job.data as HomeJob["data"] });
  }
  const lang: Lang = S[job.lang] ? job.lang : "ru";
  const t = S[lang];
  const d = job.data ?? {};
  const e = (v: string | number | null | undefined) => escapeHtml(String(v ?? "—"));

  if (job.kind === "shop_application_result") {
    const m = M[lang];
    if (d.approved) {
      return {
        text: [m.appApproved, m.appApprovedText(e(d.name))].join("\n"),
        reply_markup: {
          inline_keyboard: [[pageButton(job, m.openCabinet, `${base(job.site_url)}/shop-cabinet`)]],
        },
      };
    }
    return {
      text: [
        m.appRejected,
        `«${e(d.name)}»`,
        d.reason ? `${m.reason}: ${e(d.reason)}` : null,
        m.appRejectedText,
      ]
        .filter(Boolean)
        .join("\n"),
      reply_markup: {
        inline_keyboard: [
          [pageButton(job, m.openApplication, `${base(job.site_url)}${prefix(lang)}/shop/sell`)],
        ],
      },
    };
  }

  // «Магазин удалён» (docs/shop.md, «Удалить магазин»): the team deleted it, why, when it is
  // wiped out; disputing it is the chat with the team. In Russian like the cabinet.
  if (job.kind === "shop_deleted") {
    const date = formatDate(d.purge_after?.slice(0, 10), "ru");
    return {
      text: [
        "🗑 <b>Магазин удалён командой Tourricon</b>",
        `«${e(d.seller_name)}» и его товары скрыты с сайта, открытые заявки закрыты.`,
        d.reason ? `Причина: ${e(d.reason)}` : null,
        `${e(date)} магазин сотрётся насовсем вместе с товарами, фото и отзывами.`,
        "Если это ошибка, напишите нам — разберёмся.",
      ]
        .filter(Boolean)
        .join("\n"),
      reply_markup: {
        inline_keyboard: [
          [pageButton(job, "Написать команде", `${base(job.site_url)}/account/messages?with=team`)],
        ],
      },
    };
  }

  // «Удалённый магазин скоро сотрётся»: two days before.
  if (job.kind === "shop_purge_soon") {
    const date = formatDate(d.purge_after?.slice(0, 10), "ru");
    return {
      text: [
        "🗑 <b>Удалённый магазин скоро сотрётся насовсем</b>",
        `«${e(d.title)}» сотрётся вместе с товарами, фото и отзывами ${e(date)}.`,
        "Если это ошибка, напишите нам.",
      ].join("\n"),
      reply_markup: {
        inline_keyboard: [
          [pageButton(job, "Написать команде", `${base(job.site_url)}/account/messages?with=team`)],
        ],
      },
    };
  }

  // «Удалённый товар скоро сотрётся» (docs/trash.md): two days before, in Russian like the cabinet.
  if (job.kind === "shop_item_purge_soon") {
    const date = formatDate(d.purge_after?.slice(0, 10), "ru");
    return {
      text: [
        "🗑 <b>Удалённый товар скоро сотрётся насовсем</b>",
        `Товар «${e(d.title)}» сотрётся вместе с фото ${e(date)}.`,
        d.by_owner
          ? "Если удалили по ошибке, верните его: «Мой магазин» → «Товары» → «Удалённые»."
          : d.by === "unknown"
            ? "Если товар нужен, напишите нам: вернём."
            : "Товар удалила команда Tourricon. Если это ошибка, напишите нам.",
      ].join("\n"),
      reply_markup: {
        inline_keyboard: [[pageButton(job, "Мой магазин", `${base(job.site_url)}/shop-cabinet`)]],
      },
    };
  }

  // A new form «Стать продавцом»: to the administrators and moderators, in Russian.
  if (job.kind === "shop_application_new") {
    const kinds = { shop: "магазин", rental: "прокат", both: "магазин и прокат" } as const;
    return {
      text: [
        "🏪 <b>Новая заявка «Стать продавцом»</b>",
        `«${e(d.name)}» · ${kinds[d.kind ?? "shop"]}${d.city ? ` · ${e(d.city)}` : ""}`,
        d.account ? `Аккаунт: ${e(d.account)}` : null,
        "Проверьте анкету и документ: одобрить или отклонить с причиной.",
      ]
        .filter(Boolean)
        .join("\n"),
      reply_markup: {
        inline_keyboard: [
          [pageButton(job, "Открыть заявки", `${base(job.site_url)}/admin/shop?tab=applications`)],
        ],
      },
    };
  }

  if (job.kind === "shop_review_new") {
    const stars = Math.min(Math.max(Math.round(Number(d.rating ?? 0)), 1), 5);
    // A long review is cut: the whole of it is in the cabinet.
    const body = (d.text ?? "").length > 600 ? `${(d.text ?? "").slice(0, 600)}…` : (d.text ?? "");
    return {
      text: [
        "⭐ <b>Новый отзыв о магазине</b>",
        `${"★".repeat(stars)}${"☆".repeat(5 - stars)} · «${e(d.item_title)}»`,
        body ? e(body) : null,
        "Ответить на отзыв можно один раз.",
      ]
        .filter(Boolean)
        .join("\n"),
      reply_markup: {
        inline_keyboard: [
          [pageButton(job, "Открыть отзывы", `${base(job.site_url)}/shop-cabinet?tab=reviews`)],
        ],
      },
    };
  }

  if (job.kind === "shop_item_reviewed") {
    const m = M[lang];
    const title = d.edit
      ? d.approved
        ? m.editApproved
        : m.editRejected
      : d.approved
        ? m.itemApproved
        : m.itemRejected;
    const text = d.edit
      ? d.approved
        ? m.editApprovedText
        : m.editRejectedText
      : d.approved
        ? m.itemApprovedText
        : m.itemRejectedText;
    // A thing on the site opens its page; one that is not — the cabinet.
    const onSite = (d.approved || d.edit) && d.seller_slug && d.item_slug;
    return {
      text: [
        title,
        `«${e(d.item_title)}»`,
        !d.approved && d.reason ? `${m.reason}: ${e(d.reason)}` : null,
        text,
      ]
        .filter(Boolean)
        .join("\n"),
      reply_markup: {
        inline_keyboard: [
          [
            d.approved && onSite
              ? pageButton(
                  job,
                  m.openItem,
                  `${base(job.site_url)}${prefix(lang)}/shop/${d.seller_slug}/${d.item_slug}`,
                )
              : pageButton(job, m.openCabinet, `${base(job.site_url)}/shop-cabinet`),
          ],
        ],
      },
    };
  }

  const what = [
    d.mode === "rent"
      ? t.rent(
          formatDate(d.date_from ?? undefined, lang),
          formatDate(d.date_to ?? undefined, lang),
          days(d.date_from, d.date_to),
        )
      : t.buy,
    t.pieces(d.quantity ?? 1),
    d.size ? t.size(e(d.size)) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const sum = [t.total(money(d.total)), d.deposit ? t.deposit(money(d.deposit)) : null]
    .filter(Boolean)
    .join(", ");
  const lines = [`«${e(d.item_title)}» · ${e(d.seller_name)}`, what, sum];
  const rows: InlineButton[][] = [];

  if (job.kind === "shop_request_new") {
    lines.push(`${t.tourist}: ${e(d.name)}, ${e(d.phone)}`);
    if (d.comment) lines.push(`${t.comment}: ${e(d.comment)}`);
    const wa = waDigits(d.phone);
    if (wa) rows.push([{ text: t.writeTourist, url: `https://wa.me/${wa}` }]);
    if (d.to === "admin") {
      rows.push([pageButton(job, t.openAdmin, `${base(job.site_url)}/admin/shop`)]);
    }
    return {
      text: [t.newTitle, ...lines].join("\n"),
      ...(rows.length ? { reply_markup: { inline_keyboard: rows } } : {}),
    };
  }

  const status = d.status === "rejected" || d.status === "done" ? d.status : "accepted";
  if (status === "accepted") {
    const where = [d.address, d.hours].filter(Boolean).map(e).join(" · ");
    if (where) lines.push(`${t.pickup}: ${where}`);
    lines.push(t.payNote);
  }
  if (d.note) lines.push(`${t.note}: ${e(d.note)}`);
  const wa = waDigits(d.whatsapp);
  if (wa && status !== "done") rows.push([{ text: t.writeShop, url: `https://wa.me/${wa}` }]);
  rows.push([
    pageButton(job, t.openMine, `${base(job.site_url)}${prefix(lang)}/account/bookings?tab=gear`),
  ]);
  return {
    text: [t.status[status], ...lines].join("\n"),
    reply_markup: { inline_keyboard: rows },
  };
}

type Rpc = <T = unknown>(fn: string, args?: Record<string, unknown>) => Promise<T>;

/**
 * The next messages of the shop. p_kinds: what this version can write — a
 * database with the shop mode gives the applications' and the moderation's
 * results too. One without that migration answers 404 to the argument: then
 * the requests' messages, as before. One without the shop at all answers 404
 * again: then none, for as long as this instance lives. Any other error: none
 * this time, so the bookings' messages still go.
 */
const SHOP_CLAIMS: Record<string, unknown>[] = [
  { p_limit: 20, p_kinds: SHOP_KINDS },
  { p_limit: 20 },
];
let shopClaim = 0;
export async function claimShop(rpc: Rpc): Promise<ShopJob[]> {
  for (;;) {
    if (shopClaim >= SHOP_CLAIMS.length) return [];
    try {
      return await rpc<ShopJob[]>("telegram_shop_claim", SHOP_CLAIMS[shopClaim]);
    } catch (e) {
      const message = String((e as Error).message);
      if (/: 404 /.test(message)) {
        shopClaim++;
        continue;
      }
      console.error(`[telegram-notify] shop claim failed: ${message.slice(0, 300)}`);
      return [];
    }
  }
}
