/**
 * Site languages (docs/i18n.md). Russian lives at the old URLs, English
 * under /en, Kyrgyz under /ky. The language of a page comes from its path,
 * so it is known on the server too.
 */
import { useRouterState } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import type ru from "@/i18n/ru";
import { loadOptional, reloadForNewBuild } from "@/lib/staleBuild";
import type { FileRouteTypes } from "@/routeTree.gen";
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
export const SITE_LANGS = ["ru", "en", "ky"] as const satisfies readonly Lang[];
export type SiteLang = (typeof SITE_LANGS)[number];

export const isSiteLang = (v: unknown): v is SiteLang => SITE_LANGS.includes(v as SiteLang);

/**
 * The texts of each language, a file of its own (docs/i18n.md, «Что
 * загружается»): a visitor downloads the language of the page only. The server
 * has all three from the start (src/i18n/all.ts); the browser loads the page's
 * before it takes the page over (src/router.tsx) and another one before it
 * opens a page in it (beforeLoad of the root route).
 */
const FILES: Record<SiteLang, () => Promise<{ default: Dict }>> = {
  ru: () => import("@/i18n/ru"),
  en: () => import("@/i18n/en"),
  ky: () => import("@/i18n/ky"),
};
const loaded: Partial<Record<SiteLang, Dict>> = {};
const loading: Partial<Record<SiteLang, Promise<Dict>>> = {};
const listeners = new Set<() => void>();

export function addDictionary(lang: SiteLang, texts: Dict) {
  loaded[lang] = texts;
  for (const listener of listeners) listener();
}

/** Loads a language's texts; at once when they are here. Fails when the file cannot be read; the next call tries again. */
function loadTexts(lang: SiteLang): Promise<Dict> {
  const have = loaded[lang];
  if (have) return Promise.resolve(have);
  return (loading[lang] ??= FILES[lang]()
    .then((m) => {
      addDictionary(lang, m.default);
      return m.default;
    })
    .finally(() => {
      delete loading[lang];
    }));
}

/**
 * The texts of another language than the page's: the page lives without them
 * and a failure is the caller's — a file that did not come does not reload the
 * page (docs/deploy.md, «Старая вкладка после выкладки»).
 */
export const loadDictionary = (lang: SiteLang) => loadOptional(() => loadTexts(lang));

/**
 * What a page needs before it is drawn: the texts of its language, and on the
 * pages without a language (the cabinets, the sign-in returns) of the
 * remembered one too — they speak it in places (src/i18n/cabinet.ts). Null:
 * everything is here already. Fails only without the page's own language: the
 * places that speak the other one do with it until theirs comes.
 */
export function loadPageTexts(pathname: string, remembered: SiteLang | null) {
  const lang = langFromPath(pathname);
  const also = remembered && !hasTranslatedPage(stripLang(pathname)) ? remembered : lang;
  if (loaded[lang] && loaded[also]) return null;
  return Promise.all([
    loadTexts(lang),
    also === lang ? null : loadDictionary(also).catch(() => null),
  ]);
}

/** Seconds to the next try: a dropped request at first, then a network that is away. */
const PAUSES_S = [1, 2, 4, 8, 15];

/** The pause, or less: the network is back. */
const pause = (seconds: number) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("online", done);
      resolve();
    };
    const timer = setTimeout(done, seconds * 1000);
    window.addEventListener("online", done);
  });

/** The site answers: opening the page again gives the page, not the browser's «no connection». */
const siteAnswers = () =>
  fetch(window.location.href, { method: "HEAD", cache: "no-store" }).then(
    (r) => r.status < 500,
    () => false,
  );

/**
 * The texts of the page the server has drawn, before the browser takes it
 * over. Never fails: until they come the server's page stays and can be read;
 * a failure here would leave an empty one (React removes what it cannot take
 * over). Safari never asks again for a file that failed, and after a deploy
 * the old file is gone: then the page is opened again, no more than once in 30
 * seconds (reloadForNewBuild).
 */
export async function loadFirstPageTexts(pathname: string, remembered: SiteLang | null) {
  for (let n = 0; ; n++) {
    try {
      await loadPageTexts(pathname, remembered);
      return;
    } catch {
      if (n && (await siteAnswers()) && reloadForNewBuild()) return new Promise<never>(() => {});
      await pause(PAUSES_S[Math.min(n, PAUSES_S.length - 1)]!);
    }
  }
}

/** URL prefix of each language ('' — no prefix). */
const PREFIXES: Record<SiteLang, string> = { ru: "", en: "/en", ky: "/ky" };

/** The language of a path: /en/… is English, /ky/… Kyrgyz, everything else Russian. */
export function langFromPath(pathname: string): SiteLang {
  for (const lang of SITE_LANGS) {
    const prefix = PREFIXES[lang];
    if (prefix && (pathname === prefix || pathname.startsWith(`${prefix}/`))) return lang;
  }
  return "ru";
}

/** The path without its language prefix: /en/tours → /tours, /en → /. */
export function stripLang(pathname: string): string {
  const lang = langFromPath(pathname);
  if (lang === "ru") return pathname;
  return pathname.slice(PREFIXES[lang].length) || "/";
}

/** A site path in a language: localePath("en", "/tours") → /en/tours, ("ky", "/") → /ky. */
export function localePath(lang: SiteLang, path: string): string {
  const prefix = PREFIXES[lang];
  if (!prefix) return path;
  return path === "/" ? prefix : `${prefix}${path}`;
}

type To = FileRouteTypes["to"];
/** A route path without a language prefix: "/tours/$slug". */
type BasePath = Exclude<To, "/en" | "/ky" | `/en/${string}` | `/ky/${string}`>;
type InEveryLang<P extends string> = P extends "/"
  ? "/" | "/en" | "/ky"
  : P | `/en${P}` | `/ky${P}`;

/**
 * localePath for a typed link: routeTo(lang, "/tours/$slug") is
 * "/tours/$slug", "/en/tours/$slug" or "/ky/tours/$slug". A page without
 * translations ("/organizer") stays as it is.
 */
export function routeTo<P extends BasePath>(lang: SiteLang, path: P): Extract<InEveryLang<P>, To> {
  return (hasTranslatedPage(path) ? localePath(lang, path) : path) as Extract<InEveryLang<P>, To>;
}

/** The home page in any language. */
export const isHomePath = (pathname: string) => stripLang(pathname) === "/";

/**
 * Pages that exist in every site language: every public page, sign-in and
 * the traveller's cabinet. The language switch keeps you on the same page.
 * e2e/seo.spec.ts compares the list with the files of src/routes.
 */
const TRANSLATED_PAGES = [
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
  /^\/(about|for-organizers|investors|terms|privacy|tutorials|guides|quiz|game|delete-account|app)\/?$/,
  // «Отара», the second game (docs/game.md).
  /^\/game\/otara\/?$/,
  // «Батл областей» (docs/battle.md).
  /^\/battle\/?$/,
  // «Отельный бизнес» (docs/hotels-plan.md): the application of an owner.
  /^\/hotel-business\/?$/,
  // «Отели» (docs/hotels-plan.md, О5): the list and a property.
  /^\/hotels(\/[^/]+)?\/?$/,
  /^\/partners(\/[^/]+)?\/?$/,
  // «Станьте партнёром» (docs/partners.md).
  /^\/partnership\/?$/,
  /^\/(esim|tickets)\/?$/,
  // «Всё для туристов» (docs/shop.md): the list, a shop, a thing.
  /^\/shop\/?$/,
  /^\/shop\/sell\/?$/,
  /^\/shop\/[^/]+\/[^/]+\/?$/,
  /^\/account(\/(bookings|completed|complete|reviews|contests|esim|profile|friends|messages|notifications|settings))?\/?$/,
  // «Опыт и награды» (docs/xp.md), hike claims for experience (docs/xp-claims.md).
  /^\/account\/xp(\/claims?)?\/?$/,
  // The traveller profile, an achievement's page (docs/xp.md) and a group trip (docs/social.md).
  /^\/u\/[^/]+(\/a\/[^/]+)?\/?$/,
  /^\/trips\/[^/]+\/?$/,
];
export const hasTranslatedPage = (path: string) => TRANSLATED_PAGES.some((re) => re.test(path));

/**
 * The tour operator's cabinet with the page behind a ticket's QR code
 * (/checkin, docs/departures.md), a shop's cabinet («Мой магазин», docs/shop.md),
 * the cabinet of «Отельный бизнес» (docs/hotels-plan.md) and the admin panel
 * have no language prefix. Most of them are Russian only; the tour editor and
 * the profile follow the remembered language (src/i18n/cabinet.ts).
 */
export const isRussianOnly = (path: string) =>
  /^\/(organizer|admin|shop-cabinet|hotel-cabinet|checkin)(\/|$)/.test(path);

/* ---------------- The remembered language ---------------- */

/**
 * The language the person last read the site's pages in (docs/i18n.md,
 * «Запомненный язык»): a cookie, so the server knows it too. An address
 * without a language — the installed app's icon, a link from a letter or a
 * friend, the logo in the Russian-only tour operator's cabinet, the browser's
 * «Назад» to the page before a switch — then opens in that language instead
 * of Russian. Robots carry no cookies: they see every address as it is.
 */
export const LANG_COOKIE = "tourricon_lang";
const LANG_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** The remembered language in a Cookie header (or document.cookie); null — none. */
export function langFromCookie(cookies: string | null | undefined): SiteLang | null {
  const m = new RegExp(`(?:^|;\\s*)${LANG_COOKIE}=([^;]*)`).exec(cookies ?? "");
  const value = m?.[1]?.trim();
  return isSiteLang(value) ? value : null;
}

/** Remembers the language (in the browser). Nothing when cookies are off. */
export function rememberLang(lang: SiteLang) {
  if (typeof document === "undefined") return;
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${LANG_COOKIE}=${lang}; Path=/; Max-Age=${LANG_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
  } catch {
    // Cookies blocked: the language simply is not remembered.
  }
}

/** A traveller's page or an achievement's, opened by a friend's invitation link (src/lib/invite.ts). */
const isInvitation = (pathname: string, search: string) =>
  /^\/u\//.test(stripLang(pathname)) && new URLSearchParams(search).get("ref") === "1";

/**
 * Where an address without a language goes for a person who reads another
 * one: the same page under that language's prefix. null — the address stays:
 * Russian is remembered (or nothing), the address has a language already, or
 * the page has no translations (the tour operator's cabinet, the admin panel,
 * the sign-in return pages, an unknown address). An invitation link carries
 * the language of the friend who sent it: it opens in the reader's own.
 */
export function rememberedLangPath(
  pathname: string,
  remembered: SiteLang | null,
  search = "",
): string | null {
  if (remembered && isInvitation(pathname, search)) {
    return langFromPath(pathname) === remembered
      ? null
      : localePath(remembered, stripLang(pathname));
  }
  if (!remembered || remembered === "ru") return null;
  if (langFromPath(pathname) !== "ru" || !hasTranslatedPage(pathname)) return null;
  return localePath(remembered, pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname);
}

/**
 * A reference name (region, place, category) in a language: name_en for
 * English, names.ky for Kyrgyz, the Russian name when there is none.
 */
export function refName(
  lang: SiteLang,
  r: { name_ru: string; name_en?: string | null; names?: unknown },
): string {
  if (lang === "en") return r.name_en || r.name_ru;
  if (lang === "ky") {
    const names =
      r.names && typeof r.names === "object" ? (r.names as Record<string, unknown>) : {};
    const ky = names["ky"];
    return typeof ky === "string" && ky.trim() ? ky : r.name_ru;
  }
  return r.name_ru;
}

export function useLang(): SiteLang {
  return useRouterState({ select: (s) => langFromPath(s.location.pathname) });
}

/** The language of the texts given last: what the page shows while another language loads. */
let shown: SiteLang = "ru";

/**
 * The texts of a language. They are loaded before a page in it is drawn
 * (loadPageTexts); code that speaks another language than the page loads it
 * first (loadDictionary, useDictionary). Asked for too early: the texts the
 * page has, and the right ones are on their way.
 */
export function dictionary(lang: SiteLang): Dict {
  const texts = loaded[lang];
  if (texts) {
    shown = lang;
    return texts;
  }
  void loadDictionary(lang).catch(() => undefined);
  const other = loaded[shown] ?? loaded.ru ?? loaded.en ?? loaded.ky;
  if (!other) throw new Error(`No texts are loaded, «${lang}» was asked for`);
  return other;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The texts of a language in a component: drawn again when they arrive. */
export function useDictionary(lang: SiteLang): Dict {
  const texts = () => dictionary(lang);
  return useSyncExternalStore(subscribe, texts, texts);
}

/** The UI texts of the current page's language. */
export function useT(): Dict {
  return useDictionary(useLang());
}

/* ---------------- Formatting ---------------- */

/**
 * Intl locales. Browsers have no Kyrgyz data (Chrome falls back to the
 * browser's own language) while the server does, so Kyrgyz numbers use the
 * Russian rules — the same as Kyrgyz: «18 500», «4,5» — and Kyrgyz dates are
 * built by formatDate. The server and the browser then render the same text.
 */
export const LOCALES: Record<SiteLang, string> = { ru: "ru-RU", en: "en-US", ky: "ru-RU" };

const KY_MONTHS = [
  "январь",
  "февраль",
  "март",
  "апрель",
  "май",
  "июнь",
  "июль",
  "август",
  "сентябрь",
  "октябрь",
  "ноябрь",
  "декабрь",
] as const;
const KY_MONTHS_SHORT = [
  "янв.",
  "фев.",
  "мар.",
  "апр.",
  "май",
  "июн.",
  "июл.",
  "авг.",
  "сен.",
  "окт.",
  "ноя.",
  "дек.",
] as const;
const KY_WEEKDAYS = ["жекшемби", "дүйшөмбү", "шейшемби", "шаршемби", "бейшемби", "жума", "ишемби"];
const EN_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type DateFormat = Pick<
  Intl.DateTimeFormatOptions,
  "day" | "month" | "year" | "weekday" | "hour" | "minute" | "timeZone"
>;

/**
 * A date in a language with the given Intl options: Intl for Russian and
 * English, the CLDR pattern by hand for Kyrgyz — «2026-ж., 16-октябрь»,
 * «16-октябрь, 14:30», «2026-ж., 16-октябрь, жума».
 */
export function formatDate(lang: SiteLang, date: Date, options: DateFormat): string {
  if (lang !== "ky") return new Intl.DateTimeFormat(LOCALES[lang], options).format(date);
  // The parts in the right time zone, from a locale every browser has.
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "numeric",
      day: "numeric",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      ...(options.timeZone ? { timeZone: options.timeZone } : {}),
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  const month = Number(parts["month"]) - 1;
  const day = Number(parts["day"]);
  let text =
    options.month === "long" || options.month === "short"
      ? `${day}-${(options.month === "long" ? KY_MONTHS : KY_MONTHS_SHORT)[month]}`
      : `${String(day).padStart(2, "0")}.${String(month + 1).padStart(2, "0")}`;
  if (options.year) text = `${parts["year"]}-ж., ${text}`;
  if (options.weekday)
    text = `${text}, ${KY_WEEKDAYS[EN_WEEKDAYS.indexOf(parts["weekday"] ?? "")]}`;
  if (options.hour) text = `${text}, ${parts["hour"]}:${parts["minute"]}`;
  return text;
}

/**
 * A count with its word: count("en", 3, UNITS.tour) → "3 tours",
 * count("ru", 3, UNITS.tour) → "3 тура", count("ky", 3, UNITS.tour) → "3 тур".
 */
export function count(lang: SiteLang, n: number, unit: Unit): string {
  return `${formatNumberIn(lang, n)} ${pluralWord(lang, n, unit)}`;
}

export function pluralWord(lang: SiteLang, n: number, unit: Unit): string {
  // Kyrgyz nouns do not change after a number: «1 тур», «5 тур».
  if (lang === "ky") return unit.ky;
  if (lang === "en") return n === 1 ? unit.en[0] : unit.en[1];
  const [one, few, many] = unit.ru;
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export type Unit = {
  ru: readonly [string, string, string];
  en: readonly [string, string];
  ky: string;
};

export const UNITS = {
  tour: { ru: ["тур", "тура", "туров"], en: ["tour", "tours"], ky: "тур" },
  day: { ru: ["день", "дня", "дней"], en: ["day", "days"], ky: "күн" },
  hour: { ru: ["час", "часа", "часов"], en: ["hour", "hours"], ky: "саат" },
  /** After «до» and «от»: «до 3 дней», «до 21 часа». */
  dayOf: { ru: ["дня", "дней", "дней"], en: ["day", "days"], ky: "күн" },
  hourOf: { ru: ["часа", "часов", "часов"], en: ["hour", "hours"], ky: "саат" },
  /** After «на»: «на 2 недели». */
  week: { ru: ["неделю", "недели", "недель"], en: ["week", "weeks"], ky: "жума" },
  organizer: {
    ru: ["организатор", "организатора", "организаторов"],
    en: ["organizer", "organizers"],
    ky: "уюштуруучу",
  },
  region: { ru: ["регион", "региона", "регионов"], en: ["region", "regions"], ky: "аймак" },
  night: { ru: ["ночь", "ночи", "ночей"], en: ["night", "nights"], ky: "түн" },
  seat: { ru: ["место", "места", "мест"], en: ["seat", "seats"], ky: "орун" },
  /** Genitive after «N из M»: «1 из 1 обещания», «2 из 5 обещаний». */
  promise: { ru: ["обещания", "обещаний", "обещаний"], en: ["promise", "promises"], ky: "убада" },
  /** The traveller profile's counters (docs/social.md). */
  area: { ru: ["область", "области", "областей"], en: ["region", "regions"], ky: "облус" },
  friend: { ru: ["друг", "друга", "друзей"], en: ["friend", "friends"], ky: "дос" },
  review: { ru: ["отзыв", "отзыва", "отзывов"], en: ["review", "reviews"], ky: "пикир" },
  /** «4 человека», «5 человек» (docs/social.md). */
  person: { ru: ["человек", "человека", "человек"], en: ["person", "people"], ky: "адам" },
  /** «2 тура» in «Нурлан хочет на 2 тура». */
  tourAcc: { ru: ["тур", "тура", "туров"], en: ["tour", "tours"], ky: "турга" },
  /** «Батл областей» (docs/battle.md): «640 очков», «214 участников». */
  sheep: { ru: ["овца", "овцы", "овец"], en: ["sheep", "sheep"], ky: "кой" },
  point: { ru: ["очко", "очка", "очков"], en: ["point", "points"], ky: "упай" },
  participant: {
    ru: ["участник", "участника", "участников"],
    en: ["participant", "participants"],
    ky: "катышуучу",
  },
} as const satisfies Record<string, Unit>;

/** 72 → «3 дня» / "3 days" / «3 күн», 9 → «9 часов» / "9 hours" / «9 саат». */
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

/**
 * «5 октября 2026» / "October 5, 2026" / «2026-ж., 5-октябрь»: the day of a
 * moment (or of a yyyy-MM-dd date) as it is in Bishkek — the same on the
 * server (UTC) and in every browser, so a page drawn on the server hydrates
 * with the same text (React #418 otherwise, from 18:00 to 24:00 UTC).
 */
export function formatDateIn(lang: SiteLang, iso: string): string {
  return formatDate(lang, new Date(iso), {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Bishkek",
  }).replace(/\s?г\.$/, "");
}
