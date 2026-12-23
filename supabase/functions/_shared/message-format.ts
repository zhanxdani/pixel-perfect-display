// What the bot's messages of «Снаряжение» and «Отели» (telegram-notify/shop.ts,
// hotels.ts) and the letters of «Отели» (booking-emails/hotels.ts) share.

export type Lang = "ru" | "en" | "ky";

/** The site's address without the slash at its end. */
export const base = (siteUrl: string) => siteUrl.replace(/\/+$/, "");
/** Russian pages have no prefix: /shop, /en/shop, /ky/shop. */
export const prefix = (lang: Lang) => (lang === "ru" ? "" : `/${lang}`);
export const money = (n: number | null | undefined) =>
  String(Math.round(Number(n ?? 0))).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

/** Digits for wa.me (as wa_digits() in the database); null — not a phone number. */
export function waDigits(value: string | null | undefined): string | null {
  const d = (value ?? "").replace(/\D/g, "");
  if (/^0\d{9}$/.test(d)) return `996${d.slice(1)}`;
  if (/^\d{9}$/.test(d)) return `996${d}`;
  if (/^\d{10,15}$/.test(d)) return d;
  return null;
}
