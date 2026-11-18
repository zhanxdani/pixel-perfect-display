/**
 * Prices in dollars for foreigners (docs/catalog.md, «Цена в долларах»): on
 * the English site a price in som gets «≈ $29» by the National Bank of the
 * Kyrgyz Republic's rate of the day, read by the site's server
 * (src/routes/api.rates.ts). Only an estimate: the tour is paid in som.
 */
import { useQuery } from "@tanstack/react-query";
import { useLang } from "@/i18n";

export type Rates = { usd: number; eur: number | null; date: string | null };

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
  return { usd, eur: rate("EUR"), date };
}

/** «≈ $29», «≈ $250»: whole dollars, to 5 from a hundred up. */
export function usdApprox(som: number, usdRate: number): number {
  const usd = som / usdRate;
  return usd >= 100 ? Math.round(usd / 5) * 5 : Math.max(1, Math.round(usd));
}

/** The rate for the English site; nothing is read on the other languages. */
export function useUsdRate() {
  const lang = useLang();
  const q = useQuery({
    queryKey: ["nbkr-rates"],
    enabled: lang === "en",
    staleTime: 6 * 3600_000,
    retry: 1,
    queryFn: async (): Promise<Rates | null> => {
      const res = await fetch("/api/rates");
      return res.ok ? ((await res.json()) as Rates) : null;
    },
  });
  return lang === "en" ? (q.data?.usd ?? null) : null;
}
