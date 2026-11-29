import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { rpc } from "@/lib/rpc";

/*
 * The business funnel of /admin/funnel (docs/funnel.md): views, clicks and
 * WhatsApp from tour_daily_stats, bookings and the organizers' answers from
 * bookings and booking_status_history, over a period and by a grouping.
 * admin_funnel() checks the role (assert_admin).
 */

export type FunnelGroup = "week" | "category" | "organizer" | "region";

export type FunnelRow = {
  group_key: string;
  group_label: string;
  views: number;
  clicks: number;
  whatsapp: number;
  bookings: number;
  accepted: number;
  completed: number;
  rejected: number;
  cancelled: number;
  answered: number;
  /** The median hours from a booking to its first answer; null — none answered. */
  response_hours: number | null;
};

/** The periods the page offers, in weeks. */
export const FUNNEL_WEEKS = [4, 12, 26] as const;
export type FunnelWeeks = (typeof FUNNEL_WEEKS)[number];

export type FunnelPeriod = { from: string; to: string };

const DAY = 86_400_000;

/** «2026-06-01» of a UTC date. */
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Today in Bishkek as «YYYY-MM-DD». */
export function bishkekToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bishkek" }).format(now);
}

/**
 * The last `weeks` weeks up to today (the current week counts, from its
 * Monday) and the period before it: as long and on the same weekdays, so the
 * comparison is fair even mid-week.
 */
export function funnelPeriods(
  weeks: number,
  today: string = bishkekToday(),
): { current: FunnelPeriod; previous: FunnelPeriod } {
  const to = new Date(`${today}T00:00:00Z`);
  const monday = new Date(to.getTime() - ((to.getUTCDay() + 6) % 7) * DAY);
  const from = new Date(monday.getTime() - (weeks - 1) * 7 * DAY);
  const shift = weeks * 7 * DAY;
  return {
    current: { from: iso(from), to: iso(to) },
    previous: {
      from: iso(new Date(from.getTime() - shift)),
      to: iso(new Date(to.getTime() - shift)),
    },
  };
}

/** Per 100: 12 bookings of 400 views → 3. null when there is nothing to divide by. */
export function per100(part: number, whole: number): number | null {
  return whole > 0 ? (part * 100) / whole : null;
}

/** The change from `before` to `now` in percent; null when there was nothing before. */
export function change(now: number, before: number): number | null {
  return before > 0 ? ((now - before) * 100) / before : null;
}

async function fetchFunnel(
  period: FunnelPeriod,
  group: FunnelGroup | "total",
): Promise<FunnelRow[]> {
  const rows = await rpc<FunnelRow[] | null>("admin_funnel", {
    p_from: period.from,
    p_to: period.to,
    p_group: group,
  });
  return (rows ?? []).map((r) => ({
    ...r,
    response_hours: r.response_hours === null ? null : Number(r.response_hours),
  }));
}

export function useAdminFunnel(period: FunnelPeriod, group: FunnelGroup | "total") {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["admin", uid, "funnel", period.from, period.to, group] as const,
    enabled: !!uid,
    queryFn: () => fetchFunnel(period, group),
    staleTime: 60_000,
  });
}
