import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { SiteLang } from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";
import { useAuth } from "@/lib/auth";
import { toISODate } from "@/lib/booking";
import { errorCode, errorText } from "@/lib/errors";
import { bishkekToday } from "@/lib/funnel";
import { isMissingFunction, rpc } from "@/lib/rpc";
import { useFlag } from "@/lib/siteFlags";
import { kickTelegramNotifications } from "@/lib/telegram";
import { preparePhoto } from "@/lib/tours";

/*
 * «Отельный бизнес» (docs/hotels-plan.md, О3): the owner's side of «Отели» —
 * the application, the properties with their places and prices, the calendar,
 * the guests' requests and the reviews. Everything goes through the database's
 * functions (cc_hotels): they check the rights, the numbers and the photos.
 */

/* ---------------- What the database accepts ---------------- */

export const HOTEL_KINDS = [
  "hotel",
  "guest_house",
  "hostel",
  "resort",
  "yurts",
  "house",
  "glamping",
  "campsite",
] as const;
export type HotelKind = (typeof HOTEL_KINDS)[number];

export const HOTEL_UNIT_KINDS = ["room", "bed", "yurt", "house", "tent", "pitch"] as const;
export type HotelUnitKind = (typeof HOTEL_UNIT_KINDS)[number];

export const HOTEL_MEALS = ["none", "breakfast", "half_board", "full_board"] as const;
export type HotelMeals = (typeof HOTEL_MEALS)[number];

export const PRICE_BASES = ["unit", "person"] as const;
export type PriceBasis = (typeof PRICE_BASES)[number];

export const HOTEL_AMENITIES = [
  "wifi",
  "mobile_signal",
  "electricity",
  "heating",
  "hot_shower",
  "indoor_toilet",
  "drinking_water",
  "parking",
  "kitchen",
  "restaurant",
  "banya",
  "pool",
  "laundry",
  "bonfire",
  "bbq",
  "playground",
  "horse_ride",
  "transfer",
  "gear_rental",
  "card_payment",
  "wheelchair",
] as const;
export const HOTEL_UNIT_AMENITIES = [
  "private_bathroom",
  "hot_shower",
  "heating",
  "air_conditioning",
  "electricity",
  "wifi",
  "tv",
  "fridge",
  "kettle",
  "kitchen",
  "balcony",
  "view",
  "bed_linen",
  "towels",
  "sleeping_bags",
  "mats",
  "extra_bed",
  "shade",
] as const;
export type HotelAmenity = (typeof HOTEL_AMENITIES)[number] | (typeof HOTEL_UNIT_AMENITIES)[number];

export const HOTEL_LIMITS = {
  nameMin: 2,
  nameMax: 120,
  placeMin: 2,
  placeMax: 120,
  aboutMin: 20,
  aboutMax: 1000,
  applicationPhotos: 5,
  titleMin: 3,
  titleMax: 120,
  descriptionMax: 5000,
  /** What a moderator needs before looking (host_submit_hotel). */
  descriptionToSubmit: 50,
  photosToSubmit: 3,
  photos: 20,
  addressMax: 300,
  rulesMax: 1000,
  unitTitleMin: 2,
  unitDescriptionMax: 2000,
  unitPhotos: 8,
  quantity: [1, 200],
  guests: [1, 30],
  minNights: [1, 30],
  price: [50, 1_000_000],
  messageMax: 500,
  replyMax: 1000,
  /** How far ahead a night can be closed (host_set_unit_blocks). */
  daysAhead: 400,
} as const;

/* ---------------- Rows ---------------- */

export type HotelHost = {
  id: string;
  name: string;
  whatsapp: string;
  region_id: string | null;
  is_active: boolean;
  requests_new: number;
};
export type HotelApplication = {
  id: string;
  name: string;
  kind: HotelKind;
  region_id: string;
  place: string;
  about: string;
  whatsapp: string;
  photos: string[];
  lang: SiteLang;
  status: "new" | "approved" | "rejected";
  reject_reason: string | null;
  reviewed_at: string | null;
  created_at: string;
};
export type MyHotelState = {
  /** The section is open to this account (the flag `hotels`; the staff always). */
  open: boolean;
  is_host: boolean;
  host: HotelHost | null;
  application: HotelApplication | null;
};

export type HotelStatus = "draft" | "pending" | "published" | "rejected";
/** A row of «Объекты» (host_hotels). */
export type HostHotelCard = {
  id: string;
  slug: string;
  kind: HotelKind;
  title: string;
  region: string;
  place: string | null;
  photo: string | null;
  price_from: number | null;
  price_basis: PriceBasis | null;
  rating_avg: number | null;
  rating_count: number;
  status: HotelStatus;
  is_active: boolean;
  reject_reason: string | null;
  edited_after_review: boolean;
  photos_count: number;
  units: number;
  requests_new: number;
  has_requests: boolean;
};

export type UnitPrice = { id: string; starts_on: string; ends_on: string; price: number };
export type HotelUnit = {
  id: string;
  hotel_id: string;
  kind: HotelUnitKind;
  title: string;
  title_en: string | null;
  title_ky: string | null;
  description: string | null;
  description_en: string | null;
  description_ky: string | null;
  quantity: number;
  max_guests: number;
  min_nights: number;
  price: number;
  price_basis: PriceBasis;
  meals: HotelMeals;
  photos: string[];
  amenities: string[];
  is_active: boolean;
  sort_order: number;
  prices: UnitPrice[];
  has_requests: boolean;
};
/** A property with everything its form needs (host_hotel). */
export type HostHotel = {
  id: string;
  host_id: string;
  slug: string;
  kind: HotelKind;
  title: string;
  title_en: string | null;
  title_ky: string | null;
  description: string;
  description_en: string | null;
  description_ky: string | null;
  region_id: string;
  location_id: string | null;
  place: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  whatsapp: string | null;
  photos: string[];
  amenities: string[];
  check_in_time: string;
  check_out_time: string;
  kids_ok: boolean;
  pets_ok: boolean;
  rules: string | null;
  season_months: number[];
  status: HotelStatus;
  is_active: boolean;
  reject_reason: string | null;
  edited_after_review: boolean;
  units: HotelUnit[];
  has_requests: boolean;
};

export type UnitDay = {
  day: string;
  quantity: number;
  blocked: number;
  booked: number;
  free: number;
  price: number;
  in_season: boolean;
};

export const HOTEL_REQUEST_STATUSES = [
  "new",
  "accepted",
  "rejected",
  "cancelled",
  "expired",
] as const;
export type HotelRequestStatus = (typeof HOTEL_REQUEST_STATUSES)[number];
export type HostHotelRequest = {
  id: string;
  hotel_id: string;
  unit_id: string;
  hotel_slug: string;
  hotel_title: string;
  unit_title: string;
  price_basis: PriceBasis;
  meals: HotelMeals;
  check_in: string;
  check_out: string;
  nights: number;
  quantity: number;
  guests: number;
  night_prices: number[];
  total: number;
  status: HotelRequestStatus;
  cancelled_by: "host" | "guest" | null;
  host_message: string | null;
  status_at: string | null;
  created_at: string;
  name: string;
  phone: string;
  comment: string | null;
  lang: SiteLang;
  /** False once the day of arrival has come: the guest can no longer be accepted. */
  can_accept: boolean;
};

export type HostHotelReview = {
  id: string;
  hotel_id: string;
  hotel_title: string;
  unit_title: string;
  rating: number;
  text: string | null;
  reply: string | null;
  replied_at: string | null;
  status: "published" | "hidden";
  created_at: string;
  author: string;
  check_in: string;
  nights: number;
};

/* ---------------- What the forms send ---------------- */

export type HotelApplicationPayload = {
  name: string;
  kind: HotelKind;
  region_id: string;
  place: string;
  about: string;
  whatsapp: string;
  photos: string[];
  lang: SiteLang;
};
export type HotelPayload = {
  kind: HotelKind;
  title: string;
  title_en: string;
  title_ky: string;
  description: string;
  description_en: string;
  description_ky: string;
  region_id: string;
  location_id: string;
  place: string;
  address: string;
  lat: number | null;
  lng: number | null;
  whatsapp: string;
  photos: string[];
  amenities: string[];
  check_in_time: string;
  check_out_time: string;
  kids_ok: boolean;
  pets_ok: boolean;
  rules: string;
  season_months: number[];
};
export type HotelUnitPayload = {
  kind: HotelUnitKind;
  title: string;
  title_en: string;
  title_ky: string;
  description: string;
  description_en: string;
  description_ky: string;
  quantity: number;
  max_guests: number;
  min_nights: number;
  price: number;
  price_basis: PriceBasis;
  meals: HotelMeals;
  photos: string[];
  amenities: string[];
  is_active: boolean;
};

export const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

/** A property's fields for the form: a new one (null) or the saved one. */
export function hotelPayload(h: HostHotel | null, regionId = ""): HotelPayload {
  return {
    kind: h?.kind ?? "guest_house",
    title: h?.title ?? "",
    title_en: h?.title_en ?? "",
    title_ky: h?.title_ky ?? "",
    description: h?.description ?? "",
    description_en: h?.description_en ?? "",
    description_ky: h?.description_ky ?? "",
    region_id: h?.region_id ?? regionId,
    location_id: h?.location_id ?? "",
    place: h?.place ?? "",
    address: h?.address ?? "",
    lat: h?.lat ?? null,
    lng: h?.lng ?? null,
    whatsapp: h?.whatsapp ?? "",
    photos: h?.photos ?? [],
    amenities: h?.amenities ?? [],
    check_in_time: h?.check_in_time ?? "14:00",
    check_out_time: h?.check_out_time ?? "12:00",
    kids_ok: h?.kids_ok ?? true,
    pets_ok: h?.pets_ok ?? false,
    rules: h?.rules ?? "",
    season_months: h?.season_months ?? [...ALL_MONTHS],
  };
}

/** The kind of place a new one of this property most likely is. */
const UNIT_OF: Record<HotelKind, HotelUnitKind> = {
  hotel: "room",
  guest_house: "room",
  hostel: "bed",
  resort: "room",
  yurts: "yurt",
  house: "house",
  glamping: "tent",
  campsite: "tent",
};

export function hotelUnitPayload(u: HotelUnit | null, hotel: HotelKind): HotelUnitPayload {
  return {
    kind: u?.kind ?? UNIT_OF[hotel],
    title: u?.title ?? "",
    title_en: u?.title_en ?? "",
    title_ky: u?.title_ky ?? "",
    description: u?.description ?? "",
    description_en: u?.description_en ?? "",
    description_ky: u?.description_ky ?? "",
    quantity: u?.quantity ?? 1,
    max_guests: u?.max_guests ?? 2,
    min_nights: u?.min_nights ?? 1,
    price: u?.price ?? 0,
    price_basis: u?.price_basis ?? "unit",
    meals: u?.meals ?? "none",
    photos: u?.photos ?? [],
    amenities: u?.amenities ?? [],
    is_active: u?.is_active ?? true,
  };
}

/** 9–15 digits, as _hotel_whatsapp accepts. */
export function whatsappValid(value: string): boolean {
  const digits = value.replace(/\D/g, "").length;
  return digits >= 9 && digits <= 15;
}

/* ---------------- The point on the map ---------------- */

const inKyrgyzstan = (lat: number, lng: number) => lat >= 39 && lat <= 44 && lng >= 69 && lng <= 81;

/**
 * The point of a property as people have it: «42.2163, 75.7552», or a long
 * link copied from a map (Google, 2GIS, Yandex). Maps write latitude and
 * longitude in either order; in Kyrgyzstan they never overlap, so the order is
 * clear from the numbers. Null: no point of Kyrgyzstan there.
 */
export function parsePoint(value: string): { lat: number; lng: number } | null {
  let text = value.trim();
  try {
    text = decodeURIComponent(text);
  } catch {
    // Not a link: read as it is.
  }
  // Google keeps the place itself in !3d…!4d…, the middle of the screen after @.
  const google = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(text);
  const pairs = google
    ? [[google[1]!, google[2]!]]
    : [...text.matchAll(/(-?\d{1,3}\.\d+)(?:\s*[,;/]\s*|\s+)(-?\d{1,3}\.\d+)/g)].map((m) => [
        m[1]!,
        m[2]!,
      ]);
  for (const [a, b] of pairs) {
    const [x, y] = [Number(a), Number(b)];
    if (inKyrgyzstan(x, y)) return { lat: x, lng: y };
    if (inKyrgyzstan(y, x)) return { lat: y, lng: x };
  }
  return null;
}

export const pointText = (lat: number | null, lng: number | null) =>
  lat === null || lng === null ? "" : `${lat}, ${lng}`;

/* ---------------- Errors ---------------- */

const NO_HINTS: Readonly<Record<string, string>> = {};

/**
 * A database error for people: the Russian text comes with it (cc_hotels says
 * which numbers are allowed), English and Kyrgyz are chosen by its code.
 */
export function hotelErrorMessage(error: unknown, lang: SiteLang = "ru"): string {
  return lang === "ru" && errorCode(error)
    ? errorText(error)
    : dbErrorMessage(error, lang, NO_HINTS);
}

/* ---------------- The account ---------------- */

const keys = {
  all: ["hotel-cabinet"] as const,
  state: (uid: string | null) => [...keys.all, uid, "state"] as const,
  hotels: (uid: string | null, host: string | null) =>
    [...keys.all, uid, "hotels", host ?? "mine"] as const,
  hotel: (uid: string | null, id: string) => [...keys.all, uid, "hotel", id] as const,
  calendars: (uid: string | null) => [...keys.all, uid, "calendar"] as const,
  calendar: (uid: string | null, unit: string, from: string, to: string) =>
    [...keys.calendars(uid), unit, from, to] as const,
  requests: (uid: string | null) => [...keys.all, uid, "requests"] as const,
  reviews: (uid: string | null) => [...keys.all, uid, "reviews"] as const,
};

function useUid(): string | null {
  return useAuth().user?.id ?? null;
}

/**
 * The account in «Отельный бизнес» (my_hotel_state). A database without the
 * migration gives null: the site then shows nothing new. A failed read is an
 * error and keeps the last answer: a form must not close because of it.
 */
export function useMyHotelState() {
  const uid = useUid();
  return useQuery({
    queryKey: keys.state(uid),
    enabled: !!uid,
    staleTime: 60_000,
    queryFn: () =>
      rpc<MyHotelState | null>("my_hotel_state").catch((e: unknown) => {
        if (isMissingFunction(e)) return null;
        throw e;
      }),
  });
}

/**
 * Is the section open to the one looking: the flag, with its languages and its
 * share of visitors; for a signed-in account the database has to agree (it is
 * the one that lets the forms through).
 */
export function useHotelsOpen(): boolean {
  const flag = useFlag("hotels");
  const state = useMyHotelState().data;
  return flag && (state === undefined || !!state?.open);
}

export function useSubmitHotelApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: HotelApplicationPayload) => rpc<string>("submit_hotel_application", { p }),
    onSuccess: () => {
      // The team learns of it in Telegram.
      kickTelegramNotifications();
      return qc.invalidateQueries({ queryKey: keys.all });
    },
  });
}

export function useSaveHotelHost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: { name: string; whatsapp: string; region_id: string }) =>
      rpc<null>("host_save_hotel_host", { p }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
}

/* ---------------- Properties ---------------- */

/**
 * `host`: the owner the staff works for (О4 opens the same form from the
 * panel); undefined — the account's own cabinet.
 */
export function useHostHotels(enabled: boolean, host?: string) {
  const uid = useUid();
  return useQuery({
    queryKey: keys.hotels(uid, host ?? null),
    enabled: !!uid && enabled,
    queryFn: () => rpc<HostHotelCard[]>("host_hotels", host ? { p_host: host } : {}),
  });
}

const hotelQuery = (uid: string | null, id: string) => ({
  queryKey: keys.hotel(uid, id),
  queryFn: () => rpc<HostHotel>("host_hotel", { p_id: id }),
});

/** `fresh`: read again even when it is in the cache — for a form that starts from it. */
export function useHostHotel(id: string | null, fresh = false) {
  const uid = useUid();
  return useQuery({
    ...hotelQuery(uid, id ?? ""),
    enabled: !!uid && !!id,
    refetchOnMount: fresh ? "always" : true,
  });
}

/** Saves a property and reads it back, so the form goes on with what the database has. */
export function useSaveHotel(host?: string) {
  const qc = useQueryClient();
  const uid = useUid();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string | null; payload: HotelPayload }) => {
      const saved = await rpc<{ id: string; status: HotelStatus; edited_after_review: boolean }>(
        "host_save_hotel",
        { p_id: id, p: payload, ...(host ? { p_host: host } : {}) },
      );
      // Saved already: a failed read must not look like a failed save.
      await qc.fetchQuery({ ...hotelQuery(uid, saved.id), staleTime: 0 }).catch(() => undefined);
      return saved;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [...keys.all, uid, "hotels"] });
      // The season may have changed the calendar.
      void qc.invalidateQueries({ queryKey: keys.calendars(uid) });
    },
  });
}

/** Everything of the cabinet may have changed: the counters, the list, the form. */
function useCabinetAction<V, R = null>(fn: (v: V) => Promise<R>, notify = false) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      if (notify) kickTelegramNotifications();
      return qc.invalidateQueries({ queryKey: keys.all });
    },
    // The owner and the team work with the same things (О4): a refusal often
    // means that the other one has done it already.
    onError: () => void qc.invalidateQueries({ queryKey: keys.all }),
  });
}

export const useSubmitHotel = () =>
  useCabinetAction((id: string) => rpc<null>("host_submit_hotel", { p_id: id }), true);
export const useSetHotelActive = () =>
  useCabinetAction((v: { id: string; active: boolean }) =>
    rpc<null>("host_set_hotel_active", { p_id: v.id, p_active: v.active }),
  );
export const useDeleteHotel = () =>
  useCabinetAction((id: string) => rpc<null>("host_delete_hotel", { p_id: id }));

/* ---------------- Places and prices ---------------- */

export const useSaveHotelUnit = () =>
  useCabinetAction((v: { hotel: string; id: string | null; payload: HotelUnitPayload }) =>
    rpc<{ id: string }>("host_save_hotel_unit", { p_hotel: v.hotel, p_id: v.id, p: v.payload }),
  );
export const useDeleteHotelUnit = () =>
  useCabinetAction((id: string) => rpc<null>("host_delete_hotel_unit", { p_id: id }));
export const useSaveUnitPrice = () =>
  useCabinetAction(
    (v: { unit: string; id: string | null; from: string; to: string; price: number }) =>
      rpc<string>("host_save_unit_price", {
        p_unit: v.unit,
        p_id: v.id,
        p_from: v.from,
        p_to: v.to,
        p_price: v.price,
      }),
  );
export const useDeleteUnitPrice = () =>
  useCabinetAction((id: string) => rpc<null>("host_delete_unit_price", { p_id: id }));

/* ---------------- Calendar ---------------- */

export function useUnitCalendar(unit: string | null, from: string, to: string) {
  const uid = useUid();
  return useQuery({
    queryKey: keys.calendar(uid, unit ?? "", from, to),
    enabled: !!uid && !!unit,
    queryFn: () => rpc<UnitDay[]>("host_unit_calendar", { p_unit: unit, p_from: from, p_to: to }),
  });
}

/**
 * Closes `quantity` places of a night in all (0 opens them). The calendar
 * changes at once and is read again when the last tap has been saved; the taps
 * are sent one after another, so the last one wins. `onFailed` hears of every
 * night that was not saved: a callback of mutate() hears only of the last tap.
 */
export function useSetUnitBlocks(
  unit: string,
  from: string,
  to: string,
  onFailed: (e: unknown) => void,
) {
  const qc = useQueryClient();
  const uid = useUid();
  const queryKey = keys.calendar(uid, unit, from, to);
  const mutationKey = [...keys.all, "blocks", unit];
  return useMutation({
    mutationKey,
    scope: { id: `hotel-blocks-${unit}` },
    mutationFn: (v: { day: string; quantity: number }) =>
      rpc<null>("host_set_unit_blocks", { p_unit: unit, p_days: [v.day], p_quantity: v.quantity }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey });
      qc.setQueryData<UnitDay[]>(queryKey, (days) =>
        days?.map((d) =>
          d.day === v.day
            ? { ...d, blocked: v.quantity, free: Math.max(d.quantity - d.booked - v.quantity, 0) }
            : d,
        ),
      );
    },
    onError: onFailed,
    onSettled: () => {
      if (qc.isMutating({ mutationKey }) === 1)
        return qc.invalidateQueries({ queryKey: keys.calendars(uid) });
      return undefined;
    },
  });
}

/** «Today» of the calendar and of the requests: Bishkek's, wherever the owner is. */
export const hotelToday = () => bishkekToday();

/** The first and the last day of the months `offset` and `offset + 1` from today. */
export function calendarRange(today: string, offset: number) {
  const [y, m] = today.split("-").map(Number);
  const months = [0, 1].map((i) => new Date(y!, m! - 1 + offset + i, 1));
  return {
    months,
    from: toISODate(months[0]!),
    to: toISODate(new Date(y!, m! + offset + 1, 0)),
  };
}

/* ---------------- Requests and reviews ---------------- */

export function useHostHotelRequests(enabled: boolean) {
  const uid = useUid();
  return useQuery({
    queryKey: keys.requests(uid),
    enabled: !!uid && enabled,
    queryFn: () => rpc<HostHotelRequest[]>("host_hotel_requests"),
  });
}

/** The guest learns of the answer in Telegram. */
export const useAnswerHotelRequest = () =>
  useCabinetAction(
    (v: { id: string; status: "accepted" | "rejected" | "cancelled"; message: string | null }) =>
      rpc<null>("host_answer_hotel_request", {
        p_id: v.id,
        p_status: v.status,
        p_message: v.message,
      }),
    true,
  );

/** An accepted request can be cancelled until the guest leaves. */
export const canHostCancel = (r: HostHotelRequest, today: string) =>
  r.status === "accepted" && r.check_out > today;

export function useHostHotelReviews(enabled: boolean) {
  const uid = useUid();
  return useQuery({
    queryKey: keys.reviews(uid),
    enabled: !!uid && enabled,
    queryFn: () => rpc<HostHotelReview[]>("host_hotel_reviews"),
  });
}

export const useReplyHotelReview = () =>
  useCabinetAction((v: { id: string; reply: string }) =>
    rpc<null>("host_reply_hotel_review", { p_id: v.id, p_reply: v.reply }),
  );

/* ---------------- Photos ---------------- */

const BUCKET = "hotels";
export const HOTEL_PHOTO = {
  types: ["image/jpeg", "image/png", "image/webp"],
  accept: "image/jpeg,image/png,image/webp",
  maxBytes: 10 * 1024 * 1024,
  maxSide: 1600,
} as const;

/** Why a photo was not taken: the field says it in the page's language. */
export class HotelPhotoError extends Error {
  constructor(readonly reason: "type" | "size" | "failed") {
    super(reason);
  }
}

/**
 * Checks a photo, makes it at most 1600 px and uploads it to the person's own
 * folder of the bucket. Returns its URL.
 */
export async function uploadHotelPhoto(file: File): Promise<string> {
  if (!(HOTEL_PHOTO.types as readonly string[]).includes(file.type))
    throw new HotelPhotoError("type");
  if (file.size > HOTEL_PHOTO.maxBytes) throw new HotelPhotoError("size");
  try {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user.id;
    if (!uid) throw new Error("auth_required");
    const blob = await preparePhoto(file, HOTEL_PHOTO.maxSide);
    const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
    const path = `${uid}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
    if (error) throw error;
    return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  } catch {
    throw new HotelPhotoError("failed");
  }
}

/**
 * Removes photos uploaded in a form and not saved. Storage keeps a file that a
 * property or an application carries, so this never harms; a file left behind
 * is harmless too, so it never fails.
 */
export async function removeHotelPhotos(urls: readonly string[]) {
  const paths = urls
    .map((url) => /\/storage\/v1\/object\/public\/hotels\/([^?#]+)/.exec(url)?.[1])
    .filter((p): p is string => !!p)
    .map(decodeURIComponent);
  if (!paths.length) return;
  const { error } = await supabase.storage.from(BUCKET).remove(paths);
  if (error) console.warn("[hotels] could not remove photos", paths, error);
}
