// Edge Function telegram-auth: sign in / sign up with Telegram and link a
// Telegram to an account (docs/telegram.md). Telegram's OpenID Connect
// (Authorization Code + PKCE) runs here, not in Supabase Auth: the site started
// on Lovable Cloud, which had no custom OIDC providers. The person comes back signed in through a
// magic-link token hash the site exchanges for a session; no email is sent.
//
//   POST /telegram-auth/start     { mode: "login" | "link", intent } → { url }
//   GET  /telegram-auth/callback  ?code&state  → 302 to <origin>/auth/telegram#…
//   POST /telegram-auth/miniapp   { init_data, mode: "login" | "link" | "touch", create, intent }
//        → { token_hash, role, first? } | { linked: boolean } | { status: "new" } | { error }
//        Inside the Telegram Mini App (docs/telegram-mini-app.md) there is no
//        consent screen: Telegram signs who opened the app (initData), the bot
//        token checks the signature.
//
// Secrets: TELEGRAM_CLIENT_ID, TELEGRAM_CLIENT_SECRET, SITE_URL;
// TELEGRAM_BOT_TOKEN for /miniapp only. Optional:
// TELEGRAM_ALLOWED_RETURN_ORIGINS (comma-separated exact origins; a mask only
// under our own domain, «*.<account>.workers.dev» — see ownMask),
// TELEGRAM_REDIRECT_URI (the redirect URI registered in BotFather; by default
// <SITE_URL>/auth/telegram/callback, a route of the site that forwards here),
// TELEGRAM_OAUTH_URL (tests: a stand-in for https://oauth.telegram.org).
// SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY come from Supabase.
// Nothing from the person is logged.

import {
  OidcError,
  pkce,
  randomToken,
  verifyIdToken,
  type IdTokenClaims,
  type Jwk,
} from "../_shared/oidc.ts";
import { InitDataError, verifyInitData } from "../_shared/telegram-webapp.ts";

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
const CLIENT_ID = env("TELEGRAM_CLIENT_ID");
const CLIENT_SECRET = env("TELEGRAM_CLIENT_SECRET");
const BOT_TOKEN = env("TELEGRAM_BOT_TOKEN");
const SITE_URL = (env("SITE_URL") || "https://tourricon.app").replace(/\/+$/, "");
const OAUTH_URL = (env("TELEGRAM_OAUTH_URL") || "https://oauth.telegram.org").replace(/\/+$/, "");
// The issuer is Telegram's even when the tests point OAUTH_URL at a stand-in that says so.
const ISSUER = env("TELEGRAM_OAUTH_ISSUER") || "https://oauth.telegram.org";
/**
 * A mask («*.…») is only taken under a domain of our own: the site's host
 * («*.tourricon.com») or our account on Cloudflare («*.<account>.workers.dev»).
 * Over a shared domain anyone can put a site on («*.workers.dev»,
 * «*.lovable.app», «*.pages.dev») it would hand the sign-in token to a
 * stranger's site, so such a mask is ignored and the log says so.
 */
function ownMask(mask: string) {
  const suffix = mask.slice(2).toLowerCase();
  let siteHost = "";
  try {
    siteHost = new URL(SITE_URL).host.toLowerCase();
  } catch {
    // No valid SITE_URL: only the Cloudflare account mask can match.
  }
  return (!!siteHost && suffix === siteHost) || /^[a-z0-9-]+\.workers\.dev$/.test(suffix);
}
const ALLOWED_ORIGINS = env("TELEGRAM_ALLOWED_RETURN_ORIGINS")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean)
  .filter((a) => {
    if (!a.startsWith("*.") || ownMask(a)) return true;
    console.warn(
      `telegram-auth: TELEGRAM_ALLOWED_RETURN_ORIGINS: «${a}» is ignored — a mask must be our own domain, e.g. *.<account>.workers.dev`,
    );
    return false;
  });
const SYNTHETIC_DOMAIN = "users.tourricon.app";
const SCOPE = "openid profile phone telegram:bot_access";
const REQUEST_TTL_MS = 15 * 60 * 1000;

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

/* ---------------- who is calling (link mode) ---------------- */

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

/* ---------------- the return address ---------------- */

type Intent = {
  mode: "tourist" | "organizer";
  redirect?: string;
  lang: "ru" | "en" | "ky";
  origin: string;
};

function originAllowed(origin: string) {
  if (origin === SITE_URL) return true;
  let host: string;
  try {
    const u = new URL(origin);
    if (u.protocol !== "https:" && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return false;
    }
    host = u.host;
  } catch {
    return false;
  }
  return ALLOWED_ORIGINS.some((a) =>
    a.startsWith("*.") ? host.endsWith(a.slice(1)) : a === origin,
  );
}

function cleanIntent(raw: unknown): Intent {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const redirect = typeof r["redirect"] === "string" ? r["redirect"] : "";
  const safeRedirect =
    redirect.startsWith("/") && !redirect.startsWith("//") && !redirect.startsWith("/\\")
      ? redirect
      : undefined;
  const origin = typeof r["origin"] === "string" ? r["origin"].replace(/\/+$/, "") : "";
  return {
    mode: r["mode"] === "organizer" ? "organizer" : "tourist",
    ...(safeRedirect ? { redirect: safeRedirect } : {}),
    lang: r["lang"] === "en" || r["lang"] === "ky" ? r["lang"] : "ru",
    origin: originAllowed(origin) ? origin : SITE_URL,
  };
}

const langPrefix = (lang: Intent["lang"]) => (lang === "ru" ? "" : `/${lang}`);

function returnTo(intent: Intent, fragment: Record<string, string>) {
  const params = new URLSearchParams(fragment);
  return `${intent.origin}${langPrefix(intent.lang)}/auth/telegram#${params.toString()}`;
}

const redirect = (url: string) => new Response(null, { status: 302, headers: { location: url } });

/* ---------------- rate limit for /start ---------------- */

const starts = new Map<string, number[]>();
function tooMany(ip: string, max = 20) {
  const now = Date.now();
  const list = (starts.get(ip) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  starts.set(ip, list);
  if (starts.size > 10_000) starts.clear();
  return list.length > max;
}

const clientIp = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

/* ---------------- /start ---------------- */

// Registered in BotFather exactly like this: on the site's domain, so the consent screen names it.
const callbackUrl = () =>
  env("TELEGRAM_REDIRECT_URI").trim() || `${SITE_URL}/auth/telegram/callback`;

async function start(req: Request) {
  if (!CLIENT_ID || !CLIENT_SECRET) return json(503, { error: "not_configured" });
  if (tooMany(clientIp(req))) return json(429, { error: "too_many_requests" });
  const body = (await req.json().catch(() => ({}))) as { mode?: unknown; intent?: unknown };
  const mode = body.mode === "link" ? "link" : "login";
  const intent = cleanIntent(body.intent);
  let linkUserId: string | null = null;
  if (mode === "link") {
    linkUserId = await sessionUserId(req);
    if (!linkUserId) return json(401, { error: "unauthorized" });
  }
  const state = randomToken(24);
  const nonce = randomToken(24);
  const { verifier, challenge } = await pkce();
  // Old rows go on the way: the table never grows past the last hour.
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
  await db(`telegram_auth_requests?created_at=lt.${encodeURIComponent(hourAgo)}`, {
    method: "DELETE",
    headers: { prefer: "return=minimal" },
  }).catch(() => null);
  await db("telegram_auth_requests", {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      state,
      code_verifier: verifier,
      nonce,
      mode,
      link_user_id: linkUserId,
      intent,
    }),
  });
  const url = new URL(`${OAUTH_URL}/auth`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", CLIENT_ID);
  url.searchParams.set("redirect_uri", callbackUrl());
  url.searchParams.set("scope", SCOPE);
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return json(200, { url: url.toString() });
}

/* ---------------- /callback ---------------- */

type AuthRequest = {
  state: string;
  code_verifier: string;
  nonce: string;
  mode: "login" | "link";
  link_user_id: string | null;
  intent: Intent;
  created_at: string;
  used_at: string | null;
};

let jwksCache: { keys: Jwk[]; at: number } | null = null;
async function jwks(): Promise<Jwk[]> {
  if (jwksCache && Date.now() - jwksCache.at < 6 * 3_600_000) return jwksCache.keys;
  const res = await fetch(`${OAUTH_URL}/.well-known/jwks.json`);
  if (!res.ok) throw new OidcError("jwks_unavailable");
  const data = (await res.json()) as { keys?: Jwk[] };
  jwksCache = { keys: data.keys ?? [], at: Date.now() };
  return jwksCache.keys;
}

/** The code for the tokens: Basic auth as the docs show; the secret in the body if Telegram wants it that way. */
async function exchangeCode(code: string, verifier: string): Promise<string> {
  const params = {
    grant_type: "authorization_code",
    code,
    redirect_uri: callbackUrl(),
    client_id: CLIENT_ID,
    code_verifier: verifier,
  };
  const request = (auth: "basic" | "post") =>
    fetch(`${OAUTH_URL}/token`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        ...(auth === "basic"
          ? { authorization: `Basic ${btoa(`${CLIENT_ID}:${CLIENT_SECRET}`)}` }
          : {}),
      },
      body: new URLSearchParams(
        auth === "basic" ? params : { ...params, client_secret: CLIENT_SECRET },
      ),
    });
  let res = await request("basic");
  let data = (await res.json().catch(() => ({}))) as {
    id_token?: string;
    error?: string;
    error_description?: string;
  };
  if ((!res.ok || !data.id_token) && data.error === "invalid_client") {
    res = await request("post");
    data = (await res.json().catch(() => ({}))) as typeof data;
  }
  if (!res.ok || typeof data.id_token !== "string") {
    // Telegram's answer, never the secret: the log tells why the exchange failed.
    throw new OidcError(
      "token_exchange",
      `${res.status} ${data.error ?? "no id_token"}${data.error_description ? ` ${data.error_description}` : ""}`,
    );
  }
  return data.id_token;
}

const syntheticEmail = (telegramId: number) => `tg${telegramId}@${SYNTHETIC_DOMAIN}`;

/**
 * The Telegram user id from the claims: `id` (a number or a string). Never
 * `sub`: that is Telegram's own 19-digit OIDC subject, too big for a bigint
 * and not the id the Bot API sees.
 */
function telegramIdOf(claims: IdTokenClaims): number {
  const raw = claims.id === undefined || claims.id === null ? "" : String(claims.id).trim();
  if (!/^[1-9]\d{0,17}$/.test(raw)) {
    throw new OidcError("token_subject", `id=${raw || "missing"} sub=${String(claims.sub)}`);
  }
  return Number(raw);
}

/** The account this Telegram id is linked to, if any. */
async function accountOf(telegramId: number): Promise<string | null> {
  const rows = (await db(`telegram_accounts?select=user_id&telegram_id=eq.${telegramId}`)) as {
    user_id: string;
  }[];
  return rows[0]?.user_id ?? null;
}

/** A new account for this Telegram id: the service address, the profile in the chosen mode. */
async function createAccount(
  telegramId: number,
  name: string,
  initialMode: Intent["mode"],
): Promise<string> {
  const email = syntheticEmail(telegramId);
  const created = await adminAuth("POST", "users", {
    email,
    email_confirm: true,
    user_metadata: { provider: "telegram", name, initial_mode: initialMode },
  });
  if (created.status < 300 && typeof created.data["id"] === "string") {
    return created.data["id"] as string;
  }
  // Already there (a failed earlier attempt): the magic link names the user.
  const link = await adminAuth("POST", "generate_link", { type: "magiclink", email });
  const id = (link.data["user"] as { id?: string } | undefined)?.id ?? link.data["id"];
  if (typeof id === "string") return id;
  throw new OidcError("account_create", `admin/users ${created.status}`);
}

const fullName = (claims: Pick<IdTokenClaims, "given_name" | "family_name" | "name">) =>
  [claims.given_name, claims.family_name].filter(Boolean).join(" ") || claims.name || "";

/** The account of this Telegram id, or a new one; the user's id either way. */
async function resolveUser(
  telegramId: number,
  claims: IdTokenClaims,
  request: AuthRequest,
): Promise<string> {
  const existing = await accountOf(telegramId);
  if (request.mode === "link") {
    if (!request.link_user_id) throw new OidcError("unauthorized");
    if (existing && existing !== request.link_user_id) throw new OidcError("other_account");
    return request.link_user_id;
  }
  return existing ?? createAccount(telegramId, fullName(claims), request.intent.mode);
}

/** Telegram's photo URLs are temporary: a copy in the avatars bucket. */
async function importAvatar(userId: string, picture: string) {
  try {
    const res = await fetch(picture);
    if (!res.ok) return;
    const type = res.headers.get("content-type") ?? "";
    const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
    const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength === 0 || bytes.byteLength > 5 * 1024 * 1024) return;
    const path = `${userId}/${Date.now()}.${ext}`;
    const up = await fetch(`${SUPABASE_URL}/storage/v1/object/avatars/${path}`, {
      method: "POST",
      headers: {
        apikey: SERVICE_KEY,
        authorization: `Bearer ${SERVICE_KEY}`,
        "content-type": mime,
        "cache-control": "31536000",
      },
      body: bytes,
    });
    if (!up.ok) return;
    await rpc("telegram_set_avatar", {
      _user_id: userId,
      _avatar_url: `${SUPABASE_URL}/storage/v1/object/public/avatars/${path}`,
    });
  } catch {
    // The photo is a nicety: the person can upload one.
  }
}

/** The address the magic link is made for: the account's own (a Google or email account that linked Telegram keeps its email). */
async function loginEmail(userId: string, telegramId: number): Promise<string> {
  const user = await adminAuth("GET", `users/${userId}`);
  const email = user.data["email"];
  return typeof email === "string" && email ? email : syntheticEmail(telegramId);
}

async function callback(req: Request) {
  const url = new URL(req.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const providerError = url.searchParams.get("error");
  // The state names the sign-in; without a valid one only the site is known.
  const rows = state
    ? ((await db(
        `telegram_auth_requests?select=*&state=eq.${encodeURIComponent(state)}`,
      )) as AuthRequest[])
    : [];
  const request = rows[0];
  const intent: Intent = cleanIntent(request?.intent ?? {});
  const fail = (error: string) =>
    redirect(returnTo(intent, { error, mode: request?.mode ?? "login" }));
  if (!request || request.used_at || Date.now() - Date.parse(request.created_at) > REQUEST_TTL_MS) {
    return fail("expired");
  }
  await db(`telegram_auth_requests?state=eq.${encodeURIComponent(state)}`, {
    method: "PATCH",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({ used_at: new Date().toISOString() }),
  });
  if (providerError || !code) return fail("cancelled");

  try {
    const idToken = await exchangeCode(code, request.code_verifier);
    const claims = await verifyIdToken(idToken, await jwks(), {
      issuer: ISSUER,
      audience: CLIENT_ID,
      nonce: request.nonce,
    });
    const telegramId = telegramIdOf(claims);

    const userId = await resolveUser(telegramId, claims, request);
    const signIn = (await rpc("telegram_sign_in", {
      _user_id: userId,
      _telegram_id: telegramId,
      _claims: claims,
    })) as { first_login: boolean };
    if (signIn.first_login && claims.picture) await importAvatar(userId, claims.picture);

    if (request.mode === "link") {
      return redirect(returnTo(intent, { linked: "1", mode: "link" }));
    }
    // A session without an email: the magic link's token hash, exchanged by the site.
    const hashedToken = await sessionToken(userId, telegramId);
    return redirect(
      returnTo(intent, {
        token_hash: hashedToken,
        mode: request.mode,
        role: intent.mode,
        ...(intent.redirect ? { next: intent.redirect } : {}),
        ...(signIn.first_login ? { first: "1" } : {}),
      }),
    );
  } catch (e) {
    const code = e instanceof OidcError ? e.code : "failed";
    const detail =
      e instanceof OidcError
        ? e.message !== e.code
          ? `: ${e.message.slice(0, 200)}`
          : ""
        : `: ${e instanceof Error ? e.message.slice(0, 200) : "error"}`;
    console.error(`[telegram-auth] ${code}${detail}`);
    // The page shows a friendly text and this code, so a failure can be named without the logs.
    return fail(code);
  }
}

/* ---------------- /miniapp ---------------- */

/** The magic link's token hash for this account: the site exchanges it for a session. */
async function sessionToken(userId: string, telegramId: number): Promise<string> {
  const link = await adminAuth("POST", "generate_link", {
    type: "magiclink",
    email: await loginEmail(userId, telegramId),
  });
  const hashedToken = link.data["hashed_token"];
  if (typeof hashedToken !== "string" || !hashedToken) {
    throw new OidcError("session", `generate_link ${link.status}`);
  }
  return hashedToken;
}

/**
 * The Mini App (docs/telegram-mini-app.md). Telegram already knows who
 * opened it: `init_data` is its signed launch data, checked with the bot
 * token. Then the same account rules as the OIDC sign-in:
 *   login  the account of this Telegram id; none yet — { status: "new" }, or
 *          a new account when the person pressed «Продолжить» (`create`);
 *   link   the session's account gets this Telegram (not one of another account);
 *   touch  the app was opened with a session already there: the same as link,
 *          but quietly — only when nothing has to be replaced (this Telegram
 *          is the account's, or neither has a pair yet).
 * A person who lets the bot write (allows_write_to_pm) has the bot connected
 * at once: the private chat's id is their Telegram id.
 */
async function miniapp(req: Request) {
  if (!BOT_TOKEN) return json(503, { error: "not_configured" });
  // The app signs in on every launch: a wider limit than the consent flow's.
  if (tooMany(`miniapp:${clientIp(req)}`, 60)) return json(429, { error: "too_many_requests" });
  const body = (await req.json().catch(() => ({}))) as {
    init_data?: unknown;
    mode?: unknown;
    create?: unknown;
    intent?: unknown;
  };
  const mode = body.mode === "link" ? "link" : body.mode === "touch" ? "touch" : "login";
  const intent = cleanIntent(body.intent);
  let tg;
  try {
    tg = (await verifyInitData(typeof body.init_data === "string" ? body.init_data : "", BOT_TOKEN))
      .user;
  } catch (e) {
    const code = e instanceof InitDataError ? e.code : "malformed";
    return json(401, { error: code === "expired" ? "expired" : "init_data" });
  }
  if (tg.is_bot) return json(401, { error: "init_data" });
  const telegramId = tg.id;

  try {
    const existing = await accountOf(telegramId);
    let userId: string;
    if (mode === "link") {
      const linkUserId = await sessionUserId(req);
      if (!linkUserId) return json(401, { error: "unauthorized" });
      if (existing && existing !== linkUserId) return json(409, { error: "other_account" });
      userId = linkUserId;
    } else if (mode === "touch") {
      const sessionUser = await sessionUserId(req);
      if (!sessionUser) return json(401, { error: "unauthorized" });
      if (existing && existing !== sessionUser) return json(200, { linked: false });
      if (!existing) {
        const own = (await db(
          `telegram_accounts?select=telegram_id&user_id=eq.${sessionUser}`,
        )) as unknown[];
        // The account has another Telegram: replacing it is the person's own step (link).
        if (own.length) return json(200, { linked: false });
      }
      userId = sessionUser;
    } else if (existing) {
      userId = existing;
    } else if (body.create !== true) {
      return json(200, { status: "new" });
    } else {
      userId = await createAccount(
        telegramId,
        [tg.first_name, tg.last_name].filter(Boolean).join(" "),
        intent.mode,
      );
    }

    // The same shape the OIDC claims have: telegram_sign_in() reads these names.
    const name = [tg.first_name, tg.last_name].filter(Boolean).join(" ");
    const claims = {
      id: telegramId,
      ...(name ? { name } : {}),
      ...(tg.first_name ? { given_name: tg.first_name } : {}),
      ...(tg.last_name ? { family_name: tg.last_name } : {}),
      ...(tg.username ? { preferred_username: tg.username } : {}),
      ...(tg.photo_url ? { picture: tg.photo_url } : {}),
    };
    const signIn = (await rpc("telegram_sign_in", {
      _user_id: userId,
      _telegram_id: telegramId,
      _claims: claims,
    })) as { first_login: boolean };
    if (signIn.first_login && tg.photo_url) await importAvatar(userId, tg.photo_url);
    if (tg.allows_write_to_pm === true) {
      await rpc("telegram_chat_state", {
        _telegram_id: telegramId,
        _chat_id: telegramId,
        _blocked: false,
      }).catch(() => null);
    }

    if (mode !== "login") return json(200, { linked: true });
    return json(200, {
      token_hash: await sessionToken(userId, telegramId),
      role: intent.mode,
      ...(signIn.first_login ? { first: true } : {}),
    });
  } catch (e) {
    const code = e instanceof OidcError ? e.code : "failed";
    const detail =
      e instanceof OidcError
        ? e.message !== e.code
          ? `: ${e.message.slice(0, 200)}`
          : ""
        : `: ${e instanceof Error ? e.message.slice(0, 200) : "error"}`;
    console.error(`[telegram-auth] miniapp ${code}${detail}`);
    return json(code === "other_account" ? 409 : 500, { error: code });
  }
}

deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const path = new URL(req.url).pathname.replace(/^.*\/telegram-auth/, "");
  if (path === "/start" && req.method === "POST") return start(req);
  if (path === "/callback" && req.method === "GET") return callback(req);
  if (path === "/miniapp" && req.method === "POST") return miniapp(req);
  if (path === "/health")
    return json(200, {
      ok: true,
      configured: !!(CLIENT_ID && CLIENT_SECRET),
      miniapp: !!BOT_TOKEN,
    });
  return json(404, { error: "not found" });
});
