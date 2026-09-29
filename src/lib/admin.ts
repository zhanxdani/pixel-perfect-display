import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import ru from "@/i18n/ru";
import { useAuth, type UserRole } from "@/lib/auth";
import { fetchPublicTour, type PublicTour } from "@/lib/booking";
import type { TourStatus } from "@/lib/organizer";

type Functions = Database["public"]["Functions"];
export type AdminStats = Functions["admin_overview_stats"]["Returns"][number];
export type AdminUser = Functions["admin_list_users"]["Returns"][number];
export type AdminTourRow = Functions["admin_list_tours"]["Returns"][number];
export type UserStatus = "active" | "blocked";
/** A tour status, or "deleted" for soft-deleted tours. */
export type AdminTourStatus = TourStatus | "deleted";

export const USER_ROLES: UserRole[] = ["tourist", "organizer", "admin"];
export const USER_STATUSES: UserStatus[] = ["active", "blocked"];
export const ADMIN_TOUR_STATUSES: AdminTourStatus[] = [
  "pending_review",
  "published",
  "hidden",
  "rejected",
  "draft",
  "deleted",
];
export const PAGE_SIZE = 50;

export type UserFilters = { q?: string; role?: UserRole; status?: UserStatus; page?: number };
export type TourFilters = {
  q?: string;
  status?: AdminTourStatus;
  region?: string;
  organizer?: string;
  edited?: boolean;
  page?: number;
};
export type Page<T> = { rows: T[]; total: number };

/* ---------------- Formatting ---------------- */

const dateFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const dateTimeFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const relative = new Intl.RelativeTimeFormat("ru", { numeric: "auto" });

export const formatDate = (iso: string) => dateFormat.format(new Date(iso));
export const formatDateTime = (iso: string) => dateTimeFormat.format(new Date(iso));

/** «5 минут назад», «вчера», «3 дня назад». */
export function timeAgo(iso: string, now = Date.now()) {
  const seconds = (new Date(iso).getTime() - now) / 1000;
  const abs = Math.abs(seconds);
  if (abs < 3600) return relative.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), "hour");
  return relative.format(Math.round(seconds / 86400), "day");
}

/** Mirrors admin_set_tour_hidden(): only a tour an admin hid, and not edited since. */
export function canShowTour(tour: {
  status: string;
  admin_hidden_reason: string | null;
  published_at: string | null;
  edited_after_review: boolean;
}) {
  return (
    tour.status === "hidden" &&
    !!tour.admin_hidden_reason &&
    !!tour.published_at &&
    !tour.edited_after_review
  );
}

/** admin_* functions raise errors with a machine-readable `hint`. */
export function adminErrorMessage(error: unknown): string {
  const hint = (error as { hint?: string } | null)?.hint ?? "";
  const messages: Record<string, string> = ru.admin.errors;
  return messages[hint] ?? ru.auth.errors.generic;
}

/* ---------------- Queries ---------------- */

function useAdminKey() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return { uid, key: ["admin", uid] as const };
}

export function useAdminStats() {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "stats"],
    enabled: !!uid,
    queryFn: async (): Promise<AdminStats | null> => {
      const { data, error } = await supabase.rpc("admin_overview_stats");
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });
}

export function useAdminUsers(filters: UserFilters) {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "users", filters],
    enabled: !!uid,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<Page<AdminUser>> => {
      const { data, error } = await supabase.rpc("admin_list_users", {
        ...(filters.q ? { _search: filters.q } : {}),
        ...(filters.role ? { _role: filters.role } : {}),
        ...(filters.status ? { _status: filters.status } : {}),
        _limit: PAGE_SIZE,
        _offset: ((filters.page ?? 1) - 1) * PAGE_SIZE,
      });
      if (error) throw error;
      return { rows: data ?? [], total: Number(data?.[0]?.total_count ?? 0) };
    },
  });
}

export function useAdminTours(filters: TourFilters) {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "tours", filters],
    enabled: !!uid,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<Page<AdminTourRow>> => {
      const { data, error } = await supabase.rpc("admin_list_tours", {
        ...(filters.status ? { _status: filters.status } : {}),
        ...(filters.region ? { _region_id: filters.region } : {}),
        ...(filters.organizer ? { _organizer_id: filters.organizer } : {}),
        ...(filters.q ? { _search: filters.q } : {}),
        ...(filters.edited ? { _edited_only: true } : {}),
        _limit: PAGE_SIZE,
        _offset: ((filters.page ?? 1) - 1) * PAGE_SIZE,
      });
      if (error) throw error;
      return { rows: data ?? [], total: Number(data?.[0]?.total_count ?? 0) };
    },
  });
}

/** All organizer profiles (admins also see blocked ones), for the tours filter. */
export function useAdminOrganizers() {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "organizers"],
    enabled: !!uid,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("organizer_profiles")
        .select("id, display_name")
        .order("display_name");
      if (error) throw error;
      return data;
    },
  });
}

export type AdminTour = {
  page: PublicTour;
  status: AdminTourStatus;
  organizer_id: string;
  /** false when the owner is blocked or no longer an organizer: the tour is not public. */
  organizer_active: boolean;
  rejection_reason: string | null;
  admin_hidden_reason: string | null;
  edited_after_review: boolean;
  submitted_at: string | null;
  published_at: string | null;
  updated_at: string;
};

/** A tour in any status (deleted included) as the site shows it, plus moderation details. */
export function useAdminTour(id: string) {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "tour", id],
    enabled: !!uid,
    queryFn: async (): Promise<AdminTour | null> => {
      const [page, meta] = await Promise.all([
        fetchPublicTour({ id }, { includeDeleted: true }),
        supabase
          .from("tours")
          .select(
            "organizer_id, status, rejection_reason, admin_hidden_reason, edited_after_review, submitted_at, published_at, updated_at, deleted_at",
          )
          .eq("id", id)
          .maybeSingle(),
      ]);
      if (meta.error) throw meta.error;
      if (!page || !meta.data) return null;
      const m = meta.data;
      const active = await supabase.rpc("is_active_organizer", { _organizer_id: m.organizer_id });
      if (active.error) throw active.error;
      return {
        page,
        status: m.deleted_at ? "deleted" : (m.status as TourStatus),
        organizer_id: m.organizer_id,
        organizer_active: !!active.data,
        rejection_reason: m.rejection_reason,
        admin_hidden_reason: m.admin_hidden_reason,
        edited_after_review: m.edited_after_review,
        submitted_at: m.submitted_at,
        published_at: m.published_at,
        updated_at: m.updated_at,
      };
    },
  });
}

/* ---------------- Actions ---------------- */

/**
 * Every admin action goes through an admin_* function (which also writes the
 * audit log). Afterwards all admin data and the public catalog are refetched.
 */
function useAdminAction<V>(run: (vars: V) => PromiseLike<{ error: unknown }>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: V) => {
      const { error } = await run(vars);
      if (error) throw error;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["admin"] });
      void qc.invalidateQueries({ queryKey: ["catalog"] });
      void qc.invalidateQueries({ queryKey: ["tour"] });
    },
  });
}

export const usePublishTour = () =>
  useAdminAction((id: string) => supabase.rpc("admin_publish_tour", { _tour_id: id }));

export const useRejectTour = () =>
  useAdminAction(({ id, reason }: { id: string; reason: string }) =>
    supabase.rpc("admin_reject_tour", { _tour_id: id, _reason: reason }),
  );

export const useSetTourHidden = () =>
  useAdminAction(({ id, hidden, reason }: { id: string; hidden: boolean; reason?: string }) =>
    supabase.rpc("admin_set_tour_hidden", {
      _tour_id: id,
      _hidden: hidden,
      ...(reason ? { _reason: reason } : {}),
    }),
  );

export const useDeleteTour = () =>
  useAdminAction((id: string) => supabase.rpc("admin_delete_tour", { _tour_id: id }));

export const useSetUserStatus = () =>
  useAdminAction(({ id, status, reason }: { id: string; status: UserStatus; reason?: string }) =>
    supabase.rpc("admin_set_user_status", {
      _user_id: id,
      _status: status,
      ...(reason ? { _reason: reason } : {}),
    }),
  );

export const useSetUserRole = () =>
  useAdminAction(({ id, role }: { id: string; role: UserRole }) =>
    supabase.rpc("admin_set_user_role", { _user_id: id, _role: role }),
  );
