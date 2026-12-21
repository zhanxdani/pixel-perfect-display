// Edge Function apple-auth: the part of «Вход через Apple» Supabase Auth does
// not do (docs/apple-sign-in.md, «Удаление аккаунта»). Apple requires an app
// to revoke its tokens when an account made with Apple is deleted, and only
// the holder of the team's key can: the key lives here, as a secret.
//
//   POST /apple-auth/store   the iOS app, right after signInWithIdToken, with
//                            the user's session: { code } — the authorization
//                            code Apple gave the app with the identity token.
//                            Exchanged at Apple for a refresh token, which is
//                            kept in apple_tokens for the day the account is
//                            deleted. The code works once, for five minutes.
//   POST /apple-auth/revoke  pg_cron (apple_revoke_kick, x-cron-secret) or the
//                            service role key: revokes at Apple the tokens of
//                            deleted accounts waiting in apple_token_revocations.
//
// Secrets: APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY (the text of the
// .p8 file). Optional: APPLE_CLIENT_ID (the app's bundle id; com.tourricon.app),
// APPLE_API_URL (tests: a stand-in for appleid.apple.com). Without the three
// secrets «store» answers 503 and «revoke» leaves the queue as it is.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided
// by Supabase.

// The Deno global, typed here so the file needs no Deno type definitions.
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
const TEAM_ID = env("APPLE_TEAM_ID").trim();
const KEY_ID = env("APPLE_KEY_ID").trim();
const PRIVATE_KEY = env("APPLE_PRIVATE_KEY");
const CLIENT_ID = env("APPLE_CLIENT_ID").trim() || "com.tourricon.app";
const APPLE_API_URL = (env("APPLE_API_URL") || "https://appleid.apple.com").replace(/\/+$/, "");
const configured = TEAM_ID !== "" && KEY_ID !== "" && PRIVATE_KEY.trim() !== "";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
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

/* ---------------- the client secret ---------------- */

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const b64urlText = (text: string) => b64url(new TextEncoder().encode(text));

let signingKey: Promise<CryptoKey> | null = null;
function importKey(): Promise<CryptoKey> {
  // The .p8 file: PKCS#8 in PEM. Pasted into a secret, its line breaks may
  // arrive as the two characters «\n».
  const body = PRIVATE_KEY.replace(/\\n/g, "\n")
    .replace(/-----[A-Z ]+-----/g, "")
    .replace(/\s+/g, "");
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, [
    "sign",
  ]);
}

/**
 * What Apple calls the client secret: a short-lived token signed with the
 * team's key. Made for each call and good for five minutes, so nothing here
 * expires in six months (unlike the secret the web flow keeps in Supabase).
 */
async function clientSecret(clientId: string): Promise<string> {
  signingKey ??= importKey();
  const now = Math.floor(Date.now() / 1000);
  const head = b64urlText(JSON.stringify({ alg: "ES256", kid: KEY_ID, typ: "JWT" }));
  const claims = b64urlText(
    JSON.stringify({
      iss: TEAM_ID,
      iat: now,
      exp: now + 300,
      aud: "https://appleid.apple.com",
      sub: clientId,
    }),
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    await signingKey,
    new TextEncoder().encode(`${head}.${claims}`),
  );
  return `${head}.${claims}.${b64url(new Uint8Array(signature))}`;
}

async function apple(path: string, form: Record<string, string>) {
  const res = await fetch(`${APPLE_API_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
  });
  const text = await res.text();
  let data: Record<string, unknown> | null = null;
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

/* ---------------- store ---------------- */

type AuthUser = {
  id?: string;
  identities?: { provider?: string; id?: string; identity_data?: { sub?: string } | null }[] | null;
};

async function sessionUser(req: Request): Promise<AuthUser | null> {
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!bearer || bearer === ANON_KEY) return null;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: req.headers.get("apikey") || ANON_KEY, authorization: `Bearer ${bearer}` },
  });
  if (!res.ok) return null;
  const user = (await res.json()) as AuthUser;
  return typeof user.id === "string" ? user : null;
}

/** The «sub» of Apple's identity token: who the code was issued for. */
function tokenSubject(idToken: unknown): string | null {
  try {
    const part = String(idToken).split(".")[1] ?? "";
    const text = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    const sub = (JSON.parse(text) as { sub?: unknown }).sub;
    return typeof sub === "string" && sub !== "" ? sub : null;
  } catch {
    return null;
  }
}

async function store(req: Request) {
  const user = await sessionUser(req);
  if (!user?.id) return json(401, { error: "unauthorized" });
  if (!configured) return json(503, { error: "not_configured" });
  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!code || code.length > 2000) return json(400, { error: "bad_code" });

  const answer = await apple("/auth/token", {
    client_id: CLIENT_ID,
    client_secret: await clientSecret(CLIENT_ID),
    code,
    grant_type: "authorization_code",
  });
  const refreshToken = answer.data?.["refresh_token"];
  if (answer.status !== 200 || typeof refreshToken !== "string" || refreshToken === "") {
    console.error(
      `[apple-auth] the code was refused: ${answer.status} ${String(answer.data?.["error"] ?? "")}`,
    );
    return json(400, { error: "apple_refused" });
  }
  // The token is kept only on the account of the Apple ID it belongs to:
  // deleting an account must not end someone else's authorization.
  const sub = tokenSubject(answer.data?.["id_token"]);
  const own = (user.identities ?? []).some(
    (i) => i.provider === "apple" && sub !== null && (i.identity_data?.sub === sub || i.id === sub),
  );
  if (!own) return json(403, { error: "not_this_account" });

  await rpc("apple_token_save", {
    p_user_id: user.id,
    p_client_id: CLIENT_ID,
    p_refresh_token: refreshToken,
  });
  return json(200, { ok: true });
}

/* ---------------- revoke ---------------- */

type Revocation = { id: number; client_id: string; refresh_token: string };

async function revokeQueue() {
  const report = { revoked: 0, failed: 0, skipped: null as string | null };
  if (!configured) {
    // The queue keeps the tokens; they are revoked once the secrets are set.
    report.skipped = "no APPLE_TEAM_ID, APPLE_KEY_ID or APPLE_PRIVATE_KEY";
    return report;
  }
  for (let round = 0; round < 5; round++) {
    const jobs = await rpc<Revocation[]>("apple_revocations_claim", { p_limit: 20 });
    if (!jobs.length) break;
    for (const job of jobs) {
      let ok = false;
      let error = "";
      try {
        const answer = await apple("/auth/revoke", {
          client_id: job.client_id,
          client_secret: await clientSecret(job.client_id),
          token: job.refresh_token,
          token_type_hint: "refresh_token",
        });
        // Apple answers 200 for a token that is already revoked too.
        ok = answer.status === 200;
        if (!ok) error = `${answer.status} ${String(answer.data?.["error"] ?? "")}`.trim();
      } catch (e) {
        error = String(e).slice(0, 300);
      }
      await rpc("apple_revocations_mark", { p_id: job.id, p_ok: ok, p_error: ok ? null : error });
      if (ok) report.revoked++;
      else report.failed++;
    }
  }
  return report;
}

async function cronSecret(): Promise<string | null> {
  const rows = (await db("apple_settings?select=cron_secret&id=eq.true")) as {
    cron_secret: string;
  }[];
  return rows[0]?.cron_secret ?? null;
}

deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method not allowed" });
  const route = new URL(req.url).pathname.split("/").filter(Boolean).pop();
  try {
    if (route === "store") return await store(req);
    if (route === "revoke") {
      const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
      const secret = req.headers.get("x-cron-secret");
      const trusted =
        (!!SERVICE_KEY && bearer === SERVICE_KEY) || (!!secret && secret === (await cronSecret()));
      if (!trusted) return json(401, { error: "unauthorized" });
      return json(200, await revokeQueue());
    }
    return json(404, { error: "not found" });
  } catch (e) {
    // Never the token or the code: the message of a failed request only.
    console.error(
      `[apple-auth] ${route ?? ""} failed: ${e instanceof Error ? e.message.slice(0, 300) : "error"}`,
    );
    return json(500, { error: "failed" });
  }
});
