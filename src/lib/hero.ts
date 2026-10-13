import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { HERO_MOODS, type HeroMood } from "@/config/heroMoods";
import type { SiteLang } from "@/i18n";
import { preparePhoto, untypedSupabase } from "@/lib/tours";

/**
 * The home hero (docs/home-hero.md): title, subtitle, how often the photos
 * change and up to 5 slides — a background photo with its mood button.
 * Admins edit it at /admin/hero (admin_save_home_hero). While nothing is
 * saved, or the tables are not there yet, the site shows the built-in hero
 * (src/config/heroMoods.ts).
 */

export const MAX_HERO_SLIDES = 5;
export const DEFAULT_AUTOPLAY_SECONDS = 7;
export const SITE_MEDIA_BUCKET = "site-media";

export type HeroSettingsRow = {
  title_ru: string | null;
  title_en: string | null;
  subtitle_ru: string | null;
  subtitle_en: string | null;
  autoplay_seconds: number;
};

export type HeroSlideRow = {
  key: string;
  sort_order: number;
  is_active: boolean;
  image_url: string;
  image_alt_ru: string | null;
  image_alt_en: string | null;
  label_ru: string;
  label_en: string | null;
  subtitle_ru: string | null;
  subtitle_en: string | null;
  place_label_ru: string | null;
  place_label_en: string | null;
  place_query_ru: string | null;
  place_query_en: string | null;
  link_category_id: string | null;
  link_max_hours: number | null;
  link_query: string | null;
};

/** What the home page shows. Empty title / subtitle: the site's own texts. */
export type HomeHeroData = {
  title: Record<SiteLang, string | null>;
  subtitle: Record<SiteLang, string | null>;
  autoplayMs: number;
  moods: HeroMood[];
  /** false: reading failed and this is the built-in hero (the page reads again). */
  loaded: boolean;
};

export const DEFAULT_HERO: HomeHeroData = {
  title: { ru: null, en: null },
  subtitle: { ru: null, en: null },
  autoplayMs: DEFAULT_AUTOPLAY_SECONDS * 1000,
  moods: [...HERO_MOODS],
  loaded: false,
};

/** /tours parameters of a slide's button: category, max_hours, q. */
export function slideCatalogQuery(
  s: Pick<HeroSlideRow, "link_category_id" | "link_max_hours" | "link_query">,
) {
  const p = new URLSearchParams();
  if (s.link_category_id) p.set("category", s.link_category_id);
  if (s.link_max_hours) p.set("max_hours", String(s.link_max_hours));
  if (s.link_query) p.set("q", s.link_query);
  return p.toString();
}

export function slideToMood(s: HeroSlideRow): HeroMood {
  const placeRu = s.place_query_ru ?? "";
  return {
    key: s.key,
    label: s.label_ru,
    subtitle: s.subtitle_ru ?? "",
    imageUrl: s.image_url,
    imageAlt: s.image_alt_ru ?? "",
    placeLabel: s.place_label_ru ?? "",
    placeHref: placeRu ? `/tours?q=${encodeURIComponent(placeRu)}` : "/tours",
    catalogQuery: slideCatalogQuery(s),
    en: {
      label: s.label_en || s.label_ru,
      subtitle: s.subtitle_en || s.subtitle_ru || "",
      imageAlt: s.image_alt_en || s.image_alt_ru || "",
      placeLabel: s.place_label_en || s.place_label_ru || "",
      placeQuery: s.place_query_en || placeRu,
    },
  };
}

type HeroRows = { settings: HeroSettingsRow | null; slides: HeroSlideRow[] };

async function fetchHeroRows(): Promise<HeroRows> {
  const [settings, slides] = await Promise.all([
    untypedSupabase.from("home_hero_settings").select("*").maybeSingle(),
    untypedSupabase.from("home_hero_slides").select("*").order("sort_order"),
  ]);
  if (settings.error) throw settings.error;
  if (slides.error) throw slides.error;
  return {
    settings: (settings.data as HeroSettingsRow | null) ?? null,
    slides: (slides.data as HeroSlideRow[] | null) ?? [],
  };
}

const HERO_TIMEOUT_MS = 2500;

/**
 * The hero for the home page; the built-in one when nothing is saved, or
 * reading fails or takes too long (the page is never held up by it).
 */
export async function fetchHomeHero(): Promise<HomeHeroData> {
  try {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("home hero: timeout")), HERO_TIMEOUT_MS),
    );
    const { settings, slides } = await Promise.race([fetchHeroRows(), timeout]);
    const active = slides.filter((s) => s.is_active);
    return {
      title: { ru: settings?.title_ru ?? null, en: settings?.title_en ?? null },
      subtitle: { ru: settings?.subtitle_ru ?? null, en: settings?.subtitle_en ?? null },
      autoplayMs: (settings?.autoplay_seconds ?? DEFAULT_AUTOPLAY_SECONDS) * 1000,
      moods: active.length > 0 ? active.map(slideToMood) : DEFAULT_HERO.moods,
      loaded: true,
    };
  } catch {
    return DEFAULT_HERO;
  }
}

export const homeHeroKey = ["home-hero"] as const;

export function useHomeHero(initial: HomeHeroData | undefined) {
  return useQuery({
    queryKey: homeHeroKey,
    queryFn: fetchHomeHero,
    ...(initial ? { initialData: initial } : {}),
    // The built-in hero from a failed load is read again right away.
    ...(initial && !initial.loaded ? { initialDataUpdatedAt: 0 } : {}),
    // Hero data is kept at most a minute (docs/living-home.md).
    staleTime: 60 * 1000,
  });
}

/* ---------------- Admin ---------------- */

/** The editor's form: everything as strings, as in the inputs. */
export type HeroSlideDraft = {
  /** Local id for React keys and photo uploads. */
  uid: string;
  key: string;
  is_active: boolean;
  image_url: string;
  image_alt_ru: string;
  image_alt_en: string;
  label_ru: string;
  label_en: string;
  subtitle_ru: string;
  subtitle_en: string;
  place_label_ru: string;
  place_label_en: string;
  place_query_ru: string;
  place_query_en: string;
  link_category_id: string;
  link_max_hours: string;
  link_query: string;
};

export type HeroDraft = {
  title_ru: string;
  title_en: string;
  subtitle_ru: string;
  subtitle_en: string;
  autoplay_seconds: string;
  slides: HeroSlideDraft[];
};

const newUid = () => Math.random().toString(36).slice(2, 10);

export const emptySlide = (): HeroSlideDraft => ({
  uid: newUid(),
  key: "",
  is_active: true,
  image_url: "",
  image_alt_ru: "",
  image_alt_en: "",
  label_ru: "",
  label_en: "",
  subtitle_ru: "",
  subtitle_en: "",
  place_label_ru: "",
  place_label_en: "",
  place_query_ru: "",
  place_query_en: "",
  link_category_id: "",
  link_max_hours: "",
  link_query: "",
});

/** A built-in mood as a form slide (the editor starts from them). */
export function moodToDraft(m: HeroMood): HeroSlideDraft {
  const link = new URLSearchParams(m.catalogQuery);
  const place = new URLSearchParams(m.placeHref.split("?")[1] ?? "");
  return {
    ...emptySlide(),
    key: m.key,
    image_url: m.imageUrl,
    image_alt_ru: m.imageAlt,
    image_alt_en: m.en.imageAlt,
    label_ru: m.label,
    label_en: m.en.label,
    subtitle_ru: m.subtitle,
    subtitle_en: m.en.subtitle,
    place_label_ru: m.placeLabel,
    place_label_en: m.en.placeLabel,
    place_query_ru: place.get("q") ?? "",
    place_query_en: m.en.placeQuery,
    link_category_id: link.get("category") ?? "",
    link_max_hours: link.get("max_hours") ?? "",
    link_query: link.get("q") ?? "",
  };
}

function rowToDraft(s: HeroSlideRow): HeroSlideDraft {
  return {
    uid: newUid(),
    key: s.key,
    is_active: s.is_active,
    image_url: s.image_url,
    image_alt_ru: s.image_alt_ru ?? "",
    image_alt_en: s.image_alt_en ?? "",
    label_ru: s.label_ru,
    label_en: s.label_en ?? "",
    subtitle_ru: s.subtitle_ru ?? "",
    subtitle_en: s.subtitle_en ?? "",
    place_label_ru: s.place_label_ru ?? "",
    place_label_en: s.place_label_en ?? "",
    place_query_ru: s.place_query_ru ?? "",
    place_query_en: s.place_query_en ?? "",
    link_category_id: s.link_category_id ?? "",
    link_max_hours: s.link_max_hours ? String(s.link_max_hours) : "",
    link_query: s.link_query ?? "",
  };
}

export const defaultHeroDraft = (): HeroDraft => ({
  title_ru: "",
  title_en: "",
  subtitle_ru: "",
  subtitle_en: "",
  autoplay_seconds: String(DEFAULT_AUTOPLAY_SECONDS),
  slides: HERO_MOODS.map(moodToDraft),
});

export type AdminHero = {
  draft: HeroDraft;
  /** false: nothing saved yet, the site shows the built-in hero. */
  saved: boolean;
};

export function useAdminHero() {
  return useQuery({
    queryKey: ["admin", "home-hero"],
    queryFn: async (): Promise<AdminHero> => {
      const { settings, slides } = await fetchHeroRows();
      if (!settings && slides.length === 0) return { draft: defaultHeroDraft(), saved: false };
      return {
        saved: true,
        draft: {
          title_ru: settings?.title_ru ?? "",
          title_en: settings?.title_en ?? "",
          subtitle_ru: settings?.subtitle_ru ?? "",
          subtitle_en: settings?.subtitle_en ?? "",
          autoplay_seconds: String(settings?.autoplay_seconds ?? DEFAULT_AUTOPLAY_SECONDS),
          slides: slides.map(rowToDraft),
        },
      };
    },
  });
}

export function heroDraftToPayload(d: HeroDraft) {
  return {
    title_ru: d.title_ru.trim(),
    title_en: d.title_en.trim(),
    subtitle_ru: d.subtitle_ru.trim(),
    subtitle_en: d.subtitle_en.trim(),
    autoplay_seconds: Number(d.autoplay_seconds) || DEFAULT_AUTOPLAY_SECONDS,
    slides: d.slides.map(({ uid: _uid, link_max_hours, ...s }) => ({
      ...s,
      link_max_hours: link_max_hours.trim() ? Number(link_max_hours) : null,
      link_category_id: s.link_category_id || null,
    })),
  };
}

export function useSaveHomeHero() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (draft: HeroDraft) => {
      const { error } = await untypedSupabase.rpc("admin_save_home_hero", {
        p_data: heroDraftToPayload(draft),
      });
      if (error) throw error;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: homeHeroKey });
      void qc.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}

/** A hero photo: up to 2400px, WebP, into site-media/hero/. Returns its public URL. */
export async function uploadHeroPhoto(file: File): Promise<string> {
  const blob = await preparePhoto(file, 2400);
  const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
  const path = `hero/${Date.now()}-${newUid()}.${ext}`;
  const { error } = await supabase.storage
    .from(SITE_MEDIA_BUCKET)
    .upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
  if (error) throw error;
  return supabase.storage.from(SITE_MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
}
