// Edge Function telegram-webhook: the bot (docs/telegram.md). Telegram POSTs
// every update here with the header X-Telegram-Bot-Api-Secret-Token.
//   /start <token>   links the chat to the account that made the token
//   /start, /help, /stop
//   buttons under «Новая заявка»: accept, or ask for a reason and reject
//   my_chat_member: the person blocked or unblocked the bot
//   write_access_allowed: the person let the bot write from the Mini App
//   (docs/telegram-mini-app.md); the menu button and «Открыть Tourricon» open it
//   POST /telegram-webhook/setup (the service role key, or an admin's session
//   from the «Настроить бота» button of /admin): getMe → the bot's name in the
//   database, setWebhook with the secret, the command lists.
// Secrets: TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, SITE_URL. Optional:
// TELEGRAM_API_URL (tests).

import { appButton, escapeHtml, telegramApi } from "../_shared/telegram-api.ts";
import { timingSafeEqual } from "../_shared/oidc.ts";
import { asLang, COMMANDS, MENU_BUTTON, TEXTS, type Lang } from "./texts.ts";

const deno = (
  globalThis as unknown as {
    Deno: {
      env: { get(name: string): string | undefined };
      serve(handler: (req: Request) => Response | Promise<Response>): void;
    };
  }
).Deno;

const env = (name: string) => deno.env.get(name) ?? "";
const SUPABASE_URL = env("SUPABASE_URL");
const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
const ANON_KEY = env("SUPABASE_ANON_KEY");
const BOT_TOKEN = env("TELEGRAM_BOT_TOKEN");
const WEBHOOK_SECRET = env("TELEGRAM_WEBHOOK_SECRET");
const SITE_URL = (env("SITE_URL") || "https://tourricon.com").replace(/\/+$/, "");
const bot = telegramApi(BOT_TOKEN, env("TELEGRAM_API_URL") || undefined);

// The site calls /setup from the browser (the admin's button).
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json; charset=utf-8" },
  });

async function db(path: string, init: RequestInit = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      authorization: `Bearer ${SERVICE_KEY}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`${path.split("?")[0]}: ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
const rpc = <T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> =>
  db(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) }) as Promise<T>;

/** A database error's stable code («booking_transition_not_allowed: …»). */
const errorCode = (e: unknown) =>
  /"message":"([a-z_]+):/.exec(e instanceof Error ? e.message : "")?.[1] ?? "";

type TgUser = {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
};
type Update = {
  message?: {
    message_id: number;
    chat: { id: number; type: string };
    from?: TgUser;
    text?: string;
    reply_to_message?: { message_id: number };
    /** A service message: the person let the bot write (requestWriteAccess in the Mini App). */
    write_access_allowed?: Record<string, unknown>;
  };
  callback_query?: {
    id: string;
    from: TgUser;
    data?: string;
    message?: { message_id: number; chat: { id: number }; text?: string };
  };
  my_chat_member?: {
    chat: { id: number };
    from: TgUser;
    new_chat_member: { status: string; user: { id: number; is_bot?: boolean } };
  };
};
type ChatUser = {
  user_id: string;
  lang: string;
  name: string | null;
  notify_bookings: boolean;
  bot_can_message: boolean;
  active: boolean;
} | null;

/** The notifications an action produced go out now. */
function kickNotify() {
  void fetch(`${SUPABASE_URL}/functions/v1/telegram-notify`, {
    method: "POST",
    headers: { authorization: `Bearer ${SERVICE_KEY}`, "content-type": "application/json" },
    body: "{}",
  }).catch(() => null);
}

const sitePrefix = (lang: Lang) => `${SITE_URL}${lang === "ru" ? "" : `/${lang}`}`;

/** «Открыть Tourricon»: the site as the Mini App, in the person's language. */
const openButton = (lang: Lang) => appButton(TEXTS[lang].open, `${sitePrefix(lang)}/`);

/**
 * For someone the bot does not know: «Открыть Tourricon» (the Mini App signs
 * in by itself) and «Войти на сайт через Telegram» — the login page in the
 * person's language starts the sign-in itself.
 */
const signInKeyboard = (lang: Lang, label: string) => ({
  reply_markup: {
    inline_keyboard: [
      [openButton(lang)],
      [{ text: label, url: `${sitePrefix(lang)}/login?telegram=1` }],
    ],
  },
});

const langOf = (user: ChatUser, from: TgUser | undefined): Lang =>
  asLang(user?.lang ?? from?.language_code?.slice(0, 2));

/* ---------------- messages ---------------- */

async function onMessage(m: NonNullable<Update["message"]>) {
  const from = m.from;
  if (!from || m.chat.type !== "private") return;
  const text = (m.text ?? "").trim();
  const known = await rpc<ChatUser>("telegram_chat_user", { _telegram_id: from.id });
  const lang = langOf(known, from);
  const t = TEXTS[lang];

  // «Разрешить боту писать» in the Mini App: the chat is open now. No answer:
  // the person is in the app, not in the chat.
  if (m.write_access_allowed) {
    if (known) {
      await rpc("telegram_chat_state", {
        _telegram_id: from.id,
        _chat_id: m.chat.id,
        _blocked: false,
      });
    }
    return;
  }

  const start = /^\/start(?:@\w+)?(?:\s+(\S+))?$/.exec(text);
  if (start) {
    const token = start[1];
    if (token) {
      const r = await rpc<{ status: string; lang?: string }>("telegram_link_chat", {
        _token: token,
        _telegram_id: from.id,
        _chat_id: m.chat.id,
        _username: from.username ?? null,
        _first_name: from.first_name ?? null,
        _last_name: from.last_name ?? null,
      });
      const l = asLang(r.lang ?? lang);
      const reply =
        r.status === "linked"
          ? TEXTS[l].linked
          : r.status === "other_account"
            ? TEXTS[l].otherAccount
            : TEXTS[l].linkInvalid;
      await bot.sendMessage(m.chat.id, reply);
      return;
    }
    if (known) {
      await rpc("telegram_chat_state", {
        _telegram_id: from.id,
        _chat_id: m.chat.id,
        _blocked: false,
      });
      await bot.sendMessage(
        m.chat.id,
        t.known(escapeHtml(known.name || from.first_name || ""), known.notify_bookings),
        { reply_markup: { inline_keyboard: [[openButton(lang)]] } },
      );
    } else {
      await bot.sendMessage(m.chat.id, t.unknown(SITE_URL), signInKeyboard(lang, t.signIn));
    }
    return;
  }
  if (/^\/stop(?:@\w+)?$/.test(text)) {
    if (known) await rpc("telegram_set_notify", { _telegram_id: from.id, _enabled: false });
    if (known) await bot.sendMessage(m.chat.id, t.stopped);
    else await bot.sendMessage(m.chat.id, t.unknown(SITE_URL), signInKeyboard(lang, t.signIn));
    return;
  }
  if (/^\/help(?:@\w+)?$/.test(text)) {
    await bot.sendMessage(m.chat.id, t.help);
    return;
  }
  // A plain message: the reason the bot asked for after «Отклонить».
  if (known && text && !text.startsWith("/")) {
    const pending = (await db(`telegram_pending_actions?select=*&telegram_id=eq.${from.id}`)) as {
      booking_id: string;
      action: string;
      prompt_message_id: number | null;
      created_at: string;
    }[];
    const p = pending[0];
    if (!p || Date.now() - Date.parse(p.created_at) > 30 * 60_000) {
      await db(`telegram_pending_actions?telegram_id=eq.${from.id}`, {
        method: "DELETE",
        headers: { prefer: "return=minimal" },
      }).catch(() => null);
      await bot.sendMessage(m.chat.id, t.noPending);
      return;
    }
    await db(`telegram_pending_actions?telegram_id=eq.${from.id}`, {
      method: "DELETE",
      headers: { prefer: "return=minimal" },
    });
    try {
      const r = await rpc<{ status: string }>("telegram_change_booking_status", {
        _telegram_id: from.id,
        booking_id: p.booking_id,
        new_status: p.action === "cancel" ? "cancelled" : "rejected",
        reason: text.slice(0, 500),
      });
      await bot.sendMessage(
        m.chat.id,
        t.done(t.statuses[r.status as keyof typeof t.statuses] ?? r.status),
      );
      kickNotify();
    } catch (e) {
      await bot.sendMessage(
        m.chat.id,
        errorCode(e) === "booking_transition_not_allowed" ? t.cannot : t.cannot,
      );
    }
    return;
  }
  if (!known) await bot.sendMessage(m.chat.id, t.unknown(SITE_URL), signInKeyboard(lang, t.signIn));
}

/* ---------------- buttons ---------------- */

async function onCallback(q: NonNullable<Update["callback_query"]>) {
  const data = q.data ?? "";
  const m = /^b:(a|r):([0-9a-f-]{36})$/.exec(data);
  const known = await rpc<ChatUser>("telegram_chat_user", { _telegram_id: q.from.id });
  const lang = langOf(known, q.from);
  const t = TEXTS[lang];
  if (!m || !known) {
    await bot.answerCallbackQuery(q.id, t.cannot);
    return;
  }
  const [, action, bookingId] = m as unknown as [string, "a" | "r", string];
  const chatId = q.message?.chat.id ?? q.from.id;
  const messageId = q.message?.message_id;
  const original = q.message?.text ?? "";
  const brief = await rpc<{ status: string } | null>("telegram_booking_brief", {
    _telegram_id: q.from.id,
    _booking_id: bookingId,
  });
  if (!brief) {
    await bot.answerCallbackQuery(q.id, t.cannot);
    return;
  }
  const showStatus = async (status: string) => {
    const mark = t.statusMarks[status as keyof typeof t.statusMarks] ?? status;
    if (messageId !== undefined) {
      await bot.editMessageText(chatId, messageId, `${escapeHtml(original)}${t.statusLine(mark)}`);
    }
  };
  if (brief.status !== "new") {
    await bot.answerCallbackQuery(
      q.id,
      t.alreadyStatus(t.statuses[brief.status as keyof typeof t.statuses] ?? brief.status),
    );
    await showStatus(brief.status);
    return;
  }
  if (action === "a") {
    try {
      const r = await rpc<{ status: string }>("telegram_change_booking_status", {
        _telegram_id: q.from.id,
        booking_id: bookingId,
        new_status: "accepted",
      });
      await bot.answerCallbackQuery(q.id, t.done(t.statuses.accepted));
      await showStatus(r.status);
      kickNotify();
    } catch {
      await bot.answerCallbackQuery(q.id, t.cannot);
    }
    return;
  }
  // Reject: ask for the reason; the next message answers.
  await db("telegram_pending_actions", {
    method: "POST",
    headers: { prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      telegram_id: q.from.id,
      chat_id: chatId,
      booking_id: bookingId,
      action: "reject",
      prompt_message_id: messageId ?? null,
    }),
  });
  await bot.answerCallbackQuery(q.id);
  await bot.sendMessage(chatId, t.askReason, { reply_markup: { force_reply: true } });
}

/* ---------------- blocked / unblocked ---------------- */

async function onChatMember(u: NonNullable<Update["my_chat_member"]>) {
  const status = u.new_chat_member.status;
  if (status === "kicked" || status === "left") {
    await rpc("telegram_chat_state", {
      _telegram_id: u.from.id,
      _chat_id: u.chat.id,
      _blocked: true,
    });
  } else if (status === "member") {
    await rpc("telegram_chat_state", {
      _telegram_id: u.from.id,
      _chat_id: u.chat.id,
      _blocked: false,
    });
  }
}

/* ---------------- setup ---------------- */

/** The service role key, or the session of an admin of the site. */
async function maySetUp(req: Request): Promise<boolean> {
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!bearer) return false;
  if (SERVICE_KEY && timingSafeEqual(bearer, SERVICE_KEY)) return true;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: req.headers.get("apikey") || ANON_KEY, authorization: `Bearer ${bearer}` },
  });
  if (!res.ok) return false;
  const user = (await res.json()) as { id?: string };
  if (typeof user.id !== "string") return false;
  const rows = (await db(`profiles?select=is_admin,status&id=eq.${user.id}`).catch(() => [])) as {
    is_admin: boolean;
    status: string;
  }[];
  return rows[0]?.is_admin === true && rows[0]?.status === "active";
}

async function setup() {
  if (!BOT_TOKEN || !WEBHOOK_SECRET) return json(503, { error: "not_configured" });
  const me = await bot.getMe();
  if (!me.ok) return json(502, { error: me.description });
  await rpc("telegram_set_bot", { _bot_username: me.result.username });
  const hook = await bot.setWebhook(
    `${SUPABASE_URL}/functions/v1/telegram-webhook`,
    WEBHOOK_SECRET,
  );
  const commands = await Promise.all([
    bot.setMyCommands(COMMANDS.ru),
    bot.setMyCommands(COMMANDS.en, "en"),
    bot.setMyCommands(COMMANDS.ky, "ky"),
  ]);
  // The Mini App (docs/telegram-mini-app.md): the chat's menu button opens the site.
  // Telegram takes only an https address there.
  const menu = SITE_URL.startsWith("https://")
    ? await bot.setChatMenuButton(MENU_BUTTON, `${SITE_URL}/`)
    : null;
  return json(200, {
    bot: me.result.username,
    webhook: hook.ok,
    // Telegram's own words when the webhook is refused (e.g. a secret with characters it does not allow).
    ...(hook.ok ? {} : { webhook_error: hook.description }),
    commands: commands.every((c) => c.ok),
    menu_button: menu?.ok ?? false,
    ...(menu && !menu.ok ? { menu_button_error: menu.description } : {}),
  });
}

deno.serve(async (req) => {
  const path = new URL(req.url).pathname.replace(/^.*\/telegram-webhook/, "");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method not allowed" });
  if (path === "/setup") {
    if (!(await maySetUp(req))) return json(401, { error: "unauthorized" });
    return setup();
  }
  const secret = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!WEBHOOK_SECRET || !timingSafeEqual(secret, WEBHOOK_SECRET))
    return json(401, { error: "unauthorized" });
  const update = (await req.json().catch(() => null)) as Update | null;
  if (!update) return json(200, { ok: true });
  try {
    if (update.message) await onMessage(update.message);
    else if (update.callback_query) await onCallback(update.callback_query);
    else if (update.my_chat_member) await onChatMember(update.my_chat_member);
  } catch (e) {
    // Telegram retries on errors; a bad update should not be retried forever.
    console.error(`[telegram-webhook] ${e instanceof Error ? e.message.slice(0, 300) : "error"}`);
  }
  return json(200, { ok: true });
});
