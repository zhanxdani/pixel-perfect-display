// The eSIM installation data at rest (docs/extra.md, «eSIM Travel»; rule 11
// of TransitPay's guide): AES-256-GCM with the secret ESIM_DATA_KEY (32 bytes
// in base64). The order id is the additional data, so a ciphertext only opens
// for its own order. The database stores the ciphertext and the IV only.

export type SealedInstallation = { ciphertext: string; iv: string; key_version: number };

export const KEY_VERSION = 1;

const enc = new TextEncoder();
const dec = new TextDecoder();

const toBase64 = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};

const fromBase64 = (b64: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function importKey(keyBase64: string): Promise<CryptoKey> {
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = fromBase64(keyBase64.trim());
  } catch {
    throw new Error("ESIM_DATA_KEY is not base64");
  }
  if (raw.length !== 32) throw new Error("ESIM_DATA_KEY must be 32 bytes in base64");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** Whether the key can be used (checked before any order is read). */
export async function dataKeyOk(keyBase64: string | undefined): Promise<boolean> {
  if (!keyBase64) return false;
  try {
    await importKey(keyBase64);
    return true;
  } catch {
    return false;
  }
}

export async function sealInstallation(
  keyBase64: string,
  orderId: string,
  data: unknown,
): Promise<SealedInstallation> {
  const key = await importKey(keyBase64);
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
  keyBase64: string,
  orderId: string,
  sealed: SealedInstallation,
): Promise<T> {
  if (sealed.key_version !== KEY_VERSION)
    throw new Error(`unknown key version ${sealed.key_version}`);
  const key = await importKey(keyBase64);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(sealed.iv), additionalData: enc.encode(orderId) },
    key,
    fromBase64(sealed.ciphertext),
  );
  return JSON.parse(dec.decode(plain)) as T;
}
