/**
 * The National Bank of the Kyrgyz Republic's rates of the day (docs/catalog.md,
 * «Цены в других валютах»): read by the site's server (src/routes/api.rates.ts)
 * for the «≈ 9 850 ₸» beside a price in som (src/lib/currency.ts). Only an
 * estimate: tours and rentals are paid in som.
 */
import { useQuery } from "@tanstack/react-query";

/** Som per one unit of each currency; null — not in the day's file. */
export type Rates = {
  usd: number;
  eur: number | null;
  kzt: number | null;
  rub: number | null;
  cny: number | null;
  date: string | null;
};

/** NBKR's daily.xml → som per one unit. null: no dollar rate in it. */
export function parseNbkr(xml: string): Rates | null {
  const rate = (code: string) => {
    const m = new RegExp(
      `<Currency\\s+ISOCode="${code}"[^>]*>[\\s\\S]*?<Nominal>\\s*(\\d+)\\s*</Nominal>[\\s\\S]*?<Value>\\s*([\\d.,]+)\\s*</Value>`,
    ).exec(xml);
    if (!m) return null;
    const value = Number(m[2]!.replace(",", ".")) / Number(m[1]);
    return Number.isFinite(value) && value > 0 ? value : null;
  };
  const usd = rate("USD");
  if (!usd) return null;
  const date = /<CurrencyRates[^>]*\sDate="([\d.]+)"/.exec(xml)?.[1] ?? null;
  return { usd, eur: rate("EUR"), kzt: rate("KZT"), rub: rate("RUB"), cny: rate("CNY"), date };
}

/** The day's rates, one copy for the page. Without an answer it fails: a failure is asked again, not kept. */
export const ratesQuery = {
  queryKey: ["nbkr-rates"],
  staleTime: 6 * 3600_000,
  queryFn: async (): Promise<Rates> => {
    const res = await fetch("/api/rates");
    if (!res.ok) throw new Error(`/api/rates: ${res.status}`);
    return (await res.json()) as Rates;
  },
};

/** The day's rates, read only while a currency other than som is shown. */
export function useRates(enabled: boolean): Rates | null {
  const q = useQuery({ ...ratesQuery, enabled, retry: 1 });
  return enabled ? (q.data ?? null) : null;
}
