// Apple Push Notification service for the native iOS app (docs/push.md,
// «Приложение iOS»): the provider token and one request per device. Web Crypto
// and fetch only — the same in Deno (Supabase) and in Node (the tests,
// e2e/support/apns.test.mjs). Nothing here reads the environment or the
// database: push-notify gives the key and the device, and keeps the answer.
//
// The protocol: POST https://api.push.apple.com/3/device/<token> over HTTP/2
// (fetch negotiates it), «authorization: bearer <JWT>» — the JWT is signed
// with the team's .p8 key (ES256) and names the key (kid) and the team (iss).
// Apple wants the same token reused: it is made once and kept for 40 minutes
// (it lives 60; a new one more often than every 20 minutes is refused).

export type ApnsConfig = {
  /** The text of the .p8 file (PKCS#8, with or without the BEGIN / END lines). */
  keyP8: string;
  /** The key's ID, 10 characters (Apple Developer → Keys). */
  keyId: string;
  /** The Team ID, 10 characters. */
  teamId: string;
  /** The app's bundle id. */
  topic: string;
};

export const APNS_TOPIC = "com.tourricon.app";

export const APNS_HOSTS = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
} as const;
export type ApnsEnvironment = keyof typeof APNS_HOSTS;

/** The secrets of the function, or null when one is missing: the sender is «not configured». */
export function apnsConfig(env: (name: string) => string): ApnsConfig | null {
  const keyP8 = env("APNS_KEY_P8").trim();
  const keyId = env("APNS_KEY_ID").trim();
  const teamId = env("APNS_TEAM_ID").trim();
  if (!keyP8 || !keyId || !teamId) return null;
  return { keyP8, keyId, teamId, topic: env("APNS_TOPIC").trim() || APNS_TOPIC };
}

export const b64url = (bytes: Uint8Array): string => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
export const b64urlText = (text: string) => b64url(new TextEncoder().encode(text));

/** The bytes of a .p8 file: the base64 between the PEM lines (a secret pasted on one line keeps «\n» as two characters). */
export function p8Bytes(p8: string): Uint8Array<ArrayBuffer> {
  const base64 = p8
    .replace(/\\n/g, "\n")
    .replace(/-----[A-Z ]+-----/g, "")
    .replace(/\s+/g, "");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** The provider token: header {alg, kid}, claims {iss, iat}, signature r‖s (64 bytes). */
export async function apnsJwt(config: ApnsConfig, nowSec: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "pkcs8",
    p8Bytes(config.keyP8),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const head = b64urlText(JSON.stringify({ alg: "ES256", kid: config.keyId }));
  const claims = b64urlText(JSON.stringify({ iss: config.teamId, iat: Math.floor(nowSec) }));
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(`${head}.${claims}`),
  );
  return `${head}.${claims}.${b64url(new Uint8Array(signature))}`;
}

const JWT_KEEP_SEC = 40 * 60;

/** One provider token for many requests: made on the first call, again after 40 minutes. */
export function apnsAuth(config: ApnsConfig, now: () => number = () => Date.now() / 1000) {
  let kept: { jwt: string; at: number } | null = null;
  return async (): Promise<string> => {
    const t = now();
    if (!kept || t - kept.at >= JWT_KEEP_SEC) kept = { jwt: await apnsJwt(config, t), at: t };
    return kept.jwt;
  };
}

/** What the outbox row carries for the route (push_notifications.data). */
export type ApnsData = {
  booking_id?: string | null;
  to_role?: string | null;
  slug?: string | null;
  departure_id?: string | null;
  /** Experience events: the event's kind (battle_… — the battle). */
  event?: string | null;
};

/**
 * The screen the app opens on a tap (App/Routes.swift). «web» — no screen of
 * its own: the app shows the payload's «path» as a page of the site.
 */
export type ApnsRoute =
  | { name: "booking"; booking_id: string }
  | { name: "organizer_booking"; booking_id: string }
  | { name: "chat"; booking_id: string; role: "tourist" | "organizer" }
  | { name: "tour"; slug: string; departure_id?: string }
  | { name: "xp" }
  | { name: "battle" }
  | { name: "settings" }
  | { name: "web" };

export function apnsRoute(kind: string, data: ApnsData): ApnsRoute {
  const booking = data.booking_id || null;
  switch (kind) {
    case "booking_new":
      return booking ? { name: "organizer_booking", booking_id: booking } : { name: "web" };
    case "booking_accepted":
    case "booking_rejected":
    case "booking_cancelled":
    case "trip_reminder":
      return booking ? { name: "booking", booking_id: booking } : { name: "web" };
    case "chat_message":
      return booking
        ? {
            name: "chat",
            booking_id: booking,
            role: data.to_role === "organizer" ? "organizer" : "tourist",
          }
        : { name: "web" };
    case "seat_free":
      return data.slug
        ? {
            name: "tour",
            slug: data.slug,
            ...(data.departure_id ? { departure_id: data.departure_id } : {}),
          }
        : { name: "web" };
    case "xp": {
      const event = data.event ?? "";
      return event.startsWith("battle_") || event === "season_result"
        ? { name: "battle" }
        : { name: "xp" };
    }
    case "test":
      return { name: "settings" };
    default:
      return { name: "web" };
  }
}

/**
 * Notifications of one conversation or one booking fold together in the tray.
 * On Android a new one takes the place of the last with the same thread
 * (noticeThread in fcm.ts).
 */
export function apnsThread(
  kind: string,
  route: ApnsRoute,
  data: Record<string, unknown> = {},
): string {
  switch (route.name) {
    case "chat":
      return `chat:${route.booking_id}`;
    case "booking":
    case "organizer_booking":
      return `booking:${route.booking_id}`;
    case "tour":
      return `tour:${route.slug}`;
    case "web":
      return kind === "hotel_request_status" && typeof data["request_id"] === "string"
        ? `stay:${data["request_id"]}`
        : kind;
    default:
      return route.name;
  }
}

export type ApnsMessage = {
  /** push_notifications.id */
  id: string;
  kind: string;
  title: string;
  body: string;
  /** The page of the site in the device's language (/en/account/bookings). */
  path: string;
  data: ApnsData;
  /** How long Apple keeps it for a phone that is offline, seconds. */
  ttl: number;
  /** true — now (bookings, chat); false — when the phone finds it convenient. */
  urgent: boolean;
};

export type ApnsRequest = { url: string; headers: Record<string, string>; body: string };

/** The largest payload Apple takes for an alert. */
const MAX_PAYLOAD = 4096;
const bytes = (text: string) => new TextEncoder().encode(text).length;

export function buildApnsRequest(
  config: ApnsConfig,
  jwt: string,
  device: { token: string; environment: string },
  message: ApnsMessage,
  nowSec: number,
): ApnsRequest {
  if (!/^[0-9a-f]{64,200}$/.test(device.token)) throw new Error("bad device token");
  const host = device.environment === "sandbox" ? APNS_HOSTS.sandbox : APNS_HOSTS.production;
  const route = apnsRoute(message.kind, message.data);
  const payload = (text: string) =>
    JSON.stringify({
      aps: {
        alert: { title: message.title, body: text },
        sound: "default",
        "thread-id": apnsThread(message.kind, route, message.data),
      },
      id: message.id,
      kind: message.kind,
      route,
      path: message.path,
    });
  let body = payload(message.body);
  // Never in practice (the texts are a line long); a tour's title of any length must not lose the notification.
  for (let text = message.body; bytes(body) > MAX_PAYLOAD && text.length > 1;) {
    text = text.slice(0, Math.floor(text.length / 2));
    body = payload(`${text}…`);
  }
  const headers: Record<string, string> = {
    authorization: `bearer ${jwt}`,
    "apns-topic": config.topic,
    "apns-push-type": "alert",
    "apns-priority": message.urgent ? "10" : "5",
    "apns-expiration": String(Math.floor(nowSec) + Math.max(0, Math.floor(message.ttl))),
    "content-type": "application/json",
  };
  // A new message of the same chat replaces the last one, as the browsers' tag does.
  if (route.name === "chat") headers["apns-collapse-id"] = `chat:${route.booking_id}`;
  return { url: `${host}/3/device/${device.token}`, headers, body };
}

/**
 * What Apple's answer means:
 * - ok — delivered to Apple;
 * - gone — the token is dead or not this app's: the device is removed;
 * - provider — our key, team or topic is refused: no device is at fault, the
 *   run stops sending to Apple and says so (push_apns_report);
 * - failed — anything else (429, 5xx, no answer): counted, tried again.
 */
export type ApnsVerdict = "ok" | "gone" | "provider" | "failed";

const PROVIDER_REASONS = new Set([
  "BadCertificate",
  "BadCertificateEnvironment",
  "BadTopic",
  "ExpiredProviderToken",
  "Forbidden",
  "InvalidProviderToken",
  "MissingProviderToken",
  "MissingTopic",
  "TopicDisallowed",
  "TooManyProviderTokenUpdates",
]);

export function apnsVerdict(status: number, reason: string | null): ApnsVerdict {
  if (status >= 200 && status < 300) return "ok";
  if (status === 410) return "gone";
  if (status === 400 && (reason === "BadDeviceToken" || reason === "DeviceTokenNotForTopic")) {
    return "gone";
  }
  if (status === 403 || (reason !== null && PROVIDER_REASONS.has(reason))) return "provider";
  return "failed";
}

export type ApnsAnswer = { status: number; reason: string | null; error: string | null };

/** One device: Apple's status and «reason»; status 0 when it did not answer. */
export async function sendApns(
  request: ApnsRequest,
  timeoutMs: number,
  fetcher: typeof fetch = fetch,
): Promise<ApnsAnswer> {
  try {
    const res = await fetcher(request.url, {
      method: "POST",
      headers: request.headers,
      body: request.body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text().catch(() => "");
    if (res.status >= 200 && res.status < 300)
      return { status: res.status, reason: null, error: null };
    let reason: string | null = null;
    try {
      const parsed = JSON.parse(text) as { reason?: unknown };
      if (typeof parsed.reason === "string") reason = parsed.reason.slice(0, 60);
    } catch {
      // Not JSON: a proxy's page, an empty body.
    }
    return { status: res.status, reason, error: `apns ${res.status} ${reason ?? ""}`.trim() };
  } catch (e) {
    return {
      status: 0,
      reason: null,
      error: `apns: ${String(e instanceof Error ? e.message : e).slice(0, 180)}`,
    };
  }
}
