/**
 * Departures and seats (docs/departures.md): the dates of a group tour with
 * their seats. A traveller books a departure (book_departure) or, when the
 * organizer allows it, another date (create_booking, as before); a full
 * departure has a waitlist. The organizer's cabinet adds dates one by one or
 * as a weekly series, changes seats, closes the booking and cancels a
 * departure. Everything goes through the database's functions
 * (supabase/migrations/20261126100000_cc_tour_departures.sql).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDate, type SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { kickNotifications, parseISODate, toISODate } from "@/lib/booking";
import { untypedSupabase } from "@/lib/tours";

/** A departure on the tour page. */
export type TourDeparture = {
  id: string;
  /** yyyy-MM-dd */
  starts_on: string;
  seats_left: number;
  /** open — bookable; full — no seats (the waitlist); closed — the organizer closed it. */
  status: "open" | "full" | "closed";
  /** The visitor waits for a seat on it. */
  waiting: boolean;
};

export type TourDepartures = {
  /** «Другая дата»: a booking for the traveller's own date. */
  allow_custom_date: boolean;
  departures: TourDeparture[];
};

/** A departure in the organizer's cabinet. */
export type OrganizerDeparture = {
  id: string;
  starts_on: string;
  seats: number;
  taken: number;
  status: "open" | "closed";
  /** The date has come: nothing to change any more. */
  past: boolean;
  new_count: number;
  accepted_count: number;
  waitlist: number;
};

export type OrganizerDepartures = {
  tour: {
    id: string;
    title: string;
    slug: string;
    status: string;
    format: string;
    max_participants: number | null;
    allow_custom_date: boolean;
  };
  departures: OrganizerDeparture[];
};

export const departureKeys = {
  tour: (tourId: string, uid: string | null) => ["departures", "tour", tourId, uid] as const,
  organizer: (tourId: string, uid: string | null) =>
    ["departures", "organizer", tourId, uid] as const,
};

const NONE: TourDepartures = { allow_custom_date: true, departures: [] };

/** The upcoming departures of a tour (guests too). Individual tours have none. */
export function useTourDepartures(tourId: string, enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: departureKeys.tour(tourId, uid),
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<TourDepartures> => {
      const { data, error } = await untypedSupabase.rpc("get_tour_departures", {
        p_tour_id: tourId,
      });
      if (error) throw error;
      return (data as TourDepartures | null) ?? NONE;
    },
  });
}

/** Whether a tour is booked only on its departures (and has none to book now). */
export function departuresOnly(d: TourDepartures | undefined) {
  return !!d && !d.allow_custom_date;
}

export function hasOpenDeparture(d: TourDepartures | undefined) {
  return !!d?.departures.some((x) => x.status === "open");
}

export type DepartureBooking = {
  departure_id: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string | null;
  participants_count: number;
  comment: string | null;
};

/** «Отправить заявку» on a departure: the seat is held while the request is new. */
export function useBookDeparture(tourId: string, lang: SiteLang = "ru") {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: DepartureBooking): Promise<string> => {
      // As create_booking: the booking is sent in the page's language.
      if (lang !== "ru") await untypedSupabase.rpc("set_preferred_language", { p_lang: lang });
      const { data, error } = await untypedSupabase.rpc("book_departure", {
        p_departure_id: input.departure_id,
        contact_name: input.contact_name,
        contact_phone: input.contact_phone,
        contact_email: input.contact_email ?? "",
        participants_count: input.participants_count,
        comment: input.comment ?? "",
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: kickNotifications,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["bookings", uid] });
      void qc.invalidateQueries({ queryKey: departureKeys.tour(tourId, uid) });
    },
  });
}

/** «Сообщить, если освободится» and back. */
export function useDepartureWaitlist(tourId: string) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { departureId: string; on: boolean }) => {
      const { data, error } = await untypedSupabase.rpc("set_departure_waitlist", {
        p_departure_id: input.departureId,
        p_on: input.on,
      });
      if (error) throw error;
      return data as boolean;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: departureKeys.tour(tourId, uid) }),
  });
}

/* ---------------- the organizer ---------------- */

export function useOrganizerDepartures(tourId: string) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: departureKeys.organizer(tourId, uid),
    enabled: !!uid,
    queryFn: async (): Promise<OrganizerDepartures> => {
      const { data, error } = await untypedSupabase.rpc("organizer_tour_departures", {
        p_tour_id: tourId,
      });
      if (error) throw error;
      return data as OrganizerDepartures;
    },
  });
}

function useOrganizerMutation<V, R>(tourId: string, run: (v: V) => Promise<R>) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: departureKeys.organizer(tourId, uid) });
      void qc.invalidateQueries({ queryKey: ["departures", "tour", tourId] });
      // Cancelling a departure cancels its bookings.
      void qc.invalidateQueries({ queryKey: ["organizer", uid] });
    },
  });
}

async function call<R>(fn: string, args: Record<string, unknown>): Promise<R> {
  const { data, error } = await untypedSupabase.rpc(fn, args);
  if (error) throw error;
  return data as R;
}

/** Adds dates (one or a series); dates already there are skipped. Returns how many were added. */
export const useAddDepartures = (tourId: string) =>
  useOrganizerMutation(tourId, (v: { dates: string[]; seats: number }) =>
    call<number>("organizer_add_departures", {
      p_tour_id: tourId,
      p_dates: v.dates,
      p_seats: v.seats,
    }),
  );

export const useUpdateDeparture = (tourId: string) =>
  useOrganizerMutation(tourId, (v: { id: string; seats?: number; status?: "open" | "closed" }) =>
    call<null>("organizer_update_departure", {
      p_departure_id: v.id,
      p_seats: v.seats ?? null,
      p_status: v.status ?? null,
    }),
  );

/** Cancels a departure: its bookings are cancelled with the reason. Returns how many. */
export const useCancelDeparture = (tourId: string) =>
  useOrganizerMutation(tourId, async (v: { id: string; reason: string | null }) => {
    const n = await call<number>("organizer_cancel_departure", {
      p_departure_id: v.id,
      p_reason: v.reason,
    });
    if (n > 0) kickNotifications();
    return n;
  });

export const useSetAllowCustomDate = (tourId: string) =>
  useOrganizerMutation(tourId, (allow: boolean) =>
    call<boolean>("set_tour_allow_custom_date", { p_tour_id: tourId, p_allow: allow }),
  );

/* ---------------- dates ---------------- */

/**
 * «Каждую субботу с 1 июня по 31 августа»: the dates from `from` to `to`
 * (both counted) on the given weekdays (0 — Sunday … 6 — Saturday), at most
 * `limit`. yyyy-MM-dd in, yyyy-MM-dd out.
 */
export function seriesDates(from: string, to: string, weekdays: number[], limit = 120): string[] {
  const start = parseISODate(from);
  const end = parseISODate(to);
  const days = new Set(weekdays);
  const out: string[] = [];
  if (!days.size || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return out;
  for (const d = new Date(start); d <= end && out.length < limit; d.setDate(d.getDate() + 1)) {
    if (days.has(d.getDay())) out.push(toISODate(d));
  }
  return out;
}

/** «сб, 12 июля» / "Sat, July 12": the date of a departure with its weekday. */
export function departureDate(lang: SiteLang, isoDate: string) {
  return formatDate(lang, parseISODate(isoDate), {
    weekday: "short",
    day: "numeric",
    month: "long",
  });
}
