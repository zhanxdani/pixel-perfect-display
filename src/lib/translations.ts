import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dictionary, type SiteLang } from "@/i18n";
import { dbErrorByCode } from "@/i18n/errors";
import { useAuth } from "@/lib/auth";
import { errorText } from "@/lib/errors";
import type { Lang, TranslationSource } from "@/types/i18n";

/**
 * Translations written in the organizer cabinet (docs/i18n.md, «Запись
 * переводов»): a tour's texts and the organizer's description in the other
 * site languages (English and Kyrgyz for a Russian original). Prices, photos,
 * places and dates are shared, so only texts are translated.
 */

const asLang = (v: string | null | undefined): Lang => (v === "en" || v === "ky" ? v : "ru");

/**
 * The languages a translation can be written in: every site language but the
 * original, Russian first, then English and Kyrgyz.
 */
export function translationTargets(original: string | null | undefined): Lang[] {
  const o = asLang(original);
  return (["ru", "en", "ky"] as const).filter((l) => l !== o);
}

/** Cabinet errors: the Russian text of the error code, or a generic message. */
export function translationErrorMessage(error: unknown, lang: SiteLang = "ru"): string {
  return dbErrorByCode(lang, error) || errorText(error) || dictionary(lang).auth.errors.generic;
}

/* ---------------- Tour ---------------- */

export type TourTranslationDraft = {
  title: string;
  short_description: string;
  description: string;
  included: string;
  not_included: string;
  what_to_bring: string;
  requirements: string;
  /** Saved days of the tour with the original text and the translation. */
  days: {
    id: string;
    day_number: number;
    original_title: string;
    original_description: string;
    title: string;
    description: string;
  }[];
};

export type TourTranslationData = {
  original_language: Lang;
  lang: Lang;
  /** null when there is no translation yet. */
  source: TranslationSource | null;
  draft: TourTranslationDraft;
};

const translationKey = (uid: string | null, tourId: string) =>
  ["organizer", uid, "tour", tourId, "translation"] as const;

const lines = (v: string) =>
  v
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

/** The tour's translation into `lang`, with its saved days, for the form. */
export function useTourTranslation(tourId: string, lang: Lang) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: [...translationKey(uid, tourId), lang],
    enabled: !!uid,
    queryFn: async (): Promise<TourTranslationData | null> => {
      const { data: tour, error } = await supabase
        .from("tours")
        .select("id, original_language, tour_days(id, day_number, title, description)")
        .eq("id", tourId)
        .is("deleted_at", null)
        .maybeSingle();
      if (error) throw error;
      if (!tour) return null;
      const original = asLang(tour.original_language);
      const days = [...(tour.tour_days ?? [])].sort((a, b) => a.day_number - b.day_number);

      const [tr, dayTr] = await Promise.all([
        supabase
          .from("tour_translations")
          .select("*")
          .eq("tour_id", tourId)
          .eq("lang", lang)
          .maybeSingle(),
        days.length > 0
          ? supabase
              .from("tour_day_translations")
              .select("tour_day_id, title, description")
              .eq("lang", lang)
              .in(
                "tour_day_id",
                days.map((d) => d.id),
              )
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (tr.error) throw tr.error;
      if (dayTr.error) throw dayTr.error;
      const t = tr.data;
      const byDay = new Map((dayTr.data ?? []).map((d) => [d.tour_day_id, d]));

      return {
        original_language: original,
        lang,
        source: t ? (t.source as TranslationSource) : null,
        draft: {
          title: t?.title ?? "",
          short_description: t?.short_description ?? "",
          description: t?.description ?? "",
          included: (t?.included ?? []).join("\n"),
          not_included: (t?.not_included ?? []).join("\n"),
          what_to_bring: (t?.what_to_bring ?? []).join("\n"),
          requirements: t?.requirements ?? "",
          days: days.map((d) => ({
            id: d.id,
            day_number: d.day_number,
            original_title: d.title ?? "",
            original_description: d.description ?? "",
            title: byDay.get(d.id)?.title ?? "",
            description: byDay.get(d.id)?.description ?? "",
          })),
        },
      };
    },
  });
}

// A translation shows up in the cabinet, on tour pages, cards, the catalog
// and the home feed in that language: refetch whatever is on screen.
const invalidateTour = (qc: ReturnType<typeof useQueryClient>) => void qc.invalidateQueries();

export function useSaveTourTranslation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { tourId: string; lang: Lang; draft: TourTranslationDraft }) => {
      const d = v.draft;
      const { data, error } = await supabase.rpc("upsert_tour_translation", {
        p_tour_id: v.tourId,
        p_lang: v.lang,
        p_data: {
          title: d.title.trim(),
          short_description: d.short_description.trim(),
          description: d.description.trim(),
          included: lines(d.included),
          not_included: lines(d.not_included),
          what_to_bring: lines(d.what_to_bring),
          requirements: d.requirements.trim(),
          days: d.days.map((day) => ({
            tour_day_id: day.id,
            title: day.title.trim(),
            description: day.description.trim(),
          })),
        },
      });
      if (error) throw error;
      return data;
    },
    onSettled: () => invalidateTour(qc),
  });
}

export function useDeleteTourTranslation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { tourId: string; lang: Lang }) => {
      const { error } = await supabase.rpc("delete_tour_translation", {
        p_tour_id: v.tourId,
        p_lang: v.lang,
      });
      if (error) throw error;
    },
    onSettled: () => invalidateTour(qc),
  });
}

/* ---------------- Organizer ---------------- */

export type OrganizerTranslationData = {
  lang: Lang;
  description: string;
  /** Demo rows are editorial ("auto") texts until the organizer saves their own. */
  is_auto: boolean;
};

export function useOrganizerTranslation(organizerId: string, lang: Lang) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["organizer", uid, "profile-translation", organizerId, lang],
    enabled: !!uid,
    queryFn: async (): Promise<OrganizerTranslationData> => {
      const { data, error } = await supabase
        .from("organizer_translations")
        .select("description, is_demo")
        .eq("organizer_id", organizerId)
        .eq("lang", lang)
        .maybeSingle();
      if (error) throw error;
      return { lang, description: data?.description ?? "", is_auto: !!data?.is_demo };
    },
  });
}

export function useSaveOrganizerTranslation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { lang: Lang; description: string }) => {
      const { data, error } = await supabase.rpc("upsert_organizer_translation", {
        p_lang: v.lang,
        p_description: v.description.trim(),
      });
      if (error) throw error;
      return data as string | null;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["organizer"] });
      void qc.invalidateQueries({ queryKey: ["organizer-page"] });
    },
  });
}
