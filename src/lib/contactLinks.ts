/**
 * «Написать в WhatsApp» and the organizer's links (docs/whatsapp-button.md).
 * The same rules as the database: wa_digits() and the organizer_profiles
 * *_format checks (supabase/migrations/20261119120000_cc_whatsapp_links.sql).
 */

/**
 * A number as wa.me wants it: digits with the country code. A Kyrgyz number
 * without it (0555 123 456, 555 123 456) gets 996. null — not a phone number.
 */
export function waDigits(value: string | null | undefined): string | null {
  const d = (value ?? "").replace(/\D/g, "");
  if (/^0\d{9}$/.test(d)) return `996${d.slice(1)}`;
  if (/^\d{9}$/.test(d)) return `996${d}`;
  if (/^\d{10,15}$/.test(d)) return d;
  return null;
}

/** «+996 555 123 456» for a 996 number, «+<digits>» for others. */
export function formatWa(digits: string): string {
  const m = /^996(\d{3})(\d{3})(\d{3})$/.exec(digits);
  return m ? `+996 ${m[1]} ${m[2]} ${m[3]}` : `+${digits}`;
}

/** The wa.me link with a ready message. */
export function waLink(digits: string, text?: string): string {
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

const INSTAGRAM_RE = /^[A-Za-z0-9._]{1,30}$/;
const TIKTOK_RE = /^[A-Za-z0-9._]{2,24}$/;
const FACEBOOK_RE = /^https:\/\/(www\.|m\.)?(facebook|fb)\.com\/\S+$/;
const WEBSITE_RE = /^https?:\/\/[^\s/?#]+\.\S+$/;

/** A username from «@name», «name» or a profile link; trailing «/» and «?…» go. */
function handle(value: string, hosts: RegExp): string {
  return value
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(hosts, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "");
}

/** Each returns the stored form, "" for an empty field, null when it is not valid. */
export function normalizeInstagram(value: string): string | null {
  if (!value.trim()) return "";
  const h = handle(value, /^(www\.)?(instagram\.com|instagr\.am)\//i);
  return INSTAGRAM_RE.test(h) ? h : null;
}

export function normalizeTiktok(value: string): string | null {
  if (!value.trim()) return "";
  const h = handle(value, /^(www\.|m\.)?tiktok\.com\//i);
  return TIKTOK_RE.test(h) ? h : null;
}

export function normalizeFacebook(value: string): string | null {
  const v = value.trim();
  if (!v) return "";
  let url: string;
  if (/^(https?:\/\/)?(www\.|m\.)?(facebook|fb)\.com\//i.test(v)) {
    url = `https://${v.replace(/^https?:\/\//i, "")}`;
  } else {
    const h = v.replace(/^@/, "");
    if (!/^[A-Za-z0-9.]{2,80}$/.test(h)) return null;
    url = `https://www.facebook.com/${h}`;
  }
  return FACEBOOK_RE.test(url) && url.length <= 200 ? url : null;
}

export function normalizeWebsite(value: string): string | null {
  const v = value.trim();
  if (!v) return "";
  const url = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  return WEBSITE_RE.test(url) && url.length <= 200 ? url : null;
}

export const instagramUrl = (h: string) => `https://www.instagram.com/${h}/`;
export const tiktokUrl = (h: string) => `https://www.tiktok.com/@${h}`;

/** «nurbol-tour.kg» for a link's text. */
export function siteLabel(url: string): string {
  return url
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/$/, "");
}
