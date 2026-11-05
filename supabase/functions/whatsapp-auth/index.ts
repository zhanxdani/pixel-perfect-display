// Edge Function whatsapp-auth: sign in / sign up with a code sent to WhatsApp,
// and link a WhatsApp number to an account (docs/whatsapp.md). The code goes
// out as an authentication template through the WhatsApp Cloud API (Meta);
// the person comes back signed in through a magic-link token hash the site
// exchanges for a session, as with Telegram. No email is sent.
//
//   POST /whatsapp-auth/start   { phone, mode: "login" | "link", intent } → { id, expires_in, resend_in, phone }
//   POST /whatsapp-auth/verify  { id, code } → { token_hash, role, next?, first? } | { linked: true }
//
// Secrets: WHATSAPP_TOKEN (a permanent system-user token), WHATSAPP_PHONE_NUMBER_ID,
// WHATSAPP_TEMPLATE (the approved authentication template's name). Optional:
// WHATSAPP_TEMPLATE_LANGS («ru:ru,en:en,ky:ru» — the site's language → the
// template's), WHATSAPP_CODE_SECRET (the key of the codes' HMAC; by default the
// service role key), WHATSAPP_API_URL (tests), WHATSAPP_API_VERSION.
// SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY come from Supabase.
// No phone number and no code is ever logged.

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
const TOKEN = env("WHATSAPP_TOKEN");
const PHONE_NUMBER_ID = env("WHATSAPP_PHONE_NUMBER_ID");
const TEMPLATE = env("WHATSAPP_TEMPLATE");
const API_URL = (env("WHATSAPP_API_URL") || "https://graph.facebook.com").replace(/\/+$/, "");
const API_VERSION = env("WHATSAPP_API_VERSION") || "v21.0";
const CODE_SECRET = env("WHATSAPP_CODE_SECRET") || SERVICE_KEY;
const TEMPLATE_LANGS = Object.fromEntries(
  (env("WHATSAPP_TEMPLATE_LANGS") || "ru:ru,en:en,ky:ru")
    .split(",")
    .map((p) => p.split(":").map((s) => s.trim()))
    .filter((p) => p.length === 2 && p[0] && p[1]),
) as Record<string, string>;
const SYNTHETIC_DOMAIN = "users.tourricon.app";

const configured = () => !!(TOKEN && PHONE_NUMBER_ID && TEMPLATE);

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, GET, OPTIONS",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json; charset=utf-8" },
  });

class AuthError extends Error {
  readonly code: string;
  constructor(code: string, detail?: string) {
    super(detail ?? code);
    this.code = code;
  }
}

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

async function adminAuth(method: "GET" | "POST", path: string, body?: unknown) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/${path}`, {
    method,
    headers: {
      apikey: SERVICE_KEY,
      authorization: `Bearer ${SERVICE_KEY}`,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // not JSON
  }
  return { status: res.status, data };
}

async function sessionUserId(req: Request): Promise<string | null> {
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!bearer || bearer === ANON_KEY) return null;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: req.headers.get("apikey") || ANON_KEY, authorization: `Bearer ${bearer}` },
  });
  if (!res.ok) return null;
  const user = (await res.json()) as { id?: string };
  return typeof user.id === "string" ? user.id : null;
}

/* ---------------- the number, the code ---------------- */

/**
 * +<country><number>. A Kyrgyz number may be typed the local way:
 * «0555 123 456» or «555 123 456» → +996555123456.
 */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let s = raw.trim().replace(/[\s\-().]/g, "");
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  if (!s.startsWith("+")) {
    if (/^0\d{9}$/.test(s)) s = `+996${s.slice(1)}`;
    else if (/^[2-9]\d{8}$/.test(s)) s = `+996${s}`;
    else return null;
  }
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null;
}

/** «+996 555 ••• 456»: what the page shows back. */
export function maskPhone(phone: string): string {
  const digits = phone.slice(1);
  const country = digits.startsWith("996")
    ? "996"
    : digits.startsWith("7")
      ? "7"
      : digits.slice(0, 3);
  const rest = digits.slice(country.length);
  return `+${country} ${rest.slice(0, 3)} ••• ${rest.slice(-3)}`;
}

/** Six digits, every value equally likely. */
function newCode(): string {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0xffffffff / 1_000_000) * 1_000_000;
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0]! < limit) return String(buf[0]! % 1_000_000).padStart(6, "0");
  }
}

let hmacKey: Promise<CryptoKey> | null = null;
async function hmac(text: string): Promise<string> {
  hmacKey ??= crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(CODE_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", await hmacKey, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* ---------------- what the person is doing ---------------- */

type Intent = { mode: "tourist" | "organizer"; redirect?: string; lang: "ru" | "en" | "ky" };

function cleanIntent(raw: unknown): Intent {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const redirect = typeof r["redirect"] === "string" ? r["redirect"] : "";
  const safe =
    redirect.startsWith("/") && !redirect.startsWith("//") && !redirect.startsWith("/\\")
      ? redirect
      : undefined;
  return {
    mode: r["mode"] === "organizer" ? "organizer" : "tourist",
    ...(safe ? { redirect: safe } : {}),
    lang: r["lang"] === "en" || r["lang"] === "ky" ? r["lang"] : "ru",
  };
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

/* ---------------- limits in this isolate (the database keeps the real ones) ---------------- */

const hits = new Map<string, number[]>();
function tooMany(key: string, max: number) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 10_000) hits.clear();
  return list.length > max;
}

const clientIp = (req: Request) =>
  req.headers.get("cf-connecting-ip") ||
  req.headers.get("x-real-ip") ||
  req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
  "unknown";

/* ---------------- /start ---------------- */

type Issued = {
  status: string;
  id?: string;
  expires_in?: number;
  resend_in?: number;
  retry_in?: number;
};

async function start(req: Request) {
  if (!configured()) return json(503, { error: "not_configured" });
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

const syntheticEmail = (phone: string) => `wa${phone.slice(1)}@${SYNTHETIC_DOMAIN}`;

/** The account of this number, or a new one. */
async function resolveUser(phone: string, intent: Intent): Promise<string> {
  const existing = await rpc<string | null>("whatsapp_user_by_phone", { p_phone: phone });
  if (existing) return existing;
  const email = syntheticEmail(phone);
  const created = await adminAuth("POST", "users", {
    email,
    email_confirm: true,
    user_metadata: { provider: "whatsapp", name: "", initial_mode: intent.mode },
  });
  if (created.status < 300 && typeof created.data["id"] === "string")
    return created.data["id"] as string;
  // Already there (an earlier attempt failed half-way): the magic link names the user.
  const link = await adminAuth("POST", "generate_link", { type: "magiclink", email });
  const id = (link.data["user"] as { id?: string } | undefined)?.id ?? link.data["id"];
  if (typeof id === "string") return id;
  throw new AuthError("account_create", `admin/users ${created.status}`);
}

async function loginEmail(userId: string, phone: string): Promise<string> {
  const user = await adminAuth("GET", `users/${userId}`);
  const email = user.data["email"];
  return typeof email === "string" && email ? email : syntheticEmail(phone);
}

async function verify(req: Request) {
  if (!configured()) return json(503, { error: "not_configured" });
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

  const phone = checked.phone;
  const intent = cleanIntent(checked.intent);
  try {
    if (checked.mode === "link") {
      if (!checked.link_user_id) throw new AuthError("unauthorized");
      await rpc("whatsapp_sign_in", { p_user_id: checked.link_user_id, p_phone: phone });
      return json(200, { linked: true });
    }
    const userId = await resolveUser(phone, intent);
    const blocked = (await db(`profiles?select=status&id=eq.${userId}`)) as { status: string }[];
    if (blocked[0]?.status === "blocked") throw new AuthError("blocked");
    const signIn = await rpc<{ first_login: boolean }>("whatsapp_sign_in", {
      p_user_id: userId,
      p_phone: phone,
    });
    const link = await adminAuth("POST", "generate_link", {
      type: "magiclink",
      email: await loginEmail(userId, phone),
    });
    const hashedToken = link.data["hashed_token"];
    if (typeof hashedToken !== "string" || !hashedToken) {
      throw new AuthError("session", `generate_link ${link.status}`);
    }
    return json(200, {
      token_hash: hashedToken,
      role: intent.mode,
      ...(intent.redirect ? { next: intent.redirect } : {}),
      ...(signIn.first_login ? { first: true } : {}),
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    const known =
      e instanceof AuthError ? e.code : /other_account/.test(message) ? "other_account" : "failed";
    console.error(
      `[whatsapp-auth] ${known}${e instanceof AuthError && e.message !== e.code ? `: ${e.message}` : ""}`,
    );
    return json(known === "other_account" ? 409 : known === "blocked" ? 403 : 500, {
      error: known,
    });
  }
}

deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const path = new URL(req.url).pathname.replace(/^.*\/whatsapp-auth/, "");
  try {
    if (path === "/start" && req.method === "POST") return await start(req);
    if (path === "/verify" && req.method === "POST") return await verify(req);
  } catch (e) {
    console.error(
      `[whatsapp-auth] failed: ${e instanceof Error ? e.message.slice(0, 200) : "error"}`,
    );
    return json(500, { error: "failed" });
  }
  if (path === "/health") return json(200, { ok: true, configured: configured() });
  return json(404, { error: "not found" });
});
