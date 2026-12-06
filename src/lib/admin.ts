import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { SiteLang } from "@/i18n";
import ru from "@/i18n/ru";
import { useAuth, type UserRole } from "@/lib/auth";
import { errorCode } from "@/lib/errors";
import { isMissingFunction, rpc } from "@/lib/rpc";
import { isAdminProfile } from "@/lib/staff";
import { untypedSupabase } from "@/lib/tours";
import { fetchPublicTour, fetchTourPage, kickNotifications, type PublicTour } from "@/lib/booking";
import type { BookingStatus } from "@/lib/booking";
import type { TourStatus } from "@/lib/organizer";
import { rejectionCodesOf, type RejectionCode } from "@/lib/tourRejection";

type Functions = Database["public"]["Functions"];
export type AdminStats = Functions["admin_overview_stats"]["Returns"][number];
/** is_moderator comes with the moderators migration (docs/moderators.md); the generated types lag behind it. */
export type AdminUser = Functions["admin_list_users"]["Returns"][number] & {
  is_moderator?: boolean | null;
};
export type AdminTourRow = Functions["admin_list_tours"]["Returns"][number];
export type UserStatus = "active" | "blocked";
export type AdminBooking = Functions["admin_list_bookings"]["Returns"][number];
export type AdminReport = Functions["admin_list_review_reports"]["Returns"][number];
export type AdminReview = Functions["admin_list_reviews"]["Returns"][number];
export type AuditEntry = Functions["admin_list_audit_log"]["Returns"][number];
export type ReportStatus = "new" | "resolved" | "dismissed";
export type ReviewStatus = "published" | "hidden";
/** A tour status, or "deleted" for soft-deleted tours. */
export type AdminTourStatus = TourStatus | "deleted";

export const USER_ROLES: UserRole[] = ["tourist", "organizer", "admin"];
/** The «Тип» filter of /admin/users: the derived roles plus the moderator flag. */
export type UserFilterRole = UserRole | "moderator";
export const USER_FILTER_ROLES: UserFilterRole[] = [...USER_ROLES, "moderator"];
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

export type UserFilters = { q?: string; role?: UserFilterRole; status?: UserStatus; page?: number };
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
  const code = errorCode(error);
  const byCode: Record<string, string> = ru.admin.errorsByCode;
  if (code && byCode[code]) return byCode[code];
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

/** admin_overview_stats: admins only — a moderator never calls it (`enabled`). */
export function useAdminStats(enabled = true) {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "stats"],
    enabled: !!uid && enabled,
    queryFn: async (): Promise<AdminStats | null> => {
      const { data, error } = await supabase.rpc("admin_overview_stats");
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });
}

/** moderator_queue_counts(): what waits for a moderator (docs/moderators.md). */
export type ModeratorQueue = {
  pending_tours: number;
  edited_tours: number;
  reports_new: number;
  contest_entries_pending: number;
  contest_comments_pending: number;
  contest_reports_new: number;
  /** Hike claims waiting for a decision (docs/xp-claims.md); 0 before the migration. */
  xp_claims: number;
};

export function useModeratorQueue(enabled = true) {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "moderator-queue"],
    enabled: !!uid && enabled,
    queryFn: async (): Promise<ModeratorQueue | null> => {
      const { data, error } = await untypedSupabase.rpc("moderator_queue_counts");
      if (error) throw error;
      const row = (data as ModeratorQueue[] | null)?.[0];
      return row
        ? {
            pending_tours: Number(row.pending_tours),
            edited_tours: Number(row.edited_tours),
            reports_new: Number(row.reports_new),
            contest_entries_pending: Number(row.contest_entries_pending),
            contest_comments_pending: Number(row.contest_comments_pending),
            contest_reports_new: Number(row.contest_reports_new),
            xp_claims: Number(row.xp_claims ?? 0),
          }
        : null;
    },
  });
}

/**
 * The moderation queues for whoever is signed in: admins read them from
 * admin_overview_stats (one request they make anyway), moderators from
 * moderator_queue_counts — so no admin-only RPC fails in a moderator's console.
 */
export function useStaffQueue() {
  const { profile } = useAuth();
  const admin = isAdminProfile(profile);
  const stats = useAdminStats(admin);
  const queue = useModeratorQueue(!admin);
  const source = admin ? stats : queue;
  const data = source.data
    ? {
        pending_tours: Number(source.data.pending_tours),
        edited_tours: Number(source.data.edited_tours),
        reports_new: Number(source.data.reports_new),
      }
    : null;
  return { data, isPending: source.isPending, isError: source.isError, refetch: source.refetch };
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
  /** The reasons ticked at the last rejection (docs/moderators.md, «Причины отказа»). */
  rejection_codes: RejectionCode[];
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
        // "*": rejection_codes is there once its migration is applied, and the page works before.
        supabase.from("tours").select("*").eq("id", id).maybeSingle(),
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
        rejection_codes: rejectionCodesOf((m as { rejection_codes?: unknown }).rejection_codes),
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
 * audit log). An action can touch tours, reviews, bookings and reference
 * data at once, so afterwards every cached query is refetched.
 */
function useAdminAction<V, R = unknown>(
  run: (vars: V) => PromiseLike<{ data?: R | null; error: unknown }>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: V) => {
      const { data, error } = await run(vars);
      if (error) throw error;
      return data ?? null;
    },
    onSettled: () => void qc.invalidateQueries(),
  });
}

/** The organizer learns of it in Telegram and by email (docs/moderators.md, «Причины отказа»): the workers start now. */
export const usePublishTour = () =>
  useAdminAction(async (id: string) => {
    const result = await supabase.rpc("admin_publish_tour", { _tour_id: id });
    if (!result.error) kickNotifications();
    return result;
  });

/**
 * Rejects with the reasons ticked and an optional note (admin_reject_tour_v2).
 * Before its migration is applied the old function gets the reasons' titles
 * and the note as one text.
 */
export const useRejectTour = () =>
  useAdminAction(
    async ({ id, codes, reason }: { id: string; codes: RejectionCode[]; reason: string }) => {
      const note = reason.trim();
      let result: { error: unknown };
      try {
        await rpc("admin_reject_tour_v2", { _tour_id: id, _codes: codes, _reason: note || null });
        result = { error: null };
      } catch (e) {
        if (!isMissingFunction(e)) return { error: e };
        const titles = codes.map((c) => ru.tourEditor.rejection.reasons[c].title).join("; ");
        result = await supabase.rpc("admin_reject_tour", {
          _tour_id: id,
          _reason: (note ? `${titles}: ${note}` : titles).slice(0, 500),
        });
      }
      if (!result.error) kickNotifications();
      return result;
    },
  );

export const useSetTourHidden = () =>
  useAdminAction(({ id, hidden, reason }: { id: string; hidden: boolean; reason?: string }) =>
    supabase.rpc("admin_set_tour_hidden", {
      _tour_id: id,
      _hidden: hidden,
      ...(reason ? { _reason: reason } : {}),
    }),
  );

/** A published (or hidden) tour's changed translation is checked: the "edited" flag goes. */
export const useMarkTourReviewed = () =>
  useAdminAction((id: string) => supabase.rpc("admin_mark_tour_reviewed", { _tour_id: id }));

/* ---------------- «Взять в работу» ---------------- */

/** How often an open tour renews its claim; a claim lives 30 minutes. */
const CLAIM_RENEW_MS = 10 * 60 * 1000;

/** A row of the queue another moderator is checking now (admin_list_tours). */
export const claimedByOther = (row: AdminTourRow, uid: string | null | undefined) =>
  !!row.review_claimed_by && row.review_claimed_by !== uid;

/**
 * The claim of a tour waiting for review (docs/moderators.md, «Кто проверяет
 * тур»): while `active`, the tour is claimed and the claim renewed every 10
 * minutes when the tab is visible; leaving the screen releases it.
 * `claimedBy` is the name of another moderator checking the tour, if any.
 * `claim()` claims now and returns that name (null when the tour is ours):
 * publishing asks to confirm when it is someone else's.
 */
export function useTourReviewClaim(tourId: string, active: boolean) {
  const { uid } = useAdminKey();
  const qc = useQueryClient();
  const [claimedBy, setClaimedBy] = useState<string | null>(null);
  const held = useRef(false);

  const claim = useCallback(async (): Promise<string | null> => {
    try {
      await rpc("staff_claim_tour_review", { p_tour_id: tourId });
      held.current = true;
      setClaimedBy(null);
      return null;
    } catch (e) {
      if (errorCode(e) !== "review_claimed") return null;
      const name = (e as { details?: string | null }).details || ru.admin.errors.review_claimed;
      setClaimedBy(name);
      return name;
    } finally {
      // The queue's «Проверяет» column.
      void qc.invalidateQueries({ queryKey: ["admin", uid, "tours"] });
    }
  }, [tourId, qc, uid]);

  useEffect(() => {
    if (!active) return;
    void claim();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void claim();
    }, CLAIM_RENEW_MS);
    return () => clearInterval(timer);
  }, [active, claim]);

  useEffect(
    () => () => {
      if (!held.current) return;
      held.current = false;
      void rpc("staff_release_tour_review", { p_tour_id: tourId })
        .catch(() => undefined)
        .then(() => qc.invalidateQueries({ queryKey: ["admin", uid, "tours"] }));
    },
    [tourId, qc, uid],
  );

  return { claimedBy, claim };
}

/** The tour page in another language, as visitors of that version see it. */
export function useAdminTourIn(slug: string | undefined, lang: SiteLang, enabled: boolean) {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "tour-in", slug, lang],
    enabled: !!uid && !!slug && enabled,
    queryFn: () => fetchTourPage(slug!, lang),
  });
}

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

export const useSetAdmin = () =>
  useAdminAction(({ id, value }: { id: string; value: boolean }) =>
    supabase.rpc("admin_set_admin", { user_id: id, value }),
  );

/** admin_set_moderator (docs/moderators.md): admins grant or revoke the role. */
export const useSetModerator = () =>
  useAdminAction(({ id, value }: { id: string; value: boolean }) =>
    untypedSupabase.rpc("admin_set_moderator", { user_id: id, value }),
  );

/*
 * The right to edit tours (docs/moderators.md, «Право править туры»): an admin
 * always has it, a moderator — when an admin gave it.
 */

/** Whether the viewer may open «Править» on a tour. The database checks the same in admin_save_tour. */
export function useCanEditTours(): { allowed: boolean; loading: boolean } {
  const { uid, key } = useAdminKey();
  const { profile } = useAuth();
  const admin = !!profile?.is_admin;
  const own = useQuery({
    queryKey: [...key, "tour-editor"],
    enabled: !!uid && !admin,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await untypedSupabase.rpc("is_tour_editor");
      if (error) throw error;
      return data === true;
    },
  });
  return { allowed: admin || own.data === true, loading: !admin && own.isPending };
}

/** The moderators who have the right, by account id (staff_tour_editors). */
export function useTourEditors() {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "tour-editors"],
    enabled: !!uid,
    queryFn: async (): Promise<Set<string>> => {
      const { data, error } = await untypedSupabase.rpc("staff_tour_editors");
      if (error) throw error;
      return new Set(((data as { id: string }[] | null) ?? []).map((row) => row.id));
    },
  });
}

/** admin_set_tour_editor: admins give the right to a moderator or take it back. */
export const useSetTourEditor = () =>
  useAdminAction(({ id, value }: { id: string; value: boolean }) =>
    untypedSupabase.rpc("admin_set_tour_editor", { user_id: id, value }),
  );

/* ---------------- Bookings ---------------- */

/** «Без ответа > 24 ч» / «> 48 ч» (docs/booking-emails.md, «Напоминания»). */
export const UNANSWERED_HOURS = [24, 48] as const;
export type UnansweredHours = (typeof UNANSWERED_HOURS)[number];

export type BookingFilters = {
  status?: BookingStatus;
  tour?: string;
  from?: string;
  to?: string;
  q?: string;
  page?: number;
  /** Still «new» and older than that many hours, the oldest first. */
  unanswered?: UnansweredHours;
};

export function useAdminBookings(filters: BookingFilters) {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "bookings", filters],
    enabled: !!uid,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<Page<AdminBooking>> => {
      const { data, error } = await supabase.rpc("admin_list_bookings", {
        ...(filters.status ? { _status: filters.status } : {}),
        ...(filters.tour ? { _tour_id: filters.tour } : {}),
        ...(filters.from ? { _date_from: filters.from } : {}),
        ...(filters.to ? { _date_to: filters.to } : {}),
        ...(filters.q ? { _search: filters.q } : {}),
        // Only with the filter: the list works before the migration that adds it.
        ...(filters.unanswered ? { _unanswered_hours: filters.unanswered } : {}),
        _limit: PAGE_SIZE,
        _offset: ((filters.page ?? 1) - 1) * PAGE_SIZE,
      });
      if (error) throw error;
      return { rows: data ?? [], total: Number(data?.[0]?.total_count ?? 0) };
    },
  });
}

/**
 * How many requests nobody answered for `hours` hours — the admin's list «Без
 * ответа» on the overview. null when it cannot be read (before the migration).
 */
export function useUnansweredCount(hours: UnansweredHours, enabled = true) {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "bookings-unanswered", hours],
    enabled: !!uid && enabled,
    queryFn: async (): Promise<number | null> => {
      try {
        const rows = await rpc<AdminBooking[]>("admin_list_bookings", {
          _unanswered_hours: hours,
          _limit: 1,
        });
        return Number(rows?.[0]?.total_count ?? 0);
      } catch {
        return null;
      }
    },
  });
}

/** Every tour (admins read all of them), for the bookings filter. */
export function useAdminTourOptions() {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "tour-options"],
    enabled: !!uid,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.from("tours").select("id, title").order("title");
      if (error) throw error;
      return data;
    },
  });
}

export const useChangeBookingStatus = () =>
  useAdminAction(
    async ({ id, status, comment }: { id: string; status: BookingStatus; comment: string }) => {
      const result = await supabase.rpc("admin_change_booking_status", {
        _booking_id: id,
        _new_status: status,
        _comment: comment,
      });
      // The tourist and the organizer are told (docs/booking-emails.md).
      if (!result.error) kickNotifications();
      return result;
    },
  );

/* ---------------- Reviews and reports ---------------- */

export function useAdminReports(filters: { status?: ReportStatus; page?: number }) {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "reports", filters],
    enabled: !!uid,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<Page<AdminReport>> => {
      const { data, error } = await supabase.rpc("admin_list_review_reports", {
        ...(filters.status ? { _status: filters.status } : {}),
        _limit: PAGE_SIZE,
        _offset: ((filters.page ?? 1) - 1) * PAGE_SIZE,
      });
      if (error) throw error;
      return { rows: data ?? [], total: Number(data?.[0]?.total_count ?? 0) };
    },
  });
}

export function useAdminReviews(filters: { status?: ReviewStatus; q?: string; page?: number }) {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "reviews", filters],
    enabled: !!uid,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<Page<AdminReview>> => {
      const { data, error } = await supabase.rpc("admin_list_reviews", {
        ...(filters.status ? { _status: filters.status } : {}),
        ...(filters.q ? { _search: filters.q } : {}),
        _limit: PAGE_SIZE,
        _offset: ((filters.page ?? 1) - 1) * PAGE_SIZE,
      });
      if (error) throw error;
      return { rows: data ?? [], total: Number(data?.[0]?.total_count ?? 0) };
    },
  });
}

export const useSetReviewHidden = () =>
  useAdminAction(({ id, hidden, comment }: { id: string; hidden: boolean; comment?: string }) =>
    supabase.rpc("admin_set_review_hidden", {
      _review_id: id,
      _hidden: hidden,
      ...(comment ? { _comment: comment } : {}),
    }),
  );

export const useDismissReport = () =>
  useAdminAction((id: string) => supabase.rpc("admin_dismiss_report", { _report_id: id }));

/* ---------------- Reference data ---------------- */

export type Category = Database["public"]["Tables"]["categories"]["Row"];
export type Region = Database["public"]["Tables"]["regions"]["Row"];
export type Location = Database["public"]["Tables"]["locations"]["Row"];

/** Reference tables are publicly readable; the admin lists include inactive categories. */
export function useReferenceData() {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "references"],
    enabled: !!uid,
    queryFn: async () => {
      const [categories, regions, locations] = await Promise.all([
        supabase.from("categories").select("*").order("sort_order").order("name_ru"),
        supabase.from("regions").select("*").order("name_ru"),
        supabase.from("locations").select("*").order("name_ru"),
      ]);
      if (categories.error) throw categories.error;
      if (regions.error) throw regions.error;
      if (locations.error) throw locations.error;
      return { categories: categories.data, regions: regions.data, locations: locations.data };
    },
  });
}

export type CategoryInput = {
  id: string | null;
  name_ru: string;
  name_en: string;
  icon: string;
  sort_order: number;
  is_active: boolean;
};

export const useSaveCategory = () =>
  useAdminAction((c: CategoryInput) =>
    supabase.rpc("admin_save_category", {
      // null creates a category; the generated type says string.
      _id: c.id as string,
      _name_ru: c.name_ru,
      _name_en: c.name_en,
      _icon: c.icon,
      _sort_order: c.sort_order,
      _is_active: c.is_active,
    }),
  );

export const useSaveRegion = () =>
  useAdminAction((r: { id: string | null; name_ru: string; name_en: string }) =>
    supabase.rpc("admin_save_region", {
      _id: r.id as string,
      _name_ru: r.name_ru,
      _name_en: r.name_en,
    }),
  );

/** Where a place is (docs/weather.md): all null — no coordinates. */
export type LocationPoint = { lat: number | null; lng: number | null; altitude: number | null };

export type LocationInput = {
  id: string | null;
  region_id: string;
  name_ru: string;
  name_en: string;
  synonyms: string[];
  /** Changed coordinates; undefined — left as they are. */
  point?: LocationPoint | undefined;
};

/** The names (admin_save_location), then the coordinates when they changed (admin_set_location_point). */
export const useSaveLocation = () =>
  useAdminAction(async (l: LocationInput) => {
    const saved = await supabase.rpc("admin_save_location", {
      _id: l.id as string,
      _region_id: l.region_id,
      _name_ru: l.name_ru,
      _name_en: l.name_en,
      _synonyms: l.synonyms,
    });
    if (saved.error || !l.point || !saved.data) return saved;
    try {
      await rpc("admin_set_location_point", {
        _id: saved.data,
        _lat: l.point.lat,
        _lng: l.point.lng,
        _altitude: l.point.altitude,
      });
    } catch (error) {
      return { data: saved.data, error };
    }
    return saved;
  });

/**
 * The coordinates typed in the form → a point, or the error code. «41,83» and
 * «41.83» are the same; a whole «41.83, 75.13» in the latitude is split by the form.
 */
export function parseLocationPoint(
  lat: string,
  lng: string,
  altitude: string,
): LocationPoint | "invalid_point" {
  const num = (v: string) => (v.trim() === "" ? null : Number(v.trim().replace(",", ".")));
  const p = { lat: num(lat), lng: num(lng), altitude: num(altitude) };
  const bad = (v: number | null, min: number, max: number) =>
    v !== null && (!Number.isFinite(v) || v < min || v > max);
  if (
    (p.lat === null) !== (p.lng === null) ||
    bad(p.lat, -90, 90) ||
    bad(p.lng, -180, 180) ||
    bad(p.altitude, -500, 9000) ||
    (p.altitude !== null && (p.lat === null || !Number.isInteger(p.altitude)))
  )
    return "invalid_point";
  return p;
}

/* ---------------- Audit log ---------------- */

export type LogFilters = {
  admin?: string;
  action?: string;
  from?: string;
  to?: string;
  page?: number;
};

export function useAuditLog(filters: LogFilters) {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "log", filters],
    enabled: !!uid,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<Page<AuditEntry>> => {
      const { data, error } = await supabase.rpc("admin_list_audit_log", {
        ...(filters.admin ? { _admin_id: filters.admin } : {}),
        ...(filters.action ? { _action: filters.action } : {}),
        ...(filters.from ? { _date_from: filters.from } : {}),
        ...(filters.to ? { _date_to: filters.to } : {}),
        _limit: PAGE_SIZE,
        _offset: ((filters.page ?? 1) - 1) * PAGE_SIZE,
      });
      if (error) throw error;
      return { rows: data ?? [], total: Number(data?.[0]?.total_count ?? 0) };
    },
  });
}

/** Everyone who acted in the log, plus the current admins and moderators, with their flags. */
export type AuditActor = {
  id: string;
  name: string | null;
  email: string | null;
  is_admin?: boolean | null;
  is_moderator?: boolean | null;
};

export function useAuditAdmins() {
  const { uid, key } = useAdminKey();
  return useQuery({
    queryKey: [...key, "log-admins"],
    enabled: !!uid,
    queryFn: async (): Promise<AuditActor[]> => {
      const { data, error } = await untypedSupabase.rpc("admin_audit_admins");
      if (error) throw error;
      return (data as AuditActor[] | null) ?? [];
    },
  });
}

/** "YYYY-MM-DD" → "04.10.2026" (a date without time, no timezone shift). */
export function formatDay(day: string) {
  const [y, m, d] = day.split("-");
  return `${d}.${m}.${y}`;
}
