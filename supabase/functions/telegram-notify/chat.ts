// «Новое сообщение по заявке» (docs/booking-chat.md): the chat of a booking
// has its own queue (telegram_chat_claim / telegram_chat_mark), so a version
// of this function without the template never gets them and the other queues
// stay as they are. The database sends one message per burst: none while the
// recipient has not read the last one it told them of (15 minutes).

import { appButton, escapeHtml, type InlineKeyboard } from "../_shared/telegram-api.ts";

type Lang = "ru" | "en" | "ky";

export type ChatJob = {
  id: string;
  /** Set by telegram_chat_claim: marked with telegram_chat_mark. */
  chat: true;
  kind: "chat_message";
  dedupe_key: string;
  chat_id: number;
  lang: Lang;
  user_id: string | null;
  booking_id: string | null;
  site_url: string;
  data: {
    tour_title?: string | null;
    sender_name?: string | null;
    /** Whose chat opens: the traveller's bookings or the organizer's. */
    to?: "tourist" | "organizer";
    /** The first 300 characters. */
    text?: string;
  };
};

const T: Record<
  Lang,
  { title: string; from: (name: string, tour: string) => string; open: string }
> = {
  ru: {
    title: "💬 <b>Новое сообщение по заявке</b>",
    from: (name, tour) => `${name} · «${tour}»`,
    open: "Открыть чат",
  },
  en: {
    title: "💬 <b>A new message about your booking</b>",
    from: (name, tour) => `${name} · “${tour}”`,
    open: "Open the chat",
  },
  ky: {
    title: "💬 <b>Өтүнмө боюнча жаңы билдирүү</b>",
    from: (name, tour) => `${name} · «${tour}»`,
    open: "Чатты ачуу",
  },
};

const base = (siteUrl: string) => siteUrl.replace(/\/+$/, "");
const prefix = (lang: Lang) => (lang === "ru" ? "" : `/${lang}`);

export const isChatJob = (job: object): job is ChatJob =>
  "chat" in job && (job as { chat?: unknown }).chat === true;

export function renderChatMessage(job: ChatJob): { text: string; reply_markup: InlineKeyboard } {
  const lang: Lang = T[job.lang] ? job.lang : "ru";
  const t = T[lang];
  const d = job.data ?? {};
  const e = (v: string | null | undefined) => escapeHtml(String(v ?? "—"));
  const id = encodeURIComponent(job.booking_id ?? "");
  // The organizer's cabinet is in Russian only; the traveller's in their language.
  const url =
    d.to === "organizer"
      ? `${base(job.site_url)}/organizer/bookings?chat=${id}`
      : `${base(job.site_url)}${prefix(lang)}/account/bookings?chat=${id}`;
  return {
    text: [t.title, t.from(e(d.sender_name), e(d.tour_title)), "", e(d.text)].join("\n"),
    reply_markup: { inline_keyboard: [[appButton(t.open, url)]] },
  };
}

type Rpc = <T = unknown>(fn: string, args?: Record<string, unknown>) => Promise<T>;

/**
 * The next messages of the chats. A database without the chat migration
 * answers 404: then none, for as long as this instance lives. Any other error:
 * none this time, so the other messages still go.
 */
let chatQueue = true;
export async function claimChat(rpc: Rpc): Promise<ChatJob[]> {
  if (!chatQueue) return [];
  try {
    return await rpc<ChatJob[]>("telegram_chat_claim", { p_limit: 20 });
  } catch (e) {
    const message = String((e as Error).message);
    if (/: 404 /.test(message)) chatQueue = false;
    else console.error(`[telegram-notify] chat claim failed: ${message.slice(0, 300)}`);
    return [];
  }
}
