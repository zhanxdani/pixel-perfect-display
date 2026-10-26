/**
 * Site languages (docs/i18n.md). Russian lives at the old URLs, English
 * under /en. The language of a page comes from its path, so it is known on
 * the server too. Kyrgyz ('ky') is ready in the database; adding it here is a
 * dictionary (src/i18n/ky.ts), an entry in DICTIONARIES and PREFIXES.
 */
import { useRouterState } from "@tanstack/react-router";
import en from "@/i18n/en";
import ru from "@/i18n/ru";
import type { Lang } from "@/types/i18n";

export type { Lang } from "@/types/i18n";

/** ru.ts with plain strings instead of literal types: the shape every dictionary has. */
type Widen<T> = T extends string
  ? string
  : T extends readonly (infer U)[]
    ? readonly Widen<U>[]
    : { readonly [K in keyof T]: Widen<T[K]> };
export type Dict = Widen<typeof ru>;

/** Languages the site has pages for. */
export const SITE_LANGS = ["ru", "en"] as const satisfies readonly Lang[];
export type SiteLang = (typeof SITE_LANGS)[number];

const DICTIONARIES: Record<SiteLang, Dict> = { ru, en };
/** URL prefix of each language ('' — no prefix). */
const PREFIXES: Record<SiteLang, string> = { ru: "", en: "/en" };

/** The language of a path: /en and /en/… are English, everything else Russian. */
export function langFromPath(pathname: string): SiteLang {
  return pathname === "/en" || pathname.startsWith("/en/") ? "en" : "ru";
}

/** The path without its language prefix: /en/tours → /tours, /en → /. */
export function stripLang(pathname: string): string {
  const lang = langFromPath(pathname);
  if (lang === "ru") return pathname;
  return pathname.slice(PREFIXES[lang].length) || "/";
}

/** A site path in a language: localePath("en", "/tours") → /en/tours, ("en", "/") → /en. */
export function localePath(lang: SiteLang, path: string): string {
  const prefix = PREFIXES[lang];
  if (!prefix) return path;
  return path === "/" ? prefix : `${prefix}${path}`;
}

/** The home page in any language. */
export const isHomePath = (pathname: string) => stripLang(pathname) === "/";

/**
 * Pages that have an English version: every public page, sign-in and the
 * traveller's cabinet. The language switch keeps you on the same page.
 */
const ENGLISH_PAGES = [
  /^\/$/,
  /^\/tours\/?$/,
  /^\/tours\/[^/]+\/?$/,
  /^\/organizers\/[^/]+\/?$/,
  /^\/contests\/?$/,
  /^\/contests\/[^/]+\/?$/,
  /^\/contests\/[^/]+\/submit\/?$/,
  /^\/contests\/[^/]+\/entries\/[^/]+\/?$/,
  /^\/unsubscribe\/contests\/?$/,
  /^\/(login|register|forgot-password|reset-password)\/?$/,
  /^\/(about|for-organizers|terms|privacy)\/?$/,
  /^\/account(\/(bookings|completed|reviews|contests|profile))?\/?$/,
];
export const hasEnglishPage = (path: string) => ENGLISH_PAGES.some((re) => re.test(path));

/** The tour operator's cabinet and the admin panel are in Russian only: no language switch there. */
export const isRussianOnly = (path: string) => /^\/(organizer|admin)(\/|$)/.test(path);

export function useLang(): SiteLang {
  return useRouterState({ select: (s) => langFromPath(s.location.pathname) });
}

export function dictionary(lang: SiteLang): Dict {
  return DICTIONARIES[lang];
}

/** The UI texts of the current page's language. */
export function useT(): Dict {
  return DICTIONARIES[useLang()];
}

/* ---------------- Formatting ---------------- */

export const LOCALES: Record<SiteLang, string> = { ru: "ru-RU", en: "en-US" };

/**
 * A count with its word: count("en", 3, UNITS.tour) → "3 tours",
 * count("ru", 3, UNITS.tour) → "3 тура".
 */
export function count(lang: SiteLang, n: number, unit: Unit): string {
  return `${n} ${pluralWord(lang, n, unit)}`;
}

export function pluralWord(lang: SiteLang, n: number, unit: Unit): string {
  if (lang === "en") return n === 1 ? unit.en[0] : unit.en[1];
  const [one, few, many] = unit.ru;
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

type Unit = { ru: readonly [string, string, string]; en: readonly [string, string] };

export const UNITS = {
  tour: { ru: ["тур", "тура", "туров"], en: ["tour", "tours"] },
  day: { ru: ["день", "дня", "дней"], en: ["day", "days"] },
  hour: { ru: ["час", "часа", "часов"], en: ["hour", "hours"] },
} as const satisfies Record<string, Unit>;

/** 72 → «3 дня» / "3 days", 9 → «9 часов» / "9 hours". */
export function formatDurationIn(lang: SiteLang, hours: number): string {
  if (hours >= 24 && hours % 24 === 0) return count(lang, hours / 24, UNITS.day);
  return count(lang, hours, UNITS.hour);
}

/** 18500 → «18 500» / "18,500". */
export function formatNumberIn(lang: SiteLang, n: number): string {
  return new Intl.NumberFormat(LOCALES[lang]).format(n);
}

/** A rating, at least one decimal: 4.5 → «4,5» / "4.5". */
export function formatRatingIn(lang: SiteLang, rating: number): string {
  return rating.toLocaleString(LOCALES[lang], { minimumFractionDigits: 1 });
}

/** «5 октября 2026» / "October 5, 2026". */
export function formatDateIn(lang: SiteLang, iso: string): string {
  return new Date(iso)
    .toLocaleDateString(LOCALES[lang], { day: "numeric", month: "long", year: "numeric" })
    .replace(/\s?г\.$/, "");
}
