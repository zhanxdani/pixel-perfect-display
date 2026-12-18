import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { SiteLang } from "@/i18n";
import { SITE_MEDIA_BUCKET } from "@/lib/hero";
import { MediaFileError, uploadSiteMedia } from "@/lib/livingHome";
import { loaderRead } from "@/lib/loaderRead";
import { rpc } from "@/lib/rpc";

/*
 * Hike guide articles (docs/hike-guides.md): short texts the owner writes for
 * the «В походе» tab of the iOS app — how to dress, what to take, what to do
 * when lost. The admin edits them in /admin/hike-guides; the app and the
 * site's /guides read the published ones through get_hike_guides().
 *
 * The body of an article is a list of plain blocks, one list per language: a
 * native screen draws them without a web view.
 */

/* ---------------- Blocks ---------------- */

export type GuideBlock =
  | { type: "heading" | "paragraph" | "warning"; text: string }
  | { type: "steps" | "list"; items: string[] };
export type GuideBlockType = GuideBlock["type"];
export const GUIDE_BLOCK_TYPES: readonly GuideBlockType[] = [
  "heading",
  "paragraph",
  "steps",
  "list",
  "warning",
];
/** The limits hike_guide_body() keeps in the database. */
export const GUIDE_LIMITS = {
  title: 120,
  summary: 300,
  heading: 120,
  text: 2000,
  item: 500,
  items: 40,
  blocks: 80,
  reviewedBy: 120,
  imageTypes: ["image/jpeg", "image/png", "image/webp"] as readonly string[],
  imageMaxBytes: 10 * 1024 * 1024,
} as const;

export const isItemsBlock = (b: GuideBlock): b is Extract<GuideBlock, { type: "steps" | "list" }> =>
  b.type === "steps" || b.type === "list";

export const emptyBlock = (type: GuideBlockType): GuideBlock =>
  type === "steps" || type === "list" ? { type, items: [] } : { type, text: "" };

/** The same text as another kind of block: items become lines and back. */
export function retypeBlock(block: GuideBlock, type: GuideBlockType): GuideBlock {
  const text = isItemsBlock(block) ? block.items.join("\n") : block.text;
  return type === "steps" || type === "list"
    ? { type, items: text.split("\n") }
    : { type, text: type === "heading" ? text.replace(/\n+/g, " ") : text };
}

/** Has something to show (the database drops empty blocks the same way). */
export const blockHasText = (b: GuideBlock) =>
  isItemsBlock(b) ? b.items.some((i) => i.trim()) : !!b.text.trim();

/* ---------------- Rows ---------------- */

export type GuideCategory = "clothing" | "gear" | "safety" | "health" | "tips";
export const GUIDE_CATEGORIES: readonly GuideCategory[] = [
  "clothing",
  "gear",
  "safety",
  "health",
  "tips",
];
/** Categories whose articles are published only with «Кто проверил» filled in. */
export const REVIEWED_CATEGORIES: readonly GuideCategory[] = ["safety", "health"];

type L<K extends string, V> = Record<`${K}_ru` | `${K}_en` | `${K}_ky`, V>;

/** A row of hike_guides, as admin_hike_guides() gives it. */
export type AdminGuide = L<"title", string | null> &
  L<"summary", string | null> &
  L<"body", GuideBlock[]> & {
    id: string;
    slug: string;
    category: GuideCategory;
    sort_order: number;
    is_published: boolean;
    cover_url: string | null;
    reviewed_by: string | null;
    created_at: string;
    updated_at: string;
  };

/** A published article in one language, as get_hike_guides() gives it. */
export type Guide = {
  id: string;
  slug: string;
  category: GuideCategory;
  sort_order: number;
  cover_url: string | null;
  title: string;
  summary: string | null;
  body: GuideBlock[];
  /** The language of the title and the body: «ru» when there is no translation. */
  lang: SiteLang;
  reviewed_by: string | null;
  updated_at: string;
};

export type GuidesAnswer = {
  /** Passed back as p_since by a client that keeps the articles (the app). */
  version: string | null;
  lang: SiteLang;
  guides: Guide[];
  /** Every published article now. */
  ids: string[];
};

/* ---------------- Public reads ---------------- */

export const guidesKey = (lang: SiteLang) => ["hike-guides", lang] as const;
const GUIDES_TIMEOUT_MS = 2500;
const GUIDES_STALE_MS = 60_000;

/** The published articles in a language, in the order of the list. */
export async function fetchGuides(lang: SiteLang): Promise<Guide[]> {
  const answer = await rpc<GuidesAnswer | null>("get_hike_guides", { p_lang: lang, p_since: null });
  return answer?.guides ?? [];
}

/** The route loader: the list within 2.5 s, or null — then the page reads it itself. */
export async function loadGuides(
  lang: SiteLang,
  queryClient?: QueryClient,
): Promise<Guide[] | null> {
  return loaderRead({
    queryClient,
    queryKey: guidesKey(lang),
    read: () => fetchGuides(lang),
    timeoutMs: GUIDES_TIMEOUT_MS,
    label: "hike guides",
  });
}

export function useGuides(lang: SiteLang, initial: Guide[] | null | undefined, enabled = true) {
  return useQuery({
    queryKey: guidesKey(lang),
    queryFn: () => fetchGuides(lang),
    staleTime: GUIDES_STALE_MS,
    enabled,
    ...(initial ? { initialData: initial } : {}),
  });
}

/* ---------------- Admin ---------------- */

export const adminGuidesKey = ["admin", "hike-guides"] as const;

/** Every article, published and hidden, by category and place. */
export function useAdminGuides() {
  return useQuery({
    queryKey: adminGuidesKey,
    queryFn: async () => (await rpc<AdminGuide[] | null>("admin_hike_guides")) ?? [],
  });
}

/** What admin_save_hike_guide takes. */
export type GuidePayload = L<"title", string> &
  L<"summary", string> &
  L<"body", GuideBlock[]> & {
    slug: string;
    category: GuideCategory;
    cover_url: string | null;
    reviewed_by: string;
    is_published: boolean;
  };

export const guidePayload = (g: AdminGuide): GuidePayload => ({
  slug: g.slug,
  category: g.category,
  cover_url: g.cover_url,
  reviewed_by: g.reviewed_by ?? "",
  is_published: g.is_published,
  title_ru: g.title_ru ?? "",
  title_en: g.title_en ?? "",
  title_ky: g.title_ky ?? "",
  summary_ru: g.summary_ru ?? "",
  summary_en: g.summary_en ?? "",
  summary_ky: g.summary_ky ?? "",
  body_ru: g.body_ru ?? [],
  body_en: g.body_en ?? [],
  body_ky: g.body_ky ?? [],
});

/**
 * The article as a page in `lang` would show it, from the form's values — the
 * rule of get_hike_guides(): the language's own title and body when it has
 * both, otherwise everything in Russian.
 */
export function previewGuide(
  form: GuidePayload,
  lang: SiteLang,
): Pick<Guide, "title" | "summary" | "body" | "lang" | "cover_url" | "reviewed_by" | "category"> {
  const body = form[`body_${lang}`].filter(blockHasText);
  const translated = lang === "ru" || (!!form[`title_${lang}`].trim() && body.length > 0);
  const from = translated ? lang : "ru";
  return {
    title: form[`title_${from}`].trim(),
    summary: (translated && form[`summary_${lang}`].trim()) || form.summary_ru.trim() || null,
    body: translated ? body : form.body_ru.filter(blockHasText),
    lang: from,
    cover_url: form.cover_url,
    reviewed_by: form.reviewed_by.trim() || null,
    category: form.category,
  };
}

function useInvalidateGuides() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: adminGuidesKey });
    void qc.invalidateQueries({ queryKey: ["hike-guides"] });
  };
}

/**
 * Creates (id null) or updates an article. Covers replaced in the form
 * (`discard`) are removed once the save went through. Returns the id.
 */
export function useSaveGuide() {
  const invalidate = useInvalidateGuides();
  return useMutation({
    mutationFn: async ({
      id,
      payload,
      discard = [],
    }: {
      id: string | null;
      payload: GuidePayload;
      discard?: readonly (string | null | undefined)[];
    }) => {
      const saved = await rpc<string>("admin_save_hike_guide", { p_id: id, p_data: payload });
      await removeGuideFiles(discard.filter((u) => u !== payload.cover_url));
      return saved;
    },
    onSettled: invalidate,
  });
}

/** Publishes or hides an article. */
export function usePublishGuide() {
  const invalidate = useInvalidateGuides();
  return useMutation({
    mutationFn: (v: { id: string; on: boolean }) =>
      rpc<boolean>("admin_publish_hike_guide", { p_id: v.id, p_on: v.on }),
    onSettled: invalidate,
  });
}

/** Deletes an article, then its cover when nobody else uses it. */
export function useDeleteGuide() {
  const invalidate = useInvalidateGuides();
  return useMutation({
    mutationFn: async (id: string) => {
      const free = await rpc<string[] | null>("admin_delete_hike_guide", { p_id: id });
      await removeGuideFiles(free ?? []);
    },
    onSettled: invalidate,
  });
}

/** Saves the order of a category: every article of it once. */
export function useReorderGuides() {
  const invalidate = useInvalidateGuides();
  return useMutation({
    mutationFn: (v: { category: GuideCategory; ids: string[] }) =>
      rpc<null>("admin_reorder_hike_guides", { p_category: v.category, p_ids: v.ids }),
    onSettled: invalidate,
  });
}

/* ---------------- Admin: the cover ---------------- */

const MB = 1024 * 1024;
const formatMb = (bytes: number) => `${Math.round((bytes / MB) * 10) / 10} МБ`;

/** Uploads a cover (JPG, PNG or WebP up to 10 MB) to site-media/guides/. */
export async function uploadGuideCover(file: Blob): Promise<string> {
  if (!GUIDE_LIMITS.imageTypes.includes(file.type)) {
    throw new MediaFileError("Обложка — только JPG, PNG или WebP.");
  }
  if (file.size > GUIDE_LIMITS.imageMaxBytes) {
    throw new MediaFileError(
      `Обложка весит ${formatMb(file.size)} — нужно не больше ${formatMb(GUIDE_LIMITS.imageMaxBytes)}.`,
    );
  }
  return uploadSiteMedia(file, "guides");
}

/** The path inside site-media of a guide's file, null for anything else. */
function guideFilePath(url: string | null | undefined): string | null {
  const m = /\/storage\/v1\/object\/public\/site-media\/(guides\/[^?#]+)/.exec(url ?? "");
  return m?.[1] ?? null;
}

/** Removes covers from Storage (best effort: a leftover is not an error). */
export async function removeGuideFiles(urls: readonly (string | null | undefined)[]) {
  const paths = [...new Set(urls.map(guideFilePath).filter((p): p is string => !!p))];
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(SITE_MEDIA_BUCKET).remove(paths);
  if (error) console.warn("[hike guides] could not remove files", paths, error);
}
