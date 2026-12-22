import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Dict, SiteLang } from "@/i18n";
import ru from "@/i18n/ru";
import { useAuth } from "@/lib/auth";
import { rpc } from "@/lib/rpc";
import { normalizeMonths } from "@/lib/season";
import { kickTelegramNotifications } from "@/lib/telegram";
import type { TourCardRow } from "@/types/carousels";
import type { Lang } from "@/types/i18n";
import {
  emptyWorldDraft,
  fetchWorldDraft,
  noWorldPayload,
  toTourWorld,
  worldPayload,
  type WorldDraft,
} from "@/lib/world";
import { HOTELS_CATEGORY_SLUG } from "@/lib/hotelsCategory";
import { SHOP_CATEGORY_SLUG } from "@/lib/shopCategory";
import { rejectionCodesOf, type RejectionCode } from "@/lib/tourRejection";

/**
 * The client without the generated types, for the carousel functions
 * (get_tour_cards, get_home_feed, get_similar_tours) until
 * src/integrations/supabase/types.ts is regenerated after the migration.
 */
export const untypedSupabase = supabase as unknown as SupabaseClient;

export type TourFormat = "group" | "individual";
export type TourDifficulty = "easy" | "medium" | "hard";

type Media = { url: string; is_cover: boolean; sort_order: number };

export function sortMedia(media: Media[] | null | undefined) {
  return [...(media ?? [])].sort(
    (a, b) => Number(b.is_cover) - Number(a.is_cover) || a.sort_order - b.sort_order,
  );
}

/* ---------------- Formatting ---------------- */

/** Russian plural form: plural(2, "отзыв", "отзыва", "отзывов") → "отзыва". */
export function plural(n: number, one: string, few: string, many: string) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/** 72 → «3 дня», 9 → «9 часов». */
export function formatDuration(hours: number) {
  if (hours >= 24 && hours % 24 === 0) {
    const d = hours / 24;
    return `${d} ${plural(d, "день", "дня", "дней")}`;
  }
  return `${hours} ${plural(hours, "час", "часа", "часов")}`;
}

/* ---------------- Catalog ---------------- */

/**
 * A catalog tour: a tour card from get_tour_cards() (the one card shape, see
 * docs/carousels.md) plus the fields the current catalog card reads.
 */
export type CatalogTour = TourCardRow & {
  /** photos[0]. */
  cover_url: string | null;
  /** organizer_display_name / organizer_slug. */
  organizer: { display_name: string; slug: string } | null;
  /** Same as is_promoted: the promotion is active. */
  promoted: boolean;
};

/** A promotion counts only while promoted_until is in the future. */
export function isPromoted(
  t: { is_promoted: boolean; promoted_until: string | null },
  now = Date.now(),
) {
  return t.is_promoted && !!t.promoted_until && new Date(t.promoted_until).getTime() > now;
}

/** Numbers can arrive as strings from numeric columns; arrays as null. */
export function toTourCardRow(row: Record<string, unknown>): TourCardRow {
  const r = row as TourCardRow;
  return {
    ...r,
    average_rating: Number(r.average_rating ?? 0),
    organizer_average_rating: Number(r.organizer_average_rating ?? 0),
    total_reviews: Number(r.total_reviews ?? 0),
    price_kgs: Number(r.price_kgs ?? 0),
    photos: r.photos ?? [],
    region_ids: r.region_ids ?? [],
    location_names: r.location_names ?? [],
    category_ids: r.category_ids ?? [],
    world: toTourWorld(r.world),
  };
}

/** The catalog's cache key: Russian keeps the old one, other languages add theirs. */
export const catalogKey = (lang: SiteLang) => (lang === "ru" ? ["catalog"] : ["catalog", lang]);

/**
 * All public tours, newest first (published, not deleted, organizer not
 * blocked); texts and place names in `lang` (docs/i18n.md).
 */
export async function fetchCatalogTours(lang: SiteLang = "ru"): Promise<CatalogTour[]> {
  const { data, error } = await untypedSupabase
    .rpc("get_tour_cards", lang === "ru" ? {} : { p_lang: lang })
    .order("published_at", { ascending: false, nullsFirst: false });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((row) => {
    const t = toTourCardRow(row);
    return {
      ...t,
      cover_url: t.photos[0] ?? null,
      organizer: { display_name: t.organizer_display_name, slug: t.organizer_slug },
      promoted: t.is_promoted,
    };
  });
}

/** initial: the list the route loader already fetched (server-side for the first page). */
export function useCatalogTours(initial?: CatalogTour[] | null, lang: SiteLang = "ru") {
  return useQuery({
    queryKey: catalogKey(lang),
    queryFn: () => fetchCatalogTours(lang),
    ...(initial ? { initialData: initial } : {}),
  });
}

/**
 * Ids of the tours matching a text query, best first: search_tours in the
 * database (English and Russian text, place names, synonyms, near spellings).
 */
export async function fetchTourSearch(query: string, lang: SiteLang): Promise<string[]> {
  const { data, error } = await untypedSupabase.rpc("search_tours", {
    p_query: query,
    p_lang: lang,
    p_limit: 200,
  });
  if (error) throw error;
  return ((data ?? []) as { id: string }[]).map((r) => r.id);
}

/** search_tours for the catalog's search box; off while the query is empty. */
export function useTourSearch(query: string | undefined, lang: SiteLang) {
  const q = (query ?? "").trim();
  return useQuery({
    queryKey: ["tour-search", lang, q],
    queryFn: () => fetchTourSearch(q, lang),
    enabled: q.length > 0,
    staleTime: 60 * 1000,
    placeholderData: (prev) => prev,
  });
}

/* ---------------- Reference data ---------------- */

export function useCategories() {
  return useQuery({
    queryKey: ["categories"],
    // Categories change live (docs/living-home.md): kept at most a minute.
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("categories")
        .select("id, name_ru, slug")
        .eq("is_active", true)
        // Not kinds of tours: the shop's place in the row (src/lib/shopCategory.ts)
        // and the one of the future section «Отели» (src/lib/hotelsCategory.ts).
        .neq("slug", SHOP_CATEGORY_SLUG)
        .neq("slug", HOTELS_CATEGORY_SLUG)
        .order("sort_order");
      if (error) throw error;
      return data;
    },
  });
}

/** The tour types shown as the catalog's chips (docs/catalog.md): active ones, in their order. */
export async function fetchCatalogCategories() {
  const { data, error } = await supabase
    .from("categories")
    .select("id, slug, name_ru, name_en, names")
    .eq("is_active", true)
    // «Снаряжение» is a link to the shop and «Отели» a section to come, not filters
    // (src/lib/shopCategory.ts, src/lib/hotelsCategory.ts).
    .neq("slug", SHOP_CATEGORY_SLUG)
    .neq("slug", HOTELS_CATEGORY_SLUG)
    .order("sort_order")
    .order("name_ru");
  if (error) throw error;
  return data;
}

export type CatalogCategory = Awaited<ReturnType<typeof fetchCatalogCategories>>[number];

export const catalogCategoriesKey = ["catalog-categories"] as const;

export function useCatalogCategories(initial?: CatalogCategory[] | null) {
  return useQuery({
    queryKey: catalogCategoriesKey,
    // Categories change live (docs/living-home.md): kept at most a minute.
    staleTime: 60 * 1000,
    queryFn: fetchCatalogCategories,
    ...(initial ? { initialData: initial } : {}),
  });
}

export function useLocations() {
  return useQuery({
    queryKey: ["locations"],
    staleTime: 60 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("locations")
        .select("id, name_ru, name_en, names, region_id")
        .order("name_ru");
      if (error) throw error;
      return data;
    },
  });
}

/* ---------------- Organizer: editing ---------------- */

export type TourDraft = {
  title: string;
  short_description: string;
  description: string;
  format: TourFormat;
  start_point: string;
  end_point: string;
  duration_hours: string;
  min_participants: string;
  max_participants: string;
  price_kgs: string;
  difficulty: TourDifficulty;
  min_age: string;
  requirements: string;
  included: string;
  not_included: string;
  what_to_bring: string;
  days: { title: string; description: string }[];
  photos: string[];
  category_ids: string[];
  location_ids: string[];
  /**
   * «Куда едем» of a «Вокруг света» tour (docs/world-tours.md); null — it
   * could not be read, so a save leaves the saved one as it is.
   */
  world: WorldDraft | null;
  /**
   * «Лучший сезон» (docs/tour-wizard.md): months 1–12; [] — not chosen, the
   * page shows the default of the kind. Saved by set_tour_season, not save_tour.
   */
  season_months: number[];
};

export type EditableTour = TourDraft & {
  id: string;
  slug: string;
  status: string;
  /** The language the tour is written in; translations go to the others. */
  original_language: Lang;
  rejection_reason: string | null;
  /** The reasons a moderator ticked (docs/moderators.md, «Причины отказа»); [] before the migration. */
  rejection_codes: RejectionCode[];
  admin_hidden_reason: string | null;
  /** «Написать в WhatsApp»: this tour's own number (digits); null — the profile's public one. */
  whatsapp: string | null;
};

export const emptyDraft: TourDraft = {
  title: "",
  short_description: "",
  description: "",
  format: "group",
  start_point: "",
  end_point: "",
  duration_hours: "",
  min_participants: "",
  max_participants: "",
  price_kgs: "",
  difficulty: "easy",
  min_age: "",
  requirements: "",
  included: "",
  not_included: "",
  what_to_bring: "",
  days: [{ title: "", description: "" }],
  photos: [],
  category_ids: [],
  location_ids: [],
  world: emptyWorldDraft,
  season_months: [],
};

const lines = (v: string) =>
  v
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
const num = (v: string) => (v.trim() === "" ? null : Number(v));
const str = (n: number | null) => (n === null || n === undefined ? "" : String(n));

export function useEditableTour(tourId: string | undefined) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["organizer", user?.id ?? null, "tour", tourId],
    enabled: !!user && !!tourId,
    queryFn: async (): Promise<EditableTour | null> => {
      const { data: t, error } = await supabase
        .from("tours")
        .select(
          "*, tour_days(day_number, title, description), tour_media(url, is_cover, sort_order), tour_categories(category_id), tour_locations(location_id)",
        )
        .eq("id", tourId!)
        .is("deleted_at", null)
        .maybeSingle();
      if (error) throw error;
      if (!t) return null;
      const world = await fetchWorldDraft(t.id, t as unknown as Record<string, unknown>).catch(
        () => null,
      );
      const days = [...(t.tour_days ?? [])]
        .sort((a, b) => a.day_number - b.day_number)
        .map((d) => ({ title: d.title ?? "", description: d.description ?? "" }));
      return {
        id: t.id,
        slug: t.slug,
        status: t.status,
        original_language: (t.original_language === "en" || t.original_language === "ky"
          ? t.original_language
          : "ru") as Lang,
        rejection_reason: t.rejection_reason,
        rejection_codes: rejectionCodesOf((t as { rejection_codes?: unknown }).rejection_codes),
        admin_hidden_reason: t.admin_hidden_reason ?? null,
        whatsapp: t.whatsapp ?? null,
        title: t.title,
        short_description: t.short_description ?? "",
        description: t.description ?? "",
        format: t.format as TourFormat,
        start_point: t.start_point ?? "",
        end_point: t.end_point ?? "",
        duration_hours: str(t.duration_hours),
        min_participants: str(t.min_participants),
        max_participants: str(t.max_participants),
        price_kgs: str(t.price_kgs),
        difficulty: t.difficulty as TourDifficulty,
        min_age: str(t.min_age),
        requirements: t.requirements ?? "",
        included: (t.included ?? []).join("\n"),
        not_included: (t.not_included ?? []).join("\n"),
        what_to_bring: (t.what_to_bring ?? []).join("\n"),
        days: days.length > 0 ? days : [{ title: "", description: "" }],
        photos: sortMedia(t.tour_media).map((m) => m.url),
        category_ids: (t.tour_categories ?? []).map((c) => c.category_id),
        location_ids: (t.tour_locations ?? []).map((l) => l.location_id),
        world,
        season_months: normalizeMonths(t.season_months),
      };
    },
  });
}

/**
 * world: true — the tour is «Вокруг света», its «Куда едем» is saved; false —
 * it is not, «Куда едем» is cleared; null — not known yet (the tour types are
 * still loading) or not read: the key is left out and nothing of it changes.
 */
export function draftToPayload(d: TourDraft, world: boolean | null = null) {
  return {
    title: d.title.trim(),
    short_description: d.short_description.trim(),
    description: d.description.trim(),
    format: d.format,
    start_point: d.start_point.trim(),
    end_point: d.end_point.trim(),
    duration_hours: num(d.duration_hours),
    min_participants: num(d.min_participants),
    max_participants: num(d.max_participants),
    price_kgs: num(d.price_kgs),
    difficulty: d.difficulty,
    min_age: num(d.min_age),
    requirements: d.requirements.trim(),
    included: lines(d.included),
    not_included: lines(d.not_included),
    what_to_bring: lines(d.what_to_bring),
    days: d.days,
    photos: d.photos,
    category_ids: d.category_ids,
    // «Вокруг света» has no places in Kyrgyzstan (docs/world-tours.md); the
    // database drops them too.
    location_ids: world === true ? [] : d.location_ids,
    ...(world === null || !d.world
      ? {}
      : { world: world ? worldPayload(d.world) : noWorldPayload() }),
  };
}

export function useSaveTour() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      draft,
      world = null,
      whatsapp,
      originalLanguage,
      seasonMonths,
    }: {
      id: string | null;
      draft: TourDraft;
      /** The tour is «Вокруг света»; null — not known yet (see draftToPayload). */
      world?: boolean | null;
      /** The tour's WhatsApp as typed ("" clears it); undefined — left as it is. */
      whatsapp?: string | undefined;
      /**
       * The language the tour is written in (tours.original_language): a new
       * tour gets the language of the editor; undefined — left as it is.
       */
      originalLanguage?: Lang | undefined;
      /** «Лучший сезон» as ticked ([] clears it); undefined — left as it is. */
      seasonMonths?: number[] | undefined;
    }) => {
      const { data, error } = await supabase.rpc("save_tour", {
        // null creates a new tour; the generated type says string.
        _tour_id: id as string,
        _data: {
          ...draftToPayload(draft, world),
          ...(originalLanguage ? { original_language: originalLanguage } : {}),
        },
      });
      if (error) throw error;
      // Not moderated: the organizer's own contact (set_tour_whatsapp, docs/whatsapp-button.md).
      if (whatsapp !== undefined && data) {
        const { error: waError } = await untypedSupabase.rpc("set_tour_whatsapp", {
          _tour_id: data,
          _whatsapp: whatsapp,
        });
        if (waError) throw waError;
      }
      // Not moderated either: the months of «Лучший сезон» (set_tour_season, docs/weather.md).
      if (seasonMonths !== undefined && data) {
        await rpc("set_tour_season", { _tour_id: data, _months: seasonMonths });
      }
      return data;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["organizer", user?.id ?? null] });
      void qc.invalidateQueries({ queryKey: ["catalog"] });
    },
  });
}

/**
 * «Копировать тур» (docs/world-tours.md): a draft with everything the tour
 * has — texts, program, photos, route, package, translations; returns its id.
 */
export function useDuplicateTour() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<string> => {
      const { data, error } = await untypedSupabase.rpc("duplicate_tour", { _tour_id: id });
      if (error) throw error;
      return data as string;
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["organizer", user?.id ?? null] }),
  });
}

export function useSubmitTour() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("submit_tour_for_review", { _tour_id: id });
      if (error) throw error;
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["organizer", user?.id ?? null] }),
  });
}

/** save_tour / submit_tour_for_review raise errors with a machine-readable `hint`. */
export function tourErrorMessage(error: unknown, dict: Dict = ru): string {
  const hint = (error as { hint?: string } | null)?.hint ?? "";
  const messages: Record<string, string> = dict.tourEditor.errors;
  return messages[hint] ?? dict.auth.errors.generic;
}

/* ---------------- A moderator's edit (docs/moderators.md) ---------------- */

/** The parts of the form an edit names, in the form's order (admin_save_tour). */
export const TOUR_EDIT_FIELDS = [
  "title",
  "short_description",
  "description",
  "kind",
  "places",
  "world",
  "photos",
  "details",
  "program",
  "lists",
] as const;
export type TourEditField = (typeof TOUR_EDIT_FIELDS)[number];

/** «название, вид тура, фото» */
export function editFieldNames(fields: readonly string[], dict: Dict = ru): string {
  const names: Record<string, string> = dict.tourEditor.editFields;
  return fields
    .map((f) => names[f])
    .filter(Boolean)
    .join(", ");
}

export type AdminSaveResult = { fields: TourEditField[]; notified: boolean };

/**
 * A moderator or an admin saves an organizer's tour (admin_save_tour): the
 * same checks as the organizer's save, the price and the status stay. The
 * organizer's Telegram message is sent right away.
 */
export function useAdminSaveTour() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      draft,
      world = null,
      note,
    }: {
      id: string;
      draft: TourDraft;
      world?: boolean | null;
      note: string;
    }): Promise<AdminSaveResult> => {
      const { data, error } = await untypedSupabase.rpc("admin_save_tour", {
        _tour_id: id,
        _data: draftToPayload(draft, world),
        _note: note.trim() || null,
      });
      if (error) throw error;
      const r = (data ?? {}) as Partial<AdminSaveResult>;
      return { fields: r.fields ?? [], notified: !!r.notified };
    },
    onSuccess: (r) => {
      if (r.notified) kickTelegramNotifications();
    },
    // The tour shows in the admin panel, the catalog and the home page: everything is refetched.
    onSettled: () => void qc.invalidateQueries(),
  });
}

/** admin_save_tour's own errors first, then the form's (they are the same checks). */
export function moderatorEditErrorMessage(error: unknown): string {
  const hint = (error as { hint?: string } | null)?.hint ?? "";
  const own: Record<string, string> = ru.tourEditor.moderator.errors;
  return own[hint] ?? tourErrorMessage(error);
}

export type TourModerationEdit = {
  id: string;
  tour_id: string;
  fields: TourEditField[];
  note: string | null;
  created_at: string;
};

/** The organizer's edits by moderation not seen yet (my_tour_moderation_edits), newest first. */
export function useMyTourModerationEdits() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["organizer", user?.id ?? null, "moderation-edits"],
    enabled: !!user,
    queryFn: async (): Promise<TourModerationEdit[]> => {
      const { data, error } = await untypedSupabase.rpc("my_tour_moderation_edits");
      if (error) throw error;
      return (data ?? []) as TourModerationEdit[];
    },
  });
}

/** «Понятно»: the edits of this tour are seen. */
export function useMarkModerationEditsSeen() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (tourId: string) => {
      const { error } = await untypedSupabase.rpc("mark_tour_moderation_edits_seen", {
        _tour_id: tourId,
      });
      if (error) throw error;
    },
    onSettled: () =>
      void qc.invalidateQueries({ queryKey: ["organizer", user?.id ?? null, "moderation-edits"] }),
  });
}

/** Staff: the edits of a tour by moderation, newest first (the table's own read rule). */
export function useTourModerationEdits(tourId: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["admin", user?.id ?? null, "tour-edits", tourId],
    enabled: !!user,
    queryFn: async (): Promise<(TourModerationEdit & { seen_at: string | null })[]> => {
      const { data, error } = await untypedSupabase
        .from("tour_moderation_edits")
        .select("id, tour_id, fields, note, created_at, seen_at")
        .eq("tour_id", tourId)
        .order("created_at", { ascending: false })
        .limit(5);
      if (error) throw error;
      return (data ?? []) as (TourModerationEdit & { seen_at: string | null })[];
    },
  });
}

/* ---------------- Photos ---------------- */

export const TOUR_MEDIA_BUCKET = "tour-media";
export const MAX_PHOTOS = 10;
const MAX_SIDE = 1600;

/** Whether any pixel on the canvas is not fully opaque (a logo on a transparent background). */
function hasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number) {
  try {
    const { data } = ctx.getImageData(0, 0, width, height);
    for (let i = 3; i < data.length; i += 4) if (data[i]! < 255) return true;
    return false;
  } catch {
    return true;
  }
}

/**
 * Downscale to at most `maxSide` px (1600) on the long side and re-encode as
 * WebP. Where the browser cannot encode WebP (Safari, so every iPhone): JPEG,
 * or with `fallback` "image/png" PNG for a picture that is transparent (a
 * logo) — an opaque one (a partner's banner) is JPEG all the same: as PNG it
 * weighed about 1 MB instead of 100–200 KB.
 */
export async function preparePhoto(
  file: File,
  maxSide = MAX_SIDE,
  fallback: "image/jpeg" | "image/png" = "image/jpeg",
): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(
        (webp) =>
          webp && webp.type === "image/webp"
            ? resolve(webp)
            : canvas.toBlob(
                resolve,
                fallback === "image/png" && !hasTransparency(ctx, canvas.width, canvas.height)
                  ? "image/jpeg"
                  : fallback,
                0.85,
              ),
        "image/webp",
        0.85,
      ),
    );
    return blob ?? file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function uploadTourPhoto(userId: string, file: File) {
  const blob = await preparePhoto(file);
  const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage
    .from(TOUR_MEDIA_BUCKET)
    .upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
  if (error) throw error;
  return supabase.storage.from(TOUR_MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
}
