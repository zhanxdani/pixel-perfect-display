// A tiny local stand-in for a Supabase project, for the e2e tests only.
//   /rest/v1/*    → PostgREST on the local database (real migrations, RLS and functions)
//   /auth/v1/*    → sign-up / sign-in / session emulation on top of auth.users
//   /storage/v1/* → uploads, lists, signed links and deletes; the names are in
//                   storage.objects (functions check that an upload exists; reading and
//                   deleting follow its rules), the files in memory
//   /e2e/confirm  → the "link in the confirmation email"
//   /e2e/google   → sets who "signs in with Google" next (or that they cancel)
//   /auth/v1/authorize → «Sign in with Google» (Supabase Auth's OAuth start)
//   /e2e/google/auth, /auth/v1/token?grant_type=id_token → «Sign in with Google»
//                   on the site's own address: Google's endpoint and what Supabase
//                   Auth does with the ID token (src/lib/oauth.ts)
//   /auth/v1/token?grant_type=id_token with provider «apple» → «Вход через Apple»
//                   as the iOS app does it (docs/apple-sign-in.md);
//   /e2e/apple/auth/token, /e2e/apple/auth/revoke → Apple's own endpoints for
//                   the function apple-auth; /e2e/apple → what they received
//   /realtime/v1/websocket → Realtime: postgres_changes for the living home page
//                   (docs/living-home.md); see «Realtime» below for what it covers
//   /auth/v1/admin/users, generate_link, /auth/v1/verify → what telegram-auth
//                   needs to make an account and a session without an email
//   /functions/v1/esim-orders, esim-installation, booking-emails, telegram-auth,
//                   telegram-webhook, telegram-notify, push-notify → the edge functions,
//                   run in this process (Node strips their types) against the TransitPay,
//                   Resend and Telegram stand-in (support/transitpay-mock.mjs) and the
//                   push service stand-in (support/push-service-mock.mjs)
// No dependencies: plain Node (>= 20) and the psql command line tool.
import { createServer } from "node:http";
import {
  createHash,
  createHmac,
  generateKeyPairSync,
  randomUUID,
  verify as verifySignature,
} from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { register } from "node:module";

// The functions import packages as Deno does, «npm:<name>@<version>»: resolved
// to the repository's node_modules (support/npm-specifiers.mjs).
register("./npm-specifiers.mjs", import.meta.url);

const PORT = Number(process.env.E2E_SUPABASE_PORT ?? 24321);
const POSTGREST_URL = process.env.E2E_POSTGREST_URL ?? "http://127.0.0.1:24322";
const DATABASE_URL = process.env.E2E_DATABASE_URL;
const JWT_SECRET = process.env.E2E_JWT_SECRET;
if (!DATABASE_URL || !JWT_SECRET) {
  console.error("E2E_DATABASE_URL and E2E_JWT_SECRET are required");
  process.exit(1);
}

const b64url = (buf) => Buffer.from(buf).toString("base64url");
export function signJwt(payload, secret = JWT_SECRET) {
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}
function verifyJwt(token) {
  const [head, body, sig] = String(token ?? "").split(".");
  if (!head || !body || !sig) return null;
  const expected = createHmac("sha256", JWT_SECRET).update(`${head}.${body}`).digest("base64url");
  if (expected !== sig) return null;
  const payload = JSON.parse(Buffer.from(body, "base64url").toString());
  if (payload.exp && payload.exp < Date.now() / 1000) return null;
  return payload;
}
const ANON_JWT = signJwt({ role: "anon", iss: "e2e", exp: 4102444800 });
/** The key the app is started with (run.sh): what realtime-js sends as `apikey`. */
const PUBLISHABLE_KEY = process.env.E2E_PUBLISHABLE_KEY ?? "e2e-publishable-key";

/*
 * Only pages from this machine may talk to the stand-in. A browser sends
 * Origin with its fetches and WebSockets: another site open in the same
 * browser while the tests run must not read the test data or its live
 * changes. Requests without Origin come from local processes (the tests, curl).
 */
const LOCAL_ORIGIN = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;
const fromLocalPage = (req) => !req.headers.origin || LOCAL_ORIGIN.test(req.headers.origin);

const lit = (v) =>
  v === null || v === undefined ? "null" : `'${String(v).replaceAll("'", "''")}'`;
function sql(query) {
  return execFileSync(
    "psql",
    [DATABASE_URL, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", query],
    {
      encoding: "utf8",
    },
  ).trim();
}
function findUser(where) {
  const row = sql(`select row_to_json(u) from auth.users u where ${where}`);
  return row ? JSON.parse(row) : null;
}

function userJson(u) {
  return {
    id: u.id,
    aud: "authenticated",
    role: "authenticated",
    email: u.email,
    email_confirmed_at: u.email_confirmed_at,
    confirmed_at: u.email_confirmed_at,
    last_sign_in_at: u.last_sign_in_at,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: u.raw_user_meta_data ?? {},
    identities: [
      { id: u.id, provider: "email" },
      ...(appleSubjects.has(u.id)
        ? [
            {
              id: appleSubjects.get(u.id),
              provider: "apple",
              identity_data: { sub: appleSubjects.get(u.id) },
            },
          ]
        : []),
    ],
    created_at: u.created_at,
    updated_at: u.created_at,
  };
}
// Like Supabase Auth, a sign-in starts a session with an id of its own, which
// the access token names (session_id) and a renewal keeps: the iOS app tells
// its session from the page's by it (src/lib/iosAppSession.ts).
function session(u, sessionId = randomUUID()) {
  const now = Math.floor(Date.now() / 1000);
  const expiresIn = 3600;
  const accessToken = signJwt({
    sub: u.id,
    email: u.email,
    role: "authenticated",
    aud: "authenticated",
    session_id: sessionId,
    iat: now,
    exp: now + expiresIn,
  });
  return {
    access_token: accessToken,
    token_type: "bearer",
    expires_in: expiresIn,
    expires_at: now + expiresIn,
    refresh_token: `rt-${u.id}-${sessionId}`,
    user: userJson(u),
  };
}

function cors(req) {
  return {
    "access-control-allow-origin": fromLocalPage(req) ? (req.headers.origin ?? "*") : "null",
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS",
    "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*",
    "access-control-expose-headers": "content-range, content-profile, preference-applied, location",
    "access-control-max-age": "600",
  };
}
function send(req, res, status, body, headers = {}) {
  res.writeHead(status, { ...cors(req), "content-type": "application/json", ...headers });
  res.end(body === undefined ? "" : JSON.stringify(body));
}
const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });
const bearer = (req) => (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");

// Magic-link token hashes handed out by generate_link, until verified.
const magicLinks = new Map();

async function handleAuth(req, res, url, raw) {
  const path = url.pathname.replace(/^\/auth\/v1/, "");
  const body = raw.length ? JSON.parse(raw.toString()) : {};

  if (path === "/authorize" && req.method === "GET") return handleAuthorize(req, res, url);
  if (path === "/signup" && req.method === "POST") {
    const email = String(body.email ?? "").toLowerCase();
    if (findUser(`email = ${lit(email)}`)) {
      return send(req, res, 422, { code: "user_already_exists", msg: "User already registered" });
    }
    const id = randomUUID();
    sql(`insert into auth.users (id, email, encrypted_password, raw_user_meta_data)
         values (${lit(id)}, ${lit(email)}, ${lit(body.password)}, ${lit(JSON.stringify(body.data ?? {}))}::jsonb)`);
    return send(req, res, 200, userJson(findUser(`id = ${lit(id)}`)));
  }

  if (path === "/token" && req.method === "POST") {
    const grant = url.searchParams.get("grant_type");
    if (grant === "password") {
      const u = findUser(`email = ${lit(String(body.email ?? "").toLowerCase())}`);
      if (!u || u.encrypted_password !== body.password) {
        return send(req, res, 400, {
          code: "invalid_credentials",
          error: "invalid_grant",
          error_description: "Invalid login credentials",
          msg: "Invalid login credentials",
        });
      }
      if (!u.email_confirmed_at) {
        return send(req, res, 400, { code: "email_not_confirmed", msg: "Email not confirmed" });
      }
      sql(`update auth.users set last_sign_in_at = now() where id = ${lit(u.id)}`);
      return send(req, res, 200, session(u));
    }
    if (grant === "id_token") {
      // The site's own Google return (src/lib/oauth.ts). Like Supabase Auth: the nonce the
      // page kept must hash to the one inside the token, or the token is someone else's.
      const claims = idTokenClaims(body.id_token);
      const hashed = createHash("sha256")
        .update(String(body.nonce ?? ""))
        .digest("hex");
      if (body.provider === "apple") {
        // «Вход через Apple» from the iOS app (docs/apple-sign-in.md): the token must be
        // issued to the app's bundle id — the provider's «Client IDs» in Supabase.
        if (
          !claims?.sub ||
          !claims.email ||
          claims.nonce !== hashed ||
          claims.aud !== APPLE_BUNDLE_ID
        ) {
          return send(req, res, 400, { code: "bad_id_token", msg: "Bad ID token" });
        }
        return send(req, res, 200, session(appleUser(claims.sub, claims.email)));
      }
      if (body.provider !== "google" || !claims?.email || claims.nonce !== hashed) {
        return send(req, res, 400, { code: "bad_id_token", msg: "Bad ID token" });
      }
      return send(req, res, 200, session(googleUser(claims.email, claims.name)));
    }
    if (grant === "refresh_token") {
      const token = String(body.refresh_token ?? "");
      const id = token.slice(3, 39);
      const u = findUser(`id::text = ${lit(id)}`);
      if (!u)
        return send(req, res, 400, {
          code: "refresh_token_not_found",
          msg: "Invalid Refresh Token",
        });
      return send(req, res, 200, session(u, token.slice(40) || undefined));
    }
  }

  if (path === "/user") {
    const claims = verifyJwt(bearer(req));
    if (!claims?.sub) return send(req, res, 401, { code: "bad_jwt", msg: "invalid JWT" });
    const u = findUser(`id = ${lit(claims.sub)}`);
    if (!u) return send(req, res, 404, { code: "user_not_found", msg: "User not found" });
    if (req.method === "PUT") {
      if (body.password)
        sql(
          `update auth.users set encrypted_password = ${lit(body.password)} where id = ${lit(u.id)}`,
        );
      if (body.data) {
        sql(`update auth.users set raw_user_meta_data = raw_user_meta_data || ${lit(JSON.stringify(body.data))}::jsonb
             where id = ${lit(u.id)}`);
      }
    }
    return send(req, res, 200, userJson(findUser(`id = ${lit(u.id)}`)));
  }

  // The Admin API, as telegram-auth uses it (the bearer is the service role key).
  if (path === "/admin/users" && req.method === "POST") {
    const email = String(body.email ?? "").toLowerCase();
    if (findUser(`email = ${lit(email)}`)) {
      return send(req, res, 422, {
        code: "email_exists",
        msg: "A user with this email address has already been registered",
      });
    }
    const id = randomUUID();
    sql(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
         values (${lit(id)}, ${lit(email)}, ${lit(JSON.stringify(body.user_metadata ?? {}))}::jsonb,
           ${body.email_confirm ? "now()" : "null"})`);
    return send(req, res, 200, userJson(findUser(`id = ${lit(id)}`)));
  }
  if (path.startsWith("/admin/users/") && req.method === "GET") {
    const u = findUser(`id::text = ${lit(path.slice("/admin/users/".length))}`);
    return u ? send(req, res, 200, userJson(u)) : send(req, res, 404, { code: "user_not_found" });
  }
  if (path === "/admin/generate_link" && req.method === "POST") {
    const u = findUser(`email = ${lit(String(body.email ?? "").toLowerCase())}`);
    if (!u) return send(req, res, 404, { code: "user_not_found", msg: "User not found" });
    const hashed = `e2e-hash-${randomUUID()}`;
    magicLinks.set(hashed, u.id);
    return send(req, res, 200, {
      ...userJson(u),
      hashed_token: hashed,
      verification_type: body.type,
      user: userJson(u),
    });
  }
  // supabase.auth.verifyOtp({ type: "magiclink", token_hash }).
  if (path === "/verify" && req.method === "POST") {
    const id = magicLinks.get(String(body.token_hash ?? ""));
    if (!id)
      return send(req, res, 403, { code: "otp_expired", msg: "Token has expired or is invalid" });
    magicLinks.delete(String(body.token_hash));
    const u = findUser(`id = ${lit(id)}`);
    if (!u) return send(req, res, 404, { code: "user_not_found" });
    sql(`update auth.users set last_sign_in_at = now() where id = ${lit(u.id)}`);
    return send(req, res, 200, session(u));
  }

  if (path === "/logout") return send(req, res, 204);
  if (path === "/recover" || path === "/resend") return send(req, res, 200, {});
  if (path === "/settings") {
    return send(req, res, 200, {
      external: { email: true },
      disable_signup: false,
      mailer_autoconfirm: false,
    });
  }
  return send(req, res, 404, { code: "not_found", msg: `auth emulator: ${req.method} ${path}` });
}

let googleIdentity = null;

// «Sign in with Google» through Supabase Auth. On the real site the browser
// goes to /auth/v1/authorize?provider=google&redirect_to=… and, after Google,
// comes back to redirect_to signed in. Instead of Google's consent screen this
// signs in the account set through /e2e/google (created on the first sign-in
// with the email confirmed and the name in the metadata) and returns the
// session in the URL like Supabase does (the implicit flow). A refusal comes
// back as Supabase sends it: the error in the query and in the fragment.
function handleAuthorize(req, res, url) {
  const back = url.searchParams.get("redirect_to") ?? "/";
  if (url.searchParams.get("provider") !== "google" || !googleIdentity || googleIdentity.cancel) {
    const err = new URLSearchParams({
      error: "access_denied",
      error_code: "access_denied",
      error_description: "The user cancelled",
    });
    res.writeHead(302, { location: `${back}?${err}#${err}` });
    return res.end();
  }
  const s = session(googleUser(googleIdentity.email, googleIdentity.name));
  const hash = new URLSearchParams({
    access_token: s.access_token,
    expires_at: String(s.expires_at),
    expires_in: String(s.expires_in),
    refresh_token: s.refresh_token,
    token_type: "bearer",
  });
  res.writeHead(302, { location: `${back}#${hash}` });
  return res.end();
}

// The account of a Google sign-in: made on the first one, with the email
// confirmed and the name in the metadata.
function googleUser(address, name) {
  const email = String(address).toLowerCase();
  let u = findUser(`email = ${lit(email)}`);
  if (!u) {
    const meta = { name, full_name: name, provider: "google" };
    sql(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
         values (${lit(randomUUID())}, ${lit(email)}, ${lit(JSON.stringify(meta))}::jsonb, now())`);
    u = findUser(`email = ${lit(email)}`);
  }
  sql(`update auth.users set last_sign_in_at = now() where id = ${lit(u.id)}`);
  return u;
}

/*
 * «Вход через Apple» (docs/apple-sign-in.md). Supabase Auth with an identity
 * token of Apple: the account is found by Apple's «sub», then by the email
 * (Apple's addresses are verified, so an existing account with the same one is
 * the same person), or made new — with the email confirmed and WITHOUT a name:
 * Apple never puts the name into the token.
 */
const APPLE_BUNDLE_ID = "com.tourricon.app";
/** user id → Apple's «sub»: the stand-in for auth.identities. */
const appleSubjects = new Map();
function appleUser(sub, address) {
  const email = String(address).toLowerCase();
  const known = [...appleSubjects].find(([, s]) => s === sub)?.[0];
  let u = known ? findUser(`id = ${lit(known)}`) : null;
  if (!u) u = findUser(`email = ${lit(email)}`);
  if (!u) {
    const meta = { provider: "apple", sub, email, email_verified: true };
    sql(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
         values (${lit(randomUUID())}, ${lit(email)}, ${lit(JSON.stringify(meta))}::jsonb, now())`);
    u = findUser(`email = ${lit(email)}`);
  }
  appleSubjects.set(u.id, sub);
  sql(`update auth.users set last_sign_in_at = now() where id = ${lit(u.id)}`);
  return u;
}

/*
 * Apple's token and revoke endpoints, as the function apple-auth calls them.
 * The client secret must be signed with the team's key (the pair made below)
 * for the team, the key id and the bundle id the function was given. A code
 * «e2e-code.<sub>» is exchanged once for a refresh token; a revoked token is
 * remembered. /e2e/apple shows what happened and can make the next calls fail.
 */
const appleKeys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const APPLE_E2E = { teamId: "E2ETEAM123", keyId: "E2EKEY4567" };
const appleState = { issued: [], revoked: [], usedCodes: [], fail: false };
function appleClientOk(form) {
  try {
    const [head, claims, signature] = String(form.get("client_secret") ?? "").split(".");
    const h = JSON.parse(Buffer.from(head, "base64url").toString());
    const c = JSON.parse(Buffer.from(claims, "base64url").toString());
    const now = Date.now() / 1000;
    return (
      h.alg === "ES256" &&
      h.kid === APPLE_E2E.keyId &&
      c.iss === APPLE_E2E.teamId &&
      c.aud === "https://appleid.apple.com" &&
      c.sub === APPLE_BUNDLE_ID &&
      form.get("client_id") === APPLE_BUNDLE_ID &&
      c.exp > now &&
      c.exp - c.iat <= 15777000 &&
      verifySignature(
        "sha256",
        Buffer.from(`${head}.${claims}`),
        { key: appleKeys.publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature, "base64url"),
      )
    );
  } catch {
    return false;
  }
}
function handleApple(req, res, url, raw) {
  if (url.pathname === "/e2e/apple") {
    if (req.method === "POST") {
      const body = raw.length ? JSON.parse(raw.toString()) : {};
      appleState.fail = !!body.fail;
      if (body.reset) {
        appleState.issued = [];
        appleState.revoked = [];
      }
    }
    return send(req, res, 200, appleState);
  }
  const form = new URLSearchParams(raw.toString());
  if (!appleClientOk(form)) return send(req, res, 400, { error: "invalid_client" });
  if (appleState.fail) return send(req, res, 500, { error: "server_error" });
  if (url.pathname === "/e2e/apple/auth/token") {
    const code = String(form.get("code") ?? "");
    const sub = code.startsWith("e2e-code.") ? code.slice("e2e-code.".length) : "";
    if (
      form.get("grant_type") !== "authorization_code" ||
      !sub ||
      appleState.usedCodes.includes(code)
    ) {
      return send(req, res, 400, { error: "invalid_grant" });
    }
    appleState.usedCodes.push(code);
    const refreshToken = `e2e-refresh.${randomUUID()}`;
    appleState.issued.push(refreshToken);
    const idToken = ["e30", Buffer.from(JSON.stringify({ sub })).toString("base64url"), "e2e"].join(
      ".",
    );
    return send(req, res, 200, {
      access_token: `e2e-access.${randomUUID()}`,
      token_type: "Bearer",
      expires_in: 3600,
      refresh_token: refreshToken,
      id_token: idToken,
    });
  }
  if (url.pathname === "/e2e/apple/auth/revoke") {
    if (form.get("token_type_hint") !== "refresh_token") {
      return send(req, res, 400, { error: "invalid_request" });
    }
    appleState.revoked.push(String(form.get("token") ?? ""));
    res.writeHead(200, cors(req));
    return res.end();
  }
  return send(req, res, 404, { message: "not found" });
}

// Google's authorization endpoint for the site's own return (response_type=id_token).
// Instead of the account chooser it answers for the account set through /e2e/google,
// in the fragment of redirect_uri, as Google does: an ID token with the nonce it was
// given, or a refusal. The token is not signed: the stand-in for Supabase Auth
// (grant_type=id_token above) checks the nonce only.
function handleGoogleAuth(req, res, url) {
  const q = url.searchParams;
  const back = q.get("redirect_uri") ?? "/";
  const state = q.get("state") ?? "";
  if (q.get("response_type") !== "id_token" || !googleIdentity || googleIdentity.cancel) {
    const refusal = new URLSearchParams({ error: "access_denied", state });
    res.writeHead(302, { location: `${back}#${refusal}` });
    return res.end();
  }
  const claims = {
    iss: "https://accounts.google.com",
    aud: q.get("client_id"),
    sub: createHash("sha256").update(googleIdentity.email).digest("hex").slice(0, 21),
    email: googleIdentity.email,
    email_verified: true,
    name: googleIdentity.name,
    nonce: q.get("nonce"),
  };
  const token = ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "e2e"].join(".");
  const answer = new URLSearchParams({ id_token: token, state });
  res.writeHead(302, { location: `${back}#${answer}` });
  return res.end();
}

function idTokenClaims(token) {
  try {
    return JSON.parse(Buffer.from(String(token).split(".")[1], "base64url").toString());
  } catch {
    return null;
  }
}

// The link from the confirmation email: confirm the address and send the
// browser back to the app with a session, like Supabase's implicit flow.
function handleConfirm(req, res, url) {
  const u = findUser(`email = ${lit(String(url.searchParams.get("email") ?? "").toLowerCase())}`);
  if (!u) return send(req, res, 404, { msg: "user not found" });
  sql(`update auth.users set email_confirmed_at = now() where id = ${lit(u.id)}`);
  const s = session(findUser(`id = ${lit(u.id)}`));
  const hash = new URLSearchParams({
    access_token: s.access_token,
    expires_at: String(s.expires_at),
    expires_in: String(s.expires_in),
    refresh_token: s.refresh_token,
    token_type: "bearer",
    type: "signup",
  });
  res.writeHead(303, { location: `${url.searchParams.get("redirect_to")}#${hash}` });
  res.end();
}

async function handleRest(req, res, url, raw) {
  const target = `${POSTGREST_URL}${url.pathname.replace(/^\/rest\/v1/, "")}${url.search}`;
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (
      [
        "host",
        "connection",
        "content-length",
        "apikey",
        "authorization",
        "origin",
        "referer",
      ].includes(k)
    )
      continue;
    headers[k] = Array.isArray(v) ? v.join(",") : v;
  }
  // Our own session tokens pass through; the publishable key becomes the anon role.
  headers.authorization = `Bearer ${verifyJwt(bearer(req)) ? bearer(req) : ANON_JWT}`;
  const upstream = await fetch(target, {
    method: req.method,
    headers,
    body: ["GET", "HEAD"].includes(req.method) ? undefined : raw,
  });
  const out = {};
  for (const k of [
    "content-type",
    "content-range",
    "content-profile",
    "preference-applied",
    "location",
  ]) {
    const v = upstream.headers.get(k);
    if (v) out[k] = v;
  }
  res.writeHead(upstream.status, { ...cors(req), ...out });
  res.end(Buffer.from(await upstream.arrayBuffer()));
}

// Uploaded files, kept in memory so public URLs show them.
const storedFiles = new Map();

/**
 * The file of an upload. supabase-js sends a Blob as a form (the file and
 * «cacheControl»): the file is the part with a file name, and a public URL
 * shows it, not the form.
 */
function uploadedFile(type, raw) {
  const boundary = /^multipart\/form-data;.*boundary="?([^";]+)/i.exec(type ?? "")?.[1];
  if (!boundary) return { type: type ?? "application/octet-stream", body: raw };
  const edge = Buffer.from(`--${boundary}`);
  for (let at = raw.indexOf(edge); at !== -1;) {
    const headEnd = raw.indexOf("\r\n\r\n", at);
    const next = raw.indexOf(edge, at + edge.length);
    if (headEnd === -1 || next === -1) break;
    const head = raw.subarray(at + edge.length, headEnd).toString("latin1");
    const partType = /^content-type:\s*(.+)$/im.exec(head)?.[1];
    if (/filename=/i.test(head) && partType)
      return { type: partType.trim(), body: raw.subarray(headEnd + 4, next - 2) };
    at = next;
  }
  return { type, body: raw };
}
// Signed links of private files (createSignedUrl): token → the file and when the link ends.
const signedLinks = new Map();

/**
 * What a query answers under the rules of storage.objects for the signed-in
 * user of the request, as Storage asks the database. One value on one line.
 */
function asUser(claims, query) {
  const out = sql(
    `begin; set local role authenticated; ` +
      `select set_config('request.jwt.claims', ${lit(JSON.stringify(claims))}, true), ` +
      `set_config('request.jwt.claim.sub', ${lit(claims.sub)}, true); ` +
      `${query}; commit;`,
  );
  return out.split("\n").pop();
}

/** Whether the signed-in user may read a file: Storage decides so before it signs a link. */
function canRead(claims, bucket, name) {
  if (!claims?.sub) return false;
  return (
    asUser(
      claims,
      `select count(*) from storage.objects where bucket_id = ${lit(bucket)} and name = ${lit(name)}`,
    ) === "1"
  );
}

/** list(<folder>): the files right in the folder that the signed-in user may read. */
function listFiles(claims, bucket, folder) {
  if (!claims?.sub) return [];
  const prefix = folder ? `${folder.replace(/\/$/, "")}/` : "";
  const rows = asUser(
    claims,
    `select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'created_at', created_at, ` +
      `'metadata', metadata) order by name), '[]') from storage.objects ` +
      `where bucket_id = ${lit(bucket)} and starts_with(name, ${lit(prefix)})`,
  );
  return JSON.parse(rows)
    .map((file) => ({ ...file, name: file.name.slice(prefix.length) }))
    .filter((file) => !file.name.includes("/"));
}

/**
 * remove(<paths>): deletes what the rules let the signed-in user delete and
 * returns those names; the rest stays, without an error, as in Storage. The
 * functions' service key and the tests' own requests have no user: no rules.
 */
function removeFiles(claims, bucket, names) {
  const query =
    `with gone as (delete from storage.objects where bucket_id = ${lit(bucket)} ` +
    `and name = any(array[${names.map(lit).join(", ")}]::text[]) returning name) ` +
    `select coalesce(jsonb_agg(name), '[]') from gone`;
  const gone = JSON.parse(claims?.sub ? asUser(claims, query) : sql(query));
  for (const name of gone) storedFiles.delete(`${bucket}/${name}`);
  return gone;
}

function handleStorage(req, res, url, raw) {
  // createSignedUrl(): POST /object/sign/<bucket>/<path> {expiresIn} → {signedURL}.
  const sign = url.pathname.match(/^\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/);
  if (sign && req.method === "POST") {
    const [, bucket, path] = sign;
    const name = decodeURIComponent(path);
    if (!canRead(verifyJwt(bearer(req)), bucket, name))
      return send(req, res, 400, {
        statusCode: "404",
        error: "not_found",
        message: "Object not found",
      });
    const token = randomUUID();
    const expiresIn = Number((raw.length ? JSON.parse(raw.toString()) : {}).expiresIn) || 60;
    signedLinks.set(token, { key: `${bucket}/${name}`, until: Date.now() + expiresIn * 1000 });
    return send(req, res, 200, { signedURL: `/object/sign/${bucket}/${path}?token=${token}` });
  }
  if (sign && (req.method === "GET" || req.method === "HEAD")) {
    const link = signedLinks.get(url.searchParams.get("token") ?? "");
    const key = `${sign[1]}/${decodeURIComponent(sign[2])}`;
    const file = link && link.key === key && link.until > Date.now() ? storedFiles.get(key) : null;
    if (!file) return send(req, res, 400, { statusCode: "403", error: "invalid_signature" });
    res.writeHead(200, { ...cors(req), "content-type": file.type });
    return res.end(req.method === "HEAD" ? undefined : file.body);
  }
  const m = url.pathname.match(/^\/storage\/v1\/object\/(?:public\/)?([^/]+)\/(.+)$/);
  if (m && (req.method === "GET" || req.method === "HEAD")) {
    const file = storedFiles.get(`${m[1]}/${decodeURIComponent(m[2])}`);
    if (!file) return send(req, res, 404, { message: "storage emulator: not found" });
    res.writeHead(200, { ...cors(req), "content-type": file.type });
    return res.end(req.method === "HEAD" ? undefined : file.body);
  }
  const list = url.pathname.match(/^\/storage\/v1\/object\/list\/([^/]+)$/);
  if (list && req.method === "POST") {
    const { prefix = "" } = raw.length ? JSON.parse(raw.toString()) : {};
    return send(req, res, 200, listFiles(verifyJwt(bearer(req)), list[1], prefix));
  }
  if (req.method === "DELETE") {
    // supabase-js remove(): DELETE /object/<bucket> { prefixes: [...] }; or one object by path.
    const bucket = url.pathname.match(/^\/storage\/v1\/object\/([^/]+)/)?.[1];
    const names = m
      ? [decodeURIComponent(m[2])]
      : raw.length
        ? (JSON.parse(raw.toString()).prefixes ?? [])
        : [];
    const gone = names.length ? removeFiles(verifyJwt(bearer(req)), bucket, names) : [];
    return send(
      req,
      res,
      200,
      gone.map((name) => ({ name })),
    );
  }
  if (m && (req.method === "POST" || req.method === "PUT")) {
    const name = decodeURIComponent(m[2]);
    const owner = verifyJwt(bearer(req))?.sub ?? null;
    const file = uploadedFile(req.headers["content-type"], raw);
    storedFiles.set(`${m[1]}/${name}`, file);
    // Like Storage: the file's content type and size are recorded in metadata
    // (of a multipart upload — supabase-js sends a Blob so — the file part's).
    const metadata = JSON.stringify({ mimetype: file.type, size: file.body.length });
    sql(
      `insert into storage.objects (bucket_id, name, owner, metadata) values (${lit(m[1])}, ${lit(name)}, ${lit(owner)}, ${lit(metadata)}::jsonb)`,
    );
    return send(req, res, 200, { Key: `${m[1]}/${m[2]}`, Id: randomUUID() });
  }
  return send(req, res, 404, { message: "storage emulator: not found" });
}

/* ---------------- Realtime ----------------
 * Enough of Supabase Realtime for pages that follow table changes: a
 * WebSocket with the Phoenix protocol realtime-js speaks (vsn 2.0.0, JSON
 * arrays [join_ref, ref, topic, event, payload]), channel joins with
 * postgres_changes bindings, heartbeats. While someone listens, the tables of
 * the living home page are compared every 400 ms; a change sends an UPDATE
 * event (no row data) to the bindings for that table. Read rules are not
 * applied: every listener hears every change.
 */
const WATCHED_TABLES = ["categories", "site_hero_media", "site_live_signal"];
const realtimeClients = new Set();
let nextBindingId = 1;

function wsFrame(text) {
  const payload = Buffer.from(text);
  const n = payload.length;
  const head =
    n < 126
      ? Buffer.from([0x81, n])
      : n < 65536
        ? Buffer.from([0x81, 126, n >> 8, n & 255])
        : Buffer.concat([
            Buffer.from([0x81, 127]),
            (() => {
              const b = Buffer.alloc(8);
              b.writeBigUInt64BE(BigInt(n));
              return b;
            })(),
          ]);
  return Buffer.concat([head, payload]);
}

function readWsFrame(buf) {
  if (buf.length < 2) return null;
  const opcode = buf[0] & 0x0f;
  const masked = (buf[1] & 0x80) !== 0;
  let len = buf[1] & 0x7f;
  let off = 2;
  if (len === 126) {
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2);
    off = 4;
  } else if (len === 127) {
    if (buf.length < 10) return null;
    len = Number(buf.readBigUInt64BE(2));
    off = 10;
  }
  const mask = masked ? buf.subarray(off, off + 4) : null;
  if (masked) off += 4;
  if (buf.length < off + len) return null;
  const payload = Buffer.from(buf.subarray(off, off + len));
  if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
  return { opcode, payload, size: off + len };
}

function realtimeSend(client, message) {
  if (!client.socket.destroyed) client.socket.write(wsFrame(JSON.stringify(message)));
}

function onRealtimeMessage(client, [joinRef, ref, topic, event, payload]) {
  const reply = (response = {}) =>
    realtimeSend(client, [joinRef, ref, topic, "phx_reply", { status: "ok", response }]);
  if (event === "phx_join") {
    const bindings = (payload?.config?.postgres_changes ?? []).map((f) => ({
      id: nextBindingId++,
      ...f,
    }));
    client.channels.set(topic, bindings);
    reply({
      postgres_changes: bindings.map(({ id, event: ev, schema, table, filter }) => ({
        id,
        event: ev,
        schema,
        table,
        ...(filter ? { filter } : {}),
      })),
    });
    realtimeSend(client, [
      null,
      null,
      topic,
      "system",
      {
        status: "ok",
        message: "Subscribed to PostgreSQL",
        extension: "postgres_changes",
        channel: topic,
      },
    ]);
    return;
  }
  if (event === "phx_leave") client.channels.delete(topic);
  reply();
}

function handleRealtimeUpgrade(req, socket) {
  const key = req.headers["sec-websocket-key"];
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  // Like Supabase: the project's key (or a session token) is required, and only
  // pages from this machine may connect (see fromLocalPage).
  const apikey = url.searchParams.get("apikey");
  const allowed = fromLocalPage(req) && (apikey === PUBLISHABLE_KEY || !!verifyJwt(apikey));
  if (url.pathname !== "/realtime/v1/websocket" || !key || !allowed) {
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    return;
  }
  const accept = createHash("sha1")
    .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest("base64");
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  const client = { socket, channels: new Map() };
  realtimeClients.add(client);
  let buf = Buffer.alloc(0);
  socket.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (let frame = readWsFrame(buf); frame; frame = readWsFrame(buf)) {
      buf = buf.subarray(frame.size);
      if (frame.opcode === 0x8) {
        socket.end(Buffer.from([0x88, 0]));
        return;
      }
      if (frame.opcode === 0x9) socket.write(Buffer.from([0x8a, 0]));
      if (frame.opcode !== 0x1) continue;
      try {
        onRealtimeMessage(client, JSON.parse(frame.payload.toString()));
      } catch (err) {
        console.error("realtime:", err);
      }
    }
  });
  const drop = () => realtimeClients.delete(client);
  socket.on("close", drop);
  socket.on("error", drop);
}

const TABLE_SIGNATURES = `select ${WATCHED_TABLES.map(
  (t) => `coalesce((select md5(string_agg(x::text, '|' order by x::text)) from public.${t} x), '')`,
).join(" || ' ' || ")}`;
let lastSignatures = null;
let polling = false;

setInterval(() => {
  const listening = [...realtimeClients].some((c) => c.channels.size > 0);
  if (!listening || polling) return;
  polling = true;
  execFile("psql", [DATABASE_URL, "-X", "-q", "-At", "-c", TABLE_SIGNATURES], (err, out) => {
    polling = false;
    if (err) return;
    const now = out.trim().split(" ");
    const before = lastSignatures;
    lastSignatures = now;
    if (!before) return;
    WATCHED_TABLES.forEach((table, i) => {
      if (before[i] === now[i]) return;
      for (const client of realtimeClients) {
        for (const [topic, bindings] of client.channels) {
          const ids = bindings
            .filter(
              (b) =>
                (b.schema ?? "public") === "public" &&
                (!b.table || b.table === "*" || b.table === table),
            )
            .map((b) => b.id);
          if (ids.length === 0) continue;
          realtimeSend(client, [
            null,
            null,
            topic,
            "postgres_changes",
            {
              ids,
              data: {
                schema: "public",
                table,
                commit_timestamp: new Date().toISOString(),
                type: "UPDATE",
                record: {},
                old_record: {},
                columns: [],
                errors: null,
              },
            },
          ]);
        }
      }
    });
  });
}, 400);

/*
 * Edge functions (supabase/functions/<name>/index.ts) with a Deno stand-in:
 * Deno.env reads the values below, Deno.serve hands over the handler. They
 * talk to this stand-in as Supabase and to the TransitPay / Resend mock.
 */
const FUNCTIONS = [
  "esim-orders",
  "esim-installation",
  "booking-emails",
  "telegram-auth",
  "telegram-webhook",
  "telegram-notify",
  "whatsapp-auth",
  "push-notify",
  "apple-auth",
];
/**
 * The VAPID keys of push-notify (docs/push.md, «Ключи»): run.sh makes a pair
 * each run and gives the public key to the app too; started alone — a new
 * pair here. The format of `npx web-push generate-vapid-keys`: the public key
 * as the raw P-256 point, the private one as its scalar, both base64url.
 */
function vapidKeys() {
  if (process.env.E2E_VAPID_PUBLIC_KEY && process.env.E2E_VAPID_PRIVATE_KEY) {
    return {
      publicKey: process.env.E2E_VAPID_PUBLIC_KEY,
      privateKey: process.env.E2E_VAPID_PRIVATE_KEY,
    };
  }
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pub = publicKey.export({ format: "jwk" });
  const point = Buffer.concat([
    Buffer.from([4]),
    Buffer.from(pub.x, "base64url"),
    Buffer.from(pub.y, "base64url"),
  ]);
  return {
    publicKey: point.toString("base64url"),
    privateKey: privateKey.export({ format: "jwk" }).d,
  };
}
export const E2E_VAPID = vapidKeys();
const functionHandlers = new Map();
/** The secret the e2e functions encrypt the installation data with: a random string, like a real secret. */
export const E2E_ESIM_DATA_KEY =
  randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
async function loadFunctions() {
  const mock = process.env.E2E_TRANSITPAY_URL;
  if (!mock) return;
  const env = {
    SUPABASE_URL: `http://127.0.0.1:${PORT}`,
    SUPABASE_SERVICE_ROLE_KEY: signJwt({ role: "service_role", iss: "e2e", exp: 4102444800 }),
    SUPABASE_ANON_KEY: ANON_JWT,
    TRANSITPAY_BASE_URL: `${mock}/api/v1`,
    TRANSITPAY_API_KEY: process.env.E2E_TRANSITPAY_KEY ?? "",
    TRANSITPAY_TIMEOUT_MS: "1500",
    ESIM_DATA_KEY: E2E_ESIM_DATA_KEY,
    ESIM_TIME_BUDGET_MS: "2500",
    BOOKING_EMAILS_TIME_BUDGET_MS: "2500",
    // Telegram (docs/telegram.md): the stand-in's OAuth and Bot API, the site at the test app.
    SITE_URL: process.env.E2E_APP_URL ?? "http://127.0.0.1:5188",
    TELEGRAM_CLIENT_ID: "424242",
    TELEGRAM_CLIENT_SECRET: "e2e-client-secret",
    TELEGRAM_OAUTH_URL: `${mock}/telegram-oauth`,
    TELEGRAM_API_URL: `${mock}/telegram-api`,
    TELEGRAM_BOT_TOKEN: process.env.E2E_TELEGRAM_BOT_TOKEN ?? "e2e-bot-token",
    TELEGRAM_WEBHOOK_SECRET: "e2e-webhook-secret",
    // The app, plus masks: our own account's (kept) and shared domains (ignored), see telegram.spec.ts.
    TELEGRAM_ALLOWED_RETURN_ORIGINS: [
      process.env.E2E_APP_URL ?? "http://127.0.0.1:5188",
      "*.workers.dev",
      "*.lovable.app",
      "*.e2e-account.workers.dev",
    ].join(","),
    TELEGRAM_NOTIFY_TIME_BUDGET_MS: "2500",
    // WhatsApp sign-in (docs/whatsapp.md): the stand-in's Cloud API.
    WHATSAPP_TOKEN: process.env.E2E_WHATSAPP_TOKEN ?? "e2e-wa-token",
    WHATSAPP_PHONE_NUMBER_ID: "109876543210",
    WHATSAPP_TEMPLATE: "tourricon_code",
    WHATSAPP_API_URL: `${mock}/whatsapp-api`,
    // …and the sign-in by a message: the webhook's signature and handshake, the wa.me number.
    WHATSAPP_APP_SECRET: "e2e-wa-app-secret",
    WHATSAPP_VERIFY_TOKEN: "e2e-wa-verify-token-0123456789abcdef",
    WHATSAPP_BUSINESS_NUMBER: "996505900800",
    RESEND_API_KEY: "re_test",
    RESEND_API_URL: `${mock}/resend/emails`,
    RESEND_RPS: "100",
    EMAIL_FROM: "Tourricon <esim@e2e.kg>",
    // Browser notifications (docs/push.md): the push service is support/push-service-mock.mjs.
    VAPID_PUBLIC_KEY: E2E_VAPID.publicKey,
    VAPID_PRIVATE_KEY: E2E_VAPID.privateKey,
    VAPID_SUBJECT: "mailto:support@tourricon.com",
    PUSH_NOTIFY_TIME_BUDGET_MS: "2500",
    // «Вход через Apple» (docs/apple-sign-in.md): the team's key is the pair made above,
    // Apple's endpoints are this stand-in's.
    APPLE_TEAM_ID: APPLE_E2E.teamId,
    APPLE_KEY_ID: APPLE_E2E.keyId,
    APPLE_PRIVATE_KEY: appleKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
    APPLE_API_URL: `http://127.0.0.1:${PORT}/e2e/apple`,
  };
  let current = null;
  globalThis.Deno = {
    env: { get: (k) => env[k] },
    serve: (handler) => {
      current = handler;
    },
  };
  for (const name of FUNCTIONS) {
    current = null;
    await import(new URL(`../../supabase/functions/${name}/index.ts`, import.meta.url).href);
    functionHandlers.set(name, current);
  }
}
await loadFunctions();

async function handleFunction(req, res, url, raw) {
  // «telegram-auth/start»: the function is the first segment, the rest is its own path.
  const handler = functionHandlers.get(url.pathname.slice("/functions/v1/".length).split("/")[0]);
  if (!handler) return send(req, res, 404, { message: "no such function" });
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const response = await handler(
    new Request(`http://127.0.0.1:${PORT}${url.pathname}${url.search}`, {
      method: req.method,
      headers,
      ...(raw.length && req.method !== "GET" ? { body: raw } : {}),
    }),
  );
  const out = {};
  response.headers.forEach((v, k) => {
    out[k] = v;
  });
  res.writeHead(response.status, { ...out, ...cors(req) });
  res.end(Buffer.from(await response.arrayBuffer()));
}

createServer(async (req, res) => {
  try {
    if (!fromLocalPage(req)) return send(req, res, 403, { message: "origin not allowed" });
    if (req.method === "OPTIONS") return send(req, res, 204);
    const url = new URL(req.url, `http://${req.headers.host}`);
    const raw = await readBody(req);
    if (url.pathname.startsWith("/rest/v1/")) return await handleRest(req, res, url, raw);
    if (url.pathname.startsWith("/auth/v1/")) return await handleAuth(req, res, url, raw);
    if (url.pathname.startsWith("/storage/v1/")) return handleStorage(req, res, url, raw);
    if (url.pathname.startsWith("/functions/v1/")) return await handleFunction(req, res, url, raw);
    if (url.pathname === "/e2e/confirm") return handleConfirm(req, res, url);
    if (url.pathname === "/e2e/google" && req.method === "POST") {
      googleIdentity = raw.length ? JSON.parse(raw.toString()) : null;
      return send(req, res, 200, { ok: true });
    }
    if (url.pathname === "/e2e/google/auth" && req.method === "GET") {
      return handleGoogleAuth(req, res, url);
    }
    if (url.pathname === "/e2e/apple" || url.pathname.startsWith("/e2e/apple/")) {
      return handleApple(req, res, url, raw);
    }
    if (url.pathname === "/e2e/anon-key") return send(req, res, 200, { key: ANON_JWT });
    return send(req, res, 404, { message: "not found" });
  } catch (err) {
    console.error(err);
    return send(req, res, 500, { message: String(err?.message ?? err) });
  }
})
  .on("upgrade", handleRealtimeUpgrade)
  .listen(PORT, "127.0.0.1", () => console.log(`local supabase on http://127.0.0.1:${PORT}`));
