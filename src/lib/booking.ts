import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import ru from "@/i18n/ru";
import { useAuth } from "@/lib/auth";

export type BookingStatus = "new" | "accepted" | "rejected" | "completed" | "cancelled";

export type PublicTour = {
  id: string;
  slug: string;
  title: string;
  short_description: string | null;
  description: string | null;
  price_kgs: number;
  max_participants: number | null;
  duration_hours: number | null;
  status: string;
  cover_url: string | null;
  organizer: { display_name: string; slug: string; logo_url: string | null } | null;
};

export type MyBooking = {
  id: string;
  status: BookingStatus;
  desired_date: string;
  participants_count: number;
  cancel_reason: string | null;
  created_at: string;
  tour: { title: string; slug: string; price_kgs: number } | null;
};

export type NewBooking = {
  tour_id: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string | null;
  desired_date: string;
  participants_count: number;
  comment: string | null;
};

/** Upper bound on participants when a tour has no max_participants (mirrors create_booking). */
export const DEFAULT_MAX_PARTICIPANTS = 50;

const keys = {
  tour: (slug: string) => ["tour", slug] as const,
  openBooking: (uid: string | null, tourId: string) => ["bookings", uid, "open", tourId] as const,
  mine: (uid: string | null) => ["bookings", uid, "mine"] as const,
  all: (uid: string | null) => ["bookings", uid] as const,
};

export function usePublicTour(slug: string) {
  return useQuery({
    queryKey: keys.tour(slug),
    queryFn: async (): Promise<PublicTour | null> => {
      const { data, error } = await supabase
        .from("tours")
        .select(
          "id, slug, title, short_description, description, price_kgs, max_participants, duration_hours, status, organizer_profiles(display_name, slug, logo_url), tour_media(url, is_cover, sort_order)",
        )
        .eq("slug", slug)
        .is("deleted_at", null)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const media = [...(data.tour_media ?? [])].sort(
        (a, b) => Number(b.is_cover) - Number(a.is_cover) || a.sort_order - b.sort_order,
      );
      return {
        id: data.id,
        slug: data.slug,
        title: data.title,
        short_description: data.short_description,
        description: data.description,
        price_kgs: data.price_kgs,
        max_participants: data.max_participants,
        duration_hours: data.duration_hours,
        status: data.status,
        cover_url: media[0]?.url ?? null,
        organizer: data.organizer_profiles ?? null,
      };
    },
  });
}

/** The signed-in tourist's pending ('new') booking for a tour, if any. */
export function useMyOpenBooking(tourId: string | undefined, enabled: boolean) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.openBooking(uid, tourId ?? ""),
    enabled: enabled && !!uid && !!tourId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bookings")
        .select("id")
        .eq("tour_id", tourId!)
        .eq("tourist_id", uid!)
        .eq("status", "new")
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export function useMyBookings() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.mine(uid),
    enabled: !!uid,
    queryFn: async (): Promise<MyBooking[]> => {
      const { data, error } = await supabase
        .from("bookings")
        .select(
          "id, status, desired_date, participants_count, cancel_reason, created_at, tours(title, slug, price_kgs)",
        )
        .eq("tourist_id", uid!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data.map((b) => ({
        id: b.id,
        status: b.status as BookingStatus,
        desired_date: b.desired_date,
        participants_count: b.participants_count,
        cancel_reason: b.cancel_reason,
        created_at: b.created_at,
        tour: b.tours ?? null,
      }));
    },
  });
}

export function useCreateBooking() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: NewBooking): Promise<string> => {
      const { data, error } = await supabase.rpc("create_booking", {
        ...input,
        contact_email: input.contact_email ?? "",
        comment: input.comment ?? "",
      });
      if (error) throw error;
      return data;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: keys.all(uid) }),
  });
}

/** create_booking raises errors with a machine-readable `hint`. */
export function bookingErrorMessage(error: unknown): string {
  const hint = (error as { hint?: string } | null)?.hint ?? "";
  const messages: Record<string, string> = ru.booking.errors;
  return messages[hint] ?? ru.auth.errors.generic;
}

/** Tomorrow at local midnight — the earliest selectable date. */
export function tomorrow() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 1);
  return d;
}

/** yyyy-MM-dd in local time (not UTC, which could shift the day). */
export function toISODate(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
