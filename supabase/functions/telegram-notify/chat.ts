// «Новое сообщение по заявке» (docs/booking-chat.md), «Сообщение от друга»
// (docs/friend-chat.md) and the chat with the Tourricon team
// (docs/team-chat.md): the chats have their own queue (telegram_chat_claim /
// telegram_chat_mark), so the other queues stay as they are; p_kinds names
// the kinds this version writes, an older one gets only the booking's. The
// database sends one message per burst: none while the recipient has not read
// the last one it told them of (15 minutes).
//
// Safety (docs/chat-safety.md): a text with a link, a card, a request for a
// code or money comes without the text (hidden) — the official bot must not
// carry a scammer's link; in the rest anything Telegram would make clickable
// (a link, an email, an @name) becomes «[ссылка]».
//
// «ops_alert» (docs/errors.md, «Оповещения админам»): ops_check() in the
// database tells the administrators of a stuck queue, failures, a silent
// worker, the eSIM pause and the error log, then that it recovered.

import { appButton, escapeHtml, type InlineKeyboard } from "../_shared/telegram-api.ts";

type Lang = "ru" | "en" | "ky";

export type ChatJob = {
  id: string;
  /** Set by telegram_chat_claim: marked with telegram_chat_mark. */
  chat: true;
  kind:
    | "chat_message"
    | "friend_message"
    | "chat_report_new"
    | "chat_warned"
    | "chat_restricted"
    | "chat_signal"
    | "legal_update"
    | "team_message"
    | "team_inbox"
    | "ops_alert";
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
    /** The first 300 characters; null when the database hid a risky text. */
    text?: string | null;
    hidden?: boolean;
    /** friend_message: who wrote (their nickname opens the conversation). */
    from_username?: string | null;
    /** chat_report_new, chat_warned, chat_restricted (docs/chat-safety.md, шаг 2). */
    reason?: string;
    context?: string | null;
    target_name?: string | null;
    reporters?: number;
    paused?: boolean;
    until?: string;
    /** chat_signal (docs/chat-safety.md, шаг 3): what the filter noticed, never the text. */
    kind?: string;
    category?: string | null;
    count?: number;
    /** legal_update: the first day of the new edition, YYYY-MM-DD. */
    edition?: string;
    /** team_inbox (docs/team-chat.md): whose chat with the team, their nickname and company. */
    user_id?: string;
    username?: string | null;
    organizer?: string | null;
    /** ops_alert: what ops_check() saw, one item per rule that changed. */
    items?: OpsItem[];
  };
};

/** One rule of ops_check() (supabase/migrations/20261130120000_cc_ops_alerts.sql). */
export type OpsItem = {
  rule: string;
  /** alert — it started; still — an hour on, it goes on; recovered — it stopped. */
  status: "alert" | "still" | "recovered";
  kind:
    | "queue_stuck"
    | "queue_failed"
    | "worker_silent"
    | "esim_paused"
    | "files_stuck"
    | "errors_spike"
    | "errors_new"
    | "bookings_unanswered";
  queue?: string;
  pending?: number;
  minutes?: number | null;
  failed?: number;
  last_error?: string | null;
  worker?: string;
  last_run_at?: string | null;
  reason?: string | null;
  /** files_stuck: the Storage buckets the files wait in. */
  buckets?: string[];
  count?: number;
  /** bookings_unanswered: how many of them the last message did not count. */
  fresh?: number;
  errors?: {
    fingerprint: string;
    count: number;
    message: string | null;
    path: string | null;
    source?: string;
  }[];
};

const T: Record<
  Lang,
  {
    title: string;
    from: (name: string, tour: string) => string;
    open: string;
    friend: (name: string) => string;
    reply: string;
    hidden: string;
    link: string;
    warned: string;
    restricted: (date: string) => string;
    rules: string;
    team: string;
  }
> = {
  ru: {
    title: "💬 <b>Новое сообщение по заявке</b>",
    from: (name, tour) => `${name} · «${tour}»`,
    open: "Открыть чат",
    friend: (name) => `💬 <b>Сообщение от ${name}</b>`,
    reply: "Ответить",
    hidden: "Откройте чат, чтобы прочитать сообщение.",
    link: "[ссылка]",
    warned:
      "⚠️ <b>Предупреждение модератора</b>\nВаша переписка в Tourricon нарушает правила. При повторном нарушении писать будет нельзя.",
    restricted: (date) =>
      `⛔ <b>Отправка сообщений ограничена</b>\nДо ${date} вы не можете писать в чатах Tourricon: нарушение правил переписки.`,
    rules: "Правила",
    team: "🛡 <b>Сообщение от команды Tourricon</b>",
  },
  en: {
    title: "💬 <b>A new message about your booking</b>",
    from: (name, tour) => `${name} · “${tour}”`,
    open: "Open the chat",
    friend: (name) => `💬 <b>A message from ${name}</b>`,
    reply: "Reply",
    hidden: "Open the chat to read the message.",
    link: "[link]",
    warned:
      "⚠️ <b>A moderator's warning</b>\nYour messages on Tourricon break the rules. Next time you will not be able to write.",
    restricted: (date) =>
      `⛔ <b>Sending messages is restricted</b>\nUntil ${date} you cannot write in Tourricon chats: the rules of messaging were broken.`,
    rules: "The rules",
    team: "🛡 <b>A message from the Tourricon team</b>",
  },
  ky: {
    title: "💬 <b>Өтүнмө боюнча жаңы билдирүү</b>",
    from: (name, tour) => `${name} · «${tour}»`,
    open: "Чатты ачуу",
    friend: (name) => `💬 <b>${name} жазды</b>`,
    reply: "Жооп берүү",
    hidden: "Билдирүүнү окуу үчүн чатты ачыңыз.",
    link: "[шилтеме]",
    warned:
      "⚠️ <b>Модератордун эскертүүсү</b>\nTourricon'догу кат алышууңуз эрежелерди бузат. Кайталанса, жаза албай каласыз.",
    restricted: (date) =>
      `⛔ <b>Билдирүү жөнөтүү чектелди</b>\n${date} чейин Tourricon чаттарында жаза албайсыз: кат алышуунун эрежелери бузулду.`,
    rules: "Эрежелер",
    team: "🛡 <b>Tourricon командасынан билдирүү</b>",
  },
};

const base = (siteUrl: string) => siteUrl.replace(/\/+$/, "");
const prefix = (lang: Lang) => (lang === "ru" ? "" : `/${lang}`);

// What Telegram would turn into a link: an address, a domain, an email, an @name.
const LINKISH =
  /(?:https?:\/\/|www\.)\S+|[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}|(?<![\w@.])@\w{4,32}\b|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.[a-z]{2,24}\b(?:\/\S*)?|[а-яё0-9-]+\.рф\S*/giu;

/** A text people wrote, with nothing in it Telegram would make clickable. */
export function inert(text: string | null | undefined, placeholder: string): string {
  return String(text ?? "").replace(LINKISH, placeholder);
}

export const isChatJob = (job: object): job is ChatJob =>
  "chat" in job && (job as { chat?: unknown }).chat === true;

export function renderChatMessage(job: ChatJob): { text: string; reply_markup: InlineKeyboard } {
  const lang: Lang = T[job.lang] ? job.lang : "ru";
  const t = T[lang];
  const d = job.data ?? {};
  // Names and texts come from people: inert, then escaped.
  const e = (v: string | null | undefined) => escapeHtml(inert(v ?? "—", t.link));
  const body = d.text == null || d.hidden ? `<i>${t.hidden}</i>` : e(d.text);
  if (job.kind === "chat_report_new") return renderReportNew(job);
  if (job.kind === "chat_signal") return renderSignal(job);
  if (job.kind === "legal_update") return renderLegalUpdate(job, lang);
  if (job.kind === "team_inbox") return renderTeamInbox(job);
  if (job.kind === "ops_alert") return renderOpsAlert(job);
  if (job.kind === "team_message") {
    // The team's own words: escaped, its links kept.
    return {
      text: [t.team, "", escapeHtml(d.text ?? "")].join("\n"),
      reply_markup: {
        inline_keyboard: [
          [appButton(t.reply, `${base(job.site_url)}${prefix(lang)}/account/messages?with=team`)],
        ],
      },
    };
  }
  if (job.kind === "chat_warned" || job.kind === "chat_restricted") {
    const until = d.until ? new Date(d.until) : null;
    const date = until
      ? new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "ru-RU", {
          day: "numeric",
          month: lang === "ky" ? "2-digit" : "long",
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Asia/Bishkek",
        }).format(until)
      : "—";
    return {
      text: job.kind === "chat_warned" ? t.warned : t.restricted(escapeHtml(date)),
      reply_markup: {
        inline_keyboard: [[appButton(t.rules, `${base(job.site_url)}${prefix(lang)}/terms`)]],
      },
    };
  }
  if (job.kind === "friend_message") {
    const who = encodeURIComponent(d.from_username ?? "");
    return {
      text: [t.friend(e(d.sender_name)), "", body].join("\n"),
      reply_markup: {
        inline_keyboard: [
          [appButton(t.reply, `${base(job.site_url)}${prefix(lang)}/account/messages?with=${who}`)],
        ],
      },
    };
  }
  const id = encodeURIComponent(job.booking_id ?? "");
  // The organizer's cabinet is in Russian only; the traveller's in their language.
  const url =
    d.to === "organizer"
      ? `${base(job.site_url)}/organizer/bookings?chat=${id}`
      : `${base(job.site_url)}${prefix(lang)}/account/bookings?chat=${id}`;
  return {
    text: [t.title, t.from(e(d.sender_name), e(d.tour_title)), "", body].join("\n"),
    reply_markup: { inline_keyboard: [[appButton(t.open, url)]] },
  };
}

// «Жалоба на переписку» — to the administrators and moderators, in Russian.
const REPORT_REASONS: Record<string, string> = {
  fraud: "Мошенничество",
  drugs: "Наркотики или запрещённое",
  harassment: "Домогательства или угрозы",
  spam: "Спам или реклама",
  offensive: "Оскорбления",
  other: "Другое",
};

function renderReportNew(job: ChatJob): { text: string; reply_markup: InlineKeyboard } {
  const d = job.data ?? {};
  const e = (v: string | null | undefined) => escapeHtml(inert(v ?? "—", "[ссылка]"));
  const lines = [
    "🚩 <b>Жалоба на переписку</b>",
    `${escapeHtml(REPORT_REASONS[d.reason ?? ""] ?? "—")} · ${e(d.context)}`,
    `На: ${e(d.target_name)}`,
  ];
  if (d.paused) lines.push("", "Отправка сообщений приостановлена: пожаловались трое за неделю.");
  return {
    text: lines.join("\n"),
    reply_markup: {
      inline_keyboard: [
        [appButton("Открыть жалобы", `${base(job.site_url)}/admin/chat?tab=reports`)],
      ],
    },
  };
}

// «Новое сообщение команде» — to the administrators and moderators, in
// Russian: who wrote (and their company), the first 300 characters.
function renderTeamInbox(job: ChatJob): { text: string; reply_markup: InlineKeyboard } {
  const d = job.data ?? {};
  const e = (v: string | null | undefined) => escapeHtml(inert(v ?? "—", "[ссылка]"));
  const who = [e(d.sender_name), d.username ? `@${escapeHtml(d.username)}` : null]
    .filter(Boolean)
    .join(" · ");
  const lines = ["📨 <b>Новое сообщение команде</b>", `От: ${who}`];
  if (d.organizer) lines.push(`Организатор «${e(d.organizer)}»`);
  lines.push("", d.text == null ? "—" : e(d.text));
  const id = encodeURIComponent(d.user_id ?? "");
  return {
    text: lines.join("\n"),
    reply_markup: {
      inline_keyboard: [
        [appButton("Открыть переписку", `${base(job.site_url)}/admin/chat?tab=chats&with=${id}`)],
      ],
    },
  };
}

// «Обновляются Политика и Соглашение» (docs/chat-safety.md, «Новая редакция»):
// one message per person and edition, sent by an administrator's button. The
// points of each edition are written here; an edition without them gets the
// date and the link only.
const LEGAL: Record<
  Lang,
  { title: string; from: (date: string) => string; accept: (date: string) => string; more: string }
> = {
  ru: {
    title: "📄 <b>Обновляются Политика конфиденциальности и Пользовательское соглашение</b>",
    from: (date) => `С ${date} действует новая редакция.`,
    accept: (date) =>
      `Продолжая пользоваться Tourricon после ${date}, вы принимаете новую редакцию. Не согласны — аккаунт можно удалить в профиле.`,
    more: "Что меняется",
  },
  en: {
    title: "📄 <b>The Privacy Policy and the Terms of Use are changing</b>",
    from: (date) => `A new version applies from ${date}.`,
    accept: (date) =>
      `By using Tourricon after ${date} you accept the new version. If you disagree, you can delete your account in your profile.`,
    more: "What changes",
  },
  ky: {
    title: "📄 <b>Купуялык саясаты жана Колдонуу шарттары жаңыланат</b>",
    from: (date) => `${date} баштап жаңы редакция күчүнө кирет.`,
    accept: (date) =>
      `${date} кийин Tourricon'ду колдонууну улантуу менен сиз жаңы редакцияны кабыл аласыз. Макул болбосоңуз, аккаунтту профилден өчүрө аласыз.`,
    more: "Эмне өзгөрөт",
  },
};

const EDITIONS: Record<string, { date: Record<Lang, string>; points: Record<Lang, string[]> }> = {
  "2026-12-05": {
    date: { ru: "5 декабря 2026 г.", en: "5 December 2026", ky: "2026-жылдын 5-декабрынан" },
    points: {
      ru: [
        "переписку видят только её участники; модератор видит её, только если участник пожаловался, — последние 50 сообщений, приложенные к жалобе;",
        "в чатах действуют правила: за мошенничество, наркотики, интим-услуги и угрозы — предупреждение, запрет писать или блокировка;",
        "сообщения со словами из списка запрещённого не отправляются.",
      ],
      en: [
        "conversations are seen only by the people in them; a moderator sees one only when a participant reports it — the last 50 messages attached to the report;",
        "chats have rules: fraud, drugs, sexual services and threats lead to a warning, a ban on writing or a blocked account;",
        "messages with words from the list of forbidden things are not sent.",
      ],
      ky: [
        "кат алышууну анын катышуучулары гана көрөт; модератор аны катышуучу даттанганда гана көрөт — даттанууга тиркелген акыркы 50 билдирүүнү;",
        "чаттарда эрежелер бар: алдамчылык, баңгизат, интим кызматтары жана коркутуу үчүн — эскертүү, жазууга тыюу же бөгөттөө;",
        "тыюу салынган сөздөр тизмесиндеги сөздөр бар билдирүүлөр жөнөтүлбөйт.",
      ],
    },
  },
};

function renderLegalUpdate(
  job: ChatJob,
  lang: Lang,
): { text: string; reply_markup: InlineKeyboard } {
  const t = LEGAL[lang];
  const edition = EDITIONS[job.data?.edition ?? ""];
  const date = escapeHtml(edition?.date[lang] ?? job.data?.edition ?? "—");
  const lines = [t.title, "", t.from(date)];
  if (edition) lines.push("", ...edition.points[lang].map((p) => `• ${escapeHtml(p)}`));
  lines.push("", t.accept(date));
  return {
    text: lines.join("\n"),
    reply_markup: {
      inline_keyboard: [[appButton(t.more, `${base(job.site_url)}${prefix(lang)}/privacy`)]],
    },
  };
}

// «Сигнал фильтра» — to the administrators and moderators, in Russian, without any text.
const SIGNAL_KINDS: Record<string, string> = {
  banned: "Пытался отправить запрещённое",
  suspicious: "Много двусмысленных слов",
  mass: "Один текст многим людям",
  blocked_often: "Заблокировали трое за неделю",
};
const SIGNAL_CATEGORIES: Record<string, string> = {
  drugs: "наркотики",
  sex: "интим-услуги",
  weapons: "оружие",
  fraud: "мошенничество",
  other: "другое",
};

function renderSignal(job: ChatJob): { text: string; reply_markup: InlineKeyboard } {
  const d = job.data ?? {};
  const e = (v: string | null | undefined) => escapeHtml(inert(v ?? "—", "[ссылка]"));
  const what = SIGNAL_KINDS[d.kind ?? ""] ?? "Сигнал";
  const category = d.category ? ` · ${SIGNAL_CATEGORIES[d.category] ?? d.category}` : "";
  const lines = [
    "🚨 <b>Сигнал фильтра переписки</b>",
    `${escapeHtml(what + category)}`,
    `Кто: ${e(d.target_name)}`,
  ];
  if (d.paused) lines.push("", "Отправка сообщений приостановлена: три попытки за сутки.");
  return {
    text: lines.join("\n"),
    reply_markup: {
      inline_keyboard: [
        [appButton("Открыть сигналы", `${base(job.site_url)}/admin/chat?tab=signals`)],
      ],
    },
  };
}

// «Сбой на сайте» — to the administrators, in Russian (docs/errors.md,
// «Оповещения админам»). Error texts and last_error may carry what anybody
// sent (report_client_error is open to guests): inert, then escaped.
const OPS_QUEUES: Record<string, string> = {
  booking_emails: "Письма о заявках",
  telegram_notifications: "Telegram: заявки",
  telegram_social_notifications: "Telegram: друзья и поездки",
  telegram_shop_notifications: "Telegram: магазин",
  telegram_chat_notifications: "Telegram: переписка",
  esim_emails: "Письма eSIM",
  contest_emails: "Письма конкурсов",
  push_notifications: "Уведомления на телефоны и в браузер",
};
const OPS_PAUSE: Record<string, string> = {
  unauthorized: "TransitPay не принял ключ API (401)",
  forbidden: "TransitPay ответил 403",
  not_set_up: "TransitPay ответил 404: аккаунт не настроен",
  not_configured: "нет секрета TRANSITPAY_API_KEY или ESIM_DATA_KEY",
};
/** Where the message's button leads: the «Здоровье системы» dashboard (docs/health.md). */
export const OPS_ADMIN_PATH = "/admin/health";
/** …and of a message about unanswered requests alone: the list «Без ответа» (docs/booking-emails.md). */
const UNANSWERED_PATH = "/admin/bookings?unanswered=48";

const minutesText = (m: number | null | undefined) => {
  if (m == null || !Number.isFinite(m)) return "—";
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} ч ${m % 60} мин` : `${h} ч`;
};
const sinceText = (at: string | null | undefined) => {
  if (!at) return "ни разу";
  const m = Math.floor((Date.now() - new Date(at).getTime()) / 60_000);
  return Number.isFinite(m) && m >= 0 ? `${minutesText(m)} назад` : "—";
};

/** «1 заявка», «2 заявки», «5 заявок». */
const plural = (n: number, one: string, few: string, many: string) =>
  ({ one, few })[new Intl.PluralRules("ru").select(n) as "one" | "few"] ?? many;

function opsLine(i: OpsItem): string {
  const e = (v: string | null | undefined) => escapeHtml(inert(v ?? "—", "[ссылка]"));
  const queue = `«${escapeHtml(OPS_QUEUES[i.queue ?? ""] ?? i.queue ?? "—")}»`;
  const worker = `<code>${escapeHtml(i.worker ?? "—")}</code>`;
  if (i.status === "recovered") {
    switch (i.kind) {
      case "queue_stuck":
        return `✅ Очередь ${queue} снова идёт`;
      case "queue_failed":
        return `✅ ${queue}: за час новых отказов нет`;
      case "worker_silent":
        return `✅ Воркер ${worker} снова работает`;
      case "esim_paused":
        return "✅ eSIM снова работает: пауза снята";
      case "files_stuck":
        return "✅ Файлы на удаление больше не стоят";
      case "errors_spike":
        return "✅ Ошибок на сайте снова мало";
      default:
        return "✅ Восстановлено";
    }
  }
  const still = i.status === "still" ? "Всё ещё: " : "";
  switch (i.kind) {
    case "queue_stuck":
      return `⏳ ${still}Очередь ${queue} стоит: ждут ${i.pending ?? 0}, самое старое — ${minutesText(i.minutes)}`;
    case "queue_failed": {
      const line = `❌ ${still}${queue}: отказов за час — ${i.failed ?? 0}`;
      return i.last_error ? `${line}\n<i>${e(i.last_error)}</i>` : line;
    }
    case "worker_silent":
      return `💤 ${still}Воркер ${worker} молчит: работа ждёт ${minutesText(i.minutes)}, последний запуск — ${sinceText(i.last_run_at)}`;
    case "esim_paused":
      return `⏸ eSIM на паузе: ${escapeHtml(OPS_PAUSE[i.reason ?? ""] ?? i.reason ?? "причина не указана")}`;
    case "files_stuck":
      return `🗑 ${still}Файлы на удаление стоят: ждут ${i.pending ?? 0}, самый старый — ${minutesText(i.minutes)}. Хранилище: <code>${escapeHtml((i.buckets ?? []).join(", ") || "—")}</code>`;
    case "errors_spike":
      return `🔥 ${still}Всплеск ошибок: ${i.count ?? 0} за 10 минут`;
    case "errors_new": {
      const list = (i.errors ?? []).map(
        (x) => `  • ${e(x.message)} (${e(x.path ?? x.source ?? "—")}) ×${x.count}`,
      );
      const more = (i.count ?? 0) - list.length;
      if (more > 0) list.push(`  и ещё ${more}`);
      return [`🆕 Новые ошибки: ${i.count ?? 0}`, ...list].join("\n");
    }
    case "bookings_unanswered": {
      const n = i.count ?? 0;
      return `📋 ${n} ${plural(n, "заявка ждёт", "заявки ждут", "заявок ждут")} ответа организатора больше 48 часов${
        i.fresh && i.fresh < n ? `, новых — ${i.fresh}` : ""
      }`;
    }
    default:
      return "⚠️ Сбой";
  }
}

export function renderOpsAlert(job: ChatJob): { text: string; reply_markup: InlineKeyboard } {
  const items = job.data?.items ?? [];
  const problems = items.filter((i) => i.status !== "recovered");
  // Requests without an answer are the organizers' silence, not a failure of the site.
  const failures = problems.filter((i) => i.kind !== "bookings_unanswered");
  const requestsOnly = problems.length > 0 && !failures.length;
  const lines = [
    failures.length
      ? "🚨 <b>Tourricon: сбой</b>"
      : requestsOnly
        ? "📋 <b>Tourricon: заявки без ответа</b>"
        : "✅ <b>Tourricon: восстановлено</b>",
    "",
    ...problems.map(opsLine),
    ...items.filter((i) => i.status === "recovered").map(opsLine),
  ];
  return {
    text: lines.join("\n"),
    reply_markup: {
      inline_keyboard: [
        [
          requestsOnly
            ? appButton("Открыть заявки", `${base(job.site_url)}${UNANSWERED_PATH}`)
            : appButton("Открыть пульт", `${base(job.site_url)}${OPS_ADMIN_PATH}`),
        ],
      ],
    },
  };
}

type Rpc = <T = unknown>(fn: string, args?: Record<string, unknown>) => Promise<T>;

/**
 * The next messages of the chats. A database without the chat migration
 * answers 404: then none, for as long as this instance lives. Any other error:
 * none this time, so the other messages still go.
 */
// The kinds this version writes; a database before the friends' messages
// answers 404 to p_kinds — then the booking's only; without the queue at all,
// 404 again — then none, for as long as this instance lives.
const CHAT_CLAIMS: Record<string, unknown>[] = [
  {
    p_limit: 20,
    p_kinds: [
      "chat_message",
      "friend_message",
      "chat_report_new",
      "chat_warned",
      "chat_restricted",
      "chat_signal",
      "legal_update",
      "team_message",
      "team_inbox",
      "ops_alert",
    ],
  },
  { p_limit: 20 },
];
let chatClaim = 0;
export async function claimChat(rpc: Rpc): Promise<ChatJob[]> {
  for (;;) {
    if (chatClaim >= CHAT_CLAIMS.length) return [];
    try {
      return await rpc<ChatJob[]>("telegram_chat_claim", CHAT_CLAIMS[chatClaim]);
    } catch (e) {
      const message = String((e as Error).message);
      if (/: 404 /.test(message)) {
        chatClaim++;
        continue;
      }
      console.error(`[telegram-notify] chat claim failed: ${message.slice(0, 300)}`);
      return [];
    }
  }
}
