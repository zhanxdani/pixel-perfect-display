import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { dictionary, type SiteLang } from "@/i18n";
import { MediaFileError, uploadSiteMedia } from "@/lib/livingHome";
import { rpc } from "@/lib/rpc";
import { serverCached } from "@/lib/serverCache";
import { untypedSupabase } from "@/lib/tours";

/*
 * The home page's link preview (docs/share-preview.md): the picture, title
 * and description messengers show for tourricon.com. One row of
 * share_preview, saved by admin_save_share_preview from /admin/share. An
 * empty field: the site's own text or its mountain photo.
 */

/** Open Graph's recommended size: every messenger shows it without cropping much. */
export const SHARE_IMAGE = { width: 1200, height: 630 } as const;
export const SHARE_TITLE_MAX = 100;
export const SHARE_DESCRIPTION_MAX = 300;

type Langs<K extends string> = Record<`${K}_${SiteLang}`, string | null>;

export type SharePreviewRow = { image_url: string | null; updated_at: string } & Langs<"title"> &
  Langs<"description"> &
  Langs<"image_alt">;

async function fetchRow(): Promise<SharePreviewRow | null> {
  const { data, error } = await untypedSupabase.from("share_preview").select("*").maybeSingle();
  if (error) throw error;
  return (data as SharePreviewRow | null) ?? null;
}

const SHARE_TIMEOUT_MS = 1500;

/**
 * The saved preview for the home page's loader, through the server's short
 * memory (src/lib/serverCache.ts). Never holds the page up: after 1.5 s, on
 * an error or before the migration, null — the site's own preview. In the
 * browser (going to the home page from another page) nothing is read: only
 * the server's HTML is seen by messengers.
 */
export async function loadSharePreview(): Promise<SharePreviewRow | null> {
  if (typeof window !== "undefined") return null;
  try {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("share preview: timeout")), SHARE_TIMEOUT_MS),
    );
    return await Promise.race([serverCached("share-preview", fetchRow), timeout]);
  } catch {
    return null;
  }
}

/** staticHead()'s options for the home page in `lang`: its picture and its own title and description. */
export function shareHeadOptions(row: SharePreviewRow | null | undefined, lang: SiteLang) {
  if (!row) return {};
  const title = row[`title_${lang}`];
  const description = row[`description_${lang}`];
  return {
    share: { title, description },
    ...(row.image_url
      ? {
          image: {
            url: row.image_url,
            ...SHARE_IMAGE,
            alt: row[`image_alt_${lang}`] || title || dictionary(lang).seo.pages.home.title,
          },
        }
      : {}),
  };
}

/* ---------------- Admin ---------------- */

export type SharePreviewDraft = { image_url: string } & Record<
  `${"title" | "description" | "image_alt"}_${SiteLang}`,
  string
>;

const LANGS: readonly SiteLang[] = ["ru", "en", "ky"];

export function toDraft(row: SharePreviewRow | null): SharePreviewDraft {
  const draft = { image_url: row?.image_url ?? "" } as SharePreviewDraft;
  for (const lang of LANGS) {
    draft[`title_${lang}`] = row?.[`title_${lang}`] ?? "";
    draft[`description_${lang}`] = row?.[`description_${lang}`] ?? "";
    draft[`image_alt_${lang}`] = row?.[`image_alt_${lang}`] ?? "";
  }
  return draft;
}

const adminKey = ["admin", "share-preview"] as const;

export function useAdminSharePreview() {
  return useQuery({ queryKey: adminKey, queryFn: fetchRow });
}

export function useSaveSharePreview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (draft: SharePreviewDraft) =>
      rpc<SharePreviewRow>("admin_save_share_preview", {
        p_data: Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v.trim()])),
      }),
    onSuccess: (row) => qc.setQueryData(adminKey, row),
  });
}

/**
 * A link to the home page that no messenger has seen yet: Telegram and
 * WhatsApp keep a preview per address for days, so a new address shows the
 * new offer at once. The parameter changes nothing on the page; its
 * canonical stays tourricon.com/.
 */
export function freshShareLink(origin: string, row: Pick<SharePreviewRow, "updated_at"> | null) {
  if (!row) return `${origin}/`;
  const version = Math.floor(new Date(row.updated_at).getTime() / 1000).toString(36);
  return `${origin}/?p=${version}`;
}

/* ---------------- The picture ---------------- */

export const SHARE_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const SHARE_IMAGE_MAX_BYTES = 15 * 1024 * 1024;

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new MediaFileError("Не получилось открыть картинку. Попробуйте другой файл."));
    };
    img.src = url;
  });
}

/**
 * Any picture as the preview: cut to 1200×630 around the centre and saved as
 * JPEG — the one format every messenger and social network shows (not all of
 * them show WebP). A picture already 1200×630 is only re-encoded.
 */
export async function makeShareImage(file: File): Promise<Blob> {
  if (!(SHARE_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    throw new MediaFileError("Нужна картинка JPG, PNG или WebP.");
  }
  if (file.size > SHARE_IMAGE_MAX_BYTES) {
    throw new MediaFileError("Картинка больше 15 МБ. Уменьшите её и попробуйте снова.");
  }
  const img = await loadImage(file);
  try {
    const { width: W, height: H } = SHARE_IMAGE;
    const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const sw = W / scale;
    const sh = H / scale;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx)
      throw new MediaFileError("Не получилось подготовить картинку. Попробуйте другой браузер.");
    ctx.fillStyle = "#ffffff"; // transparent PNG: white, not black
    ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      img,
      (img.naturalWidth - sw) / 2,
      (img.naturalHeight - sh) / 2,
      sw,
      sh,
      0,
      0,
      W,
      H,
    );
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.88),
    );
    if (!blob)
      throw new MediaFileError("Не получилось подготовить картинку. Попробуйте другой файл.");
    return blob;
  } finally {
    URL.revokeObjectURL(img.src);
  }
}

/** Uploads the prepared picture to site-media/share/{uuid}.jpg: a new address every time. */
export const uploadShareImage = (blob: Blob, onProgress?: (percent: number) => void) =>
  uploadSiteMedia(blob, "share", onProgress);
