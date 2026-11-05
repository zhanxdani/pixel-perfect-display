// Edge Function whatsapp-auth: sign in / sign up with WhatsApp, and link a
// WhatsApp identity to an account (docs/whatsapp.md). Two ways in:
//   - by a message (message.ts): the person sends us a one-time code from
//     their own WhatsApp; free, the default on the site;
//   - by a code (here): a six-digit code sent to the number as an
//     authentication template through the WhatsApp Cloud API (Meta), paid —
//     the fallback behind «Не получается? Получить код по номеру».
// Either way the person comes back signed in through a magic-link token hash
// the site exchanges for a session, as with Telegram. No email is sent.
//
//   POST /whatsapp-auth/start   { phone, mode: "login" | "link", intent } → { id, expires_in, resend_in, phone }
//   POST /whatsapp-auth/verify  { id, code } → { token_hash, role, next?, first? } | { linked: true }
//   POST /whatsapp-auth/msg-start, /msg-poll; GET and POST /webhook — message.ts
//   GET  /whatsapp-auth/health  → { ok, configured, message_login, code_login }
//
// Secrets of the code flow: WHATSAPP_TOKEN (a permanent system-user token),
// WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_TEMPLATE (the approved authentication
// template's name). Optional: WHATSAPP_TEMPLATE_LANGS («ru:ru,en:en,ky:ru» —
// the site's language → the template's), WHATSAPP_CODE_SECRET (the key of
// the codes' HMAC; by default the service role key), WHATSAPP_API_URL
// (tests), WHATSAPP_API_VERSION. SUPABASE_URL, SUPABASE_ANON_KEY,
// SUPABASE_SERVICE_ROLE_KEY come from Supabase.
// No phone number and no code is ever logged.

import {
  API_URL,
  API_VERSION,
  AuthError,
  cleanIntent,
  clientIp,
  codeLoginConfigured,
  CORS,
  env,
  failed,
  hmac,
  json,
  makeSession,
  maskPhone,
  normalizePhone,
  PHONE_NUMBER_ID,
  rpc,
  serve,
  sessionUserId,
  TEMPLATE,
  TOKEN,
  tooMany,
  type Intent,
} from "./common.ts";
import {
  messageLoginConfigured,
  msgPoll,
  msgStart,
  webhookEvent,
  webhookVerify,
} from "./message.ts";

const TEMPLATE_LANGS = Object.fromEntries(
  (env("WHATSAPP_TEMPLATE_LANGS") || "ru:ru,en:en,ky:ru")
    .split(",")
    .map((p) => p.split(":").map((s) => s.trim()))
    .filter((p) => p.length === 2 && p[0] && p[1]),
) as Record<string, string>;

export { maskPhone, normalizePhone };

/** Six digits, every value equally likely. */
function newCode(): string {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0xffffffff / 1_000_000) * 1_000_000;
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0]! < limit) return String(buf[0]! % 1_000_000).padStart(6, "0");
  }
}

/* ---------------- the WhatsApp Cloud API ---------------- */

/** The authentication template: the code in the body and in its «Copy code» button. */
async function sendCode(phone: string, code: string, lang: Intent["lang"]): Promise<void> {
  const res = await fetch(`${API_URL}/${API_VERSION}/${PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: phone.slice(1),
      type: "template",
      template: {
        name: TEMPLATE,
        language: { code: TEMPLATE_LANGS[lang] ?? TEMPLATE_LANGS["ru"] ?? "ru" },
        components: [
          { type: "body", parameters: [{ type: "text", text: code }] },
          {
            type: "button",
            sub_type: "url",
            index: "0",
            parameters: [{ type: "text", text: code }],
          },
        ],
      },
    }),
  });
  if (res.ok) return;
  const data = (await res.json().catch(() => ({}))) as {
    error?: { code?: number; message?: string };
  };
  // Meta's code, never the number (long digit runs are cut out of the text):
  // the log tells why WhatsApp refused.
  const reason = (data.error?.message ?? "").replace(/\d{6,}/g, "…").slice(0, 120);
  throw new AuthError("send_failed", `${res.status} ${data.error?.code ?? ""} ${reason}`);
}

/* ---------------- /start ---------------- */

type Issued = {
  status: string;
  id?: string;
  expires_in?: number;
  resend_in?: number;
  retry_in?: number;
};

async function start(req: Request) {
  if (!codeLoginConfigured()) return json(503, { error: "not_configured" });
  const ip = clientIp(req);
  if (tooMany(`start:${ip}`, 10)) return json(429, { error: "too_many_requests" });
  const body = (await req.json().catch(() => ({}))) as {
    phone?: unknown;
    mode?: unknown;
    intent?: unknown;
  };
  const phone = normalizePhone(body.phone);
  if (!phone) return json(400, { error: "invalid_phone" });
  const mode = body.mode === "link" ? "link" : "login";
  const intent = cleanIntent(body.intent);
  let linkUserId: string | null = null;
  if (mode === "link") {
    linkUserId = await sessionUserId(req);
    if (!linkUserId) return json(401, { error: "unauthorized" });
  }

  const id = crypto.randomUUID();
  const code = newCode();
  const issued = await rpc<Issued>("whatsapp_code_issue", {
    p_id: id,
    p_phone: phone,
    p_code_hash: await hmac(`${id}:${code}`),
    p_mode: mode,
    p_link_user_id: linkUserId,
    p_intent: intent,
    p_ip_hash: await hmac(`ip:${ip}`),
  });
  if (issued.status !== "ok") {
    const status = issued.status === "too_soon" || issued.status === "limit" ? 429 : 400;
    return json(status, {
      error: issued.status,
      ...(issued.retry_in ? { retry_in: issued.retry_in } : {}),
    });
  }
  try {
    await sendCode(phone, code, intent.lang);
    await rpc("whatsapp_code_sent", { p_id: id, p_ok: true });
  } catch (e) {
    await rpc("whatsapp_code_sent", { p_id: id, p_ok: false }).catch(() => null);
    console.error(`[whatsapp-auth] ${e instanceof AuthError ? e.message : "send_failed"}`);
    return json(502, { error: "send_failed" });
  }
  return json(200, {
    id,
    expires_in: issued.expires_in ?? 600,
    resend_in: issued.resend_in ?? 60,
    phone: maskPhone(phone),
  });
}

/* ---------------- /verify ---------------- */

type Checked = {
  status: "ok" | "wrong" | "locked" | "expired";
  attempts_left?: number;
  phone?: string;
  mode?: "login" | "link";
  link_user_id?: string | null;
  intent?: Intent;
};

async function verify(req: Request) {
  if (!codeLoginConfigured()) return json(503, { error: "not_configured" });
  if (tooMany(`verify:${clientIp(req)}`, 30)) return json(429, { error: "too_many_requests" });
  const body = (await req.json().catch(() => ({}))) as { id?: unknown; code?: unknown };
  const id = typeof body.id === "string" ? body.id : "";
  const code = typeof body.code === "string" ? body.code.replace(/\s/g, "") : "";
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^\d{6}$/.test(code))
    return json(400, { error: "wrong_code" });

  const checked = await rpc<Checked>("whatsapp_code_check", {
    p_id: id,
    p_code_hash: await hmac(`${id}:${code}`),
  });
  if (checked.status === "wrong") {
    return json(400, { error: "wrong_code", attempts_left: checked.attempts_left ?? 0 });
  }
  if (checked.status === "locked") return json(400, { error: "too_many_attempts" });
  if (checked.status !== "ok" || !checked.phone) return json(400, { error: "expired" });

  const identity = { phone: checked.phone, bsuid: null };
  try {
    if (checked.mode === "link") {
      if (!checked.link_user_id) throw new AuthError("unauthorized");
      await rpc("whatsapp_sign_in", { p_user_id: checked.link_user_id, p_phone: checked.phone });
      return json(200, { linked: true });
    }
    return json(200, await makeSession(null, identity, cleanIntent(checked.intent)));
  } catch (e) {
    return failed(e);
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const path = new URL(req.url).pathname.replace(/^.*\/whatsapp-auth/, "");
  try {
    if (path === "/start" && req.method === "POST") return await start(req);
    if (path === "/verify" && req.method === "POST") return await verify(req);
    if (path === "/msg-start" && req.method === "POST") return await msgStart(req);
    if (path === "/msg-poll" && req.method === "POST") return await msgPoll(req);
    if (path === "/webhook" && req.method === "GET") return webhookVerify(req);
    if (path === "/webhook" && req.method === "POST") return await webhookEvent(req);
  } catch (e) {
    console.error(
      `[whatsapp-auth] failed: ${e instanceof Error ? e.message.slice(0, 200) : "error"}`,
    );
    return json(500, { error: "failed" });
  }
  if (path === "/health") {
    return json(200, {
      ok: true,
      // `configured` is the code flow, as before.
      configured: codeLoginConfigured(),
      message_login: messageLoginConfigured(),
      code_login: codeLoginConfigured(),
    });
  }
  return json(404, { error: "not found" });
});
