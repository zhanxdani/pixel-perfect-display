import { supabase } from "@/integrations/supabase/client";
import type { ContestEntry } from "@/types/contests";

/**
 * Contest photos (docs/contests.md, «Фото»). Participants upload into the
 * public bucket contest-entries at {contest_id}/{user_id}/{uuid}.{ext}, then
 * pass that path to submit_contest_entry().
 */
export const CONTEST_ENTRIES_BUCKET = "contest-entries";
export const CONTEST_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const CONTEST_PHOTO_MAX_BYTES = 15 * 1024 * 1024;

/** Where a participant's upload goes: {contest_id}/{user_id}/{uuid}.{ext}. */
export function contestPhotoPath(contestId: string, userId: string, mimeType: string): string {
  const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  return `${contestId}/${userId}/${crypto.randomUUID()}.${ext}`;
}

/** The URL of an entry's photo: an external one (demo) or the upload's public URL. */
export function contestPhotoUrl(
  entry: Pick<ContestEntry, "photo_url" | "photo_path">,
): string | null {
  if (entry.photo_url) return entry.photo_url;
  if (!entry.photo_path) return null;
  return supabase.storage.from(CONTEST_ENTRIES_BUCKET).getPublicUrl(entry.photo_path).data
    .publicUrl;
}
