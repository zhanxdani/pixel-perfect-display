import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { kickTelegramNotifications } from "@/lib/telegram";
import { kickPushNotifications } from "@/lib/push";
import { dictionary, formatDate, isSiteLang, useDictionary, type SiteLang } from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";
import type { Database } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/auth";
import { parseLeagueDiscount, type LeagueDiscountSnapshot } from "@/lib/leagueRewards";
import { untypedSupabase } from "@/lib/tours";
import { fetchTourWorld, isWorldCategory, toTourWorld, type TourWorld } from "@/lib/world";
import type { Lang, TourPage } from "@/types/i18n";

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
  photos: string[];
  organizer: { id: string; display_name: string; slug: string; logo_url: string | null } | null;
  /** «Написать в WhatsApp» (docs/whatsapp-button.md): digits with the country code; null — no button. */
  whatsapp?: string | null;
  format: string;
  min_participants: number | null;
  difficulty: string;
  min_age: number | null;
  start_point: string | null;
  end_point: string | null;
  requirements: string | null;
  included: string[];
  not_included: string[];
  what_to_bring: string[];
  days: { day_number: number; title: string | null; description: string | null }[];
  locations: string[];
  /** Regions of its places and its categories: links to the catalog filtered by them. */
  regions?: { id: string; name: string }[];
  categories?: { id: string; name: string; slug?: string }[];
  /** A trip abroad: route, activities, package (docs/world-tours.md); null otherwise. */
  world?: TourWorld | null;
  /** Set by get_tour_page (other languages): where the texts come from. */
  i18n?: {
    is_translated: boolean;
    translation_source: "organizer" | "auto" | null;
    original_language: Lang;
    content_language: Lang;
  };
};

export const BOOKING_STATUSES: BookingStatus[] = [
  "new",
  "accepted",
  "completed",
  "rejected",
  "cancelled",
];

type BookingTour = {
  id: string;
  title: string;
  slug: string;
  price_kgs: number;
  cover_url: string | null;
  /** «Позвать друзей»: a trip needs room for two (the tourist's own bookings). */
  min_participants?: number | null;
  max_participants?: number | null;
  /** The organizer's own bookings: where the group meets ({точка_сбора} of a reply template). */
  start_point?: string | null;
};

export type MyBooking = {
  id: string;
  status: BookingStatus;
  desired_date: string;
  participants_count: number;
  comment: string | null;
  cancel_reason: string | null;
  created_at: string;
  status_changed_at: string | null;
  tour: BookingTour | null;
};

export type OrganizerBooking = MyBooking & {
  /** The traveller booked with an account: the chat of the booking is there (docs/booking-chat.md). */
  has_account: boolean;
  contact_name: string;
  contact_phone: string;
  contact_email: string | null;
  /** The tourist's site language when they booked: the organizer can answer in it. */
  language: Lang;
  /** The league discount fixed when the booking was made (docs/xp.md, «Награды»). */
  league_discount: LeagueDiscountSnapshot | null;
};

export type OrganizerContacts =
  Database["public"]["Functions"]["my_booking_organizer_contacts"]["Returns"][number];
export type BookingHistoryEntry = Database["public"]["Tables"]["booking_status_history"]["Row"];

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
  contacts: (uid: string | null) => ["bookings", uid, "contacts"] as const,
  reviewed: (uid: string | null) => ["bookings", uid, "reviewed"] as const,
  organizer: (uid: string | null) => ["bookings", uid, "organizer"] as const,
  newCount: (uid: string | null) => ["bookings", uid, "new-count"] as const,
  tripsUpdates: (uid: string | null, seenAt: string | null) =>
    ["bookings", uid, "trips-updates", seenAt] as const,
  history: (uid: string | null, id: string) => ["bookings", uid, "history", id] as const,
  all: (uid: string | null) => ["bookings", uid] as const,
};

/**
 * Everything the tour page shows, by slug (public page) or by id (admin
 * preview, which may also open deleted tours). RLS decides what is visible.
 */
export async function fetchPublicTour(
  match: { slug: string } | { id: string },
  { includeDeleted = false } = {},
): Promise<PublicTour | null> {
  let query = supabase
    .from("tours")
    .select(
      "id, slug, title, short_description, description, price_kgs, min_participants, max_participants, duration_hours, status, format, difficulty, min_age, start_point, end_point, requirements, included, not_included, what_to_bring, whatsapp, organizer_profiles(id, display_name, slug, logo_url, public_whatsapp), tour_media(url, is_cover, sort_order), tour_days(day_number, title, description), tour_locations(locations(name_ru, regions(id, name_ru))), tour_categories(categories(id, name_ru, slug))",
    );
  query = "slug" in match ? query.eq("slug", match.slug) : query.eq("id", match.id);
  if (!includeDeleted) query = query.is("deleted_at", null);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  if (!data) return null;
  // A «Вокруг света» tour: its route, activities and package (docs/world-tours.md).
  // Not read (the tables are not there yet): the page shows the tour without it.
  const world = (data.tour_categories ?? []).some((c) => isWorldCategory(c.categories))
    ? await fetchTourWorld(data.id).catch(() => null)
    : null;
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
    photos: media.map((m) => m.url),
    organizer: data.organizer_profiles
      ? {
          id: data.organizer_profiles.id,
          display_name: data.organizer_profiles.display_name,
          slug: data.organizer_profiles.slug,
          logo_url: data.organizer_profiles.logo_url,
        }
      : null,
    // The tour's own number, else the one the organizer shows on the profile.
    whatsapp: data.whatsapp ?? data.organizer_profiles?.public_whatsapp ?? null,
    format: data.format,
    min_participants: data.min_participants,
    difficulty: data.difficulty,
    min_age: data.min_age,
    start_point: data.start_point,
    end_point: data.end_point,
    requirements: data.requirements,
    included: data.included ?? [],
    not_included: data.not_included ?? [],
    what_to_bring: data.what_to_bring ?? [],
    days: [...(data.tour_days ?? [])].sort((a, b) => a.day_number - b.day_number),
    locations: (data.tour_locations ?? [])
      .map((l) => l.locations?.name_ru)
      .filter((n): n is string => !!n),
    regions: uniqueById(
      (data.tour_locations ?? []).flatMap((l) =>
        l.locations?.regions
          ? [{ id: l.locations.regions.id, name: l.locations.regions.name_ru }]
          : [],
      ),
    ),
    categories: (data.tour_categories ?? []).flatMap((c) =>
      c.categories
        ? [{ id: c.categories.id, name: c.categories.name_ru, slug: c.categories.slug }]
        : [],
    ),
    world,
  };
}

const uniqueById = <T extends { id: string }>(items: T[]) => [
  ...new Map(items.map((i) => [i.id, i])).values(),
];

/**
 * The tour page in a language (get_tour_page, docs/i18n.md), in the shape the
 * page reads: texts from the translation when there is one, the original
 * otherwise; place names in that language. null when there is no such tour
 * or it is not visible.
 */
export async function fetchTourPage(slug: string, lang: SiteLang): Promise<PublicTour | null> {
  const { data, error } = await untypedSupabase.rpc("get_tour_page", {
    p_slug: slug,
    p_lang: lang,
  });
  if (error) throw error;
  const page = data as TourPage | null;
  if (!page) return null;
  const t = page.tour;
  return {
    id: t.id,
    slug: t.slug,
    title: t.title,
    short_description: t.short_description,
    description: t.description,
    price_kgs: Number(t.price_kgs),
    max_participants: t.max_participants,
    duration_hours: t.duration_hours,
    status: t.status,
    cover_url: page.photos[0] ?? null,
    photos: page.photos,
    organizer: {
      id: page.organizer.id,
      display_name: page.organizer.display_name,
      slug: page.organizer.slug,
      logo_url: page.organizer.logo_url,
    },
    whatsapp: t.whatsapp ?? null,
    format: t.format,
    min_participants: t.min_participants,
    difficulty: t.difficulty,
    min_age: t.min_age,
    start_point: t.start_point,
    end_point: t.end_point,
    requirements: t.requirements,
    included: t.included ?? [],
    not_included: t.not_included ?? [],
    what_to_bring: t.what_to_bring ?? [],
    days: page.days.map((d) => ({
      day_number: d.day_number,
      title: d.title,
      description: d.description,
    })),
    locations: page.locations.map((l) => l.name),
    regions: uniqueById(page.locations.map((l) => ({ id: l.region_id, name: l.region_name }))),
    categories: page.categories.map((c) => ({ id: c.id, name: c.name, slug: c.slug })),
    world: toTourWorld(page.world),
    i18n: {
      is_translated: t.is_translated,
      translation_source: t.translation_source,
      original_language: t.original_language,
      content_language: t.content_language,
    },
  };
}

export function useTourPage(slug: string, lang: SiteLang, initial?: PublicTour | null) {
  return useQuery({
    queryKey: [...keys.tour(slug), lang],
    queryFn: () => fetchTourPage(slug, lang),
    ...(initial ? { initialData: initial } : {}),
  });
}

/**
 * initial: the tour the route loader already fetched (on the server for the
 * first page), so the page renders with it instead of a skeleton.
 */
export function usePublicTour(slug: string, initial?: PublicTour | null) {
  return useQuery({
    queryKey: keys.tour(slug),
    queryFn: () => fetchPublicTour({ slug }),
    ...(initial ? { initialData: initial } : {}),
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
        .select("id, participants_count")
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
          `id, status, desired_date, participants_count, comment, cancel_reason, created_at, status_changed_at, ${TOUR_SELECT}`,
        )
        .eq("tourist_id", uid!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data.map((b) => ({
        id: b.id,
        status: b.status as BookingStatus,
        desired_date: b.desired_date,
        participants_count: b.participants_count,
        comment: b.comment,
        cancel_reason: b.cancel_reason,
        created_at: b.created_at,
        status_changed_at: b.status_changed_at,
        tour: mapTour(b.tours),
      }));
    },
  });
}

const TOUR_SELECT =
  "tours(id, title, slug, price_kgs, min_participants, max_participants, tour_media(url, is_cover, sort_order))";
const OWN_TOUR_SELECT =
  "tours!inner(id, title, slug, price_kgs, organizer_id, start_point, tour_media(url, is_cover, sort_order))";

type TourWithMedia = {
  id: string;
  title: string;
  slug: string;
  price_kgs: number;
  min_participants?: number | null;
  max_participants?: number | null;
  start_point?: string | null;
  tour_media: { url: string; is_cover: boolean; sort_order: number }[] | null;
} | null;

function mapTour(t: TourWithMedia): BookingTour | null {
  if (!t) return null;
  const media = [...(t.tour_media ?? [])].sort(
    (a, b) => Number(b.is_cover) - Number(a.is_cover) || a.sort_order - b.sort_order,
  );
  return {
    id: t.id,
    title: t.title,
    slug: t.slug,
    price_kgs: t.price_kgs,
    cover_url: media[0]?.url ?? null,
    ...(t.min_participants !== undefined || t.max_participants !== undefined
      ? {
          min_participants: t.min_participants ?? null,
          max_participants: t.max_participants ?? null,
        }
      : {}),
    ...(t.start_point !== undefined ? { start_point: t.start_point } : {}),
  };
}

/** Organizer contacts, keyed by booking id (only accepted / completed bookings). */
export function useMyBookingContacts() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.contacts(uid),
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_booking_organizer_contacts");
      if (error) throw error;
      return new Map((data ?? []).map((c) => [c.booking_id, c]));
    },
  });
}

/** Booking ids the tourist has already reviewed. */
export function useMyReviewedBookingIds() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.reviewed(uid),
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("reviews")
        .select("booking_id")
        .eq("tourist_id", uid!);
      if (error) throw error;
      return new Set(data.map((r) => r.booking_id));
    },
  });
}

/**
 * The league discounts of bookings (docs/xp.md, «Награды»), read apart from
 * the bookings: before the owner applies the migration the column is missing
 * and the bookings still load, without discounts.
 */
async function organizerLeagueDiscounts(
  orgId: string,
): Promise<Map<string, LeagueDiscountSnapshot>> {
  const out = new Map<string, LeagueDiscountSnapshot>();
  const { data, error } = await supabase
    .from("bookings")
    .select("id, league_discount, tours!inner(organizer_id)")
    .eq("tours.organizer_id", orgId)
    .not("league_discount", "is", null);
  if (error) return out;
  for (const row of data) {
    const s = parseLeagueDiscount(row.league_discount);
    if (s) out.set(row.id, s);
  }
  return out;
}

/** Bookings on the organizer's own tours (not their own trips): new first, then newest. */
export function useOrganizerBookings() {
  const { user, profile } = useAuth();
  const uid = user?.id ?? null;
  const orgId = profile?.organizer_id ?? null;
  return useQuery({
    queryKey: keys.organizer(uid),
    enabled: !!uid && !!orgId,
    queryFn: async (): Promise<OrganizerBooking[]> => {
      // Asked together with the bookings; never fails them.
      const discountsRead = organizerLeagueDiscounts(orgId!);
      const { data, error } = await supabase
        .from("bookings")
        .select(
          `id, status, desired_date, participants_count, comment, cancel_reason, created_at, status_changed_at, contact_name, contact_phone, contact_email, language, tourist_id, ${OWN_TOUR_SELECT}`,
        )
        .eq("tours.organizer_id", orgId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      const discounts = await discountsRead;
      const rows = data.map((b) => ({
        id: b.id,
        status: b.status as BookingStatus,
        desired_date: b.desired_date,
        participants_count: b.participants_count,
        comment: b.comment,
        cancel_reason: b.cancel_reason,
        created_at: b.created_at,
        status_changed_at: b.status_changed_at,
        has_account: !!b.tourist_id,
        contact_name: b.contact_name,
        contact_phone: b.contact_phone,
        contact_email: b.contact_email,
        language: (b.language === "en" || b.language === "ky" ? b.language : "ru") as Lang,
        league_discount: discounts.get(b.id) ?? null,
        tour: mapTour(b.tours),
      }));
      // Stable sort keeps newest-first inside each group.
      return rows.sort((a, b) => Number(b.status === "new") - Number(a.status === "new"));
    },
  });
}

export function useOrganizerNewBookingsCount() {
  const { user, profile } = useAuth();
  const uid = user?.id ?? null;
  const orgId = profile?.organizer_id ?? null;
  return useQuery({
    queryKey: keys.newCount(uid),
    enabled: !!uid && !!orgId,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("bookings")
        .select("id, tours!inner(organizer_id)", { count: "exact", head: true })
        .eq("status", "new")
        .eq("tours.organizer_id", orgId!);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

/* «Поездки» in the tab bar: bookings whose status changed since the traveler
   last opened their bookings. «Last opened» lives in this browser. */

const tripsSeenKey = (uid: string) => `tourricon:trips-seen:${uid}`;
const tripsSeenListeners = new Set<() => void>();

function readTripsSeen(uid: string): string | null {
  try {
    return window.localStorage.getItem(tripsSeenKey(uid));
  } catch {
    return null;
  }
}

function writeTripsSeen(uid: string, iso: string) {
  try {
    window.localStorage.setItem(tripsSeenKey(uid), iso);
  } catch {
    // Storage blocked: the badge then counts from this page load.
  }
}

/** When the traveler last saw their bookings; the first check starts counting from now. */
function useTripsSeenAt(uid: string | null) {
  const [seenAt, setSeenAt] = useState<string | null>(null);
  useEffect(() => {
    if (!uid) {
      setSeenAt(null);
      return;
    }
    const read = () => {
      let value = readTripsSeen(uid);
      if (!value) {
        value = new Date().toISOString();
        writeTripsSeen(uid, value);
      }
      setSeenAt(value);
    };
    read();
    tripsSeenListeners.add(read);
    const onStorage = (e: StorageEvent) => e.key === tripsSeenKey(uid) && read();
    window.addEventListener("storage", onStorage);
    return () => {
      tripsSeenListeners.delete(read);
      window.removeEventListener("storage", onStorage);
    };
  }, [uid]);
  return seenAt;
}

/** The «Поездки» badge: bookings the organizer answered (or closed) since the last visit. */
export function useTripsUpdatesCount(active = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const seenAt = useTripsSeenAt(uid);
  return useQuery({
    queryKey: keys.tripsUpdates(uid, seenAt),
    enabled: active && !!uid && !!seenAt,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("bookings")
        .select("id", { count: "exact", head: true })
        .eq("tourist_id", uid!)
        .neq("status", "new")
        .gt("status_changed_at", seenAt!);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

/**
 * The bookings page: what it shows counts as seen, including changes that
 * arrive while it is open. The latest change time guards against a client
 * clock that runs behind the server.
 */
export function useMarkTripsSeen(bookings: MyBooking[] | undefined) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  useEffect(() => {
    if (!uid) return;
    const mark = () => {
      const latest = (bookings ?? []).reduce(
        (max, b) => (b.status_changed_at && b.status_changed_at > max ? b.status_changed_at : max),
        "",
      );
      const now = new Date().toISOString();
      writeTripsSeen(uid, latest > now ? latest : now);
      for (const listener of tripsSeenListeners) listener();
    };
    mark();
    return mark;
  }, [uid, bookings]);
}

export function useBookingHistory(bookingId: string | null) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.history(uid, bookingId ?? ""),
    enabled: !!uid && !!bookingId,
    queryFn: async (): Promise<BookingHistoryEntry[]> => {
      const { data, error } = await supabase
        .from("booking_status_history")
        .select("*")
        .eq("booking_id", bookingId!)
        .order("created_at");
      if (error) throw error;
      return data;
    },
  });
}

/** The only way the UI changes a booking's status. */
/**
 * Asks the mailer booking-emails to send now (docs/booking-emails.md): there
 * is no schedule, so the page that created or changed a booking starts it
 * with the visitor's session. Fire and forget: the email goes anyway on the
 * next start, and the booking itself never depends on it.
 */
export function kickBookingEmails() {
  void supabase.functions.invoke("booking-emails", { body: {} }).catch(() => {});
}

/** Every channel of a booking event: the emails, the Telegram messages, the browser notifications. */
export function kickNotifications() {
  kickBookingEmails();
  kickTelegramNotifications();
  kickPushNotifications();
}

export function useChangeBookingStatus() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; status: BookingStatus; reason?: string }) => {
      const { error } = await supabase.rpc("change_booking_status", {
        booking_id: input.id,
        new_status: input.status,
        ...(input.reason ? { reason: input.reason } : {}),
      });
      if (error) throw error;
    },
    onSuccess: kickNotifications,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: keys.all(uid) });
      void qc.invalidateQueries({ queryKey: ["organizer", uid] });
      // A group trip follows its booking (docs/social.md).
      void qc.invalidateQueries({ queryKey: ["social", uid] });
    },
  });
}

/** change_booking_status raises errors with a machine-readable `hint`. */
export function bookingStatusErrorMessage(error: unknown, lang: SiteLang = "ru"): string {
  const t = dictionary(lang);
  return dbErrorMessage(error, lang, t.booking.statusErrors, t.auth.errors.generic);
}

/** Today (local) as yyyy-MM-dd, for comparing with desired_date. */
export function todayISO() {
  return toISODate(new Date());
}

/**
 * Transitions offered in the UI; mirrors change_booking_status (which remains
 * the authority and rejects anything else).
 */
export function allowedActions(
  b: { status: BookingStatus; desired_date: string },
  actor: "tourist" | "organizer",
): BookingStatus[] {
  const dateReached = todayISO() >= b.desired_date;
  if (b.status === "new") return actor === "organizer" ? ["accepted", "rejected"] : ["cancelled"];
  if (b.status === "accepted") return dateReached ? ["completed", "cancelled"] : ["cancelled"];
  return [];
}

/** yyyy-MM-dd → local Date (avoids the UTC shift of `new Date("yyyy-MM-dd")`). */
export function parseISODate(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
}

/** «12 октября 2026» / "October 12, 2026" / «2026-ж., 12-октябрь»: a yyyy-MM-dd date in the page's language. */
export function formatBookingDate(value: string, lang: SiteLang = "ru") {
  return formatDate(lang, parseISODate(value), {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).replace(/\s?г\.$/, "");
}

/** wa.me link with a prefilled message; null if the phone has no digits. */
export function whatsappLink(phone: string, text: string) {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/**
 * «WhatsApp» of the organizer to a traveller: the greeting in the traveller's
 * language (the booking's: Russian, English or Kyrgyz) with the tour and the
 * date. Used by the booking's sheet and the participants of a departure. A
 * hook: the page is Russian, and the greeting's own texts may still be loading.
 */
export function useOrganizerWhatsappLink(b: {
  phone: string;
  name: string;
  language: string;
  tourTitle: string;
  /** yyyy-MM-dd */
  date: string;
  organizerName: string;
}) {
  const lang: SiteLang = isSiteLang(b.language) ? b.language : "ru";
  const t = useDictionary(lang).booking;
  return whatsappLink(
    b.phone,
    t.whatsappText
      .replace("{name}", b.name)
      .replace("{organizer}", b.organizerName)
      .replace("{tour}", b.tourTitle)
      .replace("{date}", formatBookingDate(b.date, lang)),
  );
}

/**
 * Sends a booking request. The booking keeps the tourist's site language
 * (profiles.preferred_language), so a request from a page in another language
 * saves that language first.
 */
export function useCreateBooking(lang: SiteLang = "ru") {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: NewBooking): Promise<string> => {
      // Best effort: without it the booking is still sent, in the saved language.
      if (lang !== "ru") await supabase.rpc("set_preferred_language", { p_lang: lang });
      const { data, error } = await supabase.rpc("create_booking", {
        ...input,
        contact_email: input.contact_email ?? "",
        comment: input.comment ?? "",
      });
      if (error) throw error;
      return data;
    },
    onSuccess: kickNotifications,
    onSettled: () => qc.invalidateQueries({ queryKey: keys.all(uid) }),
  });
}

/** create_booking errors: Russian by `hint` (as always), other languages by the stable code. */
export function bookingErrorMessage(error: unknown, lang: SiteLang = "ru"): string {
  const t = dictionary(lang);
  return dbErrorMessage(error, lang, t.booking.errors, t.auth.errors.generic);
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
