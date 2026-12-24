/*
 * Hike claims for experience (docs/xp-claims.md,
 * supabase/migrations/20261207140000_cc_xp_claims.sql): the traveller files a
 * claim with photos, a moderator approves, rejects or asks for more.
 *
 * The photos go to the private bucket xp-claim-photos, «<user id>/<uuid>.jpg».
 * Before uploading, the browser reads the photo's EXIF (date, GPS, camera — a
 * hint for the moderator) and its fingerprint, sha256 of the original file
 * (the database refuses a photo that was in any claim), then resizes it to
 * a JPEG of at most 2048 px.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { put } from "@/components/xp/text";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { errorCode } from "@/lib/errors";
import { readJpegExif, type PhotoExif } from "@/lib/exif";
import { isMissingFunction, rpc } from "@/lib/rpc";
import { track } from "@/lib/analytics";
import { fetchXpCatalog, type XpRule } from "@/lib/xp";

export const XP_CLAIM_KINDS = ["peak", "pass", "lake", "multiday", "tent", "winter"] as const;
export type XpClaimKind = (typeof XP_CLAIM_KINDS)[number];

export type XpClaimStatus = "pending" | "info_requested" | "approved" | "rejected";

/** The reasons of a rejection (staff_decide_xp_claim): the traveller sees the reason, not the comment. */
export const XP_CLAIM_REJECT_REASONS = [
  "photo_mismatch",
  "place_mismatch",
  "not_own",
  "duplicate",
  "insufficient",
  "rules_violation",
  "other",
] as const;
export type XpClaimRejectReason = (typeof XP_CLAIM_REJECT_REASONS)[number];

/** The battle regions (battle_regions.code), for «Область» of a free-text place. */
export const XP_CLAIM_REGIONS = [
  "bishkek",
  "osh_city",
  "chui",
  "issyk_kul",
  "naryn",
  "talas",
  "jalal_abad",
  "osh",
  "batken",
] as const;

export const XP_CLAIM_PHOTOS_BUCKET = "xp-claim-photos";

export const XP_CLAIM_LIMITS = {
  photosMin: 1,
  photosMax: 5,
  placeMax: 200,
  textMax: 1000,
  /** The file a person picks; what is uploaded is resized. */
  fileMaxBytes: 25 * 1024 * 1024,
  longSide: 2048,
};

export type XpClaimPhoto = { path: string };

/** my_xp_claims(): one's own claims, without the moderator's internal comment. */
export type MyXpClaim = {
  id: string;
  kind: XpClaimKind;
  location_id: string | null;
  location_name: string | null;
  place_text: string | null;
  region_code: string | null;
  hike_date: string;
  altitude: number | null;
  days: number | null;
  description: string;
  status: XpClaimStatus;
  reason_code: XpClaimRejectReason | null;
  xp_awarded: number | null;
  info_request: string | null;
  info_text: string | null;
  info_added_at: string | null;
  created_at: string;
  decided_at: string | null;
  photos: XpClaimPhoto[];
};

/** Another claim of the same person, in the queue. */
export type StaffUserClaim = {
  id: string;
  kind: XpClaimKind;
  place: string | null;
  hike_date: string;
  altitude: number | null;
  status: XpClaimStatus;
  reason_code: XpClaimRejectReason | null;
  xp_awarded: number | null;
  decided_at: string | null;
  decided_by_nick: string | null;
  staff_comment: string | null;
  created_at: string;
  same_place: boolean;
};

/** staff_xp_claims_queue(): a claim as the moderator sees it. */
export type StaffXpClaim = {
  id: string;
  user_id: string;
  nick: string | null;
  user_name: string | null;
  league: string;
  total: number;
  account_created_at: string;
  claims_banned_until: string | null;
  kind: XpClaimKind;
  location_id: string | null;
  location_name: string | null;
  location_altitude: number | null;
  place_text: string | null;
  region_code: string | null;
  hike_date: string;
  altitude: number | null;
  days: number | null;
  description: string;
  status: XpClaimStatus;
  info_request: string | null;
  info_requested_at: string | null;
  info_text: string | null;
  info_added_at: string | null;
  default_xp: number;
  created_at: string;
  claimed_by: string | null;
  claimed_by_name: string | null;
  claimed_at: string | null;
  decided_by: string | null;
  decided_by_nick: string | null;
  decided_at: string | null;
  reason_code: XpClaimRejectReason | null;
  staff_comment: string | null;
  xp_awarded: number | null;
  photos: { path: string; sha256: string; exif: PhotoExif | null }[];
  user_claims: StaffUserClaim[];
  /** Achievement codes an approval will give (not those already had); empty once decided. */
  achievements: string[] | null;
};

export type StaffQueueStatus = "pending" | "approved" | "rejected" | "all";

/** The place of a claim: the directory's name or the free text. */
export const claimPlace = (c: { location_name: string | null; place_text: string | null }) =>
  c.location_name ?? c.place_text ?? "";

/** The bounds of a moderator's correction: ±50% of the default (claim_adjust_percent). */
export const claimXpBounds = (defaultXp: number, percent = 50) => ({
  min: Math.ceil((defaultXp * (100 - percent)) / 100),
  max: Math.floor((defaultXp * (100 + percent)) / 100),
});

/** Several values into a dictionary text with the shared `put`: «Фото {n}» → «Фото 2». */
export const fill = (template: string, vars: Record<string, string | number>) =>
  Object.entries(vars).reduce((text, [key, value]) => put(text, key, String(value)), template);

/**
 * The experience a claim earns by default — the same sum as the database's
 * _xp_claim_default_xp: by altitude (40/80/150/300), + multi-day, + winter
 * (the months of the rule, Bishkek dates). Only a preview: the moderator
 * sees the server's number.
 */
export function claimDefaultXp(
  rules: readonly XpRule[],
  altitude: number | null,
  days: number | null,
  date: string | null,
): number {
  const on = (code: string) => rules.find((r) => r.code === code);
  const num = (v: unknown, fallback: number) => (typeof v === "number" ? v : fallback);
  const tiers = ["claim_3000", "claim_4000", "claim_5000"]
    .map(on)
    .filter((r): r is XpRule => !!r)
    .sort((a, b) => num(b.params["min_altitude"], 0) - num(a.params["min_altitude"], 0));
  const tier = tiers.find((r) => (altitude ?? 0) >= num(r.params["min_altitude"], Infinity));
  let xp = tier?.amount ?? on("claim_base")?.amount ?? 0;
  const multi = on("claim_multiday");
  if (multi && (days ?? 0) >= num(multi.params["min_days"], 3)) xp += multi.amount;
  const winter = on("claim_winter");
  const months = Array.isArray(winter?.params["months"])
    ? (winter.params["months"] as unknown[]).map(Number)
    : [12, 1, 2];
  if (winter && date && months.includes(Number(date.slice(5, 7)))) xp += winter.amount;
  return xp;
}

/** get_xp_catalog: the claim rules for the preview, achievement names for the moderator. */
export function useClaimCatalog() {
  return useQuery({
    queryKey: ["xp", "catalog"],
    staleTime: 10 * 60 * 1000,
    queryFn: fetchXpCatalog,
  });
}

/**
 * Removes the person's uploads that never got into a claim (a tab closed
 * between uploading and sending) and are older than an hour; a file in a
 * claim is refused by the bucket's rule anyway. Best effort, quietly.
 */
export async function cleanClaimOrphans(uid: string, claims: readonly MyXpClaim[]) {
  const used = new Set(claims.flatMap((c) => c.photos.map((p) => p.path)));
  const { data } = await supabase.storage.from(XP_CLAIM_PHOTOS_BUCKET).list(uid, { limit: 100 });
  const hourAgo = Date.now() - 60 * 60 * 1000;
  const orphans = (data ?? [])
    .map((f) => ({ path: `${uid}/${f.name}`, at: f.created_at ? Date.parse(f.created_at) : 0 }))
    .filter((f) => !used.has(f.path) && f.at < hourAgo)
    .map((f) => f.path);
  await removeClaimPhotos(orphans);
}

/** Today in Bishkek as YYYY-MM-DD: the latest date of a hike. */
export function bishkekToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bishkek",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** The earliest date of a hike: two years (730 days) back. */
export function claimEarliestDate(now = new Date()): string {
  return bishkekToday(new Date(now.getTime() - 730 * 86_400_000));
}

/* ---------------- Photos ---------------- */

export type PreparedPhoto = {
  /** What is uploaded: a JPEG of at most 2048 px. */
  blob: Blob;
  /** sha256 of the file the person picked. */
  sha256: string;
  exif: PhotoExif | null;
  /** A local preview. */
  previewUrl: string;
};

export class ClaimPhotoError extends Error {
  constructor(readonly code: "type" | "size" | "decode" | "upload") {
    super(code);
  }
}

async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new ClaimPhotoError("decode"));
    };
    img.src = url;
  });
}

/** Fingerprint and EXIF of the original, then the resized JPEG. */
export async function prepareClaimPhoto(file: File): Promise<PreparedPhoto> {
  if (file.type && !file.type.startsWith("image/")) throw new ClaimPhotoError("type");
  if (file.size > XP_CLAIM_LIMITS.fileMaxBytes) throw new ClaimPhotoError("size");
  const bytes = await file.arrayBuffer();
  const [sha256, exif] = [await sha256Hex(bytes), readJpegExif(bytes)];
  const img = await loadImage(file);
  const scale = Math.min(
    1,
    XP_CLAIM_LIMITS.longSide / Math.max(img.naturalWidth, img.naturalHeight, 1),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ClaimPhotoError("decode");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.85),
  );
  if (!blob) throw new ClaimPhotoError("decode");
  return { blob, sha256, exif, previewUrl: URL.createObjectURL(blob) };
}

/** Uploads a prepared photo to the person's folder; returns its path. */
export async function uploadClaimPhoto(uid: string, photo: PreparedPhoto): Promise<string> {
  const path = `${uid}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage
    .from(XP_CLAIM_PHOTOS_BUCKET)
    .upload(path, photo.blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw new ClaimPhotoError("upload");
  return path;
}

/** Removes uploads that never made it into a claim. */
export async function removeClaimPhotos(paths: string[]) {
  if (paths.length) await supabase.storage.from(XP_CLAIM_PHOTOS_BUCKET).remove(paths);
}

/** A private photo's link for 10 minutes (the owner and the staff only). */
export function useClaimPhotoUrl(path: string) {
  return useQuery({
    queryKey: ["xp-claim-photo", path],
    staleTime: 8 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.storage
        .from(XP_CLAIM_PHOTOS_BUCKET)
        .createSignedUrl(path, 600);
      if (error) throw error;
      return data.signedUrl;
    },
  });
}

/* ---------------- The traveller ---------------- */

export function useMyXpClaims() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["xp-claims", "mine", user?.id],
    enabled: !!user,
    queryFn: async (): Promise<MyXpClaim[]> => {
      try {
        return (await rpc<MyXpClaim[] | null>("my_xp_claims")) ?? [];
      } catch (e) {
        // Before the owner applies the migration: no claims yet.
        if (isMissingFunction(e)) return [];
        throw e;
      }
    },
  });
}

export type ClaimPhotoInput = { path: string; sha256: string; exif: PhotoExif | null };

export type NewXpClaim = {
  kind: XpClaimKind;
  locationId: string | null;
  placeText: string | null;
  regionCode: string | null;
  hikeDate: string;
  altitude: number | null;
  days: number | null;
  description: string;
  photos: ClaimPhotoInput[];
};

export function useSubmitXpClaim() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (c: NewXpClaim) =>
      rpc<string>("submit_xp_claim", {
        p_kind: c.kind,
        p_location_id: c.locationId,
        p_place_text: c.placeText,
        p_region_code: c.regionCode,
        p_hike_date: c.hikeDate,
        p_altitude: c.altitude,
        p_days: c.days,
        p_description: c.description,
        p_photos: c.photos,
      }),
    onSuccess: (_id, c) => track("xp_claim_submit", { kind: c.kind, photos: c.photos.length }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["xp-claims"] }),
  });
}

export function useAddXpClaimInfo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { claimId: string; text: string; photos: ClaimPhotoInput[] }) =>
      rpc<null>("add_xp_claim_info", { p_claim: a.claimId, p_text: a.text, p_photos: a.photos }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["xp-claims"] }),
  });
}

/* ---------------- The staff ---------------- */

export function useStaffXpClaims(status: StaffQueueStatus) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["xp-claims", "staff", user?.id, status],
    enabled: !!user,
    queryFn: async (): Promise<StaffXpClaim[]> =>
      (await rpc<StaffXpClaim[] | null>("staff_xp_claims_queue", { p_status: status })) ?? [],
  });
}

export function useTakeXpClaim() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (claimId: string) => rpc<null>("staff_claim_xp_claim", { p_claim: claimId }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["xp-claims", "staff"] }),
  });
}

export type XpClaimDecision =
  | { claimId: string; decision: "approve"; xp: number | null; comment: string }
  | { claimId: string; decision: "reject"; reason: XpClaimRejectReason; comment: string }
  | { claimId: string; decision: "request_info"; question: string };

export function useDecideXpClaim() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (d: XpClaimDecision) =>
      rpc<null>("staff_decide_xp_claim", {
        p_claim: d.claimId,
        p_decision: d.decision,
        p_xp: d.decision === "approve" ? d.xp : null,
        p_reason_code: d.decision === "reject" ? d.reason : null,
        p_comment: d.decision === "request_info" ? d.question : d.comment.trim() || null,
      }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["xp-claims", "staff"] });
      // The moderator's counts (badge and overview).
      void qc.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}

/** How long a moderator may undo a decision of their own (staff_undo_xp_claim); the admin — always. */
export const XP_CLAIM_UNDO_MS = 24 * 60 * 60 * 1000;

/** «Отменить решение»: the claim waits again, what its approval gave is taken back. */
export function useUndoXpClaim() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { claimId: string; comment: string }) =>
      rpc<null>("staff_undo_xp_claim", {
        p_claim: v.claimId,
        p_comment: v.comment.trim() || null,
      }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["admin"] });
      // Waited for: the row is shown as it is in the queue now.
      return qc.invalidateQueries({ queryKey: ["xp-claims", "staff"] });
    },
  });
}

/** The text of a claim error in a dictionary of codes, or the generic one. */
export function claimErrorText(
  error: unknown,
  texts: Readonly<Record<string, string>> & { generic: string },
): string {
  if (error instanceof ClaimPhotoError) return texts[`photo_${error.code}`] ?? texts.generic;
  const code = errorCode(error);
  return (code && texts[code]) || texts.generic;
}
