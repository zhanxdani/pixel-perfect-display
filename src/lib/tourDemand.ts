import { useQuery } from "@tanstack/react-query";
import type { DurationId } from "@/lib/catalog";
import { untypedSupabase } from "@/lib/tours";
import type { TourCardFormat } from "@/types/carousels";

/*
 * «Не нашёл тур? Оставьте запрос» (docs/kochkor-helper.md, «Запрос, если тура
 * нет»): what a traveller looked for, without the person; tour operators see
 * the counts (supabase/migrations/20261118150000_cc_tour_requests.sql).
 */

export type TourRequest = {
  category: string | null;
  duration: DurationId | null;
  price: number | null;
  format: TourCardFormat | null;
  /** 1–12; null: «Пока не знаю». */
  month: number | null;
  lang: "ru" | "en" | "ky";
};

/** false: this visitor has left five requests today (nothing was saved). */
export async function submitTourRequest(r: TourRequest): Promise<boolean> {
  const { data, error } = await untypedSupabase.rpc("submit_tour_request", {
    p_category: r.category,
    p_duration: r.duration,
    p_price_max: r.price,
    p_format: r.format,
    p_month: r.month,
    p_lang: r.lang,
  });
  if (error) throw error;
  return data === true;
}

export type TourDemandRow = {
  category_id: string | null;
  category_name: string | null;
  duration: DurationId | null;
  price_max: number | null;
  format: TourCardFormat | null;
  month: number | null;
  requests: number;
};

/** The most asked combinations of the last `days` days (tour operators and the staff). */
export function useTourDemand(days = 60) {
  return useQuery({
    queryKey: ["tour-demand", days],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<TourDemandRow[]> => {
      const { data, error } = await untypedSupabase.rpc("tour_demand_summary", { p_days: days });
      if (error) throw error;
      return ((data ?? []) as TourDemandRow[]).map((r) => ({ ...r, requests: Number(r.requests) }));
    },
  });
}
