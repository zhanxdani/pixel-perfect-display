/*
 * The rewards of the leagues (docs/xp.md, «Награды»; spec 10.1, 10.2): the
 * eSIM discount of the league, the organizers' discounts and their snapshot in
 * a booking. supabase/migrations/20261207150000_cc_xp_rewards.sql.
 *
 * Every read is soft: before the owner applies the migration the function is
 * missing and the read answers null — the pages keep working without rewards.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { isLeagueCode, type LeagueCode } from "@/lib/leagues";
import { isMissingFunction, rpc } from "@/lib/rpc";
import { useFlag } from "@/lib/siteFlags";

async function soft<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (isMissingFunction(error)) return null;
    throw error;
  }
}

/* ---------------- eSIM ---------------- */

/** my_esim_league_discount(): «−5% · Gold» at the checkout; price_* with a package. */
export type EsimLeagueDiscount = {
  league: LeagueCode;
  percent: number;
  /** The package's price as the order will have it, and without the discount. */
  price_usd: number | null;
  price_list_usd: number | null;
};

export function useMyEsimLeagueDiscount(packageId: string | null) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["league-rewards", "esim", user?.id ?? null, packageId],
    enabled: !!user && !!packageId,
    queryFn: () =>
      soft(() =>
        rpc<EsimLeagueDiscount | null>("my_esim_league_discount", { p_package_id: packageId }),
      ),
  });
}

/** One order's discount in the admin panel. */
export type EsimOrderDiscount = { league: LeagueCode; percent: number; price_list_usd: number };

export function useAdminEsimOrderDiscounts(ids: string[]) {
  return useQuery({
    queryKey: ["league-rewards", "admin-esim-orders", ids],
    enabled: ids.length > 0,
    queryFn: async () =>
      (await soft(() =>
        rpc<Record<string, EsimOrderDiscount>>("admin_esim_order_discounts", { p_ids: ids }),
      )) ?? {},
  });
}

export type AdminEsimLeagueSettings = {
  enabled: boolean;
  leagues: { code: LeagueCode; names: Record<string, string>; percent: number }[];
};

const adminEsimKey = ["league-rewards", "admin-esim"] as const;

export function useAdminEsimLeagueSettings() {
  return useQuery({
    queryKey: adminEsimKey,
    queryFn: () => soft(() => rpc<AdminEsimLeagueSettings>("admin_esim_league_discount")),
  });
}

export function useSetAdminEsimLeagueDiscount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) =>
      rpc<boolean>("admin_esim_set_league_discount", { p_enabled: enabled }),
    onSettled: () => void qc.invalidateQueries({ queryKey: adminEsimKey }),
  });
}

/* ---------------- The organizers' discounts ---------------- */

/** get_tour_league_discount(): «−7% for Gold and above» on the tour page. */
export type TourLeagueDiscount = {
  discount_id: string;
  scope: "tour" | "all";
  min_league: LeagueCode;
  percent: number;
  price_kgs: number;
  discounted_kgs: number;
  /** The signed-in traveller: his league and his price. */
  my: { league: LeagueCode; eligible: boolean; price_kgs: number } | null;
};

export function useTourLeagueDiscount(tourId: string) {
  const on = useFlag("league_discounts");
  const { user, loading } = useAuth();
  return useQuery({
    queryKey: ["league-rewards", "tour", tourId, user?.id ?? null],
    enabled: on && !loading,
    queryFn: () =>
      soft(() => rpc<TourLeagueDiscount | null>("get_tour_league_discount", { p_tour: tourId })),
  });
}

export type OrganizerLeagueDiscount = {
  id: string;
  /** null — every tour of the organizer. */
  tour_id: string | null;
  tour_title: string | null;
  tour_slug: string | null;
  price_kgs: number | null;
  min_league: LeagueCode;
  percent: number;
  updated_at: string;
};

const organizerKey = ["league-rewards", "organizer"] as const;

export function useMyLeagueDiscounts(enabled = true) {
  return useQuery({
    queryKey: organizerKey,
    enabled,
    queryFn: async () =>
      (await soft(() => rpc<OrganizerLeagueDiscount[]>("organizer_my_league_discounts"))) ?? [],
  });
}

export function useSaveLeagueDiscount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { tourId: string | null; minLeague: LeagueCode; percent: number }) =>
      rpc<string>("organizer_save_league_discount", {
        p_tour: v.tourId,
        p_min_league: v.minLeague,
        p_percent: v.percent,
      }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["league-rewards"] }),
  });
}

export function useDeleteLeagueDiscount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => rpc<null>("organizer_delete_league_discount", { p_id: id }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["league-rewards"] }),
  });
}

/** The leagues an organizer may give a discount to (perks.organizer_discounts: Gold and up). */
export const DISCOUNT_LEAGUES: LeagueCode[] = ["gold", "platinum", "diamond", "legend"];
export const MAX_DISCOUNT_PERCENT = 30;

/* ---------------- «My rewards» ---------------- */

export type MyLeagueRewards = {
  league: LeagueCode;
  esim_percent: number;
  esim_enabled: boolean;
  tours: {
    id: string;
    slug: string;
    title: string;
    percent: number;
    min_league: LeagueCode;
    price_kgs: number;
    discounted_kgs: number;
  }[];
};

export function useMyLeagueRewards() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["league-rewards", "mine", user?.id ?? null],
    enabled: !!user,
    queryFn: () => soft(() => rpc<MyLeagueRewards>("my_league_rewards")),
  });
}

/* ---------------- The snapshot in a booking ---------------- */

export type LeagueDiscountLine = {
  user_id: string;
  league: LeagueCode;
  percent: number;
  price_kgs: number;
  discounted_kgs: number;
};

/** bookings.league_discount: fixed when the booking was made. */
export type LeagueDiscountSnapshot = {
  discount_id: string;
  scope: "tour" | "all";
  min_league: LeagueCode;
  percent: number;
  price_kgs: number;
  participants: number;
  lines: LeagueDiscountLine[];
  total_kgs: number;
  total_discounted_kgs: number;
};

/** The snapshot as the database gave it, or null when there is no discount in it. */
export function parseLeagueDiscount(v: unknown): LeagueDiscountSnapshot | null {
  if (!v || typeof v !== "object") return null;
  const s = v as Partial<LeagueDiscountSnapshot>;
  if (!Array.isArray(s.lines) || typeof s.total_kgs !== "number") return null;
  if (typeof s.total_discounted_kgs !== "number" || s.total_discounted_kgs >= s.total_kgs)
    return null;
  const lines = s.lines.filter(
    (l): l is LeagueDiscountLine =>
      !!l && isLeagueCode(l.league) && typeof l.percent === "number" && l.percent > 0,
  );
  return lines.length ? ({ ...s, lines } as LeagueDiscountSnapshot) : null;
}

/** The snapshots of bookings for the staff (/admin/bookings). */
export function useStaffBookingLeagueDiscounts(ids: string[]) {
  return useQuery({
    queryKey: ["league-rewards", "staff-bookings", ids],
    enabled: ids.length > 0,
    queryFn: async () => {
      const raw =
        (await soft(() =>
          rpc<Record<string, unknown>>("staff_booking_league_discounts", { p_ids: ids }),
        )) ?? {};
      const out: Record<string, LeagueDiscountSnapshot> = {};
      for (const [id, v] of Object.entries(raw)) {
        const s = parseLeagueDiscount(v);
        if (s) out[id] = s;
      }
      return out;
    },
  });
}
