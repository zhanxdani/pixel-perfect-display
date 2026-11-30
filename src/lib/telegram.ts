import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { rpc } from "@/lib/rpc";
import { untypedSupabase } from "@/lib/tours";
import { safeRedirect, useAuth } from "@/lib/auth";
import { isSiteLang, type SiteLang } from "@/i18n";
import { isMiniApp, miniAppAuth, miniAppInitData } from "@/lib/tma";

/*
 * Telegram on the site (docs/telegram.md): signing in through the Edge
 * Function telegram-auth, the return page's fragment, the bot link, the
 * notification channels of the cabinet, and the kick of the mailer.
 */

export type TelegramIntentMode = "tourist" | "organizer";

export type TelegramStartResult =
  | { status: "redirected" }
  /** Inside the Mini App a link needs no trip to Telegram: it is done. */
  | { status: "linked" }
  | { status: "not_configured" }
  | { status: "unauthorized" }
  | { status: "failed" };

/** The return page in the person's language, as telegram-auth builds it for the OIDC sign-in. */
const returnPage = (lang: SiteLang) => `${lang === "ru" ? "" : `/${lang}`}/auth/telegram`;

/**
 * Asks telegram-auth for the authorize URL and sends the browser there: a
 * full-page redirect, not a popup, so phones and previews work
 * alike. For «link» the visitor's session goes along (supabase.functions
 * adds it) and the function attaches the Telegram to that account.
 *
 * Inside the Telegram Mini App (docs/telegram-mini-app.md) there is nowhere
 * to go: Telegram has already said who the person is. A sign-in lands on the
 * same return page with the same fragment; a link is done on the spot.
 */
export async function startTelegramSignIn({
  mode = "tourist",
  redirect,
  lang = "ru",
  link = false,
}: {
  mode?: TelegramIntentMode;
  redirect?: string | undefined;
  lang?: SiteLang;
  link?: boolean;
} = {}): Promise<TelegramStartResult> {
  const back = safeRedirect(redirect);
  if (isMiniApp() && miniAppInitData()) {
    const r = await miniAppAuth({ mode: link ? "link" : "login", create: true, role: mode, lang });
    if (r.status === "linked") return { status: "linked" };
    if (r.status === "token") {
      const fragment = new URLSearchParams({
        token_hash: r.tokenHash,
        mode: "login",
        role: r.role,
        ...(back ? { next: back } : {}),
        ...(r.first ? { first: "1" } : {}),
      });
      window.location.assign(`${returnPage(lang)}#${fragment.toString()}`);
      return { status: "redirected" };
    }
    const code = r.status === "error" ? r.code : "failed";
    if (code === "not_configured") return { status: "not_configured" };
    if (code === "unauthorized") return { status: "unauthorized" };
    if (code === "other_account") {
      const fragment = new URLSearchParams({ error: code, mode: link ? "link" : "login" });
      window.location.assign(`${returnPage(lang)}#${fragment.toString()}`);
      return { status: "redirected" };
    }
    return { status: "failed" };
  }
  const { data, error } = await supabase.functions.invoke<{ url?: string; error?: string }>(
    "telegram-auth/start",
    {
      body: {
        mode: link ? "link" : "login",
        intent: { mode, ...(back ? { redirect: back } : {}), lang, origin: window.location.origin },
      },
    },
  );
  if (error || !data?.url) {
    const code = await functionErrorCode(error);
    if (code === "not_configured") return { status: "not_configured" };
    if (code === "unauthorized") return { status: "unauthorized" };
    return { status: "failed" };
  }
  window.location.assign(data.url);
  return { status: "redirected" };
}

/** The {error} of a failed function call, when its body has one. */
async function functionErrorCode(error: unknown): Promise<string | null> {
  const ctx = (error as { context?: Response } | null)?.context;
  if (!ctx || typeof ctx.json !== "function") return null;
  try {
    const body = (await ctx.clone().json()) as { error?: string };
    return typeof body.error === "string" ? body.error : null;
  } catch {
    return null;
  }
}

/** What telegram-auth put in the fragment of /auth/telegram. */
export type TelegramReturn = {
  tokenHash: string | null;
  error: string | null;
  linked: boolean;
  mode: "login" | "link";
  role: TelegramIntentMode;
  next: string | undefined;
  first: boolean;
};

export function readTelegramReturn(hash: string): TelegramReturn {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  return {
    tokenHash: p.get("token_hash"),
    error: p.get("error"),
    linked: p.get("linked") === "1",
    mode: p.get("mode") === "link" ? "link" : "login",
    role: p.get("role") === "organizer" ? "organizer" : "tourist",
    next: safeRedirect(p.get("next")),
    first: p.get("first") === "1",
  };
}

/** The token hash becomes a session; the fragment never reaches a server log. */
export async function finishTelegramSignIn(tokenHash: string) {
  const { error } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  return !error;
}

/* ---------------- the cabinet ---------------- */

export type TelegramStatus = {
  linked: boolean;
  telegram_username: string | null;
  bot_can_message: boolean;
  bot_blocked: boolean;
  notify_bookings: boolean;
  /** Friends and group trips (docs/social.md); undefined before that migration. */
  notify_social?: boolean;
  /**
   * Alerts of site failures (docs/errors.md, «Оповещения админам»): a boolean
   * for an active administrator, null for everyone else, undefined before
   * that migration.
   */
  notify_ops?: boolean | null;
  notify_email: boolean;
  telegram_only_login: boolean;
  bot_username: string | null;
};

export const telegramKeys = {
  status: (uid: string | null) => ["telegram", "status", uid] as const,
};

/** my_telegram_status(): the link, the bot and both channels; polled while `poll` is on. */
export function useMyTelegramStatus(poll = false) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: telegramKeys.status(uid),
    enabled: !!uid,
    refetchInterval: poll ? 4_000 : false,
    queryFn: async (): Promise<TelegramStatus> => {
      const { data, error } = await supabase.rpc("my_telegram_status");
      if (error) throw error;
      return data as unknown as TelegramStatus;
    },
  });
}

/** Whether the bot can write to the person: the organizer's requirement. */
export const telegramConnected = (s: TelegramStatus | undefined) =>
  !!s && s.linked && s.bot_can_message && !s.bot_blocked;

/** https://t.me/<bot>?start=<token> — the person opens it, the bot links the chat. */
export function telegramStartLink(botUsername: string, token: string) {
  return `https://t.me/${botUsername.replace(/^@/, "")}?start=${token}`;
}

export function useCreateTelegramLinkToken() {
  return useMutation({
    mutationFn: async (): Promise<string> => {
      const { data, error } = await supabase.rpc("create_telegram_link_token");
      if (error) throw error;
      return data as string;
    },
  });
}

function useTelegramMutation<V>(run: (v: V) => PromiseLike<{ error: unknown }>) {
  const { user, refreshProfile } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: V) => {
      const { error } = await run(v);
      if (error) throw error;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: telegramKeys.status(user?.id ?? null) });
      void refreshProfile();
    },
  });
}

export const useUnlinkTelegram = () => useTelegramMutation(() => supabase.rpc("unlink_telegram"));

export const useSetTelegramNotifications = () =>
  useTelegramMutation((enabled: boolean) =>
    supabase.rpc("set_telegram_notifications", { enabled }),
  );

/** «Друзья и поездки в Telegram» (docs/social.md). */
export const useSetTelegramSocialNotifications = () =>
  useTelegramMutation((enabled: boolean) =>
    untypedSupabase.rpc("set_telegram_social_notifications", { enabled }),
  );

/** «Сбои сайта в Telegram» — administrators only (docs/errors.md). */
export const useSetTelegramOpsNotifications = () =>
  useTelegramMutation(async (enabled: boolean) => {
    try {
      await rpc("set_telegram_ops_notifications", { enabled });
      return { error: null };
    } catch (error) {
      return { error };
    }
  });

export const useSetEmailNotifications = () =>
  useTelegramMutation((enabled: boolean) => supabase.rpc("set_email_notifications", { enabled }));

/** «Отправить тестовое сообщение»: queued, then the mailer is kicked. */
export const useSendTelegramTest = () =>
  useTelegramMutation(async () => {
    const result = await supabase.rpc("queue_telegram_test_message");
    if (!result.error) kickTelegramNotifications();
    return result;
  });

/* ---------------- the mailer ---------------- */

/**
 * Asks telegram-notify to send now (docs/telegram.md): no schedule, so the
 * page that caused a notification starts the worker with the visitor's
 * session. Fire and forget.
 */
export function kickTelegramNotifications() {
  void supabase.functions.invoke("telegram-notify", { body: {} }).catch(() => {});
}

let chatKickAgain: ReturnType<typeof setTimeout> | null = null;

/**
 * The same after a chat message, a report on a chat or a moderator's decision
 * (docs/telegram.md): these wait in the chat queue. The worker runs at most
 * once in 10 seconds for all visitors (telegram_notifications_ping), so a
 * start refused because somebody else's just ran is asked once more 12
 * seconds after the last action.
 */
export function kickChatNotifications() {
  kickTelegramNotifications();
  if (typeof window === "undefined") return;
  if (chatKickAgain) clearTimeout(chatKickAgain);
  chatKickAgain = setTimeout(() => {
    chatKickAgain = null;
    kickTelegramNotifications();
  }, 12_000);
}

/** The intent kept while the browser is away at Telegram, like the Google one. */
export const telegramLang = (value: unknown): SiteLang => (isSiteLang(value) ? value : "ru");
