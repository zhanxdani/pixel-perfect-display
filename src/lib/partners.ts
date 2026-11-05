import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { SiteLang } from "@/i18n";
import { SITE_MEDIA_BUCKET } from "@/lib/hero";
import { uploadSiteMedia } from "@/lib/livingHome";
import { serverCached } from "@/lib/serverCache";
import { preparePhoto, untypedSupabase } from "@/lib/tours";

/*
 * Partners (docs/partners.md): the moving row of logos under the home hero,
 * /partners and a page per partner. Everyone reads the shown partners from
 * the table; admins write through admin_save_partner / admin_delete_partner /
 * admin_reorder_partners. Logos live in the public bucket site-media under
 * partners/.
 */

/** How a partner is marked in the row: plain, the brand's teal frame, or the gold frame of a paid banner. */
export type PartnerHighlight = "none" | "brand" | "gold";

export type Partner = {
  id: string;
  slug: string;
  name: string;
  logo_url: string;
  highlight: PartnerHighlight;
  description_ru: string | null;
  description_en: string | null;
  description_ky: string | null;
  website_url: string | null;
  instagram_url: string | null;
  telegram_url: string | null;
  is_active: boolean;
  sort_order: number;
};

const BASE_COLUMNS =
  "id, slug, name, logo_url, description_ru, description_en, description_ky, website_url, instagram_url, telegram_url, is_active, sort_order";
const COLUMNS = `${BASE_COLUMNS.replace("logo_url,", "logo_url, highlight,")}`;

/** Postgres «column does not exist»: the highlight migration is not applied yet. */
const MISSING_COLUMN = "42703";

/**
 * Reads partners with the highlight column; while the migration that adds
 * it (docs/partners.md, «highlight») is not applied, reads them without it,
 * so the row, the pages and the admin list keep working. `query` builds the
 * request from the columns to select.
 */
async function selectPartners<T>(
  query: (columns: string) => PromiseLike<{ data: unknown; error: { code?: string } | null }>,
): Promise<T | null> {
  const first = await query(COLUMNS);
  if (!first.error) return first.data as T | null;
  if (first.error.code !== MISSING_COLUMN) throw first.error;
  const second = await query(BASE_COLUMNS);
  if (second.error) throw second.error;
  if (Array.isArray(second.data)) {
    for (const row of second.data as Partial<Partner>[]) row.highlight ??= "none";
  } else if (second.data && typeof second.data === "object") {
    (second.data as Partial<Partner>).highlight ??= "none";
  }
  return second.data as T | null;
}

/* ---------------- Public reads ---------------- */

export const partnersKey = ["partners"] as const;
export const partnerKey = (slug: string) => ["partner", slug] as const;

/** The shown partners in their order. */
export async function fetchPartners(): Promise<Partner[]> {
  const data = await selectPartners<Partner[]>((columns) =>
    untypedSupabase
      .from("partners")
      .select(columns)
      .eq("is_active", true)
      .order("sort_order")
      .order("name"),
  );
  return data ?? [];
}

/** The shown partners from get_home_page's JSON (no highlight yet: «none»). */
export function toPartners(data: unknown): Partner[] {
  return ((data ?? []) as Partial<Partner>[]).map(
    (p) => ({ ...p, highlight: p.highlight ?? "none" }) as Partner,
  );
}

/** A shown partner by its page address, or null. */
export async function fetchPartner(slug: string): Promise<Partner | null> {
  return selectPartners<Partner>((columns) =>
    untypedSupabase
      .from("partners")
      .select(columns)
      .eq("slug", slug)
      .eq("is_active", true)
      .maybeSingle(),
  );
}

const HOME_TIMEOUT_MS = 2500;

/**
 * The home page's loader: the row is rendered with the page. Reading never
 * holds the page up: after 2.5 s or on an error, null — the page reads again.
 */
export async function fetchPartnersForHome(): Promise<Partner[] | null> {
  try {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("partners: timeout")), HOME_TIMEOUT_MS),
    );
    return await Promise.race([serverCached("partners", fetchPartners), timeout]);
  } catch {
    return null;
  }
}

/** The shown partners; `initial` from a loader (null: it failed, read now). */
export function usePartners(initial?: Partner[] | null) {
  return useQuery({
    queryKey: partnersKey,
    staleTime: 5 * 60_000,
    ...(initial ? { initialData: initial } : {}),
    queryFn: fetchPartners,
  });
}

/** A shown partner; `initial` from the loader: null — not found, undefined — read now. */
export function usePartner(slug: string, initial?: Partner | null) {
  return useQuery({
    queryKey: partnerKey(slug),
    staleTime: 5 * 60_000,
    ...(initial !== undefined ? { initialData: initial } : {}),
    queryFn: () => fetchPartner(slug),
  });
}

/** The description in the page's language; the Russian one when there is none. */
export function partnerDescription(p: Partner, lang: SiteLang): string | null {
  const own = { ru: p.description_ru, en: p.description_en, ky: p.description_ky }[lang];
  return own?.trim() ? own : p.description_ru?.trim() ? p.description_ru : null;
}

/* ---------------- Links ---------------- */

const HANDLE = /^[A-Za-z0-9._]{1,30}$/;
const TG_HANDLE = /^[A-Za-z0-9_]{4,32}$/;

const asUrl = (v: string): URL | null => {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`);
  } catch {
    return null;
  }
};

/**
 * «@alatoo.trek», «alatoo.trek», «instagram.com/alatoo.trek/?hl=ru» →
 * https://instagram.com/alatoo.trek. Anything else is returned as typed (the
 * database refuses it with a clear message).
 */
export function normalizeInstagram(value: string): string {
  const v = value.trim();
  if (!v) return "";
  const handle = v.replace(/^@/, "");
  if (HANDLE.test(handle) && !handle.includes("..") && !/\.(com|kg)$/i.test(handle))
    return `https://instagram.com/${handle}`;
  const url = asUrl(v);
  const segment = url?.pathname.split("/").filter(Boolean)[0] ?? "";
  if (url && /^(www\.|m\.)?instagram\.com$/i.test(url.hostname) && HANDLE.test(segment))
    return `https://instagram.com/${segment}`;
  return v;
}

/** «@alatoo_trek», «t.me/alatoo_trek», «telegram.me/alatoo_trek» → https://t.me/alatoo_trek. */
export function normalizeTelegram(value: string): string {
  const v = value.trim();
  if (!v) return "";
  const handle = v.replace(/^@/, "");
  if (TG_HANDLE.test(handle)) return `https://t.me/${handle}`;
  const url = asUrl(v);
  const segment = url?.pathname.split("/").filter(Boolean)[0] ?? "";
  if (url && /^(t\.me|telegram\.me)$/i.test(url.hostname) && TG_HANDLE.test(segment))
    return `https://t.me/${segment}`;
  return v;
}

/** «alatoo.kg» → https://alatoo.kg; a link with its own http(s):// stays as it is. */
export function normalizeWebsite(value: string): string {
  const v = value.trim();
  if (!v || /^https?:\/\//i.test(v) || /^[a-z][a-z0-9+.-]*:/i.test(v)) return v;
  return /^[^\s/]+\.[^\s/]+/.test(v) ? `https://${v}` : v;
}

/* ---------------- Admin ---------------- */

export const LOGO_LIMITS = {
  types: ["image/png", "image/webp", "image/jpeg"] as readonly string[],
  maxBytes: 5 * 1024 * 1024,
  minWidth: 200,
  /** Uploaded pictures are resized to this many px on the long side: a 2:1 banner stays sharp on a retina screen. */
  maxSide: 1600,
};

/** A friendly Russian message for a logo file that does not fit. */
export class LogoFileError extends Error {}

function imageWidth(file: Blob): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve(img.naturalWidth);
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new LogoFileError("Не получилось открыть файл. Попробуйте другой."));
    };
    img.src = url;
  });
}

/**
 * Checks the logo (PNG, WebP or JPEG, up to 5 MB, at least 200 px wide),
 * resizes it to 1600 px on the long side (WebP; where the browser cannot
 * encode WebP — iPhone — PNG for a transparent logo, JPEG for anything else)
 * and uploads it to site-media/partners/{uuid}.{ext}.
 * Returns its URL.
 */
export async function uploadPartnerLogo(file: File): Promise<string> {
  if (!LOGO_LIMITS.types.includes(file.type)) {
    throw new LogoFileError("Логотип — только PNG, WebP или JPEG.");
  }
  if (file.size > LOGO_LIMITS.maxBytes) {
    throw new LogoFileError("Логотип весит больше 5 МБ — уменьшите файл.");
  }
  const width = await imageWidth(file);
  if (width < LOGO_LIMITS.minWidth) {
    throw new LogoFileError(
      `Логотип ${width} пикселей в ширину — нужно не меньше ${LOGO_LIMITS.minWidth}.`,
    );
  }
  const blob = await preparePhoto(file, LOGO_LIMITS.maxSide, "image/png");
  // The file itself as the body (not a form), so Storage records its type for site_media_check.
  try {
    return await uploadSiteMedia(blob, "partners");
  } catch {
    throw new LogoFileError("Логотип не загрузился. Попробуйте ещё раз.");
  }
}

/** The path inside site-media of a partner logo URL; null for any other URL. */
export function partnerLogoPath(url: string | null | undefined): string | null {
  const m = /\/storage\/v1\/object\/public\/site-media\/(partners\/[^?#]+)/.exec(url ?? "");
  return m ? decodeURIComponent(m[1]!) : null;
}

/** Removes logo files from site-media; a file left behind is harmless, so this never fails. */
export async function removePartnerLogos(urls: readonly (string | null | undefined)[]) {
  const paths = [...new Set(urls.map(partnerLogoPath).filter((p): p is string => !!p))];
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(SITE_MEDIA_BUCKET).remove(paths);
  if (error) console.warn("[partners] could not remove files", paths, error);
}

export const adminPartnersKey = ["admin", "partners"] as const;

/** Every partner, shown and hidden, in their order (admins read the whole table). */
export function useAdminPartners() {
  return useQuery({
    queryKey: adminPartnersKey,
    queryFn: async () => {
      const data = await selectPartners<Partner[]>((columns) =>
        untypedSupabase.from("partners").select(columns).order("sort_order").order("name"),
      );
      return data ?? [];
    },
  });
}

/** What admin_save_partner takes. */
export type PartnerPayload = {
  name: string;
  logo_url: string;
  description_ru: string;
  description_en: string;
  description_ky: string;
  website_url: string;
  instagram_url: string;
  telegram_url: string;
  /** Empty: built from the name. */
  slug: string;
  is_active: boolean;
  highlight: PartnerHighlight;
};

export const partnerPayload = (p: Partner): PartnerPayload => ({
  name: p.name,
  logo_url: p.logo_url,
  description_ru: p.description_ru ?? "",
  description_en: p.description_en ?? "",
  description_ky: p.description_ky ?? "",
  website_url: p.website_url ?? "",
  instagram_url: p.instagram_url ?? "",
  telegram_url: p.telegram_url ?? "",
  slug: p.slug,
  highlight: p.highlight ?? "none",
  is_active: p.is_active,
});

function useInvalidatePartners() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: adminPartnersKey });
    void qc.invalidateQueries({ queryKey: partnersKey });
    void qc.invalidateQueries({ queryKey: ["partner"] });
  };
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await untypedSupabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

/**
 * Creates (id null) or updates a partner. A replaced logo (`previousLogo`) is
 * removed once the save went through. Returns the partner's id.
 */
export function useSavePartner() {
  const invalidate = useInvalidatePartners();
  return useMutation({
    mutationFn: async ({
      id,
      payload,
      previousLogo,
    }: {
      id: string | null;
      payload: PartnerPayload;
      previousLogo?: string | null;
    }) => {
      const saved = await rpc<string>("admin_save_partner", { p_id: id, p_data: payload });
      if (previousLogo && previousLogo !== payload.logo_url)
        await removePartnerLogos([previousLogo]);
      return saved;
    },
    onSettled: invalidate,
  });
}

/** Deletes a partner, then its logo file (the function returns which one). */
export function useDeletePartner() {
  const invalidate = useInvalidatePartners();
  return useMutation({
    mutationFn: async (id: string) => {
      const logo = await rpc<string | null>("admin_delete_partner", { p_id: id });
      await removePartnerLogos([logo]);
    },
    onSettled: invalidate,
  });
}

/** Saves the order of the row: every partner's id once. */
export function useReorderPartners() {
  const invalidate = useInvalidatePartners();
  return useMutation({
    mutationFn: (ids: string[]) => rpc<null>("admin_reorder_partners", { p_ids: ids }),
    onSettled: invalidate,
  });
}
