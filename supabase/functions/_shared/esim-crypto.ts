// The eSIM installation data at rest (docs/extra.md, «eSIM Travel»; rule 11
// of TransitPay's guide): AES-256-GCM. The 256-bit key is SHA-256 of the
// secret ESIM_DATA_KEY — any random string of at least 32 characters, such as
// Lovable's secret generator makes. The order id is the additional data, so a
// ciphertext only opens for its own order. The database stores the ciphertext
// and the IV only.

export type SealedInstallation = { ciphertext: string; iv: string; key_version: number };

export const KEY_VERSION = 1;

/** Shorter secrets are refused: the key must not be guessable. */
export const MIN_SECRET_LENGTH = 32;

const enc = new TextEncoder();
const dec = new TextDecoder();

const toBase64 = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};

const fromBase64 = (b64: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function importKey(secret: string): Promise<CryptoKey> {
  const text = secret.trim();
  if (text.length < MIN_SECRET_LENGTH) {
    throw new Error(`ESIM_DATA_KEY must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(`tourricon-esim-data-key:${text}`));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** Whether the key can be used (checked before any order is read). */
export async function dataKeyOk(secret: string | undefined): Promise<boolean> {
  if (!secret) return false;
  try {
    await importKey(secret);
    return true;
  } catch {
    return false;
  }
}

export async function sealInstallation(
  secret: string,
  orderId: string,
  data: unknown,
): Promise<SealedInstallation> {
  const key = await importKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode(orderId) },
    key,
    enc.encode(JSON.stringify(data)),
  );
  return {
    ciphertext: toBase64(new Uint8Array(sealed)),
    iv: toBase64(iv),
    key_version: KEY_VERSION,
  };
}

export async function openInstallation<T>(
  secret: string,
  orderId: string,
  sealed: SealedInstallation,
): Promise<T> {
  if (sealed.key_version !== KEY_VERSION)
    throw new Error(`unknown key version ${sealed.key_version}`);
  const key = await importKey(secret);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(sealed.iv), additionalData: enc.encode(orderId) },
    key,
    fromBase64(sealed.ciphertext),
  );
  return JSON.parse(dec.decode(plain)) as T;
}
