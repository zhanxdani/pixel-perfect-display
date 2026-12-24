// The one-time code of the sign-in by a message (docs/whatsapp.md, «Вход сообщением»).

/** Crockford base32: no I, L, O, U — nothing to confuse when typed by hand. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** «TR-7KQ4-M2XD»: eight symbols, 40 bits, every value equally likely (256 % 32 = 0). */
export function newMessageCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let s = "";
  for (const b of bytes) s += ALPHABET[b & 31];
  return `TR-${s.slice(0, 4)}-${s.slice(4)}`;
}

/**
 * The eight symbols as the database hashes them: upper case, O→0, I/L→1, no
 * dashes or spaces. «TR» goes only as the prefix: the eight may begin with it too.
 */
export function normalizeCode(raw: string): string | null {
  const s = raw
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/^TR(?=.{8}$)/, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (s.length !== 8) return null;
  for (const c of s) if (!ALPHABET.includes(c)) return null;
  return s;
}

/** The code anywhere in a message the person may have edited: the first TR-XXXX-XXXX that is one. */
export function extractCode(text: string): string | null {
  const re = /TR[\s-]*([0-9A-Z]{4})[\s-]*([0-9A-Z]{4})(?![0-9A-Z])/gi;
  for (const m of text.matchAll(re)) {
    const code = normalizeCode(`${m[1]}${m[2]}`);
    if (code) return code;
  }
  return null;
}
