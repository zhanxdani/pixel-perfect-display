// The Telegram Bot API for the Edge Functions (docs/telegram.md): one call,
// the answer as Telegram sends it, HTML escaping for anything a person wrote.
// TELEGRAM_API_URL points the tests at a stand-in.

export type TelegramResult<T = unknown> =
  | { ok: true; result: T }
  | { ok: false; error_code: number; description: string; retry_after?: number };

export type InlineButton = {
  text: string;
  callback_data?: string;
  url?: string;
  /** Opens the address as the Mini App, inside Telegram (docs/telegram-mini-app.md). */
  web_app?: { url: string };
};

export type InlineKeyboard = {
  inline_keyboard: InlineButton[][];
};

/**
 * A button to a page of the site. In a private chat it opens the page as the
 * Mini App: inside Telegram and already signed in. Telegram takes only https
 * addresses there, so anything else (a local stand) stays an ordinary link.
 */
export function appButton(text: string, url: string): InlineButton {
  return url.startsWith("https://") ? { text, web_app: { url } } : { text, url };
}

export function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function telegramApi(token: string, baseUrl = "https://api.telegram.org") {
  const base = `${baseUrl.replace(/\/+$/, "")}/bot${token}`;
  async function call<T = unknown>(
    method: string,
    body: Record<string, unknown> = {},
  ): Promise<TelegramResult<T>> {
    let res: Response;
    try {
      res = await fetch(`${base}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (e) {
      return {
        ok: false,
        error_code: 0,
        description: `network: ${e instanceof Error ? e.message : "error"}`,
      };
    }
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      result?: T;
      error_code?: number;
      description?: string;
      parameters?: { retry_after?: number };
    } | null;
    if (data?.ok) return { ok: true, result: data.result as T };
    return {
      ok: false,
      error_code: data?.error_code ?? res.status,
      description: data?.description ?? `http ${res.status}`,
      ...(data?.parameters?.retry_after ? { retry_after: data.parameters.retry_after } : {}),
    };
  }
  return {
    call,
    sendMessage: (chatId: number, text: string, extra: Record<string, unknown> = {}) =>
      call<{ message_id: number }>("sendMessage", {
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
        ...extra,
      }),
    editMessageText: (
      chatId: number,
      messageId: number,
      text: string,
      extra: Record<string, unknown> = {},
    ) =>
      call("editMessageText", {
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
        ...extra,
      }),
    answerCallbackQuery: (id: string, text?: string) =>
      call("answerCallbackQuery", { callback_query_id: id, ...(text ? { text } : {}) }),
    getMe: () => call<{ id: number; username: string }>("getMe"),
    setWebhook: (url: string, secretToken: string) =>
      call("setWebhook", {
        url,
        secret_token: secretToken,
        allowed_updates: ["message", "callback_query", "my_chat_member"],
        drop_pending_updates: false,
      }),
    setMyCommands: (commands: { command: string; description: string }[], languageCode?: string) =>
      call("setMyCommands", { commands, ...(languageCode ? { language_code: languageCode } : {}) }),
    /** The button left of the message field in every private chat: opens the Mini App. */
    setChatMenuButton: (text: string, url: string) =>
      call("setChatMenuButton", {
        menu_button: { type: "web_app", text, web_app: { url } },
      }),
  };
}

export type TelegramBot = ReturnType<typeof telegramApi>;
