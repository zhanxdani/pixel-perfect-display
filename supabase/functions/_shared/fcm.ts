// Firebase Cloud Messaging for the native Android app (docs/push.md,
// «Приложение Android»): the access token and one request per phone. Web
// Crypto and fetch only, as in apns.ts beside it — the same in Deno (Supabase)
// and in Node (the tests, e2e/support/fcm.test.mjs). Nothing here reads the
// environment or the database: push-notify gives the key and the phone, and
// keeps the answer.
//
// The protocol: the key of a service account signs a JWT (RS256), Google
// changes it for an access token that lives an hour, and the token goes with
// POST https://fcm.googleapis.com/v1/projects/<project>/messages:send. The
// phone is named by its Firebase installation ID («fid»; the old registration
// token is deprecated).

import { apnsRoute, apnsThread, b64url, b64urlText, p8Bytes, type ApnsMessage } from "./apns.ts";

/** What the sender needs of the service account's JSON file. */
export type FcmConfig = { projectId: string; clientEmail: string; privateKey: string };

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

/**
 * The secret FCM_SERVICE_ACCOUNT (the text of the JSON file), or null when it
 * is not set: the sender is «not configured». A text that is not such a file
 * gives an empty config, and fcmAuth says so.
 */
export function fcmConfig(env: (name: string) => string): FcmConfig | null {
  const text = env("FCM_SERVICE_ACCOUNT").trim();
  if (!text) return null;
  let file: Record<string, unknown> = {};
  try {
    file = Object(JSON.parse(text)) as Record<string, unknown>;
  } catch {
    // Not JSON: every field stays empty.
  }
  const field = (name: string) => (typeof file[name] === "string" ? (file[name] as string) : "");
  return {
    projectId: field("project_id"),
    clientEmail: field("client_email"),
    privateKey: field("private_key"),
  };
}

/** The signed request for an access token: RS256, for an hour. */
export async function fcmJwt(config: FcmConfig, nowSec: number): Promise<string> {
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("pkcs8", p8Bytes(config.privateKey), algorithm, false, [
    "sign",
  ]);
  const iat = Math.floor(nowSec);
  const head = b64urlText(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64urlText(
    JSON.stringify({
      iss: config.clientEmail,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat,
      exp: iat + 3600,
    }),
  );
  const signature = await crypto.subtle.sign(
    algorithm.name,
    key,
    new TextEncoder().encode(`${head}.${claims}`),
  );
  return `${head}.${claims}.${b64url(new Uint8Array(signature))}`;
}

/**
 * The key itself is no good: not a key, or Google refused it. Asking again
 * changes nothing. Any other failure to get a token (no answer, 429, 503) is
 * Google's, and passes.
 */
export class FcmKeyError extends Error {}

/**
 * One access token for many requests: asked for on the first call and again
 * five minutes before it ends. Throws when Google does not give one:
 * FcmKeyError when it is about the key.
 */
export function fcmAuth(
  config: FcmConfig,
  timeoutMs: number,
  fetcher: typeof fetch = fetch,
  now: () => number = () => Date.now() / 1000,
) {
  let kept: { token: string; until: number } | null = null;
  return async (): Promise<string> => {
    const t = now();
    if (kept && t < kept.until) return kept.token;
    if (!config.projectId || !config.clientEmail || !config.privateKey) {
      throw new FcmKeyError("FCM_SERVICE_ACCOUNT is not the JSON file of a service account");
    }
    const assertion = await fcmJwt(config, t).catch((e: unknown) => {
      throw new FcmKeyError(String(e instanceof Error ? e.message : e));
    });
    const res = await fetcher(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const answer = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };
    if (!res.ok || !answer.access_token) {
      // «invalid_grant Invalid JWT Signature.»: the key is revoked or not whole.
      const why = [answer.error, answer.error_description].filter(Boolean).join(" ");
      const said = `token ${res.status} ${why}`.trim();
      const refused = res.status >= 400 && res.status < 500 && ![408, 429].includes(res.status);
      throw refused ? new FcmKeyError(said) : new Error(said);
    }
    kept = { token: answer.access_token, until: t + (answer.expires_in ?? 3600) - 300 };
    return kept.token;
  };
}

export type FcmRequest = { url: string; headers: Record<string, string>; body: string };

/** The largest «data» Google takes: its keys and values together. */
const MAX_DATA = 4096;
const size = (data: Record<string, string>) =>
  Object.entries(data).reduce((n, [k, v]) => n + new TextEncoder().encode(k + v).length, 0);

/**
 * On Android a new notice takes the place of the last with the same thread, so
 * two things of the experience, a league and an achievement, need two of them.
 * The iPhone folds them into one stack: its thread stays «xp».
 */
function noticeThread(message: ApnsMessage, route: ReturnType<typeof apnsRoute>): string {
  const thread = apnsThread(message.kind, route, message.data);
  return message.kind === "xp" ? `${thread}:${message.id}` : thread;
}

/**
 * «data» only: the app shows the notification itself (its channel, nothing
 * over the chat that is open), and every value is a string. The names are the
 * app's (features/chats/Notices.kt).
 */
export function buildFcmRequest(
  config: FcmConfig,
  accessToken: string,
  device: { token: string },
  message: ApnsMessage,
): FcmRequest {
  const route = apnsRoute(message.kind, message.data);
  const data = {
    id: message.id,
    kind: message.kind,
    title: message.title,
    body: message.body,
    thread: noticeThread(message, route),
    route: JSON.stringify(route),
    path: message.path,
  };
  // Never in practice, as in buildApnsRequest: a tour's title of any length must not lose the notification.
  for (let text = message.body; size(data) > MAX_DATA && text.length > 1;) {
    text = text.slice(0, Math.floor(text.length / 2));
    data.body = `${text}…`;
  }
  return {
    url: `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}/messages:send`,
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        fid: device.token,
        data,
        // HIGH wakes a phone that lies still. No collapse_key: a phone that is
        // off keeps at most four of them, and the app replaces by «thread».
        android: {
          priority: message.urgent ? "HIGH" : "NORMAL",
          ttl: `${Math.max(0, Math.floor(message.ttl))}s`,
        },
      },
    }),
  };
}

/** What Google's answer means; the words are ApnsVerdict's (apns.ts). */
export type FcmVerdict = "ok" | "gone" | "provider" | "failed";

export function fcmVerdict(status: number, reason: string | null): FcmVerdict {
  if (status >= 200 && status < 300) return "ok";
  if (reason === "UNREGISTERED" || reason === "SENDER_ID_MISMATCH") return "gone";
  if (status === 401 || status === 403) return "provider";
  return "failed";
}

export type FcmAnswer = { status: number; reason: string | null; error: string | null };

/** One phone: Google's status and its errorCode; status 0 when it did not answer. */
export async function sendFcm(
  request: FcmRequest,
  timeoutMs: number,
  fetcher: typeof fetch = fetch,
): Promise<FcmAnswer> {
  try {
    const res = await fetcher(request.url, {
      method: "POST",
      headers: request.headers,
      body: request.body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text().catch(() => "");
    if (res.ok) return { status: res.status, reason: null, error: null };
    let reason: string | null = null;
    try {
      const { error } = JSON.parse(text) as {
        error?: { status?: string; details?: { errorCode?: string }[] };
      };
      // The code of FCM itself is in the details; «status» is Google's general one.
      reason =
        error?.details?.find((d) => typeof d.errorCode === "string")?.errorCode ??
        error?.status ??
        null;
    } catch {
      // Not JSON: a proxy's page, an empty body.
    }
    return {
      status: res.status,
      reason: reason?.slice(0, 60) ?? null,
      error: `fcm ${res.status} ${reason?.slice(0, 60) ?? ""}`.trim(),
    };
  } catch (e) {
    return {
      status: 0,
      reason: null,
      error: `fcm: ${String(e instanceof Error ? e.message : e).slice(0, 180)}`,
    };
  }
}
