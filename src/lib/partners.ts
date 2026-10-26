import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { SiteLang } from "@/i18n";
import { SITE_MEDIA_BUCKET } from "@/lib/hero";
import { preparePhoto, untypedSupabase } from "@/lib/tours";

/*
 * Partners (docs/partners.md): the row of logos under the home hero, /partners
 * and /partners/{slug}. Edited at /admin/partners through admin_save_partner,
 * admin_delete_partner and admin_reorder_partners; logos live in the public
 * bucket site-media under partners/…
 */

export type Partner = {
  id: string;
  slug: string;
  name: string;
  logo_url: string;
  description_ru: string | null;
  description_en: string | null;
  description_ky: string | null;
  website_url: string | null;
  instagram_url: string | null;
  telegram_url: string | null;
  is_active: boolean;
  sort_order: number;
};

/** The description in a language; the Russian one when there is none. */
export function partnerDescription(p: Partner, lang: SiteLang): string | null {
  const own = lang === "en" ? p.description_en : lang === "ky" ? p.description_ky : null;
  return own?.trim() ? own : p.description_ru;
}

const COLUMNS =
  "id, slug, name, logo_url, description_ru, description_en, description_ky, website_url, instagram_url, telegram_url, is_active, sort_order";

const PARTNERS_TIMEOUT_MS = 2500;

/** Shown partners in the row's order (RLS hides the others from guests). */
export async function fetchPartners(): Promise<Partner[]> {
  const { data, error } = await untypedSupabase
    .from("partners")
    .select(COLUMNS)
    .eq("is_active", true)
    .order("sort_order");
  if (error) throw error;
  return (data as Partner[] | null) ?? [];
}

/** For the home page loader: an empty row when reading fails or takes too long. */
export async function fetchPartnersSafe(): Promise<Partner[] | null> {
  try {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("partners: timeout")), PARTNERS_TIMEOUT_MS),
    );
    return await Promise.race([fetchPartners(), timeout]);
  } catch {
    return null;
  }
}

export const partnersKey = ["partners"] as const;

export function usePartners(initial?: Partner[] | null) {
  return useQuery({
    queryKey: partnersKey,
    queryFn: fetchPartners,
    ...(initial ? { initialData: initial } : {}),
    staleTime: 5 * 60 * 1000,
  });
}

export async function fetchPartner(slug: string): Promise<Partner | null> {
  const { data, error } = await untypedSupabase
    .from("partners")
    .select(COLUMNS)
    .eq("slug", slug)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw error;
  return (data as Partner | null) ?? null;
}

export function usePartner(slug: string, initial: Partner | null | undefined) {
  return useQuery({
    queryKey: ["partner", slug],
    queryFn: () => fetchPartner(slug),
    ...(initial !== undefined ? { initialData: initial } : {}),
    staleTime: 5 * 60 * 1000,
  });
}

/* ---------------- Links ---------------- */

/**
 * What the admin types, as the URL the database accepts:
 * "@kochkor.travel", "instagram.com/kochkor.travel" → https://instagram.com/kochkor.travel;
 * "@kochkor", "t.me/kochkor" → https://t.me/kochkor; "kochkor.kg" → https://kochkor.kg.
 * Empty stays empty.
 */
export function normalizePartnerLink(kind: "website" | "instagram" | "telegram", raw: string) {
  const v = raw.trim();
  if (!v) return "";
  if (kind === "website") return /^https?:\/\//i.test(v) ? v : `https://${v}`;
  const host =
    kind === "instagram"
      ? /^(https?:\/\/)?(www\.)?instagram\.com\//i
      : /^(https?:\/\/)?(www\.)?(t|telegram)\.me\//i;
  const handle = v
    .replace(host, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "");
  return kind === "instagram" ? `https://instagram.com/${handle}` : `https://t.me/${handle}`;
}

const LINK_RULES = {
  website: /^https?:\/\/[^\s/$.?#][^\s]*$/i,
  instagram: /^https:\/\/(www\.)?instagram\.com\/[a-z0-9._]{1,30}\/?$/i,
  telegram: /^https:\/\/t\.me\/[a-z0-9_+]{3,64}\/?$/i,
} as const;

export function isPartnerLinkValid(kind: keyof typeof LINK_RULES, url: string) {
  return !url || (url.length <= 300 && LINK_RULES[kind].test(url));
}

/** "https://instagram.com/kochkor.travel" → "@kochkor.travel", a website without https://. */
export function partnerLinkLabel(kind: keyof typeof LINK_RULES, url: string) {
  if (kind === "website") return url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  return `@${url.replace(/\/$/, "").split("/").pop()}`;
}

/* ---------------- Admin ---------------- */

export const LOGO_TYPES = ["image/png", "image/webp", "image/jpeg"] as const;
export const LOGO_MAX_BYTES = 5 * 1024 * 1024;
const LOGO_MAX_SIDE = 800;
const LOGO_PREFIX = "partners/";

export type PartnerDraft = {
  name: string;
  slug: string;
  logo_url: string;
  description_ru: string;
  description_en: string;
  description_ky: string;
  website_url: string;
  instagram_url: string;
  telegram_url: string;
  is_active: boolean;
};

export const emptyPartnerDraft = (): PartnerDraft => ({
  name: "",
  slug: "",
  logo_url: "",
  description_ru: "",
  description_en: "",
  description_ky: "",
  website_url: "",
  instagram_url: "",
  telegram_url: "",
  is_active: true,
});

export const partnerToDraft = (p: Partner): PartnerDraft => ({
  name: p.name,
  slug: p.slug,
  logo_url: p.logo_url,
  description_ru: p.description_ru ?? "",
  description_en: p.description_en ?? "",
  description_ky: p.description_ky ?? "",
  website_url: p.website_url ?? "",
  instagram_url: p.instagram_url ?? "",
  telegram_url: p.telegram_url ?? "",
  is_active: p.is_active,
});

const adminKey = ["admin", "partners"] as const;

/** Every partner, hidden ones too (admins read them through RLS). */
export function useAdminPartners() {
  return useQuery({
    queryKey: adminKey,
    queryFn: async (): Promise<Partner[]> => {
      const { data, error } = await untypedSupabase
        .from("partners")
        .select(COLUMNS)
        .order("sort_order");
      if (error) throw error;
      return (data as Partner[] | null) ?? [];
    },
  });
}

function useInvalidatePartners() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: partnersKey });
    void qc.invalidateQueries({ queryKey: ["partner"] });
    void qc.invalidateQueries({ queryKey: adminKey });
  };
}

/** Uploads a logo (resized, WebP with transparency when the browser can) and returns its URL. */
export async function uploadPartnerLogo(file: File): Promise<string> {
  const blob = await preparePhoto(file, LOGO_MAX_SIDE);
  const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
  const path = `${LOGO_PREFIX}${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from(SITE_MEDIA_BUCKET)
    .upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
  if (error) throw error;
  return supabase.storage.from(SITE_MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Removes logos this page uploaded to site-media/partners/; other URLs are left alone. */
export async function removePartnerLogos(urls: readonly (string | null | undefined)[]) {
  const marker = `/${SITE_MEDIA_BUCKET}/${LOGO_PREFIX}`;
  const paths = [
    ...new Set(
      urls
        .filter((u): u is string => !!u && u.includes(marker))
        .map((u) => LOGO_PREFIX + u.split(marker)[1]!.split("?")[0]!),
    ),
  ];
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(SITE_MEDIA_BUCKET).remove(paths);
  if (error) console.warn("[partners] could not remove logos", paths, error);
}

export function useSavePartner() {
  const invalidate = useInvalidatePartners();
  return useMutation({
    mutationFn: async ({ id, draft }: { id: string | null; draft: PartnerDraft }) => {
      const { data, error } = await untypedSupabase.rpc("admin_save_partner", {
        p_id: id,
        p_data: {
          ...draft,
          name: draft.name.trim(),
          slug: draft.slug.trim().toLowerCase(),
          website_url: normalizePartnerLink("website", draft.website_url),
          instagram_url: normalizePartnerLink("instagram", draft.instagram_url),
          telegram_url: normalizePartnerLink("telegram", draft.telegram_url),
        },
      });
      if (error) throw error;
      return data as string;
    },
    onSettled: invalidate,
  });
}

export function useDeletePartner() {
  const invalidate = useInvalidatePartners();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await untypedSupabase.rpc("admin_delete_partner", { p_id: id });
      if (error) throw error;
      await removePartnerLogos([data as string | null]);
    },
    onSettled: invalidate,
  });
}

export function useReorderPartners() {
  const qc = useQueryClient();
  const invalidate = useInvalidatePartners();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await untypedSupabase.rpc("admin_reorder_partners", { p_ids: ids });
      if (error) throw error;
    },
    // The list moves at once; on an error it is read again.
    onMutate: (ids) => {
      qc.setQueryData<Partner[]>(adminKey, (list) =>
        list
          ? ids
              .map((id) => list.find((p) => p.id === id))
              .filter((p): p is Partner => !!p)
              .map((p, i) => ({ ...p, sort_order: i + 1 }))
          : list,
      );
    },
    onSettled: invalidate,
  });
}
