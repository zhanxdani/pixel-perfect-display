// Telegram Mini Apps (docs/telegram-mini-app.md): the launch data Telegram
// hands the page (`initData`) and its signature. WebCrypto only, so the same
// file runs on Supabase (Deno) and in the e2e stand-in (Node): no npm dependency.
//
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
//   data_check_string = every field but `hash`, as key=value, sorted by key, joined with \n
//   secret_key        = HMAC_SHA256(key: "WebAppData", message: <bot token>)
//   hash              = hex(HMAC_SHA256(key: secret_key, message: data_check_string))

import { timingSafeEqual } from "./oidc.ts";

export type WebAppUser = {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
  /** The person let the bot write to them: the private chat's id is the user's id. */
  allows_write_to_pm?: boolean;
};

export type WebAppInitData = {
  user: WebAppUser;
  /** Unix seconds: when Telegram opened the Mini App. */
  authDate: number;
  startParam: string | null;
};

// A plain field, not a parameter property: Node's type stripping (the e2e stand-in) has no support for those.
export class InitDataError extends Error {
  code: "malformed" | "signature" | "expired";
  constructor(code: "malformed" | "signature" | "expired") {
    super(code);
    this.code = code;
  }
}

const enc = new TextEncoder();
const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function hmac(key: BufferSource, message: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return crypto.subtle.sign("HMAC", k, enc.encode(message));
}

/** The hash Telegram would put on these fields for this bot (the tests sign their own launch data with it). */
export async function signInitData(fields: Record<string, string>, botToken: string) {
  const check = Object.keys(fields)
    .filter((k) => k !== "hash")
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");
  const secret = await hmac(enc.encode("WebAppData"), botToken);
  return hex(await hmac(secret, check));
}

/** A day: a Mini App left open in the background still signs in when it comes back. */
export const INIT_DATA_MAX_AGE_SECONDS = 24 * 60 * 60;

/**
 * Checks the signature and the age of `initData` (the query string Telegram
 * passes as tgWebAppData) and returns who opened the Mini App. Throws
 * InitDataError; nothing of the data is in the error.
 */
export async function verifyInitData(
  raw: string,
  botToken: string,
  options: { maxAgeSeconds?: number; now?: number } = {},
): Promise<WebAppInitData> {
  if (!raw || raw.length > 8192 || !botToken) throw new InitDataError("malformed");
  const fields: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(raw)) fields[k] = v;
  const hash = fields["hash"] ?? "";
  if (!/^[0-9a-f]{64}$/i.test(hash)) throw new InitDataError("malformed");
  const expected = await signInitData(fields, botToken);
  if (!timingSafeEqual(expected, hash.toLowerCase())) throw new InitDataError("signature");

  const authDate = Number(fields["auth_date"]);
  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (!Number.isInteger(authDate) || authDate <= 0 || authDate > now + 300) {
    throw new InitDataError("malformed");
  }
  if (now - authDate > (options.maxAgeSeconds ?? INIT_DATA_MAX_AGE_SECONDS)) {
    throw new InitDataError("expired");
  }

  let user: WebAppUser;
  try {
    user = JSON.parse(fields["user"] ?? "") as WebAppUser;
  } catch {
    throw new InitDataError("malformed");
  }
  if (!user || typeof user !== "object" || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new InitDataError("malformed");
  }
  return { user, authDate, startParam: fields["start_param"] || null };
}
