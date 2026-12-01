import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/auth";
import { rpc } from "@/lib/rpc";
import type { SiteLang } from "@/i18n";
import ru from "@/i18n/ru";
import { toTourCardRow, untypedSupabase } from "@/lib/tours";
import type { OrganizerPage } from "@/types/i18n";
import { rejectionCodesOf, type RejectionCode } from "@/lib/tourRejection";

export type OrganizerProfile = Database["public"]["Tables"]["organizer_profiles"]["Row"];
export type OrganizerProfileInput = Pick<
  OrganizerProfile,
  | "display_name"
  | "type"
  | "description"
  | "logo_url"
  | "region_id"
  | "city"
  | "phone"
  | "whatsapp"
  | "telegram"
  | "whatsapp_public"
  | "instagram"
  | "tiktok"
  | "facebook"
  | "website"
>;
export type TourStatus = "draft" | "pending_review" | "published" | "rejected" | "hidden";
export type OrganizerTour = {
  id: string;
  slug: string;
  title: string;
  price_kgs: number;
  status: TourStatus;
  rejection_reason: string | null;
  /** The reasons a moderator ticked (docs/moderators.md, «Причины отказа»); [] before the migration. */
  rejection_codes: RejectionCode[];
  published_at: string | null;
  edited_after_review: boolean;
  /** Set when an admin hid the tour; only a new moderation can publish it again. */
  admin_hidden_reason: string | null;
  cover_url: string | null;
  /** group | individual: departures are for group tours (docs/departures.md). */
  format: string;
};
export type OrganizerReview =
  Database["public"]["Functions"]["organizer_reviews"]["Returns"][number];
export type OrganizerStats =
  Database["public"]["Functions"]["organizer_dashboard_stats"]["Returns"][number];

export const LOGO_BUCKET = "organizer-logos";

const keys = {
  profile: (uid: string | null) => ["organizer", uid, "profile"] as const,
  stats: (uid: string | null) => ["organizer", uid, "stats"] as const,
  response: (uid: string | null) => ["organizer", uid, "response"] as const,
  tours: (uid: string | null) => ["organizer", uid, "tours"] as const,
  reviews: (uid: string | null, limit: number) => ["organizer", uid, "reviews", limit] as const,
  all: (uid: string | null) => ["organizer", uid] as const,
};

/** The signed-in organizer's own profile (with contacts), or null before onboarding. */
export function useMyOrganizer() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.profile(uid),
    enabled: !!uid,
    queryFn: async (): Promise<OrganizerProfile | null> => {
      const { data, error } = await supabase.rpc("get_my_organizer_profile");
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });
}

export const regionsKey = ["regions"] as const;
const REGIONS_STALE_MS = 60 * 60 * 1000;

/** The regions (reference data): for route loaders and useRegions. */
export async function fetchRegions() {
  const { data, error } = await supabase
    .from("regions")
    .select("id, slug, name_ru, name_en, names")
    .order("name_ru");
  if (error) throw error;
  return data;
}

export type RegionRow = Awaited<ReturnType<typeof fetchRegions>>[number];

export function useRegions(initial?: RegionRow[] | null) {
  return useQuery({
    queryKey: regionsKey,
    staleTime: REGIONS_STALE_MS,
    queryFn: fetchRegions,
    ...(initial ? { initialData: initial } : {}),
  });
}

/** `enabled`: false for an account without an organizer profile (the profile's two sides). */
export function useOrganizerStats(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.stats(uid),
    enabled: !!uid && enabled,
    queryFn: async (): Promise<OrganizerStats | null> => {
      const { data, error } = await supabase.rpc("organizer_dashboard_stats");
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });
}

/** organizer_response_stats(): the time to answer requests over 30 days (docs/booking-emails.md, «Время ответа»). */
export type OrganizerResponseStats = {
  requests: number;
  answered: number;
  avg_minutes: number | null;
  median_minutes: number | null;
  waiting_over_day: number;
};

const tw = ru.cabinet.organizer.home.response;
const DAY_MINUTES = 24 * 60;

/** A time to answer: «45 мин», «3 ч 20 мин», «1 д 4 ч» (ResponseTimeCard, the tour statistics). */
export function formatWait(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return tw.minutes.replace("{n}", String(m));
  if (m < DAY_MINUTES) {
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return [tw.hours.replace("{n}", String(h)), rest ? tw.minutes.replace("{n}", String(rest)) : ""]
      .filter(Boolean)
      .join(" ");
  }
  const d = Math.floor(m / DAY_MINUTES);
  const h = Math.floor((m % DAY_MINUTES) / 60);
  return [tw.days.replace("{n}", String(d)), h ? tw.hours.replace("{n}", String(h)) : ""]
    .filter(Boolean)
    .join(" ");
}

/** The signed-in organizer's time to answer; null when it cannot be read (before the migration). */
export function useOrganizerResponseStats(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.response(uid),
    enabled: !!uid && enabled,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<OrganizerResponseStats | null> => {
      try {
        return await rpc<OrganizerResponseStats>("organizer_response_stats");
      } catch {
        return null;
      }
    },
  });
}

export function useOrganizerTours(organizerId: string | undefined) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.tours(uid),
    enabled: !!uid && !!organizerId,
    queryFn: async (): Promise<OrganizerTour[]> => {
      const { data, error } = await supabase
        .from("tours")
        // "*" rather than a column list: admin_hidden_reason only exists once
        // the admin panel migration is applied, and the page must work before.
        .select("*, tour_media(url, is_cover, sort_order)")
        .eq("organizer_id", organizerId!)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data.map((t) => {
        const media = [...(t.tour_media ?? [])].sort(
          (a, b) => Number(b.is_cover) - Number(a.is_cover) || a.sort_order - b.sort_order,
        );
        return {
          id: t.id,
          slug: t.slug,
          title: t.title,
          price_kgs: t.price_kgs,
          status: t.status as TourStatus,
          rejection_reason: t.rejection_reason,
          rejection_codes: rejectionCodesOf((t as { rejection_codes?: unknown }).rejection_codes),
          published_at: t.published_at,
          edited_after_review: t.edited_after_review,
          admin_hidden_reason: t.admin_hidden_reason ?? null,
          cover_url: media[0]?.url ?? null,
          format: t.format,
        };
      });
    },
  });
}

export function useOrganizerReviews(limit = 50) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.reviews(uid, limit),
    enabled: !!uid,
    queryFn: async (): Promise<OrganizerReview[]> => {
      const { data, error } = await supabase.rpc("organizer_reviews", { _limit: limit });
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** Create (onboarding) or update the organizer profile. */
export function useSaveOrganizerProfile() {
  const { user, refreshProfile } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      existingId,
      values,
    }: {
      existingId: string | null;
      values: OrganizerProfileInput;
    }) => {
      if (!uid) throw new Error("not authenticated");
      if (existingId) {
        const { error } = await supabase
          .from("organizer_profiles")
          .update(values)
          .eq("id", existingId);
        if (error) throw error;
        return;
      }
      // New organizer profiles are created only through become_organizer,
      // which also switches the account to organizer mode.
      const { error } = await supabase.rpc("become_organizer", {
        display_name: values.display_name,
        type: values.type,
        ...(values.region_id ? { region_id: values.region_id } : {}),
        ...(values.city ? { city: values.city } : {}),
        ...(values.description ? { description: values.description } : {}),
        ...(values.logo_url ? { logo_url: values.logo_url } : {}),
        ...(values.phone ? { phone: values.phone } : {}),
        ...(values.whatsapp ? { whatsapp: values.whatsapp } : {}),
        ...(values.telegram ? { telegram: values.telegram } : {}),
      });
      if (error) throw error;
      // become_organizer() takes the basics; the links and the WhatsApp button follow.
      const { error: linksError } = await supabase
        .from("organizer_profiles")
        .update({
          whatsapp_public: values.whatsapp_public,
          instagram: values.instagram,
          tiktok: values.tiktok,
          facebook: values.facebook,
          website: values.website,
        })
        .eq("user_id", uid);
      if (linksError) throw linksError;
      await refreshProfile();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all(uid) }),
  });
}

export function useTourActions() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: keys.all(uid) });

  const setHidden = useMutation({
    mutationFn: async ({ id, hidden }: { id: string; hidden: boolean }) => {
      const { error } = await supabase.rpc("set_tour_hidden", { _tour_id: id, _hidden: hidden });
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("soft_delete_tour", { _tour_id: id });
      if (error) throw error;
    },
    // The tour goes to «Удалённые» (docs/trash.md).
    onSuccess: () => {
      void invalidate();
      void qc.invalidateQueries({ queryKey: ["trash"] });
    },
  });

  return { setHidden, remove };
}

/** Remove the user's logo files except `keep` (a storage path). */
export async function removeOrganizerLogos(userId: string, keep?: string) {
  const { data } = await supabase.storage.from(LOGO_BUCKET).list(userId, { limit: 100 });
  const paths = (data ?? []).map((f) => `${userId}/${f.name}`).filter((p) => p !== keep);
  if (paths.length > 0) await supabase.storage.from(LOGO_BUCKET).remove(paths);
}

/** Storage path of a public URL in the logo bucket, if it is one. */
export function logoPathFromUrl(url: string | null): string | undefined {
  if (!url) return undefined;
  const marker = `/object/public/${LOGO_BUCKET}/`;
  const i = url.indexOf(marker);
  return i === -1 ? undefined : decodeURIComponent(url.slice(i + marker.length));
}

export function formatPrice(kgs: number) {
  return new Intl.NumberFormat("ru-RU").format(kgs);
}

/**
 * Clicks on «Написать в WhatsApp» per tour (my_tour_whatsapp_stats,
 * docs/whatsapp-button.md): last 30 days and in all. Empty when the function
 * is not there yet — the list shows no counter then.
 */
export function useMyWhatsappStats() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["organizer", uid, "whatsapp-stats"],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await untypedSupabase.rpc("my_tour_whatsapp_stats");
      const rows = error
        ? []
        : ((data ?? []) as { tour_id: string; last_30: number; total: number }[]);
      return new Map(rows.map((r) => [r.tour_id, r]));
    },
  });
}

/* ---------------- Public organizer page ---------------- */

/**
 * The public organizer page in a language (get_organizer_page,
 * docs/i18n.md): profile, rating, public tours as cards, latest reviews.
 * null when there is no such organizer or it is blocked.
 */
export async function fetchOrganizerPage(
  slug: string,
  lang: SiteLang,
): Promise<OrganizerPage | null> {
  const { data, error } = await untypedSupabase.rpc("get_organizer_page", {
    p_slug: slug,
    ...(lang === "ru" ? {} : { p_lang: lang }),
  });
  if (error) throw error;
  const page = data as OrganizerPage | null;
  if (!page) return null;
  return {
    ...page,
    tours: page.tours.map((c) => toTourCardRow(c as unknown as Record<string, unknown>)),
  };
}

export function useOrganizerPage(slug: string, lang: SiteLang, initial?: OrganizerPage | null) {
  return useQuery({
    queryKey: ["organizer-page", slug, lang],
    queryFn: () => fetchOrganizerPage(slug, lang),
    ...(initial ? { initialData: initial } : {}),
  });
}
