// A tiny local stand-in for a Supabase project, for the e2e tests only.
//   /rest/v1/*    → PostgREST on the local database (real migrations, RLS and functions)
//   /auth/v1/*    → sign-up / sign-in / session emulation on top of auth.users
//   /storage/v1/* → accepts uploads and deletes; keeps only the object names in
//                   storage.objects (functions check that an upload exists), not the files
//   /e2e/confirm  → the "link in the confirmation email"
//   /e2e/google   → sets who "signs in with Google" next (or that they cancel)
//   /e2e/oauth/initiate → Lovable Cloud's OAuth broker (/~oauth/initiate on the site)
// No dependencies: plain Node (>= 20) and the psql command line tool.
import { createServer } from "node:http";
import { createHmac, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

const PORT = Number(process.env.E2E_SUPABASE_PORT ?? 54321);
const POSTGREST_URL = process.env.E2E_POSTGREST_URL ?? "http://127.0.0.1:54322";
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
    identities: [{ id: u.id, provider: "email" }],
    created_at: u.created_at,
    updated_at: u.created_at,
  };
}
function session(u) {
  const now = Math.floor(Date.now() / 1000);
  const expiresIn = 3600;
  const accessToken = signJwt({
    sub: u.id,
    email: u.email,
    role: "authenticated",
    aud: "authenticated",
    iat: now,
    exp: now + expiresIn,
  });
  return {
    access_token: accessToken,
    token_type: "bearer",
    expires_in: expiresIn,
    expires_at: now + expiresIn,
    refresh_token: `rt-${u.id}-${randomUUID()}`,
    user: userJson(u),
  };
}

function cors(req) {
  return {
    "access-control-allow-origin": req.headers.origin ?? "*",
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

async function handleAuth(req, res, url, raw) {
  const path = url.pathname.replace(/^\/auth\/v1/, "");
  const body = raw.length ? JSON.parse(raw.toString()) : {};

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
    if (grant === "refresh_token") {
      const id = String(body.refresh_token ?? "").slice(3, 39);
      const u = findUser(`id::text = ${lit(id)}`);
      if (!u)
        return send(req, res, 400, {
          code: "refresh_token_not_found",
          msg: "Invalid Refresh Token",
        });
      return send(req, res, 200, session(u));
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

// Lovable Cloud's OAuth broker. On the real site the browser goes to
// /~oauth/initiate?provider=google&redirect_uri=…&state=… and comes back to
// redirect_uri signed in; the tests send /~oauth/initiate here. Instead of
// Google's consent screen it signs in the account set through /e2e/google
// (created on the first sign-in with the email confirmed and the name in the
// metadata) and returns the session in the URL like Supabase does.
function handleOAuthInitiate(req, res, url) {
  const back = url.searchParams.get("redirect_uri") ?? "/";
  const state = url.searchParams.get("state") ?? "";
  if (url.searchParams.get("provider") !== "google" || !googleIdentity || googleIdentity.cancel) {
    const err = new URLSearchParams({
      error: "access_denied",
      error_description: "The user cancelled",
      state,
    });
    res.writeHead(303, { location: `${back}#${err}` });
    return res.end();
  }
  const email = googleIdentity.email.toLowerCase();
  let u = findUser(`email = ${lit(email)}`);
  if (!u) {
    const meta = { name: googleIdentity.name, full_name: googleIdentity.name, provider: "google" };
    sql(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
         values (${lit(randomUUID())}, ${lit(email)}, ${lit(JSON.stringify(meta))}::jsonb, now())`);
    u = findUser(`email = ${lit(email)}`);
  }
  sql(`update auth.users set last_sign_in_at = now() where id = ${lit(u.id)}`);
  const s = session(u);
  const hash = new URLSearchParams({
    access_token: s.access_token,
    expires_at: String(s.expires_at),
    expires_in: String(s.expires_in),
    refresh_token: s.refresh_token,
    token_type: "bearer",
  });
  res.writeHead(303, { location: `${back}#${hash}` });
  return res.end();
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

function handleStorage(req, res, url, raw) {
  const m = url.pathname.match(/^\/storage\/v1\/object\/(?:public\/)?([^/]+)\/(.+)$/);
  if (m && (req.method === "GET" || req.method === "HEAD")) {
    const file = storedFiles.get(`${m[1]}/${decodeURIComponent(m[2])}`);
    if (!file) return send(req, res, 404, { message: "storage emulator: not found" });
    res.writeHead(200, { ...cors(req), "content-type": file.type });
    return res.end(req.method === "HEAD" ? undefined : file.body);
  }
  if (req.method === "POST" && url.pathname.includes("/object/list/"))
    return send(req, res, 200, []);
  if (req.method === "DELETE") {
    // supabase-js remove(): DELETE /object/<bucket> { prefixes: [...] }; or one object by path.
    const bucket = url.pathname.match(/^\/storage\/v1\/object\/([^/]+)/)?.[1];
    const names = m
      ? [decodeURIComponent(m[2])]
      : raw.length
        ? (JSON.parse(raw.toString()).prefixes ?? [])
        : [];
    for (const name of names) {
      sql(`delete from storage.objects where bucket_id = ${lit(bucket)} and name = ${lit(name)}`);
      storedFiles.delete(`${bucket}/${name}`);
    }
    return send(
      req,
      res,
      200,
      names.map((name) => ({ name })),
    );
  }
  if (m && (req.method === "POST" || req.method === "PUT")) {
    const name = decodeURIComponent(m[2]);
    const owner = verifyJwt(bearer(req))?.sub ?? null;
    storedFiles.set(`${m[1]}/${name}`, {
      type: req.headers["content-type"] ?? "application/octet-stream",
      body: raw,
    });
    // Like Storage: the content type and size are recorded in metadata.
    const metadata = JSON.stringify({
      mimetype: req.headers["content-type"] ?? "application/octet-stream",
      size: raw.length,
    });
    sql(
      `insert into storage.objects (bucket_id, name, owner, metadata) values (${lit(m[1])}, ${lit(name)}, ${lit(owner)}, ${lit(metadata)}::jsonb)`,
    );
    return send(req, res, 200, { Key: `${m[1]}/${m[2]}`, Id: randomUUID() });
  }
  return send(req, res, 404, { message: "storage emulator: not found" });
}

createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") return send(req, res, 204);
    const url = new URL(req.url, `http://${req.headers.host}`);
    const raw = await readBody(req);
    if (url.pathname.startsWith("/rest/v1/")) return await handleRest(req, res, url, raw);
    if (url.pathname.startsWith("/auth/v1/")) return await handleAuth(req, res, url, raw);
    if (url.pathname.startsWith("/storage/v1/")) return handleStorage(req, res, url, raw);
    if (url.pathname === "/e2e/confirm") return handleConfirm(req, res, url);
    if (url.pathname === "/e2e/oauth/initiate") return handleOAuthInitiate(req, res, url);
    if (url.pathname === "/e2e/google" && req.method === "POST") {
      googleIdentity = raw.length ? JSON.parse(raw.toString()) : null;
      return send(req, res, 200, { ok: true });
    }
    if (url.pathname === "/e2e/anon-key") return send(req, res, 200, { key: ANON_JWT });
    return send(req, res, 404, { message: "not found" });
  } catch (err) {
    console.error(err);
    return send(req, res, 500, { message: String(err?.message ?? err) });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`local supabase on http://127.0.0.1:${PORT}`));
