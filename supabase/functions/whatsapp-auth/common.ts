// What both ways in share (docs/whatsapp.md): the environment, the database
// and Auth admin calls, the HMAC of codes, the person's intent, and the
// sign-in itself — the account by its WhatsApp identity (a number and/or a
// business-scoped user id), a new one when there is none, the blocked check,
// the identity written, a magic-link token hash for the session.
// No phone number, BSUID or code is ever logged.

const deno = (
  globalThis as unknown as {
    Deno: {
      env: { get(name: string): string | undefined };
      serve(handler: (req: Request) => Response | Promise<Response>): void;
    };
  }
).Deno;

export const serve = (handler: (req: Request) => Response | Promise<Response>) =>
  deno.serve(handler);

export const env = (name: string) => deno.env.get(name) ?? "";
export const SUPABASE_URL = env("SUPABASE_URL");
export const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
export const ANON_KEY = env("SUPABASE_ANON_KEY");
export const TOKEN = env("WHATSAPP_TOKEN");
export const PHONE_NUMBER_ID = env("WHATSAPP_PHONE_NUMBER_ID");
export const TEMPLATE = env("WHATSAPP_TEMPLATE");
export const API_URL = (env("WHATSAPP_API_URL") || "https://graph.facebook.com").replace(
  /\/+$/,
  "",
);
export const API_VERSION = env("WHATSAPP_API_VERSION") || "v21.0";
const CODE_SECRET = env("WHATSAPP_CODE_SECRET") || SERVICE_KEY;
export const SYNTHETIC_DOMAIN = "users.tourricon.app";

/** The paid flow: a code by an authentication template. */
export const codeLoginConfigured = () => !!(TOKEN && PHONE_NUMBER_ID && TEMPLATE);

export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, GET, OPTIONS",
};

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json; charset=utf-8" },
  });

// A plain field, not a parameter property: Node's type stripping (the e2e stand-in) has no support for those.
export class AuthError extends Error {
  readonly code: string;
  constructor(code: string, detail?: string) {
    super(detail ?? code);
    this.code = code;
  }
}

export async function db(path: string, init: RequestInit = {}) {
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

export const rpc = <T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> =>
  db(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) }) as Promise<T>;

/** A database without the function yet (the migration not applied). */
export const isMissingFunction = (e: unknown) =>
  e instanceof Error && /^rpc\/\S+: 404 /.test(e.message);

export async function adminAuth(method: "GET" | "POST", path: string, body?: unknown) {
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

export async function sessionUserId(req: Request): Promise<string | null> {
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!bearer || bearer === ANON_KEY) return null;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: req.headers.get("apikey") || ANON_KEY, authorization: `Bearer ${bearer}` },
  });
  if (!res.ok) return null;
  const user = (await res.json()) as { id?: string };
  return typeof user.id === "string" ? user.id : null;
}

/* ---------------- the number, the hash ---------------- */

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

let hmacKey: Promise<CryptoKey> | null = null;
/** HMAC-SHA256 with the codes' secret, hex: what the database keeps instead of a code or a secret. */
export async function hmac(text: string): Promise<string> {
  hmacKey ??= crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(CODE_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", await hmacKey, new TextEncoder().encode(text));
  return hex(new Uint8Array(sig));
}

export const hex = (bytes: Uint8Array) =>
  [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

/* ---------------- what the person is doing ---------------- */

export type Intent = {
  mode: "tourist" | "organizer";
  redirect?: string;
  lang: "ru" | "en" | "ky";
};

export function cleanIntent(raw: unknown): Intent {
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

/* ---------------- limits in this isolate (the database keeps the real ones) ---------------- */

const hits = new Map<string, number[]>();
export function tooMany(key: string, max: number) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 10_000) hits.clear();
  return list.length > max;
}

export const clientIp = (req: Request) =>
  req.headers.get("cf-connecting-ip") ||
  req.headers.get("x-real-ip") ||
  req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
  "unknown";

/* ---------------- the sign-in ---------------- */

/** The WhatsApp identity of a sender: a number in E.164 and/or a business-scoped user id. */
export type Identity = { phone: string | null; bsuid: string | null };

export const BSUID_RE = /^[A-Za-z0-9._-]{3,64}$/;

/** The service address of an account WhatsApp made: by the number, or by the BSUID. */
export function syntheticEmail({ phone, bsuid }: Identity): string {
  if (phone) return `wa${phone.slice(1)}@${SYNTHETIC_DOMAIN}`;
  const id = (bsuid ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `wa-${id}@${SYNTHETIC_DOMAIN}`;
}

/** The account of this identity (the number first, then the BSUID), or a new one. */
export async function resolveUser(identity: Identity, intent: Intent): Promise<string> {
  if (identity.phone) {
    const byPhone = await rpc<string | null>("whatsapp_user_by_phone", { p_phone: identity.phone });
    if (byPhone) return byPhone;
  }
  if (identity.bsuid) {
    const byBsuid = await rpc<string | null>("whatsapp_user_by_bsuid", {
      p_bsuid: identity.bsuid,
    }).catch((e: unknown) => {
      if (isMissingFunction(e)) return null;
      throw e;
    });
    if (byBsuid) return byBsuid;
  }
  const email = syntheticEmail(identity);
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

async function loginEmail(userId: string, identity: Identity): Promise<string> {
  const user = await adminAuth("GET", `users/${userId}`);
  const email = user.data["email"];
  return typeof email === "string" && email ? email : syntheticEmail(identity);
}

/**
 * The identity is the account's. A database before the message-login
 * migration knows numbers only: then the paid flow's function.
 */
export async function writeIdentity(userId: string, identity: Identity) {
  try {
    return await rpc<{ first_login: boolean }>("whatsapp_sign_in_identity", {
      p_user_id: userId,
      p_phone: identity.phone,
      p_bsuid: identity.bsuid,
    });
  } catch (e) {
    if (!isMissingFunction(e) || !identity.phone) throw e;
    return rpc<{ first_login: boolean }>("whatsapp_sign_in", {
      p_user_id: userId,
      p_phone: identity.phone,
    });
  }
}

export type Session = { token_hash: string; role: Intent["mode"]; next?: string; first?: true };

/**
 * The session for a confirmed sign-in: the account (made when `userId` is
 * null), the blocked check, the identity written, a magic-link token hash.
 */
export async function makeSession(
  userId: string | null,
  identity: Identity,
  intent: Intent,
): Promise<Session> {
  const id = userId ?? (await resolveUser(identity, intent));
  const blocked = (await db(`profiles?select=status&id=eq.${id}`)) as { status: string }[];
  if (blocked[0]?.status === "blocked") throw new AuthError("blocked");
  const signIn = await writeIdentity(id, identity);
  const link = await adminAuth("POST", "generate_link", {
    type: "magiclink",
    email: await loginEmail(id, identity),
  });
  const hashedToken = link.data["hashed_token"];
  if (typeof hashedToken !== "string" || !hashedToken) {
    throw new AuthError("session", `generate_link ${link.status}`);
  }
  return {
    token_hash: hashedToken,
    role: intent.mode,
    ...(intent.redirect ? { next: intent.redirect } : {}),
    ...(signIn.first_login ? { first: true } : {}),
  };
}

/** The response for a failed sign-in: the error's code, nothing else, and the log line. */
export function failed(e: unknown): Response {
  const message = e instanceof Error ? e.message : "";
  const known =
    e instanceof AuthError ? e.code : /other_account/.test(message) ? "other_account" : "failed";
  console.error(
    `[whatsapp-auth] ${known}${e instanceof AuthError && e.message !== e.code ? `: ${e.message}` : ""}`,
  );
  return json(known === "other_account" ? 409 : known === "blocked" ? 403 : 500, { error: known });
}
