import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { SiteLang } from "@/i18n";
import { dbErrorByCode } from "@/i18n/errors";
import { useAuth } from "@/lib/auth";
import { errorCode, errorText } from "@/lib/errors";
import { untypedSupabase } from "@/lib/tours";

/*
 * «Станьте партнёром» (docs/partners.md, «Стать партнёром»): a company sends
 * a request from /partnership — the kind of partnership, contacts, a message
 * and up to five files — and admins and moderators handle it in
 * /admin/partner-requests. The table is closed; everything goes through the
 * functions of 20261112120000_cc_partner_requests.sql. Files go to the
 * private bucket partner-requests under the sender's folder; staff open them
 * by signed links.
 */

export const PARTNER_REQUESTS_BUCKET = "partner-requests";
export const PARTNER_FILES_MAX = 5;
export const PARTNER_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const PARTNER_MESSAGE_MIN = 10;
export const PARTNER_MESSAGE_MAX = 4000;

/** The file types a request takes: extension → the type Storage records (the same list as the database). */
export const PARTNER_FILE_TYPES: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
/** The file picker's filter. */
export const PARTNER_FILE_ACCEPT = Object.keys(PARTNER_FILE_TYPES)
  .map((ext) => `.${ext}`)
  .join(",");

export const PARTNER_REQUEST_KINDS = ["placement", "ad", "tours", "services", "other"] as const;
export type PartnerRequestKind = (typeof PARTNER_REQUEST_KINDS)[number];

export const PARTNER_REQUEST_STATUSES = [
  "new",
  "in_progress",
  "accepted",
  "declined",
  "spam",
] as const;
export type PartnerRequestStatus = (typeof PARTNER_REQUEST_STATUSES)[number];

export type PartnerRequestInput = {
  kind: PartnerRequestKind;
  company: string;
  contact_name: string;
  email: string;
  phone: string;
  website: string;
  message: string;
  consent: boolean;
  lang: SiteLang;
  files: { path: string; name: string }[];
};

export type MyPartnerRequest = {
  id: string;
  created_at: string;
  kind: PartnerRequestKind;
  company: string;
  /** «spam» is shown to the sender as «declined». */
  status: Exclude<PartnerRequestStatus, "spam">;
  files: number;
};

export type PartnerAttachment = { path: string; name: string; size: number | null; type: string };

export type StaffPartnerRequest = {
  id: string;
  created_at: string;
  updated_at: string;
  kind: PartnerRequestKind;
  company: string;
  contact_name: string;
  email: string;
  phone: string | null;
  website: string | null;
  message: string;
  attachments: PartnerAttachment[];
  lang: SiteLang;
  status: PartnerRequestStatus;
  staff_note: string | null;
  handled_at: string | null;
  handled_by_name: string | null;
  user_id: string | null;
  sender_name: string | null;
  sender_username: string | null;
};

export type StaffPartnerRequests = {
  items: StaffPartnerRequest[];
  counts: Record<PartnerRequestStatus | "all", number>;
};

/* ---------------- Files ---------------- */

/** The lowercase extension of a file name, or "". */
export function fileExtension(name: string): string {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name.trim());
  return m ? m[1]!.toLowerCase() : "";
}

/** Why a file cannot go with a request, or null. */
export function partnerFileProblem(file: File): "type" | "size" | null {
  if (!PARTNER_FILE_TYPES[fileExtension(file.name)]) return "type";
  if (file.size > PARTNER_FILE_MAX_BYTES) return "size";
  return null;
}

/** Where a file of the signed-in person goes: <user id>/<uuid>.<ext>. */
export function partnerFilePath(userId: string, fileName: string): string {
  const ext = fileExtension(fileName);
  return `${userId}/${crypto.randomUUID()}.${ext === "jpeg" ? "jpg" : ext}`;
}

const storageUrl = (path: string) =>
  `${import.meta.env["VITE_SUPABASE_URL"] as string}/storage/v1/object/${PARTNER_REQUESTS_BUCKET}/${path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;

/**
 * Uploads a file with progress (supabase-js has none). The type sent is the
 * one of the extension: the storage rule and submit_partner_request compare
 * the type Storage records with it (a .pdf the browser calls «binary» passes,
 * an HTML page renamed to .pdf does not get further than this).
 */
export async function uploadPartnerFile(
  file: File,
  path: string,
  onProgress: (percent: number) => void,
): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("auth_required");
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", storageUrl(path));
    xhr.setRequestHeader("authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string);
    xhr.setRequestHeader(
      "content-type",
      PARTNER_FILE_TYPES[fileExtension(path)] ?? "application/octet-stream",
    );
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(xhr.responseText));
    xhr.onerror = () => reject(new Error("upload failed"));
    xhr.send(file);
  });
  onProgress(100);
}

/** Removes a file the form uploaded but no longer sends (a request's own files stay: the storage rule). */
export async function removePartnerFiles(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await supabase.storage
    .from(PARTNER_REQUESTS_BUCKET)
    .remove(paths)
    .catch(() => undefined);
}

/** The same, while the page is closing (a request that outlives the page). */
export function removePartnerFilesOnExit(paths: string[], token: string) {
  for (const path of paths) {
    void fetch(storageUrl(path), {
      method: "DELETE",
      keepalive: true,
      headers: {
        authorization: `Bearer ${token}`,
        apikey: import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string,
      },
    }).catch(() => undefined);
  }
}

/** A link to a request's file for staff, valid for 10 minutes. */
export async function partnerFileLink(path: string, download?: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from(PARTNER_REQUESTS_BUCKET)
    .createSignedUrl(path, 600, download ? { download } : undefined);
  if (error || !data?.signedUrl) throw error ?? new Error("no link");
  return data.signedUrl;
}

/** «1,2 МБ», «340 КБ». */
export function fileSizeText(bytes: number | null | undefined, lang: SiteLang): string {
  if (!bytes) return "";
  const units: Record<SiteLang, [string, string]> = {
    ru: ["КБ", "МБ"],
    en: ["KB", "MB"],
    ky: ["КБ", "МБ"],
  };
  const [kb, mb] = units[lang];
  const locale = lang === "en" ? "en-GB" : "ru-RU";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} ${kb}`;
  return `${(bytes / 1024 / 1024).toLocaleString(locale, { maximumFractionDigits: 1 })} ${mb}`;
}

/* ---------------- Errors ---------------- */

const GENERIC: Record<SiteLang, string> = {
  ru: "Не получилось отправить заявку. Попробуйте ещё раз.",
  en: "Could not send the request. Please try again.",
  ky: "Өтүнмө жөнөтүлгөн жок. Кайра аракет кылыңыз.",
};

/** A database error in the page's language: the Russian text, or the code's translation. */
export function partnerRequestError(error: unknown, lang: SiteLang): string {
  if (lang === "ru") return errorCode(error) ? errorText(error) : GENERIC.ru;
  return dbErrorByCode(lang, error) ?? GENERIC[lang];
}

/* ---------------- The form's draft ---------------- */

/** What survives the trip to the sign-in page (files do not: they need an account). */
export type PartnerRequestDraft = Omit<PartnerRequestInput, "files" | "lang" | "consent">;
const DRAFT_KEY = "tourricon:partnership-draft";

export function readPartnerDraft(): Partial<PartnerRequestDraft> | null {
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as Partial<PartnerRequestDraft>) : null;
  } catch {
    return null;
  }
}

export function savePartnerDraft(draft: PartnerRequestDraft | null) {
  try {
    if (draft) window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else window.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // Private mode: the form simply starts empty after sign-in.
  }
}

/* ---------------- The sender ---------------- */

const myKey = (uid: string | null) => ["partner-requests", "mine", uid] as const;

export function useMyPartnerRequests() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: myKey(uid),
    enabled: !!uid,
    queryFn: async (): Promise<MyPartnerRequest[]> => {
      const { data, error } = await untypedSupabase.rpc("my_partner_requests");
      if (error) throw error;
      return (data as MyPartnerRequest[] | null) ?? [];
    },
  });
}

export function useSubmitPartnerRequest() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: PartnerRequestInput): Promise<string> => {
      const { data, error } = await untypedSupabase.rpc("submit_partner_request", {
        p_data: input,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: myKey(user?.id ?? null) }),
  });
}

/* ---------------- Staff: admins and moderators ---------------- */

const staffKey = ["partner-requests", "staff"] as const;

export function useStaffPartnerRequests(status: PartnerRequestStatus | null) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...staffKey, user?.id ?? null, status],
    enabled: !!user,
    queryFn: async (): Promise<StaffPartnerRequests> => {
      const { data, error } = await untypedSupabase.rpc("staff_partner_requests", {
        p_status: status,
        p_limit: 200,
      });
      if (error) throw error;
      return data as StaffPartnerRequests;
    },
  });
}

/** The nav badge: requests nobody has opened. null while the migration is not applied. */
export function useStaffPartnerRequestsNew(enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...staffKey, user?.id ?? null, "new-count"],
    enabled: !!user && enabled,
    refetchInterval: 120_000,
    retry: false,
    queryFn: async (): Promise<number | null> => {
      const { data, error } = await untypedSupabase.rpc("staff_partner_requests_new");
      if (error) return null;
      return Number(data) || 0;
    },
  });
}

export function useSetPartnerRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; status: PartnerRequestStatus; note: string }) => {
      const { error } = await untypedSupabase.rpc("staff_set_partner_request", {
        p_id: v.id,
        p_status: v.status,
        p_note: v.note,
      });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: staffKey }),
  });
}
