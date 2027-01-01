/**
 * Prices in other currencies (docs/catalog.md, «Цены в других валютах»): a
 * price in som keeps its place and gets «≈ 9 850 ₸» beside it, in the
 * currency the visitor picked in the header's menu, by the National Bank of
 * the Kyrgyz Republic's rate of the day (src/lib/rates.ts). Only an
 * estimate: tours and rentals are paid in som.
 *
 * Until the visitor picks one, the currency follows their country (the
 * CF-IPCountry header Cloudflare puts on every request): Kazakhstan — tenge,
 * Russia — rubles, China — yuan, the euro area — euros, Kyrgyzstan — som
 * alone, anywhere else — dollars. An unknown country (a preview without
 * Cloudflare, the e2e stand): dollars on the English site, som on the others.
 * The pick is a cookie, so the server renders the header's menu with it.
 */
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { useCallback, useSyncExternalStore } from "react";
import { LOCALES, useLang, type SiteLang } from "@/i18n";
import { useRates, type Rates } from "@/lib/rates";
import { COUNTRY_HEADER } from "@/lib/site";
import type { Money } from "@/lib/smartSearch";

export const CURRENCIES = ["KGS", "USD", "EUR", "KZT", "RUB", "CNY"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const isCurrency = (v: unknown): v is Currency =>
  typeof v === "string" && (CURRENCIES as readonly string[]).includes(v);

/** The sign in the header's button: «сом» is a word, the others a symbol. */
export const CURRENCY_SIGNS: Record<Exclude<Currency, "KGS">, string> = {
  USD: "$",
  EUR: "€",
  KZT: "₸",
  RUB: "₽",
  CNY: "¥",
};

/** The money said in a search query (src/lib/smartSearch.ts). */
export const CURRENCY_OF: Record<Money, Exclude<Currency, "KGS">> = {
  usd: "USD",
  eur: "EUR",
  kzt: "KZT",
  rub: "RUB",
  cny: "CNY",
};

/** The euro area and the countries that pay in euros without being in it. */
const EURO = new Set([
  "AT", "BE", "BG", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT",
  "LU", "LV", "MT", "NL", "PT", "SI", "SK", "AD", "MC", "ME", "SM", "VA", "XK",
]); // prettier-ignore

/** A country's ISO code → the currency shown until the visitor picks one; null — unknown. */
export function countryCurrency(country: string | null | undefined): Currency | null {
  const c = (country ?? "").trim().toUpperCase();
  // XX: Cloudflare does not know; T1: Tor.
  if (!/^[A-Z]{2}$/.test(c) || c === "XX") return null;
  if (c === "KG") return "KGS";
  if (c === "KZ") return "KZT";
  if (c === "RU") return "RUB";
  if (c === "CN") return "CNY";
  return EURO.has(c) ? "EUR" : "USD";
}

/** What is shown: the pick, else the country's, else by the site's language. */
export function resolveCurrency(
  picked: Currency | null,
  country: Currency | null,
  lang: SiteLang,
): Currency {
  return picked ?? country ?? (lang === "en" ? "USD" : "KGS");
}

/* ---------------- The pick: a cookie ---------------- */

export const CURRENCY_COOKIE = "tourricon_currency";
const CURRENCY_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** The picked currency in a Cookie header (or document.cookie); null — none. */
export function currencyFromCookie(cookies: string | null | undefined): Currency | null {
  const m = new RegExp(`(?:^|;\\s*)${CURRENCY_COOKIE}=([^;]*)`).exec(cookies ?? "");
  const value = m?.[1]?.trim();
  return isCurrency(value) ? value : null;
}

// The browser's pick: read from the cookie once, then kept here.
let picked: Currency | null | undefined;
const listeners = new Set<() => void>();

function pickedInBrowser(): Currency | null {
  if (picked === undefined) {
    try {
      picked = currencyFromCookie(document.cookie);
    } catch {
      picked = null;
    }
  }
  return picked;
}

/** The pick: the request's cookie on the server, the browser's in the browser. */
const pickedNow = createIsomorphicFn()
  .server((): Currency | null => currencyFromCookie(getRequestHeader("cookie")))
  .client(pickedInBrowser);

/**
 * The country's currency: the request's header on the server; in the browser
 * the attribute the server wrote on <html> (RootShell), so the first render
 * in the browser matches the server's.
 */
export const COUNTRY_ATTR = "data-country-currency";
export const countryCurrencyNow = createIsomorphicFn()
  .server((): Currency | null => countryCurrency(getRequestHeader(COUNTRY_HEADER)))
  .client((): Currency | null => {
    const value = document.documentElement.getAttribute(COUNTRY_ATTR);
    return isCurrency(value) ? value : null;
  });

/** Remembers the pick (a year) and updates every price on the page. */
export function pickCurrency(currency: Currency) {
  picked = currency;
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${CURRENCY_COOKIE}=${currency}; Path=/; Max-Age=${CURRENCY_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
  } catch {
    // Cookies blocked: the pick lasts until the page is reloaded.
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The currency prices are shown in (KGS: som alone). */
export function useCurrency(): Currency {
  const lang = useLang();
  const pick = useSyncExternalStore(
    subscribe,
    () => pickedInBrowser() ?? "",
    () => pickedNow() ?? "",
  );
  return resolveCurrency(isCurrency(pick) ? pick : null, countryCurrencyNow(), lang);
}

/* ---------------- The estimate ---------------- */

/** Som per one unit of the currency in the day's rates; null — the file has none. */
export function somPerUnit(rates: Rates, currency: Exclude<Currency, "KGS">): number | null {
  const v = {
    USD: rates.usd,
    EUR: rates.eur,
    KZT: rates.kzt,
    RUB: rates.rub,
    CNY: rates.cny,
  }[currency];
  return typeof v === "number" && v > 0 ? v : null;
}

/**
 * The estimate, rounded so it does not pretend to be exact: to one below
 * 100, to 5 below 1 000, to 10 below 10 000, to 100 below 100 000, to
 * 1 000 above. 2 500 som ≈ $29, 18 500 som ≈ 97 000 ₸.
 */
export function approxAmount(som: number, somPerOne: number): number {
  const v = som / somPerOne;
  const step = v < 100 ? 1 : v < 1_000 ? 5 : v < 10_000 ? 10 : v < 100_000 ? 100 : 1_000;
  return Math.max(1, Math.round(v / step) * step);
}

/** «$29», «97 000 ₸», «17 400 ₽»: the sign where the language puts it. */
export function formatMoney(lang: SiteLang, currency: Exclude<Currency, "KGS">, amount: number) {
  try {
    return new Intl.NumberFormat(LOCALES[lang], {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    // A browser without narrowSymbol.
    const n = new Intl.NumberFormat(LOCALES[lang]).format(amount);
    return lang === "en" ? `${CURRENCY_SIGNS[currency]}${n}` : `${n} ${CURRENCY_SIGNS[currency]}`;
  }
}

/**
 * som → «97 000 ₸» in the shown currency, or null: som is shown, the rate
 * has not come (or did not), or there is no price. `lang`: the language the
 * number is written in (the ram's chat can differ from the page).
 */
export function useApprox(lang?: SiteLang) {
  const pageLang = useLang();
  const currency = useCurrency();
  const rates = useRates(currency !== "KGS");
  const writeIn = lang ?? pageLang;
  return useCallback(
    (som: number): string | null => {
      if (currency === "KGS" || !rates || !(som > 0)) return null;
      const per = somPerUnit(rates, currency);
      return per ? formatMoney(writeIn, currency, approxAmount(som, per)) : null;
    },
    [currency, rates, writeIn],
  );
}
