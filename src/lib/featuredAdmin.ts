import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { featuredKey } from "@/lib/featured";
import { untypedSupabase } from "@/lib/tours";

/*
 * /admin/featured (docs/top-picks.md): golden categories and «Топ-выбор» set
 * by an admin or a moderator, and the tours' numbers for the last 14 days.
 * The database checks the role (assert_moderator) and logs every change.
 */

export type StaffFeaturedCategory = {
  id: string;
  name: string;
  icon: string | null;
  slug: string;
  is_gold: boolean;
  gold_until: string | null;
  /** Gold right now: on and its date (if any) not passed. */
  gold_now: boolean;
};

export type StaffTopTour = {
  id: string;
  title: string;
  slug: string;
  status: string;
  organizer: string;
  top_pick_until: string | null;
  /** Shown on the site: published, not deleted, its organizer active. */
  visible: boolean;
  /** Its date (if any) not passed. */
  active: boolean;
};

export type StaffPopularTour = {
  id: string;
  title: string;
  slug: string;
  is_top_pick: boolean;
  views: number;
  clicks: number;
  requests: number;
  /** 👍 of all time. */
  likes: number;
  /** The score over 14 days (docs/top-picks.md, «👍 и Популярное»). */
  score: number;
  /** In «Популярное» now. */
  is_popular: boolean;
};

export type StaffFeatured = {
  categories: StaffFeaturedCategory[];
  top_tours: StaffTopTour[];
  popular: StaffPopularTour[];
  /** The first day with numbers; null — nothing counted yet. */
  stats_since: string | null;
};

function useStaffKey() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return { uid, key: ["admin", uid, "featured"] as const };
}

export function useStaffFeatured() {
  const { uid, key } = useStaffKey();
  return useQuery({
    queryKey: key,
    enabled: !!uid,
    queryFn: async (): Promise<StaffFeatured> => {
      const { data, error } = await untypedSupabase.rpc("staff_featured");
      if (error) throw error;
      return data as StaffFeatured;
    },
  });
}

/** «2026-11-30» from a date field → the end of that day in Bishkek; empty → no end. */
export function endOfDay(date: string | undefined): string | null {
  return date ? `${date}T23:59:59+06:00` : null;
}

/** The date part of an ISO time in Bishkek, for a date field. */
export function dayOf(iso: string | null): string | undefined {
  if (!iso) return undefined;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bishkek" }).format(new Date(iso));
}

function useFeaturedMutation<V>(fn: string, args: (v: V) => Record<string, unknown>) {
  const qc = useQueryClient();
  const { key } = useStaffKey();
  return useMutation({
    mutationFn: async (v: V) => {
      const { error } = await untypedSupabase.rpc(fn, args(v));
      if (error) throw error;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: featuredKey });
    },
  });
}

export function useSetCategoryGold() {
  return useFeaturedMutation(
    "staff_set_category_gold",
    (v: { id: string; gold: boolean; until: string | null }) => ({
      p_category_id: v.id,
      p_gold: v.gold,
      p_until: v.until,
    }),
  );
}

export function useSetTourTopPick() {
  return useFeaturedMutation(
    "staff_set_tour_top_pick",
    (v: { id: string; on: boolean; until: string | null }) => ({
      p_tour_id: v.id,
      p_on: v.on,
      p_until: v.until,
    }),
  );
}
