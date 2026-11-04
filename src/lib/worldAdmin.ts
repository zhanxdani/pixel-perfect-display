import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { untypedSupabase } from "@/lib/tours";

/*
 * /admin/world «Направления» (docs/world-tours.md): the home page's
 * collections, the activities and cities of the reference, and the
 * operators' own cities and activities to add to it. Admins and moderators;
 * the database checks the role (assert_moderator) and logs every change.
 */

export type StaffCollection = {
  id: string;
  name_ru: string;
  name_en: string;
  name_ky: string | null;
  emoji: string | null;
  countries: string[];
  continents: string[];
  activities: string[];
  flight: boolean;
  all_inclusive: boolean;
  sort_order: number;
  is_active: boolean;
  tours_count: number;
};

export type StaffActivity = {
  id: string;
  slug: string;
  icon: string;
  name_ru: string;
  name_en: string;
  name_ky: string | null;
  sort_order: number;
  is_active: boolean;
  tours_count: number;
};

export type StaffCity = {
  id: string;
  slug: string;
  country: string;
  country_name: string;
  name_ru: string;
  name_en: string;
  name_ky: string | null;
  popular: number | null;
  tours_count: number;
};

export type StaffCustomCity = {
  country: string;
  country_name: string;
  name: string;
  tours_count: number;
};

export type StaffCustomActivity = { name: string; tours_count: number };

export type StaffWorld = {
  collections: StaffCollection[];
  activities: StaffActivity[];
  cities: StaffCity[];
  custom_cities: StaffCustomCity[];
  custom_activities: StaffCustomActivity[];
};

function useStaffKey() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return { uid, key: ["admin", uid, "world"] as const };
}

export function useStaffWorld() {
  const { uid, key } = useStaffKey();
  return useQuery({
    queryKey: key,
    enabled: !!uid,
    queryFn: async (): Promise<StaffWorld> => {
      const { data, error } = await untypedSupabase.rpc("staff_world");
      if (error) throw error;
      return data as StaffWorld;
    },
  });
}

/** A change here shows on the site: the reference, the collections and the catalog read again. */
function useWorldMutation<V, R = unknown>(fn: string, args: (v: V) => Record<string, unknown>) {
  const qc = useQueryClient();
  const { key } = useStaffKey();
  return useMutation({
    mutationFn: async (v: V): Promise<R> => {
      const { data, error } = await untypedSupabase.rpc(fn, args(v));
      if (error) throw error;
      return data as R;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ["world-reference"] });
      void qc.invalidateQueries({ queryKey: ["world-collections"] });
      void qc.invalidateQueries({ queryKey: ["catalog"] });
    },
  });
}

export type CollectionInput = {
  id?: string;
  name_ru: string;
  name_en: string;
  name_ky: string;
  emoji: string;
  countries: string[];
  continents: string[];
  activities: string[];
  flight: boolean;
  all_inclusive: boolean;
  sort_order: number;
  is_active: boolean;
};

export const useSaveCollection = () =>
  useWorldMutation<CollectionInput, string>("staff_save_collection", (v) => ({ p_data: v }));

export const useDeleteCollection = () =>
  useWorldMutation<string>("staff_delete_collection", (id) => ({ p_id: id }));

export type ActivityInput = {
  id?: string;
  icon: string;
  name_ru: string;
  name_en: string;
  name_ky: string;
  sort_order?: number;
  is_active: boolean;
};

export const useSaveActivity = () =>
  useWorldMutation<ActivityInput, string>("staff_save_activity", (v) => ({ p_data: v }));

export type CityInput = {
  id?: string;
  country: string;
  name_ru: string;
  name_en: string;
  name_ky: string;
  popular: number | null;
  /** An operators' own city that becomes this one in every route. */
  from_custom?: string;
};

export const useSaveCity = () =>
  useWorldMutation<CityInput, string>("staff_save_city", (v) => ({ p_data: v }));

export const useMergeCustomCity = () =>
  useWorldMutation<{ country: string; name: string; cityId: string }, number>(
    "staff_merge_custom_city",
    (v) => ({ p_country: v.country, p_name: v.name, p_city_id: v.cityId }),
  );

export const useMergeCustomActivity = () =>
  useWorldMutation<{ name: string; activityId: string }, number>(
    "staff_merge_custom_activity",
    (v) => ({ p_name: v.name, p_activity_id: v.activityId }),
  );
