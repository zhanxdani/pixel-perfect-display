import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SiteLang } from "@/i18n";
import { serverCached } from "@/lib/serverCache";
import { untypedSupabase } from "@/lib/tours";

/**
 * The home hero's title and subtitle (docs/home-hero.md), edited at
 * /admin/hero (admin_save_home_hero). Empty: the site's own texts. The
 * background and the categories under the search are the living home page
 * (docs/living-home.md, src/lib/livingHome.ts).
 *
 * home_hero_slides (the mood slides of the earlier hero) are no longer shown.
 * The editor keeps them as they are when it saves the titles: the first
 * background of the living home page shares its photo with the first slide.
 */

export const SITE_MEDIA_BUCKET = "site-media";
const DEFAULT_AUTOPLAY_SECONDS = 7;

type HeroSettingsRow = {
  title_ru: string | null;
  title_en: string | null;
  subtitle_ru: string | null;
  subtitle_en: string | null;
  autoplay_seconds: number;
};

/** A saved slide, passed back unchanged when the titles are saved. */
type HeroSlideRow = {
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

/**
 * What the home page shows. Empty title / subtitle: the site's own texts.
 * The admin writes them in Russian and English; Kyrgyz always uses the site's.
 */
export type HomeHeroData = {
  title: Record<SiteLang, string | null>;
  subtitle: Record<SiteLang, string | null>;
  /** false: reading failed and these are the site's texts (the page reads again). */
  loaded: boolean;
};

export const DEFAULT_HERO: HomeHeroData = {
  title: { ru: null, en: null, ky: null },
  subtitle: { ru: null, en: null, ky: null },
  loaded: false,
};

async function fetchSettings(): Promise<HeroSettingsRow | null> {
  const { data, error } = await untypedSupabase
    .from("home_hero_settings")
    .select("*")
    .maybeSingle();
  if (error) throw error;
  return (data as HeroSettingsRow | null) ?? null;
}

const HERO_TIMEOUT_MS = 2500;

/** The titles for the home page; the site's own when reading fails or takes too long. */
export async function fetchHomeHero(): Promise<HomeHeroData> {
  try {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("home hero: timeout")), HERO_TIMEOUT_MS),
    );
    const settings = await Promise.race([serverCached("home-hero", fetchSettings), timeout]);
    return heroFromSettings(settings);
  } catch {
    return DEFAULT_HERO;
  }
}

/** The titles from the saved settings (none saved: the site's own texts). */
export function heroFromSettings(
  settings: Pick<HeroSettingsRow, "title_ru" | "title_en" | "subtitle_ru" | "subtitle_en"> | null,
): HomeHeroData {
  return {
    title: { ru: settings?.title_ru ?? null, en: settings?.title_en ?? null, ky: null },
    subtitle: { ru: settings?.subtitle_ru ?? null, en: settings?.subtitle_en ?? null, ky: null },
    loaded: true,
  };
}

export const homeHeroKey = ["home-hero"] as const;

export function useHomeHero(initial: HomeHeroData | undefined) {
  return useQuery({
    queryKey: homeHeroKey,
    queryFn: fetchHomeHero,
    ...(initial ? { initialData: initial } : {}),
    // The site's texts from a failed load are read again right away.
    ...(initial && !initial.loaded ? { initialDataUpdatedAt: 0 } : {}),
    // Hero data is kept at most a minute (docs/living-home.md).
    staleTime: 60 * 1000,
  });
}

/* ---------------- Admin ---------------- */

/** The editor's form: the titles as in the inputs. */
export type HeroDraft = {
  title_ru: string;
  title_en: string;
  subtitle_ru: string;
  subtitle_en: string;
};

export type AdminHero = {
  draft: HeroDraft;
  /** false: nothing saved yet, the site shows its own texts. */
  saved: boolean;
  /** Kept as saved (see the top of this file). */
  autoplaySeconds: number;
  slides: HeroSlideRow[];
};

export function useAdminHero() {
  return useQuery({
    queryKey: ["admin", "home-hero"],
    queryFn: async (): Promise<AdminHero> => {
      const [settings, slides] = await Promise.all([
        fetchSettings(),
        untypedSupabase.from("home_hero_slides").select("*").order("sort_order"),
      ]);
      if (slides.error) throw slides.error;
      return {
        saved: !!settings,
        draft: {
          title_ru: settings?.title_ru ?? "",
          title_en: settings?.title_en ?? "",
          subtitle_ru: settings?.subtitle_ru ?? "",
          subtitle_en: settings?.subtitle_en ?? "",
        },
        autoplaySeconds: settings?.autoplay_seconds ?? DEFAULT_AUTOPLAY_SECONDS,
        slides: (slides.data as HeroSlideRow[] | null) ?? [],
      };
    },
  });
}

/** admin_save_home_hero saves everything at once: the titles, and the rest unchanged. */
export function heroPayload(
  draft: HeroDraft,
  saved: Pick<AdminHero, "autoplaySeconds" | "slides">,
) {
  return {
    title_ru: draft.title_ru.trim(),
    title_en: draft.title_en.trim(),
    subtitle_ru: draft.subtitle_ru.trim(),
    subtitle_en: draft.subtitle_en.trim(),
    autoplay_seconds: saved.autoplaySeconds,
    slides: saved.slides.map(({ sort_order: _order, ...s }) => s),
  };
}

export function useSaveHomeHero() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      draft,
      saved,
    }: {
      draft: HeroDraft;
      saved: Pick<AdminHero, "autoplaySeconds" | "slides">;
    }) => {
      const { error } = await untypedSupabase.rpc("admin_save_home_hero", {
        p_data: heroPayload(draft, saved),
      });
      if (error) throw error;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: homeHeroKey });
      void qc.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}
