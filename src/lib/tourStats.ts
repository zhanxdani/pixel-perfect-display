import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import type { OrganizerResponseStats } from "@/lib/organizer";
import { rpc } from "@/lib/rpc";

/*
 * An organizer's tour statistics (docs/funnel.md, «Аналитика тура для
 * организатора»): my_tour_stats() — each own tour over 7, 30 or 90 days with
 * the median conversion of similar tours; my_tour_stats_daily() — one tour by
 * day for the chart. Both read only the signed-in organizer's tours; the page
 * is behind the flag organizer_analytics (docs/flags.md).
 */

export const TOUR_STATS_DAYS = [7, 30, 90] as const;
export type TourStatsDays = (typeof TOUR_STATS_DAYS)[number];

export type TourStatsRow = {
  tour_id: string;
  slug: string;
  title: string;
  status: string;
  has_cover: boolean;
  category_id: string | null;
  category_name: string | null;
  views: number;
  clicks: number;
  whatsapp: number;
  /** New 👍 in the period; likes_total — all of them. */
  likes: number;
  likes_total: number;
  bookings: number;
  accepted: number;
  answered: number;
  /** Requests per 100 views; null without views. */
  conversion: number | null;
  /** The median minutes to the first answer; null — nothing answered. */
  response_minutes: number | null;
  /** How many tours of the same kind have enough views to compare with. */
  peer_tours: number;
  /** Their median conversion; null when fewer than five. */
  peer_conversion: number | null;
};

export type TourStats = {
  days: TourStatsDays;
  from: string;
  to: string;
  tours: TourStatsRow[];
  response: OrganizerResponseStats;
};

export type TourStatsDay = {
  day: string;
  views: number;
  clicks: number;
  whatsapp: number;
  likes: number;
  bookings: number;
  accepted: number;
};

export function useMyTourStats(days: TourStatsDays, enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["organizer", uid, "tour-stats", days] as const,
    enabled: !!uid && enabled,
    staleTime: 60_000,
    queryFn: () => rpc<TourStats>("my_tour_stats", { p_days: days }),
  });
}

export function useMyTourStatsDaily(tourId: string, days: TourStatsDays, enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["organizer", uid, "tour-stats-daily", tourId, days] as const,
    enabled: !!uid && enabled,
    staleTime: 60_000,
    queryFn: async () =>
      (await rpc<TourStatsDay[] | null>("my_tour_stats_daily", {
        p_tour_id: tourId,
        p_days: days,
      })) ?? [],
  });
}

/** The sums over all tours: the card on the cabinet's home page. */
export function tourStatsTotals(rows: readonly TourStatsRow[]) {
  const views = rows.reduce((n, r) => n + r.views, 0);
  const bookings = rows.reduce((n, r) => n + r.bookings, 0);
  return {
    views,
    bookings,
    accepted: rows.reduce((n, r) => n + r.accepted, 0),
    conversion: views > 0 ? (bookings * 100) / views : null,
  };
}

export type TourStatsHint =
  "not_listed" | "few_views_cover" | "few_views" | "no_bookings" | "low_conversion";

/** Fewer views than one a day is «мало просмотров». */
export const FEW_VIEWS_PER_DAY = 1;
/** Below this a conversion is noise (as for similar tours in the database). */
export const MIN_VIEWS_TO_COMPARE = 20;

/**
 * What to tell the organizer about a tour, most useful first:
 *   not_listed      — the tour is not in the catalog now: no views will come;
 *   few_views_cover — fewer views than days and no cover photo;
 *   few_views       — fewer views than days;
 *   no_bookings     — views, but not one request;
 *   low_conversion  — fewer requests per 100 views than similar tours.
 */
export function tourStatsHints(row: TourStatsRow, days: number): TourStatsHint[] {
  if (row.status !== "published") return ["not_listed"];
  const hints: TourStatsHint[] = [];
  if (row.views < days * FEW_VIEWS_PER_DAY) {
    hints.push(row.has_cover ? "few_views" : "few_views_cover");
  } else if (row.bookings === 0) {
    hints.push("no_bookings");
  }
  if (
    row.bookings > 0 &&
    row.views >= MIN_VIEWS_TO_COMPARE &&
    row.conversion !== null &&
    row.peer_conversion !== null &&
    row.conversion < row.peer_conversion
  ) {
    hints.push("low_conversion");
  }
  return hints;
}
