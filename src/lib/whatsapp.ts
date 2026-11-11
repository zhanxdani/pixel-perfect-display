import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { SiteLang } from "@/i18n";
import { safeRedirect, useAuth } from "@/lib/auth";
import { untypedSupabase } from "@/lib/tours";

/*
 * Signing in with WhatsApp (docs/whatsapp.md). Two ways:
 *   - by a message (the default): the site gets a one-time code and a wa.me
 *     link with it (whatsapp-auth/msg-start), the person sends the message
 *     from their own WhatsApp, the browser polls (whatsapp-auth/msg-poll)
 *     and gets the session; free, nothing is sent back;
 *   - by a code (the fallback): the number gets a six-digit code
 *     (whatsapp-auth/start), the code signs the person in or links the
 *     number (whatsapp-auth/verify).
 * Either way a new WhatsApp identity makes a new account.
 */

export type WhatsAppIntentMode = "tourist" | "organizer";

/**
 * Signing in with WhatsApp is open on the site only in a build with
 * VITE_WHATSAPP_LOGIN=on. Until then its buttons say «in development, coming
 * in the mobile app»; what to set up first is on /admin/whatsapp.
 */
export const WHATSAPP_LOGIN_ENABLED = import.meta.env["VITE_WHATSAPP_LOGIN"] === "on";

export type WhatsAppStart =
  | { status: "sent"; id: string; resendIn: number; phone: string }
  | { status: "error"; code: string; retryIn?: number };

export type WhatsAppVerify =
  | { status: "token"; tokenHash: string; role: WhatsAppIntentMode; next?: string; first: boolean }
  | { status: "linked" }
  | { status: "error"; code: string; attemptsLeft?: number };

/** The {error} (and the numbers next to it) of a failed function call. */
async function errorBody(error: unknown): Promise<Record<string, unknown>> {
  const ctx = (error as { context?: Response } | null)?.context;
  if (!ctx || typeof ctx.json !== "function") return {};
  try {
    return (await ctx.clone().json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function startWhatsApp({
  phone,
  link = false,
  mode = "tourist",
  redirect,
  lang = "ru",
}: {
  phone: string;
  link?: boolean;
  mode?: WhatsAppIntentMode;
  redirect?: string | undefined;
  lang?: SiteLang;
}): Promise<WhatsAppStart> {
  const back = safeRedirect(redirect);
  const { data, error } = await supabase.functions.invoke<{
    id?: string;
    resend_in?: number;
    phone?: string;
  }>("whatsapp-auth/start", {
    body: {
      phone,
      mode: link ? "link" : "login",
      intent: { mode, ...(back ? { redirect: back } : {}), lang },
    },
  });
  if (error || !data?.id) {
    const body = await errorBody(error);
    return {
      status: "error",
      code: typeof body["error"] === "string" ? body["error"] : "generic",
      ...(typeof body["retry_in"] === "number" ? { retryIn: body["retry_in"] } : {}),
    };
  }
  return {
    status: "sent",
    id: data.id,
    resendIn: data.resend_in ?? 60,
    phone: data.phone ?? phone,
  };
}

/**
 * The code: a token for the session (finishWhatsApp makes it) or linked. Two
 * steps, so a page can get ready for the sign-in before the session appears.
 */
export async function verifyWhatsApp(id: string, code: string): Promise<WhatsAppVerify> {
  const { data, error } = await supabase.functions.invoke<{
    token_hash?: string;
    role?: WhatsAppIntentMode;
    next?: string;
    first?: boolean;
    linked?: boolean;
  }>("whatsapp-auth/verify", { body: { id, code } });
  if (error || !data) {
    const body = await errorBody(error);
    return {
      status: "error",
      code: typeof body["error"] === "string" ? body["error"] : "generic",
      ...(typeof body["attempts_left"] === "number" ? { attemptsLeft: body["attempts_left"] } : {}),
    };
  }
  if (data.linked) return { status: "linked" };
  if (!data.token_hash) return { status: "error", code: "generic" };
  return {
    status: "token",
    tokenHash: data.token_hash,
    role: data.role === "organizer" ? "organizer" : "tourist",
    ...(data.next ? { next: data.next } : {}),
    first: !!data.first,
  };
}

/* ---------------- by a message ---------------- */

export type WhatsAppMessageRequest = {
  id: string;
  pollSecret: string;
  /** TR-XXXX-XXXX, as the person sees it. */
  code: string;
  /** wa.me with the message prefilled. */
  waLink: string;
  /** The message itself, for those who type it by hand. */
  text: string;
  expiresAt: number;
  link: boolean;
};

export type WhatsAppMessageStart =
  | { status: "ok"; request: WhatsAppMessageRequest; codeLogin: boolean }
  | { status: "error"; code: string; codeLogin: boolean };

const STORAGE_KEY = "tourricon:wa-message";

/** The request this tab is waiting on: a reload, or the way back from WhatsApp, continues it. */
export function storedWhatsAppRequest(): WhatsAppMessageRequest | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Partial<WhatsAppMessageRequest>;
    if (
      typeof r.id !== "string" ||
      typeof r.pollSecret !== "string" ||
      typeof r.code !== "string" ||
      typeof r.waLink !== "string" ||
      typeof r.expiresAt !== "number" ||
      r.expiresAt < Date.now()
    ) {
      sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return {
      id: r.id,
      pollSecret: r.pollSecret,
      code: r.code,
      waLink: r.waLink,
      text: typeof r.text === "string" ? r.text : "",
      expiresAt: r.expiresAt,
      link: !!r.link,
    };
  } catch {
    return null;
  }
}

export function forgetWhatsAppRequest() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // private mode: nothing to forget
  }
}

export async function startWhatsAppMessage({
  link = false,
  mode = "tourist",
  redirect,
  lang = "ru",
}: {
  link?: boolean;
  mode?: WhatsAppIntentMode;
  redirect?: string | undefined;
  lang?: SiteLang;
}): Promise<WhatsAppMessageStart> {
  const back = safeRedirect(redirect);
  const { data, error } = await supabase.functions.invoke<{
    id?: string;
    code?: string;
    poll_secret?: string;
    expires_in?: number;
    wa_link?: string;
    text?: string;
    code_login?: boolean;
  }>("whatsapp-auth/msg-start", {
    body: {
      mode: link ? "link" : "login",
      intent: { mode, ...(back ? { redirect: back } : {}), lang },
    },
  });
  if (error || !data?.id || !data.code || !data.poll_secret || !data.wa_link) {
    const body = await errorBody(error);
    return {
      status: "error",
      code: typeof body["error"] === "string" ? body["error"] : "generic",
      codeLogin: body["code_login"] === true,
    };
  }
  const request: WhatsAppMessageRequest = {
    id: data.id,
    pollSecret: data.poll_secret,
    code: data.code,
    waLink: data.wa_link,
    text: data.text ?? "",
    expiresAt: Date.now() + (data.expires_in ?? 600) * 1000,
    link,
  };
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(request));
  } catch {
    // private mode: the request lives in memory only
  }
  return { status: "ok", request, codeLogin: data.code_login === true };
}

/** What became of the request: still waiting, or the same outcomes as the code's check. */
export async function pollWhatsAppMessage(
  request: WhatsAppMessageRequest,
): Promise<WhatsAppVerify | { status: "pending" }> {
  const { data, error } = await supabase.functions.invoke<{
    status?: string;
    token_hash?: string;
    role?: WhatsAppIntentMode;
    next?: string;
    first?: boolean;
    linked?: boolean;
  }>("whatsapp-auth/msg-poll", { body: { id: request.id, poll_secret: request.pollSecret } });
  if (error || !data) {
    // No answer at all (offline for a moment) or rate-limited: keep waiting.
    if (!(error as { context?: Response } | null)?.context) return { status: "pending" };
    const body = await errorBody(error);
    const code = typeof body["error"] === "string" ? body["error"] : "generic";
    if (code === "too_many_requests") return { status: "pending" };
    return { status: "error", code: code === "not_found" ? "expired" : code };
  }
  if (data.status === "pending") return { status: "pending" };
  if (data.linked) return { status: "linked" };
  if (!data.token_hash) return { status: "error", code: "generic" };
  return {
    status: "token",
    tokenHash: data.token_hash,
    role: data.role === "organizer" ? "organizer" : "tourist",
    ...(data.next ? { next: data.next } : {}),
    first: !!data.first,
  };
}

/** The session from the token (a magic-link token hash, as with Telegram). */
export async function finishWhatsApp(tokenHash: string): Promise<boolean> {
  const { error } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  return !error;
}

/* ---------------- the profile page ---------------- */

export type WhatsAppStatus = {
  linked: boolean;
  phone: string | null;
  /** WhatsApp hides the number behind a username: the account is known by its id only. */
  bsuid_only: boolean;
  whatsapp_only_login: boolean;
};

export const whatsappKeys = {
  status: (uid: string | null) => ["whatsapp", "status", uid] as const,
};

export function useMyWhatsAppStatus() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: whatsappKeys.status(uid),
    enabled: !!uid,
    // Before the migration: no such function — the section stays hidden.
    retry: false,
    queryFn: async (): Promise<WhatsAppStatus> => {
      const { data, error } = await untypedSupabase.rpc("my_whatsapp_status");
      if (error) throw error;
      const r = (data ?? {}) as Partial<WhatsAppStatus>;
      return {
        linked: !!r.linked,
        phone: r.phone ?? null,
        bsuid_only: !!r.bsuid_only,
        whatsapp_only_login: !!r.whatsapp_only_login,
      };
    },
  });
}

export function useUnlinkWhatsApp() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { error } = await untypedSupabase.rpc("unlink_whatsapp");
      if (error) throw error;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: whatsappKeys.status(uid) });
      // «Telegram is the only way in» may have changed too.
      void qc.invalidateQueries({ queryKey: ["telegram", "status", uid] });
    },
  });
}

/* ---------------- the admin's setup page ---------------- */

export type WhatsAppHealth = {
  /** The function answers (deployed). */
  deployed: boolean;
  /** The function knows the message login (an older one answers without it). */
  current: boolean;
  /** WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN and WHATSAPP_BUSINESS_NUMBER are set. */
  messageLogin: boolean;
  /** WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_TEMPLATE are set. */
  codeLogin: boolean;
};

/** whatsapp-auth/health: sends nothing, only says whether the function is there and set up. */
export function useWhatsAppHealth() {
  return useQuery({
    queryKey: ["admin", "whatsapp-health"],
    retry: false,
    queryFn: async (): Promise<WhatsAppHealth> => {
      const { data, error } = await supabase.functions.invoke<{
        ok?: boolean;
        configured?: boolean;
        message_login?: boolean;
        code_login?: boolean;
      }>("whatsapp-auth/health", { method: "GET" });
      if (error || !data?.ok) {
        return { deployed: false, current: false, messageLogin: false, codeLogin: false };
      }
      return {
        deployed: true,
        current: typeof data.message_login === "boolean",
        messageLogin: !!data.message_login,
        codeLogin: !!(data.code_login ?? data.configured),
      };
    },
  });
}

/** «+996555123456» → «+996 555 123 456» (other countries: as is). */
export function formatPhone(phone: string): string {
  const m = /^\+996(\d{3})(\d{3})(\d{3})$/.exec(phone);
  return m ? `+996 ${m[1]} ${m[2]} ${m[3]}` : phone;
}
