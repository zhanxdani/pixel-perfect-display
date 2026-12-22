import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/i18n/errors";
import ru from "@/i18n/ru";
import { useAuth } from "@/lib/auth";
import { rpc } from "@/lib/rpc";
import { useFlag } from "@/lib/siteFlags";
import { kickTelegramNotifications } from "@/lib/telegram";
import { plural, preparePhoto } from "@/lib/tours";

/*
 * «Дом кочевника» (docs/nomad-homes.md): the host's side — the application
 * «Сдавать дом кочевника», the homes, their busy nights, the guests' requests
 * and the reviews. Every read and write goes through the database's functions
 * (supabase/migrations/20261207223000_cc_nomad_homes.sql); the tables are
 * closed to the site.
 */

export const HOME_KINDS = ["yurt", "yurt_camp", "guest_house", "village_house", "cabin"] as const;
export type HomeKind = (typeof HOME_KINDS)[number];

export const HOME_AMENITIES = [
  "breakfast",
  "dinner",
  "banya",
  "hot_shower",
  "indoor_toilet",
  "wifi",
  "mobile_signal",
  "electricity",
  "heating",
  "parking",
  "horse_ride",
  "transfer",
  "kitchen",
] as const;
export type HomeAmenity = (typeof HOME_AMENITIES)[number];

export type HomeStatus = "draft" | "pending" | "published" | "rejected";
export type HomeRequestStatus = "new" | "accepted" | "rejected" | "cancelled";

/** The limits the database checks (_home_parse, submit_home_host_application). */
export const HOME_LIMITS = {
  titleMin: 3,
  titleMax: 120,
  descriptionMax: 5000,
  /** host_submit_home: the description and the photos a home needs to be checked. */
  descriptionToSubmit: 50,
  photosToSubmit: 3,
  photosMax: 12,
  placeMax: 120,
  addressMax: 300,
  rulesMax: 1000,
  guests: [1, 30] as const,
  rooms: [1, 30] as const,
  minNights: [1, 30] as const,
  price: [100, 1_000_000] as const,
  applicationPlace: [2, 120] as const,
  applicationAbout: [20, 1000] as const,
  applicationPhotos: [1, 5] as const,
  messageMax: 500,
  replyMax: 1000,
};

/** The section is open for the one looking (docs/flags.md, `nomad_homes`). */
export function useHomesOn(): boolean {
  return useFlag("nomad_homes");
}

/** A Russian message for a database error of the host's pages (by hint). */
export function homeErrorMessage(error: unknown): string {
  return dbErrorMessage(error, "ru", ru.hostHomes.errors);
}

/** A WhatsApp number the database takes (wa_digits): 9 local digits or 10–15 with the country code. */
export function whatsappValid(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 9 && digits.length <= 15;
}

const keys = {
  all: ["homes"] as const,
  application: (uid: string | null) => ["homes", "host-application", uid] as const,
  list: (uid: string | null) => ["homes", "host-homes", uid] as const,
  home: (id: string) => ["homes", "host-home", id] as const,
  requests: (uid: string | null) => ["homes", "host-requests", uid] as const,
  reviews: (uid: string | null) => ["homes", "host-reviews", uid] as const,
};

/* ---------------- The application «Сдавать дом кочевника» ---------------- */

export type HostApplication = {
  id: string;
  status: "new" | "approved" | "rejected";
  reject_reason: string | null;
  region_id: string | null;
  place: string;
  about: string;
  whatsapp: string;
  photos: string[];
  created_at: string;
  reviewed_at: string | null;
};

/** my_home_host_application(): the state of the page and of the host's rows. */
export type HostApplicationState = {
  /** The section is open for this account (the flag, as the database decides). */
  open: boolean;
  /** The account has an organizer profile. */
  organizer: boolean;
  /** The application was approved: homes can be added. */
  is_host: boolean;
  application: HostApplication | null;
};

const NO_HOST: HostApplicationState = {
  open: false,
  organizer: false,
  is_host: false,
  application: null,
};

/**
 * The account's application and whether it hosts. `enabled`: false where the
 * section is off for the one looking (no request at all).
 */
export function useHomeHostState(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.application(uid),
    enabled: !!uid && enabled,
    staleTime: 60_000,
    queryFn: async () =>
      (await rpc<HostApplicationState | null>("my_home_host_application")) ?? NO_HOST,
  });
}

/** The section is open and the organizer is an approved host: the cabinet shows the homes' tabs. */
export function useIsHomeHost() {
  const on = useHomesOn();
  const state = useHomeHostState(on).data;
  return on && !!state?.open && !!state.is_host;
}

export type HostApplicationPayload = {
  region_id: string;
  place: string;
  about: string;
  whatsapp: string;
  photos: string[];
};

export function useSubmitHostApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: HostApplicationPayload) =>
      rpc<string>("submit_home_host_application", { p: { ...p, lang: "ru" } }),
    onSuccess: () => {
      // The team learns of it in Telegram.
      kickTelegramNotifications();
      void qc.invalidateQueries({ queryKey: keys.all });
    },
  });
}

/* ---------------- Homes ---------------- */

/** A home's card (_home_card). */
export type HomeCard = {
  id: string;
  slug: string;
  kind: HomeKind;
  title: string;
  region_id: string;
  region: string | null;
  place: string | null;
  photo: string | null;
  price_night: number;
  max_guests: number;
  rooms: number;
  min_nights: number;
  amenities: HomeAmenity[];
  season_months: number[];
  rating_avg: number | null;
  rating_count: number;
  is_sample: boolean;
};

/** A home in «Мои дома» (host_homes). */
export type HostHomeCard = HomeCard & {
  status: HomeStatus;
  is_active: boolean;
  reject_reason: string | null;
  edited_after_review: boolean;
  photos_count: number;
  updated_at: string;
  requests_new: number;
  has_requests: boolean;
};

/** What the host sees: «На сайте», «Скрыт», «На проверке», «Черновик», «Отклонён». */
export type HomeShownStatus = "published" | "hidden" | "pending" | "draft" | "rejected";
export function homeShownStatus(home: { status: HomeStatus; is_active: boolean }): HomeShownStatus {
  if (home.status === "published") return home.is_active ? "published" : "hidden";
  return home.status;
}

/** What the form sends (host_save_home). */
export type HomePayload = {
  kind: HomeKind;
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
  whatsapp: string;
  photos: string[];
  max_guests: number;
  rooms: number;
  price_night: number;
  min_nights: number;
  amenities: HomeAmenity[];
  check_in_time: string;
  check_out_time: string;
  kids_ok: boolean;
  pets_ok: boolean;
  rules: string;
  season_months: number[];
};

/** A home for its form and calendar (host_home). */
export type HostHome = {
  id: string;
  slug: string;
  kind: HomeKind;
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
  whatsapp: string | null;
  photos: string[];
  max_guests: number;
  rooms: number;
  price_night: number;
  min_nights: number;
  amenities: HomeAmenity[];
  check_in_time: string;
  check_out_time: string;
  kids_ok: boolean;
  pets_ok: boolean;
  rules: string | null;
  season_months: number[];
  status: HomeStatus;
  reject_reason: string | null;
  edited_after_review: boolean;
  is_active: boolean;
  updated_at: string;
  /** Busy nights from today on: marked by the host and taken by accepted requests. */
  busy_days: string[];
  /** The nights the host marked: only these can be freed. */
  marked_days: string[];
  has_requests: boolean;
};

export function homePayload(h: HostHome): HomePayload {
  return {
    kind: h.kind,
    title: h.title,
    title_en: h.title_en ?? "",
    title_ky: h.title_ky ?? "",
    description: h.description,
    description_en: h.description_en ?? "",
    description_ky: h.description_ky ?? "",
    region_id: h.region_id,
    location_id: h.location_id ?? "",
    place: h.place ?? "",
    address: h.address ?? "",
    whatsapp: h.whatsapp ? `+${h.whatsapp}` : "",
    photos: h.photos,
    max_guests: h.max_guests,
    rooms: h.rooms,
    price_night: h.price_night,
    min_nights: h.min_nights,
    amenities: h.amenities,
    check_in_time: h.check_in_time,
    check_out_time: h.check_out_time,
    kids_ok: h.kids_ok,
    pets_ok: h.pets_ok,
    rules: h.rules ?? "",
    season_months: h.season_months,
  };
}

export const EMPTY_HOME: HomePayload = {
  kind: "yurt",
  title: "",
  title_en: "",
  title_ky: "",
  description: "",
  description_en: "",
  description_ky: "",
  region_id: "",
  location_id: "",
  place: "",
  address: "",
  whatsapp: "",
  photos: [],
  max_guests: 4,
  rooms: 1,
  price_night: 3000,
  min_nights: 1,
  amenities: [],
  check_in_time: "14:00",
  check_out_time: "12:00",
  kids_ok: true,
  pets_ok: false,
  rules: "",
  season_months: [6, 7, 8, 9],
};

/** «Мои дома». `enabled`: the account hosts (otherwise the database refuses). */
export function useHostHomes(enabled: boolean) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.list(uid),
    enabled: !!uid && enabled,
    queryFn: () => rpc<HostHomeCard[]>("host_homes"),
  });
}

export function useHostHome(id: string, enabled = true) {
  return useQuery({
    queryKey: keys.home(id),
    enabled,
    queryFn: () => rpc<HostHome>("host_home", { p_id: id }),
  });
}

export type SavedHome = { id: string; slug: string; status: HomeStatus };

export function useSaveHome() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string | null; payload: HomePayload }) =>
      rpc<SavedHome>("host_save_home", { p_id: id, p: payload }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.all }),
  });
}

/** The actions of «Мои дома»: to the moderator, show or hide, delete. */
export function useHomeActions() {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: keys.all });
  return {
    submit: useMutation({
      mutationFn: (id: string) => rpc<null>("host_submit_home", { p_id: id }),
      onSuccess: done,
    }),
    setActive: useMutation({
      mutationFn: ({ id, active }: { id: string; active: boolean }) =>
        rpc<null>("host_set_home_active", { p_id: id, p_active: active }),
      onSuccess: done,
    }),
    remove: useMutation({
      mutationFn: (id: string) => rpc<null>("host_delete_home", { p_id: id }),
      onSuccess: done,
    }),
  };
}

/** Marks nights busy or free (host_set_home_busy) and updates the home in place. */
export function useSetHomeBusy(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ days, busy }: { days: string[]; busy: boolean }) =>
      rpc<null>("host_set_home_busy", { p_id: id, p_days: days, p_busy: busy }),
    onMutate: async ({ days, busy }) => {
      await qc.cancelQueries({ queryKey: keys.home(id) });
      const before = qc.getQueryData<HostHome>(keys.home(id));
      if (before) {
        const toggle = (list: string[]) =>
          busy ? [...new Set([...list, ...days])].sort() : list.filter((d) => !days.includes(d));
        qc.setQueryData<HostHome>(keys.home(id), {
          ...before,
          marked_days: toggle(before.marked_days),
          busy_days: busy
            ? toggle(before.busy_days)
            : // A night an accepted request takes stays busy.
              before.busy_days.filter((d) => !days.includes(d) || !before.marked_days.includes(d)),
        });
      }
      return { before };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(keys.home(id), ctx.before);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: keys.home(id) }),
  });
}

/* ---------------- Photos ---------------- */

export const HOME_MEDIA_BUCKET = "nomad-homes";
export const HOME_PHOTO_LIMITS = {
  types: ["image/png", "image/webp", "image/jpeg"] as readonly string[],
  accept: "image/jpeg,image/png,image/webp",
  maxBytes: 10 * 1024 * 1024,
  maxSide: 1600,
};

/** A photo that does not fit or did not upload: its message is for people. */
export class HomeFileError extends Error {}

/** The path of a photo of the bucket, or null for any other URL. */
export function homeMediaPath(url: string): string | null {
  const m = /\/storage\/v1\/object\/public\/nomad-homes\/([^?#]+)/.exec(url);
  return m ? decodeURIComponent(m[1]!) : null;
}

/**
 * Checks a photo, makes it at most 1600 px and uploads it to the person's own
 * folder of nomad-homes. Returns its URL.
 */
export async function uploadHomePhoto(file: File): Promise<string> {
  const t = ru.hostHomes.photos;
  if (!HOME_PHOTO_LIMITS.types.includes(file.type)) throw new HomeFileError(t.type);
  if (file.size > HOME_PHOTO_LIMITS.maxBytes) throw new HomeFileError(t.size);
  try {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user.id;
    if (!uid) throw new Error("auth_required");
    const blob = await preparePhoto(file, HOME_PHOTO_LIMITS.maxSide);
    const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
    const path = `${uid}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage
      .from(HOME_MEDIA_BUCKET)
      .upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
    if (error) throw error;
    return supabase.storage.from(HOME_MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
  } catch {
    throw new HomeFileError(t.failed);
  }
}

/**
 * Removes photos uploaded in a form and not saved. Storage keeps a file a
 * home or an application carries (home_media_used), so this never harms; a
 * file left behind is harmless, so it never fails.
 */
export async function removeHomePhotos(urls: readonly string[]) {
  const paths = urls.map(homeMediaPath).filter((p): p is string => !!p);
  if (!paths.length) return;
  const { error } = await supabase.storage.from(HOME_MEDIA_BUCKET).remove(paths);
  if (error) console.warn("[homes] could not remove photos", paths, error);
}

/* ---------------- Guests' requests ---------------- */

/** A request on one of the host's homes (host_home_requests). */
export type HostHomeRequest = {
  id: string;
  home_id: string;
  home_slug: string;
  home_title: string;
  check_in: string;
  check_out: string;
  nights: number;
  guests: number;
  price_night: number;
  total: number;
  status: HomeRequestStatus;
  cancelled_by: "host" | "guest" | null;
  host_message: string | null;
  status_at: string | null;
  created_at: string;
  name: string;
  phone: string;
  comment: string | null;
  lang: "ru" | "en" | "ky";
};

export function useHostHomeRequests(enabled: boolean) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.requests(uid),
    enabled: !!uid && enabled,
    queryFn: () => rpc<HostHomeRequest[]>("host_home_requests"),
  });
}

/** New requests on the host's homes: for the counter of «Заявки». */
export function useHostNewHomeRequests(enabled: boolean): number {
  const requests = useHostHomeRequests(enabled).data ?? [];
  return requests.filter((r) => r.status === "new").length;
}

export function useAnswerHomeRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      status,
      message,
    }: {
      id: string;
      status: "accepted" | "rejected" | "cancelled";
      message: string | null;
    }) => rpc<null>("host_answer_home_request", { p_id: id, p_status: status, p_message: message }),
    onSuccess: () => {
      // The guest learns of it in Telegram.
      kickTelegramNotifications();
      void qc.invalidateQueries({ queryKey: keys.all });
    },
  });
}

/** May the host cancel an accepted request: until the guest leaves (Bishkek time is close enough). */
export function canHostCancel(r: HostHomeRequest, today: string): boolean {
  return r.status === "accepted" && r.check_out > today;
}

/* ---------------- Reviews ---------------- */

export type HostHomeReview = {
  id: string;
  home_id: string;
  home_title: string;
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

export function useHostHomeReviews(enabled: boolean) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.reviews(uid),
    enabled: !!uid && enabled,
    queryFn: () => rpc<HostHomeReview[]>("host_home_reviews"),
  });
}

export function useReplyHomeReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reply }: { id: string; reply: string }) =>
      rpc<null>("host_reply_home_review", { p_id: id, p_reply: reply }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.all }),
  });
}

/* ---------------- Words ---------------- */

/** «3 ночи». */
export const nightsRu = (n: number) => `${n} ${plural(n, "ночь", "ночи", "ночей")}`;
/** «2 гостя». */
export const guestsRu = (n: number) => `${n} ${plural(n, "гость", "гостя", "гостей")}`;
/** «до 4 гостей». */
export const upToGuestsRu = (n: number) =>
  ru.hostHomes.list.upTo
    .replace("{count}", String(n))
    .replace("{guests}", plural(n, "гостя", "гостей", "гостей"));
