// Telegram messages of «Всё для туристов» (docs/shop.md): their own queue
// (telegram_shop_claim / telegram_shop_mark), so a version of this function
// without these templates never gets them, and the common queue (templates.ts)
// stays as it is. «Новая заявка» goes to the shop and to the admins;
// «Статус заявки» to the traveller, in the language of their request.

import {
  appButton,
  escapeHtml,
  type InlineButton,
  type InlineKeyboard,
} from "../_shared/telegram-api.ts";
import { formatDate } from "./templates.ts";

type Lang = "ru" | "en" | "ky";

export type ShopJob = {
  id: string;
  /** Set by telegram_shop_claim: marked with telegram_shop_mark. */
  shop: true;
  kind: "shop_request_new" | "shop_request_status";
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
  };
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
  const lang: Lang = S[job.lang] ? job.lang : "ru";
  const t = S[lang];
  const d = job.data ?? {};
  const e = (v: string | number | null | undefined) => escapeHtml(String(v ?? "—"));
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
 * The next messages of the shop. A database without its migration answers
 * 404: then none, for as long as this instance lives. Any other error: none
 * this time, so the bookings' messages still go.
 */
let shopQueue = true;
export async function claimShop(rpc: Rpc): Promise<ShopJob[]> {
  if (!shopQueue) return [];
  try {
    return await rpc<ShopJob[]>("telegram_shop_claim", { p_limit: 20 });
  } catch (e) {
    const message = String((e as Error).message);
    if (/: 404 /.test(message)) shopQueue = false;
    else console.error(`[telegram-notify] shop claim failed: ${message.slice(0, 300)}`);
    return [];
  }
}
