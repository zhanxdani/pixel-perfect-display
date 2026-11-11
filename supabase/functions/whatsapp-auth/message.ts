// Sign in by messaging us (docs/whatsapp.md, «Вход сообщением»). The site gets
// a one-time code and a wa.me link to our Cloud API number with the message
// prefilled; the person sends it; Meta posts it to /webhook; the browser polls
// and gets the session. Nothing is sent back: every business-sent message is
// paid since 1 Oct 2026, inbound messages are free. The one outbound call is
// «mark as read» (a status, not a message), and it is best-effort.
//
//   POST /whatsapp-auth/msg-start { mode, intent } → { id, code, poll_secret, expires_in, wa_link, text, code_login }
//   POST /whatsapp-auth/msg-poll  { id, poll_secret } → { status: "pending" } | { token_hash, … } | { linked: true } | { error }
//   GET  /whatsapp-auth/webhook   Meta's handshake: hub.verify_token → hub.challenge
//   POST /whatsapp-auth/webhook   Meta's events, signed with the app secret (X-Hub-Signature-256)
//
// Secrets: WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN, WHATSAPP_BUSINESS_NUMBER
// (the Cloud API number in digits, for wa.me). WHATSAPP_TOKEN and
// WHATSAPP_PHONE_NUMBER_ID only mark the message read; without them the
// sign-in works just the same.

import { randomToken, timingSafeEqual } from "../_shared/oidc.ts";
import {
  API_URL,
  API_VERSION,
  AuthError,
  cleanIntent,
  clientIp,
  codeLoginConfigured,
  env,
  failed,
  hex,
  hmac,
  json,
  makeSession,
  PHONE_NUMBER_ID,
  rpc,
  SERVICE_KEY,
  sessionUserId,
  SUPABASE_URL,
  TOKEN,
  tooMany,
  BSUID_RE,
  type Identity,
  type Intent,
} from "./common.ts";

const APP_SECRET = env("WHATSAPP_APP_SECRET");
const VERIFY_TOKEN = env("WHATSAPP_VERIFY_TOKEN");
const BUSINESS_NUMBER = env("WHATSAPP_BUSINESS_NUMBER").replace(/\D/g, "");

export const messageLoginConfigured = () => !!(APP_SECRET && VERIFY_TOKEN && BUSINESS_NUMBER);

/* ---------------- the code ---------------- */

/** Crockford base32: no I, L, O, U — nothing to confuse when typed by hand. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** «TR-7KQ4-M2XD»: eight symbols, 40 bits, every value equally likely (256 % 32 = 0). */
export function newMessageCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let s = "";
  for (const b of bytes) s += ALPHABET[b & 31];
  return `TR-${s.slice(0, 4)}-${s.slice(4)}`;
}

/** The eight symbols as the database hashes them: upper case, O→0, I/L→1, no dashes or spaces. */
export function normalizeCode(raw: string): string | null {
  const s = raw
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/^TR/, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (s.length !== 8) return null;
  for (const c of s) if (!ALPHABET.includes(c)) return null;
  return s;
}

/** The code anywhere in a message the person may have edited: the first TR-XXXX-XXXX that is one. */
export function extractCode(text: string): string | null {
  const re = /TR[\s-]*([0-9A-Z]{4})[\s-]*([0-9A-Z]{4})(?![0-9A-Z])/gi;
  for (const m of text.matchAll(re)) {
    const code = normalizeCode(`${m[1]}${m[2]}`);
    if (code) return code;
  }
  return null;
}

const codeHash = (normalized: string) => hmac(`msg:${normalized}`);
const pollHash = (id: string, secret: string) => hmac(`poll:${id}:${secret}`);

/* ---------------- the message the person sends ---------------- */

const TEXTS: Record<Intent["lang"], { login: string; link: string; warning: string }> = {
  ru: {
    login: "Вход на Tourricon",
    link: "Подключение WhatsApp к Tourricon",
    warning: "Не отправляйте это сообщение, если вас об этом попросили.",
  },
  en: {
    login: "Sign in to Tourricon",
    link: "Link WhatsApp to Tourricon",
    warning: "Do not send this message if someone asked you to.",
  },
  ky: {
    login: "Tourricon'го кирүү",
    link: "WhatsApp'ты Tourricon'го байлоо",
    warning: "Эгер муну жөнөтүүнү кимдир бирөө суранса, жөнөтпөңүз.",
  },
};

export function messageText(code: string, mode: "login" | "link", lang: Intent["lang"]) {
  const t = TEXTS[lang] ?? TEXTS.ru;
  return `${mode === "link" ? t.link : t.login}: ${code}\n${t.warning}`;
}

/* ---------------- /msg-start ---------------- */

type Issued = { status: string; id?: string; expires_in?: number };

export async function msgStart(req: Request) {
  if (!messageLoginConfigured()) {
    return json(503, { error: "not_configured", code_login: codeLoginConfigured() });
  }
  const ip = clientIp(req);
  if (tooMany(`msg-start:${ip}`, 20)) return json(429, { error: "too_many_requests" });
  const body = (await req.json().catch(() => ({}))) as { mode?: unknown; intent?: unknown };
  const mode = body.mode === "link" ? "link" : "login";
  const intent = cleanIntent(body.intent);
  let linkUserId: string | null = null;
  if (mode === "link") {
    linkUserId = await sessionUserId(req);
    if (!linkUserId) return json(401, { error: "unauthorized" });
  }

  const id = crypto.randomUUID();
  const code = newMessageCode();
  const pollSecret = randomToken(32);
  const issued = await rpc<Issued>("whatsapp_request_issue", {
    p_id: id,
    p_code_hash: await codeHash(normalizeCode(code)!),
    p_poll_hash: await pollHash(id, pollSecret),
    p_mode: mode,
    p_link_user_id: linkUserId,
    p_intent: intent,
    p_ip_hash: await hmac(`ip:${ip}`),
  });
  if (issued.status !== "ok") {
    const status = issued.status === "limit" || issued.status === "daily_limit" ? 429 : 400;
    return json(status, { error: issued.status });
  }
  const text = messageText(code, mode, intent.lang);
  return json(200, {
    id,
    code,
    poll_secret: pollSecret,
    expires_in: issued.expires_in ?? 600,
    wa_link: `https://wa.me/${BUSINESS_NUMBER}?text=${encodeURIComponent(text)}`,
    text,
    code_login: codeLoginConfigured(),
  });
}

/* ---------------- /msg-poll ---------------- */

type Polled = {
  status: "pending" | "expired" | "refused" | "confirmed" | "linked" | "not_found";
  reason?: string;
  mode?: "login" | "link";
  user_id?: string | null;
  phone?: string | null;
  bsuid?: string | null;
  intent?: unknown;
};

export async function msgPoll(req: Request) {
  if (tooMany(`msg-poll:${clientIp(req)}`, 120)) return json(429, { error: "too_many_requests" });
  const body = (await req.json().catch(() => ({}))) as { id?: unknown; poll_secret?: unknown };
  const id = typeof body.id === "string" ? body.id : "";
  const secret = typeof body.poll_secret === "string" ? body.poll_secret : "";
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[A-Za-z0-9_-]{16,128}$/.test(secret)) {
    return json(400, { error: "expired" });
  }
  const polled = await rpc<Polled>("whatsapp_request_poll", {
    p_id: id,
    p_poll_hash: await pollHash(id, secret),
  });
  if (polled.status === "pending") return json(200, { status: "pending" });
  if (polled.status === "linked") return json(200, { linked: true });
  if (polled.status === "refused") {
    const reason = polled.reason ?? "failed";
    return json(reason === "other_account" ? 409 : 403, { error: reason });
  }
  if (polled.status !== "confirmed") return json(400, { error: "expired" });

  const identity: Identity = {
    phone: typeof polled.phone === "string" ? polled.phone : null,
    bsuid: typeof polled.bsuid === "string" ? polled.bsuid : null,
  };
  try {
    const session = await makeSession(polled.user_id ?? null, identity, cleanIntent(polled.intent));
    return json(200, session);
  } catch (e) {
    return failed(e);
  }
}

/* ---------------- /webhook ---------------- */

/** Meta's handshake when the webhook is saved: the token back as the challenge. */
export function webhookVerify(req: Request) {
  const url = new URL(req.url);
  const token = url.searchParams.get("hub.verify_token") ?? "";
  const challenge = url.searchParams.get("hub.challenge") ?? "";
  if (
    url.searchParams.get("hub.mode") !== "subscribe" ||
    !VERIFY_TOKEN ||
    !timingSafeEqual(token, VERIFY_TOKEN)
  ) {
    return new Response("forbidden", { status: 403, headers: { "content-type": "text/plain" } });
  }
  return new Response(challenge, { status: 200, headers: { "content-type": "text/plain" } });
}

let appKey: Promise<CryptoKey> | null = null;
/** X-Hub-Signature-256: HMAC-SHA256 of the raw body with the app secret. */
async function signedByMeta(raw: ArrayBuffer, header: string | null): Promise<boolean> {
  if (!APP_SECRET || !header) return false;
  appKey ??= crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(APP_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = hex(new Uint8Array(await crypto.subtle.sign("HMAC", await appKey, raw)));
  return timingSafeEqual(header.trim().toLowerCase(), `sha256=${sig}`);
}

type Contact = { wa_id?: unknown; user_id?: unknown };
type InboundMessage = {
  id?: unknown;
  from?: unknown;
  user_id?: unknown;
  from_user_id?: unknown;
  type?: unknown;
  text?: { body?: unknown };
};
type Change = {
  field?: unknown;
  value?: { messages?: unknown; contacts?: unknown; statuses?: unknown };
};
type Event = { entry?: { changes?: Change[] }[] };

const isPhoneDigits = (v: unknown): v is string => typeof v === "string" && /^\d{8,15}$/.test(v);
const isBsuid = (v: unknown): v is string =>
  typeof v === "string" && !/^\d+$/.test(v) && BSUID_RE.test(v);

/**
 * Who sent it: the number from `from` / `contacts[].wa_id` (digits only),
 * the BSUID from `user_id` / `from_user_id` / `contacts[].user_id`. Since
 * 2026 a person with a WhatsApp username may come without a number.
 */
export function senderOf(m: InboundMessage, contacts: Contact[]): Identity {
  const contact =
    contacts.find((c) => isPhoneDigits(c.wa_id) && c.wa_id === m.from) ??
    contacts.find((c) => isBsuid(c.user_id) && (c.user_id === m.user_id || c.user_id === m.from)) ??
    contacts[0];
  const phoneDigits = [m.from, contact?.wa_id].find(isPhoneDigits) ?? null;
  const bsuid =
    [m.user_id, m.from_user_id, contact?.user_id, m.from].find(
      (v) => isBsuid(v) && /^[A-Z]{2}\./i.test(v),
    ) ?? null;
  return { phone: phoneDigits ? `+${phoneDigits}` : null, bsuid: (bsuid as string | null) ?? null };
}

type Confirmed = {
  status: "confirmed" | "linked" | "refused" | "not_found";
  reason?: string;
  mode?: "login" | "link";
  user_id?: string | null;
};

/** Blue ticks on the message: a status update, not a message, so it is free. Best-effort. */
async function markRead(messageId: string) {
  if (!TOKEN || !PHONE_NUMBER_ID) return;
  await fetch(`${API_URL}/${API_VERSION}/${PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: messageId }),
  }).catch(() => null);
}

/** «Новый вход через WhatsApp» (the queue) goes out now, not at the next scheduled run. */
function kickNotify() {
  void fetch(`${SUPABASE_URL}/functions/v1/telegram-notify`, {
    method: "POST",
    headers: { authorization: `Bearer ${SERVICE_KEY}`, "content-type": "application/json" },
    body: "{}",
  }).catch(() => null);
}

/** One inbound text message: the code in it decides a request, or nothing happens. */
async function handleInbound(m: InboundMessage, contacts: Contact[]) {
  if (m.type !== "text" || typeof m.text?.body !== "string") return;
  const code = extractCode(m.text.body);
  if (!code) return;
  const sender = senderOf(m, contacts);
  if (!sender.phone && !sender.bsuid) return;
  const result = await rpc<Confirmed>("whatsapp_request_confirm", {
    p_code_hash: await codeHash(code),
    p_phone: sender.phone,
    p_bsuid: sender.bsuid,
  });
  if (result.status === "not_found") return;
  if (result.status === "confirmed" && result.user_id) kickNotify();
  if (typeof m.id === "string" && m.id) await markRead(m.id);
}

/**
 * Meta's events. The signature first, on the raw body; then every inbound
 * text message. Always 200 to a signed post, whatever came, so Meta never
 * retries or switches the webhook off. Delivery receipts of the paid flow
 * (`statuses`) and anything without a code are ignored in silence.
 */
export async function webhookEvent(req: Request) {
  const raw = await req.arrayBuffer();
  if (!(await signedByMeta(raw, req.headers.get("x-hub-signature-256")))) {
    return json(401, { error: "bad_signature" });
  }
  let event: Event;
  try {
    event = JSON.parse(new TextDecoder().decode(raw)) as Event;
  } catch {
    return json(200, { ok: true });
  }
  for (const entry of event.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "messages") continue;
      const messages = Array.isArray(change.value?.messages) ? change.value.messages : [];
      const contacts = Array.isArray(change.value?.contacts)
        ? (change.value.contacts as Contact[])
        : [];
      for (const m of messages as InboundMessage[]) {
        try {
          await handleInbound(m, contacts);
        } catch (e) {
          // The message is not logged; the failure is.
          console.error(
            `[whatsapp-auth] webhook: ${e instanceof AuthError ? e.code : e instanceof Error ? e.message.replace(/\d{6,}/g, "…").slice(0, 160) : "error"}`,
          );
        }
      }
    }
  }
  return json(200, { ok: true });
}
