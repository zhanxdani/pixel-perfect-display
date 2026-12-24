import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { addDays, nightsBetween } from "@/lib/hotelDates";
import {
  HOTEL_KINDS,
  HOTEL_LIMITS,
  hotelToday,
  type HotelAmenity,
  type HotelKind,
  type HotelMeals,
  type HotelRequestStatus,
  type HotelUnitKind,
  type PriceBasis,
} from "@/lib/hotelCabinet";
import type { RegionRow } from "@/lib/organizer";
import type { ReportReason } from "@/lib/reviews";
import { isMissingFunction, rpc } from "@/lib/rpc";
import { kickNotifications } from "@/lib/booking";

/*
 * «Отели» for the guest (docs/hotels-plan.md, О5): the list with the dates, a
 * property's page, the request and «Мои заявки». The database counts the free
 * places and the sums (cc_hotels); what is in the address is only what it is
 * asked. The owner's side is ./hotelCabinet.ts, the team's — ./hotelsStaff.ts.
 */

/* ---------------- What is in the address ---------------- */

/** `in` and `out` come together or not at all. */
export type HotelsSearch = {
  in?: string;
  out?: string;
  guests?: number;
  kind?: HotelKind;
  region?: string;
  /** The most a night may cost, som. */
  max?: number;
};

/** The database's limits of a stay (_hotel_dates_ok): from tomorrow, a year ahead, 30 nights. */
export const STAY_MAX_NIGHTS = 30;
const STAY_DAYS_AHEAD = 366;
/** More than this is asked about, not found in the filter. */
export const HOTELS_MAX_GUESTS = 60;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const whole = (v: unknown, min: number, max: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};

/** Can a request be made for these dates today (Bishkek's day)? */
export function stayOk(from: string, to: string, today = hotelToday()): boolean {
  const nights = nightsBetween(from, to);
  return (
    nights !== null &&
    nights >= 1 &&
    nights <= STAY_MAX_NIGHTS &&
    from > today &&
    from <= addDays(today, STAY_DAYS_AHEAD)
  );
}

/**
 * Anything the database would not take is left out: an old link opens the plain
 * list. The router keeps the raw values next to the checked ones, so the routes
 * put what they read from the address through this once more.
 */
export function parseHotelsSearch(s: Record<string, unknown>): HotelsSearch {
  const from = s["in"];
  const to = s["out"];
  const guests = whole(s["guests"], 1, HOTELS_MAX_GUESTS);
  const kind = HOTEL_KINDS.find((k) => k === s["kind"]);
  const region = typeof s["region"] === "string" && UUID.test(s["region"]) ? s["region"] : null;
  const max = whole(s["max"], HOTEL_LIMITS.price[0], HOTEL_LIMITS.price[1]);
  return {
    ...(typeof from === "string" && typeof to === "string" && stayOk(from, to)
      ? { in: from, out: to }
      : {}),
    ...(guests ? { guests } : {}),
    ...(kind ? { kind } : {}),
    ...(region ? { region } : {}),
    ...(max ? { max } : {}),
  };
}

/* ---------------- Rows ---------------- */

export type HotelCard = {
  id: string;
  slug: string;
  kind: HotelKind;
  title: string;
  /** The languages it is written in; a database before О5 does not say. */
  langs?: SiteLang[];
  region_id: string;
  region: string | null;
  place: string | null;
  photo: string | null;
  amenities: HotelAmenity[];
  season_months: number[];
  rating_avg: number;
  rating_count: number;
  is_sample: boolean;
  price_from: number | null;
  price_basis: PriceBasis | null;
  unit_kinds: HotelUnitKind[];
};
export type StayDates = { check_in: string; check_out: string; nights: number };
/** With dates: the places to take for these guests and the price of the whole stay. */
export type HotelOffer = {
  unit_id: string;
  unit_kind: HotelUnitKind;
  unit_title: string;
  quantity: number;
  guests: number;
  total: number;
};
export type HotelsList = {
  open: boolean;
  total: number;
  dates: StayDates | null;
  items: (HotelCard & { offer: HotelOffer | null })[];
};

export type HotelPageUnit = {
  id: string;
  kind: HotelUnitKind;
  title: string;
  description: string | null;
  quantity: number;
  max_guests: number;
  price_basis: PriceBasis;
  price: number;
  meals: HotelMeals;
  photos: string[];
  amenities: HotelAmenity[];
  min_nights: number;
  /** With dates: free on every night of the stay, the nights' prices and their sum. */
  free?: number;
  night_prices?: number[];
  stay_price?: number;
};
export type HotelPageReview = {
  id: string;
  rating: number;
  text: string | null;
  reply: string | null;
  replied_at: string | null;
  created_at: string;
  author: string;
  unit_title: string;
  nights: number;
  stay_month: string;
};
export type HotelPage = HotelCard & {
  /** Not on the site: the owner and the team see it as it will be. */
  preview: boolean;
  status: string | null;
  own: boolean;
  description: string;
  photos: string[];
  location: { id: string; name: string; altitude: number | null } | null;
  point: { lat: number; lng: number } | null;
  check_in_time: string;
  check_out_time: string;
  kids_ok: boolean;
  pets_ok: boolean;
  rules: string | null;
  host: { name: string };
  dates: StayDates | null;
  units: HotelPageUnit[];
  reviews: HotelPageReview[];
};

export type MyHotelRequest = {
  id: string;
  hotel_id: string;
  unit_id: string;
  hotel_title: string;
  unit_title: string;
  price_basis: PriceBasis;
  meals: HotelMeals;
  check_in: string;
  check_out: string;
  nights: number;
  quantity: number;
  guests: number;
  total: number;
  status: HotelRequestStatus;
  cancelled_by: "host" | "guest" | null;
  host_message: string | null;
  created_at: string;
  review: {
    id: string;
    rating: number;
    text: string | null;
    reply: string | null;
    status: string;
    created_at: string;
    /** Seven days, as update_hotel_review keeps. */
    can_edit: boolean;
  } | null;
  hotel: HotelCard;
  unit: { kind: HotelUnitKind; title: string };
  can_cancel: boolean;
  can_review: boolean;
  /** Only once the request is accepted. */
  contacts: {
    address: string | null;
    place: string | null;
    lat: number | null;
    lng: number | null;
    whatsapp: string | null;
    host_name: string;
    check_in_time: string;
    check_out_time: string;
  } | null;
};

/** «Сон-Куль, Нарынская область». */
export const hotelPlace = (h: Pick<HotelCard, "place" | "region">) =>
  [h.place, h.region].filter(Boolean).join(", ");

/** The same with the place of the site's list before it, unless the owner wrote that very name. */
export function hotelWhere(h: Pick<HotelPage, "place" | "region" | "location">): string {
  const name = h.location?.name;
  const said = !name || (h.place ?? "").toLowerCase().includes(name.toLowerCase());
  return said ? hotelPlace(h) : `${name} · ${hotelPlace(h)}`;
}

export function regionName(r: RegionRow, lang: SiteLang): string {
  const names = r.names as Partial<Record<SiteLang, string>> | null;
  return names?.[lang] || (lang === "en" ? r.name_en : null) || r.name_ru;
}

/* ---------------- The sum ---------------- */

/** The least of these places that holds the guests. */
export const unitsFor = (unit: Pick<HotelPageUnit, "max_guests">, guests: number) =>
  Math.ceil(guests / unit.max_guests);

/** The places the guests can take: those free on the dates, else all there are. */
export const placesLeft = (u: Pick<HotelPageUnit, "free" | "quantity">) => u.free ?? u.quantity;

/** Why a place cannot be taken for the dates on the screen: `free` is 0 for each of the reasons. */
export type StayProblem = "short" | "season" | "busy" | "few";
export function stayProblem(
  h: Pick<HotelPage, "dates" | "season_months">,
  u: Pick<HotelPageUnit, "free" | "quantity" | "max_guests" | "min_nights">,
  guests: number,
): StayProblem | null {
  const left = placesLeft(u);
  if (left >= unitsFor(u, guests)) return null;
  if (h.dates) {
    const { check_in, nights } = h.dates;
    if (nights < u.min_nights) return "short";
    const months = Array.from({ length: nights }, (_, i) =>
      Number(addDays(check_in, i).slice(5, 7)),
    );
    if (months.some((m) => !h.season_months.includes(m))) return "season";
  }
  return left > 0 ? "few" : "busy";
}

/** The place get_hotels offers in the list: the cheapest that holds the guests. */
export function offeredUnit(
  units: readonly HotelPageUnit[],
  guests: number,
): HotelPageUnit | undefined {
  const sum = (u: HotelPageUnit) =>
    (u.stay_price ?? u.price) * (u.price_basis === "person" ? guests : unitsFor(u, guests));
  return units
    .filter((u) => placesLeft(u) >= unitsFor(u, guests))
    .sort((a, b) => sum(a) - sum(b) || (a.id < b.id ? -1 : 1))[0];
}

/** The whole stay, counted as _hotel_total does; null — no dates yet. */
export const stayTotal = (
  unit: Pick<HotelPageUnit, "price_basis" | "stay_price">,
  quantity: number,
  guests: number,
): number | null =>
  unit.stay_price == null
    ? null
    : unit.stay_price * (unit.price_basis === "person" ? guests : quantity);

/* ---------------- Reading ---------------- */

export const HOTELS_PAGE_SIZE = 24;
/** get_hotels gives no more at once. */
export const HOTELS_MAX_ITEMS = 60;
const STALE = 60_000;
const CLOSED: HotelsList = { open: false, total: 0, dates: null, items: [] };

const keys = {
  all: ["hotels"] as const,
  list: (lang: SiteLang, s: HotelsSearch, limit: number) =>
    [...keys.all, "list", lang, s, limit] as const,
  hotel: (uid: string | null, slug: string, lang: SiteLang, s: HotelsSearch) =>
    [...keys.all, "hotel", uid, slug, lang, s.in ?? "", s.out ?? ""] as const,
  mine: (uid: string | null, lang: SiteLang) => [...keys.all, "mine", uid, lang] as const,
};

/** A database without the migration: the section is closed. */
export const fetchHotels = (lang: SiteLang, s: HotelsSearch, limit = HOTELS_PAGE_SIZE) =>
  rpc<HotelsList>("get_hotels", {
    p_lang: lang,
    p_region: s.region ?? null,
    p_kind: s.kind ?? null,
    p_guests: s.guests ?? null,
    p_max_price: s.max ?? null,
    p_check_in: s.in ?? null,
    p_check_out: s.out ?? null,
    p_limit: limit,
    p_offset: 0,
  }).catch((e: unknown) => {
    if (isMissingFunction(e)) return CLOSED;
    throw e;
  });

/** null — there is no such property, or not for the one looking. */
export const fetchHotel = (slug: string, lang: SiteLang, s: Pick<HotelsSearch, "in" | "out">) =>
  rpc<HotelPage | null>("get_hotel", {
    p_slug: slug,
    p_lang: lang,
    p_check_in: s.in ?? null,
    p_check_out: s.out ?? null,
  }).catch((e: unknown) => {
    if (isMissingFunction(e)) return null;
    throw e;
  });

/** What the browser has read of a property, for whatever dates: enough for the page's title. */
export const knownHotel = (qc: QueryClient, slug: string, lang: SiteLang) =>
  qc
    .getQueriesData<HotelPage | null>({ queryKey: [...keys.all, "hotel"] })
    .find(([key, h]) => h && key[3] === slug && key[4] === lang)?.[1] ?? undefined;

const forDates = (h: HotelPage, s: HotelsSearch) =>
  h.dates?.check_in === s.in && h.dates?.check_out === s.out;

export function useHotels(
  lang: SiteLang,
  search: HotelsSearch,
  limit: number,
  initial?: HotelsList | null,
  enabled = true,
) {
  return useQuery({
    queryKey: keys.list(lang, search, limit),
    enabled,
    staleTime: STALE,
    ...(initial ? { initialData: initial } : {}),
    placeholderData: (previous) => previous,
    queryFn: () => fetchHotels(lang, search, limit),
  });
}

/**
 * `initial` is what the loader read, for a visitor nobody knows: an account may
 * see more (the owner's own property, the team), so it reads again. Read for
 * other dates, it only holds the page until the answer.
 */
export function useHotel(
  slug: string,
  lang: SiteLang,
  search: HotelsSearch,
  initial?: HotelPage | null,
) {
  const uid = useAuth().user?.id ?? null;
  return useQuery({
    queryKey: keys.hotel(uid, slug, lang, search),
    staleTime: STALE,
    ...(initial && !uid && forDates(initial, search) ? { initialData: initial } : {}),
    placeholderData: (previous) => (previous?.slug === slug ? previous : (initial ?? undefined)),
    queryFn: () => fetchHotel(slug, lang, search),
  });
}

/* ---------------- The request, «Мои заявки», the review ---------------- */

export function useMyHotelRequests(lang: SiteLang, enabled = true) {
  const uid = useAuth().user?.id ?? null;
  return useQuery({
    queryKey: keys.mine(uid, lang),
    enabled: !!uid && enabled,
    queryFn: () =>
      rpc<MyHotelRequest[]>("my_hotel_requests", { p_lang: lang }).catch((e: unknown) => {
        if (isMissingFunction(e)) return [];
        throw e;
      }),
  });
}

/** After an answer of the database, a refusal too: what is on the screen is read again. */
function useGuestAction<V, R>(action: (v: V) => Promise<R>, tells = true) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSuccess: () => {
      // The owner hears of it: a letter, the bot.
      if (tells) kickNotifications();
    },
    onSettled: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
}

export type HotelRequestInput = {
  unit: string;
  from: string;
  to: string;
  quantity: number;
  guests: number;
  /** What the guest saw: another sum in the database is a refusal, hotels_price_changed. */
  total: number;
  name: string;
  phone: string;
  comment: string;
  lang: SiteLang;
};
export const useSubmitHotelRequest = () =>
  useGuestAction((v: HotelRequestInput) =>
    rpc<string>("submit_hotel_request", {
      p_unit: v.unit,
      p_check_in: v.from,
      p_check_out: v.to,
      p_quantity: v.quantity,
      p_guests: v.guests,
      p_total: v.total,
      p_name: v.name,
      p_phone: v.phone,
      p_comment: v.comment || null,
      p_lang: v.lang,
    }),
  );

export const useCancelHotelRequest = () =>
  useGuestAction((id: string) => rpc<null>("cancel_hotel_request", { p_id: id }));

export const HOTEL_REVIEW = { min: 20, max: 2000 } as const;
export const useSubmitHotelReview = () =>
  useGuestAction((v: { request: string; rating: number; text: string; lang: SiteLang }) =>
    rpc<string>("submit_hotel_review", {
      p_request: v.request,
      p_rating: v.rating,
      p_text: v.text || null,
      p_lang: v.lang,
    }),
  );

/** The author's own review, for seven days. The owner is not told again. */
export const useUpdateHotelReview = () =>
  useGuestAction(
    (v: { id: string; rating: number; text: string }) =>
      rpc<null>("update_hotel_review", {
        p_id: v.id,
        p_rating: v.rating,
        p_text: v.text || null,
      }),
    false,
  );

/** The team decides on it in /admin/hotels: nothing on the page changes. */
export const reportHotelReview = (v: { id: string; reason: ReportReason; comment: string }) =>
  rpc<null>("report_hotel_review", {
    p_id: v.id,
    p_reason: v.reason,
    p_comment: v.comment.trim() || null,
  });
