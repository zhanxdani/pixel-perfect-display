import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dictionary, formatDate, type SiteLang } from "@/i18n";
import { SITE_MEDIA_BUCKET } from "@/lib/hero";
import { MediaFileError, uploadSiteMedia } from "@/lib/livingHome";
import { untypedSupabase } from "@/lib/tours";

/*
 * The «О нас» page (docs/about.md): the texts, the team, the roadmap and
 * the investor block an admin edits at /admin/about. Everyone reads the
 * settings row, the shown members and the shown roadmap items under RLS,
 * plus about_promises() and about_public_stats(); admins write through the
 * admin_save_about_* functions. Photos live in site-media under about/.
 *
 * With nothing saved (or while the tables do not exist yet) the page shows
 * the dictionary texts and hides the blocks that only the database fills.
 */

/* ---------------- Rows ---------------- */

type L<K extends string> = Record<`${K}_ru` | `${K}_en` | `${K}_ky`, string | null>;

export type AboutValueCard = L<"title"> & L<"text"> & { icon: string };
export type AboutMetricRow = L<"label"> & { value: string };

export type AboutSettingsRow = L<"hero_image_alt"> &
  L<"hero_badge"> &
  L<"hero_title"> &
  L<"hero_lead"> &
  L<"founder_quote"> &
  L<"founder_story"> &
  L<"mission_title"> &
  L<"mission"> &
  L<"roadmap_title"> &
  L<"roadmap_lead"> &
  L<"summit"> &
  L<"investor_title"> &
  L<"investor_text"> &
  L<"hiring_text"> & {
    hero_image_url: string | null;
    founder_member_id: string | null;
    value_cards: AboutValueCard[];
    investor_enabled: boolean;
    investor_metrics: AboutMetricRow[];
    investor_email: string | null;
    investor_deck_url: string | null;
    investor_deck_public: boolean;
    stats_enabled: boolean;
    stats_min: number;
    hiring_enabled: boolean;
    hiring_url: string | null;
    updated_at: string;
  };

export type MemberGroup = "team" | "advisor";

export type AboutMemberRow = L<"name"> &
  L<"role"> &
  L<"bio"> &
  L<"fun_fact"> & {
    id: string;
    /** Required: the Russian name. */
    name_ru: string;
    member_group: MemberGroup;
    photo_url: string | null;
    linkedin_url: string | null;
    telegram_url: string | null;
    instagram_url: string | null;
    website_url: string | null;
    is_active: boolean;
    sort_order: number;
  };

export type RoadmapStatus = "done" | "in_progress" | "planned" | "changed";
export type RoadmapCategory = "travellers" | "organizers" | "expansion" | "company";
export type TargetPrecision = "month" | "quarter" | "half" | "year";

export type AboutRoadmapRow = L<"title"> &
  L<"description"> &
  L<"change_note"> & {
    id: string;
    /** Required: the Russian title. */
    title_ru: string;
    status: RoadmapStatus;
    category: RoadmapCategory;
    progress: number | null;
    target_date: string | null;
    target_precision: TargetPrecision | null;
    promised_on: string | null;
    completed_on: string | null;
    first_published_at: string | null;
    is_active: boolean;
    sort_order: number;
  };

export type Promises = { kept: number; total: number };
export type PublicStats = { tours: number; organizers: number; regions: number };

export const ROADMAP_STATUSES: readonly RoadmapStatus[] = [
  "done",
  "in_progress",
  "planned",
  "changed",
];
export const ROADMAP_CATEGORIES: readonly RoadmapCategory[] = [
  "travellers",
  "organizers",
  "expansion",
  "company",
];
export const TARGET_PRECISIONS: readonly TargetPrecision[] = ["month", "quarter", "half", "year"];

/** The icons a value card may use (lucide names); anything else draws the first one. */
export const VALUE_ICONS = [
  "sparkles",
  "handshake",
  "shield-check",
  "mountain",
  "heart",
  "map",
  "compass",
  "users",
  "leaf",
  "star",
  "globe",
  "message-circle",
] as const;
export type ValueIcon = (typeof VALUE_ICONS)[number];

/* ---------------- Localizing ---------------- */

/** The text in the page's language; the Russian one when there is none. */
export function pick<K extends string>(row: L<K> | null | undefined, key: K, lang: SiteLang) {
  if (!row) return null;
  const own = row[`${key}_${lang}`];
  if (own?.trim()) return own;
  const ru = row[`${key}_ru`];
  return ru?.trim() ? ru : null;
}

/* ---------------- What the page shows ---------------- */

export type AboutMember = {
  id: string;
  group: MemberGroup;
  name: string;
  role: string | null;
  bio: string | null;
  funFact: string | null;
  photo: string | null;
  linkedin: string | null;
  telegram: string | null;
  instagram: string | null;
  website: string | null;
};

export type AboutRoadmapItem = {
  id: string;
  title: string;
  description: string | null;
  status: RoadmapStatus;
  changeNote: string | null;
  category: RoadmapCategory;
  progress: number | null;
  targetDate: string | null;
  targetPrecision: TargetPrecision | null;
  promisedOn: string | null;
  completedOn: string | null;
};

export type AboutPageData = {
  hero: {
    image: string | null;
    imageAlt: string | null;
    badge: string | null;
    title: string | null;
    lead: string | null;
  };
  founder: { member: AboutMember; quote: string | null; story: string | null } | null;
  mission: { title: string | null; text: string | null };
  values: { icon: string; title: string; text: string | null }[];
  team: AboutMember[];
  advisors: AboutMember[];
  roadmap: {
    title: string | null;
    lead: string | null;
    summit: string | null;
    items: AboutRoadmapItem[];
    promises: Promises | null;
  };
  investor: {
    title: string | null;
    text: string | null;
    metrics: { value: string; label: string }[];
    email: string;
    deck: string | null;
  } | null;
  /** null: the row is hidden (off, or a number below the threshold, or the read failed). */
  stats: PublicStats | null;
  hiring: { text: string | null; url: string | null } | null;
};

export const DEFAULT_INVESTOR_EMAIL = "support@tourricon.app";

export function memberOf(m: AboutMemberRow, lang: SiteLang): AboutMember {
  return {
    id: m.id,
    group: m.member_group,
    name: pick(m, "name", lang) ?? m.name_ru,
    role: pick(m, "role", lang),
    bio: pick(m, "bio", lang),
    funFact: pick(m, "fun_fact", lang),
    photo: m.photo_url,
    linkedin: m.linkedin_url,
    telegram: m.telegram_url,
    instagram: m.instagram_url,
    website: m.website_url,
  };
}

export function roadmapItemOf(r: AboutRoadmapRow, lang: SiteLang): AboutRoadmapItem {
  return {
    id: r.id,
    title: pick(r, "title", lang) ?? r.title_ru,
    description: pick(r, "description", lang),
    status: r.status,
    changeNote: pick(r, "change_note", lang),
    category: r.category,
    progress: r.progress,
    targetDate: r.target_date,
    targetPrecision: r.target_precision,
    promisedOn: r.promised_on,
    completedOn: r.completed_on,
  };
}

const STATUS_ORDER: Record<RoadmapStatus, number> = {
  done: 0,
  in_progress: 1,
  planned: 2,
  changed: 3,
};

/**
 * The path's order: done by completion date, then in progress, then planned
 * by target date, then changed; sort_order breaks ties.
 */
export function sortRoadmap<
  T extends Pick<AboutRoadmapRow, "status" | "completed_on" | "target_date" | "sort_order">,
>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const s = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (s !== 0) return s;
    const da = a.status === "done" ? a.completed_on : a.target_date;
    const db = b.status === "done" ? b.completed_on : b.target_date;
    if (da && db && da !== db) return da < db ? -1 : 1;
    if (!!da !== !!db) return da ? -1 : 1;
    return a.sort_order - b.sort_order;
  });
}

/** Builds what the page shows from the rows (`settings` null: the dictionary texts). */
export function aboutPageOf(
  lang: SiteLang,
  settings: AboutSettingsRow | null,
  members: AboutMemberRow[],
  roadmap: AboutRoadmapRow[],
  promises: Promises | null,
  stats: PublicStats | null,
): AboutPageData {
  const shown = members.filter((m) => m.is_active);
  const founderRow = settings?.founder_member_id
    ? (shown.find((m) => m.id === settings.founder_member_id && m.member_group === "team") ?? null)
    : null;
  const statsEnabled = settings?.stats_enabled ?? true;
  const statsMin = settings?.stats_min ?? 5;
  const statsShown =
    stats && statsEnabled && Math.min(stats.tours, stats.organizers, stats.regions) >= statsMin
      ? stats
      : null;
  return {
    hero: {
      image: settings?.hero_image_url ?? null,
      imageAlt: pick(settings, "hero_image_alt", lang),
      badge: pick(settings, "hero_badge", lang),
      title: pick(settings, "hero_title", lang),
      lead: pick(settings, "hero_lead", lang),
    },
    founder: founderRow
      ? {
          member: memberOf(founderRow, lang),
          quote: pick(settings, "founder_quote", lang),
          story: pick(settings, "founder_story", lang),
        }
      : null,
    mission: {
      title: pick(settings, "mission_title", lang),
      text: pick(settings, "mission", lang),
    },
    values: (settings?.value_cards ?? [])
      .map((v) => ({
        icon: v.icon,
        title: pick(v, "title", lang) ?? "",
        text: pick(v, "text", lang),
      }))
      .filter((v) => v.title),
    team: shown.filter((m) => m.member_group === "team").map((m) => memberOf(m, lang)),
    advisors: shown.filter((m) => m.member_group === "advisor").map((m) => memberOf(m, lang)),
    roadmap: {
      title: pick(settings, "roadmap_title", lang),
      lead: pick(settings, "roadmap_lead", lang),
      summit: pick(settings, "summit", lang),
      items: sortRoadmap(roadmap.filter((r) => r.is_active)).map((r) => roadmapItemOf(r, lang)),
      promises,
    },
    investor: settings?.investor_enabled
      ? {
          title: pick(settings, "investor_title", lang),
          text: pick(settings, "investor_text", lang),
          metrics: settings.investor_metrics
            .map((m) => ({ value: m.value, label: pick(m, "label", lang) ?? "" }))
            .filter((m) => m.label),
          email: settings.investor_email ?? DEFAULT_INVESTOR_EMAIL,
          deck: settings.investor_deck_public ? settings.investor_deck_url : null,
        }
      : null,
    stats: statsShown,
    hiring: settings?.hiring_enabled
      ? { text: pick(settings, "hiring_text", lang), url: settings.hiring_url }
      : null,
  };
}

/* ---------------- Reads ---------------- */

const SETTINGS_COLUMNS = "*";
const MEMBER_COLUMNS =
  "id, member_group, name_ru, name_en, name_ky, role_ru, role_en, role_ky, bio_ru, bio_en, bio_ky, fun_fact_ru, fun_fact_en, fun_fact_ky, photo_url, linkedin_url, telegram_url, instagram_url, website_url, is_active, sort_order";
const ROADMAP_COLUMNS =
  "id, title_ru, title_en, title_ky, description_ru, description_en, description_ky, status, change_note_ru, change_note_en, change_note_ky, category, progress, target_date, target_precision, promised_on, completed_on, first_published_at, is_active, sort_order";

/**
 * The settings row. The site reads it through about_public_settings(): the
 * investor email, the deck and the hiring link come back empty until their
 * blocks are switched on. Only an admin reads the table itself (/admin/about).
 */
async function fetchSettings(asAdmin = false): Promise<AboutSettingsRow | null> {
  if (asAdmin) {
    const { data, error } = await untypedSupabase
      .from("about_settings")
      .select(SETTINGS_COLUMNS)
      .maybeSingle();
    if (error) throw error;
    return (data as AboutSettingsRow | null) ?? null;
  }
  const rows = await rpc<AboutSettingsRow[] | null>("about_public_settings");
  return rows?.[0] ?? null;
}

async function fetchMembers(onlyShown: boolean): Promise<AboutMemberRow[]> {
  let q = untypedSupabase.from("about_team_members").select(MEMBER_COLUMNS);
  if (onlyShown) q = q.eq("is_active", true);
  const { data, error } = await q.order("member_group").order("sort_order").order("name_ru");
  if (error) throw error;
  return (data ?? []) as AboutMemberRow[];
}

async function fetchRoadmap(onlyShown: boolean): Promise<AboutRoadmapRow[]> {
  let q = untypedSupabase.from("about_roadmap_items").select(ROADMAP_COLUMNS);
  if (onlyShown) q = q.eq("is_active", true);
  const { data, error } = await q.order("sort_order");
  if (error) throw error;
  return (data ?? []) as AboutRoadmapRow[];
}

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await untypedSupabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

/** about_promises() → {kept, total}; null when the read fails. */
async function fetchPromises(): Promise<Promises | null> {
  try {
    const rows = await rpc<Promises[] | Promises>("about_promises");
    const row = Array.isArray(rows) ? rows[0] : rows;
    return row ? { kept: Number(row.kept), total: Number(row.total) } : null;
  } catch {
    return null;
  }
}

/** about_public_stats() → {tours, organizers, regions}; null when the read fails. */
export async function fetchPublicStats(): Promise<PublicStats | null> {
  try {
    const rows = await rpc<PublicStats[] | PublicStats>("about_public_stats");
    const row = Array.isArray(rows) ? rows[0] : rows;
    return row
      ? {
          tours: Number(row.tours),
          organizers: Number(row.organizers),
          regions: Number(row.regions),
        }
      : null;
  } catch {
    return null;
  }
}

const settle = <T>(p: Promise<T>, fallback: T) => p.catch(() => fallback);

/**
 * Everything the page shows, localized. The settings read failing (for
 * example before the migration is applied) gives the dictionary page with
 * the database-only blocks hidden; the other reads fail one by one.
 */
export async function fetchAboutPage(lang: SiteLang): Promise<AboutPageData> {
  const [settings, members, roadmap, promises, stats] = await Promise.all([
    settle(fetchSettings(), null),
    settle(fetchMembers(true), []),
    settle(fetchRoadmap(true), []),
    fetchPromises(),
    fetchPublicStats(),
  ]);
  return aboutPageOf(lang, settings, members, roadmap, promises, stats);
}

export const aboutPageKey = (lang: SiteLang) => ["about-page", lang] as const;
const ABOUT_TIMEOUT_MS = 2500;
const ABOUT_STALE_MS = 60_000;

/**
 * The about routes' loader: the page's content in the server's HTML. Never
 * holds the page up: after 2.5 s or on an error, null — the page reads again.
 */
export async function loadAboutPage(
  lang: SiteLang,
  queryClient?: QueryClient,
): Promise<AboutPageData | null> {
  try {
    const read = queryClient
      ? queryClient.ensureQueryData({
          queryKey: aboutPageKey(lang),
          queryFn: () => fetchAboutPage(lang),
          staleTime: ABOUT_STALE_MS,
        })
      : fetchAboutPage(lang);
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("about: timeout")), ABOUT_TIMEOUT_MS),
    );
    return await Promise.race([read, timeout]);
  } catch {
    return null;
  }
}

/** The page's content; `initial` from the loader (null: it failed, read now). */
export function useAboutPage(lang: SiteLang, initial: AboutPageData | null | undefined) {
  return useQuery({
    queryKey: aboutPageKey(lang),
    queryFn: () => fetchAboutPage(lang),
    staleTime: ABOUT_STALE_MS,
    ...(initial ? { initialData: initial } : {}),
  });
}

/* ---------------- Labels ---------------- */

/** «сен 2026» / "Sep 2026" / «2026-ж., сен.» for a date. */
export function monthLabel(lang: SiteLang, iso: string): string {
  return formatDate(lang, new Date(`${iso}T12:00:00Z`), {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).replace(/\s?г\.$/, "");
}

/**
 * The period a target date names: «дек 2026», «Q1 2027», «1-е полугодие
 * 2027», «2027» — in the page's language (about.roadmap.period).
 */
export function periodLabel(lang: SiteLang, iso: string, precision: TargetPrecision): string {
  const t = dictionary(lang).about.roadmap.period;
  const d = new Date(`${iso}T12:00:00Z`);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  switch (precision) {
    case "month":
      return monthLabel(lang, iso);
    case "quarter":
      return t.quarter
        .replace("{n}", String(Math.floor(month / 3) + 1))
        .replace("{year}", String(year));
    case "half":
      return t.half.replace("{n}", String(month < 6 ? 1 : 2)).replace("{year}", String(year));
    default:
      return String(year);
  }
}

/* ---------------- Admin ---------------- */

export const adminAboutKey = ["admin", "about"] as const;

export type AdminAbout = {
  /** null: nothing saved yet (the migration seeds a row, so this is rare). */
  settings: AboutSettingsRow | null;
  members: AboutMemberRow[];
  roadmap: AboutRoadmapRow[];
  promises: Promises | null;
  stats: PublicStats | null;
};

export function useAdminAbout() {
  return useQuery({
    queryKey: adminAboutKey,
    queryFn: async (): Promise<AdminAbout> => {
      const [settings, members, roadmap, promises, stats] = await Promise.all([
        fetchSettings(true),
        fetchMembers(false),
        fetchRoadmap(false),
        fetchPromises(),
        fetchPublicStats(),
      ]);
      return { settings, members, roadmap, promises, stats };
    },
  });
}

function useInvalidateAbout() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: adminAboutKey });
    void qc.invalidateQueries({ queryKey: ["about-page"] });
  };
}

/** What admin_save_about_settings takes: every text as in the inputs. */
export type AboutSettingsPayload = Omit<
  AboutSettingsRow,
  "value_cards" | "investor_metrics" | "updated_at"
> & {
  values: AboutValueCard[];
  investor_metrics: AboutMetricRow[];
};

const L_KEYS = ["ru", "en", "ky"] as const;
const emptyL = <K extends string>(key: K): L<K> =>
  Object.fromEntries(L_KEYS.map((l) => [`${key}_${l}`, null])) as L<K>;

export const EMPTY_SETTINGS: AboutSettingsPayload = {
  ...emptyL("hero_image_alt"),
  ...emptyL("hero_badge"),
  ...emptyL("hero_title"),
  ...emptyL("hero_lead"),
  ...emptyL("founder_quote"),
  ...emptyL("founder_story"),
  ...emptyL("mission_title"),
  ...emptyL("mission"),
  ...emptyL("roadmap_title"),
  ...emptyL("roadmap_lead"),
  ...emptyL("summit"),
  ...emptyL("investor_title"),
  ...emptyL("investor_text"),
  ...emptyL("hiring_text"),
  hero_image_url: null,
  founder_member_id: null,
  values: [],
  investor_enabled: false,
  investor_metrics: [],
  investor_email: null,
  investor_deck_url: null,
  investor_deck_public: false,
  stats_enabled: true,
  stats_min: 5,
  hiring_enabled: false,
  hiring_url: null,
};

export function settingsPayload(row: AboutSettingsRow | null): AboutSettingsPayload {
  if (!row) return EMPTY_SETTINGS;
  const { value_cards, investor_metrics, updated_at: _updated, ...rest } = row;
  return { ...rest, values: value_cards ?? [], investor_metrics: investor_metrics ?? [] };
}

export function useSaveAboutSettings() {
  const invalidate = useInvalidateAbout();
  return useMutation({
    mutationFn: async ({
      payload,
      discard = [],
    }: {
      payload: AboutSettingsPayload;
      /** Files an edit replaced; removed once the save went through. */
      discard?: readonly (string | null | undefined)[];
    }) => {
      await rpc<null>("admin_save_about_settings", { p_data: payload });
      await removeAboutFiles(
        discard.filter((u) => u !== payload.hero_image_url && u !== payload.investor_deck_url),
      );
    },
    onSettled: invalidate,
  });
}

export type AboutMemberPayload = Omit<AboutMemberRow, "id" | "sort_order">;

export const EMPTY_MEMBER: AboutMemberPayload = {
  member_group: "team",
  ...emptyL("name"),
  name_ru: "",
  ...emptyL("role"),
  ...emptyL("bio"),
  ...emptyL("fun_fact"),
  photo_url: null,
  linkedin_url: null,
  telegram_url: null,
  instagram_url: null,
  website_url: null,
  is_active: true,
};

export function memberPayload(m: AboutMemberRow): AboutMemberPayload {
  const { id: _id, sort_order: _order, ...rest } = m;
  return rest;
}

export function useSaveAboutMember() {
  const invalidate = useInvalidateAbout();
  return useMutation({
    mutationFn: async ({
      id,
      payload,
      previousPhoto,
    }: {
      id: string | null;
      payload: AboutMemberPayload;
      previousPhoto?: string | null;
    }) => {
      const saved = await rpc<string>("admin_save_about_member", { p_id: id, p_data: payload });
      if (previousPhoto && previousPhoto !== payload.photo_url)
        await removeAboutFiles([previousPhoto]);
      return saved;
    },
    onSettled: invalidate,
  });
}

export function useDeleteAboutMember() {
  const invalidate = useInvalidateAbout();
  return useMutation({
    mutationFn: async (id: string) => {
      const photo = await rpc<string | null>("admin_delete_about_member", { p_id: id });
      await removeAboutFiles([photo]);
    },
    onSettled: invalidate,
  });
}

export function useReorderAboutMembers() {
  const invalidate = useInvalidateAbout();
  return useMutation({
    mutationFn: (ids: string[]) => rpc<null>("admin_reorder_about_members", { p_ids: ids }),
    onSettled: invalidate,
  });
}

export type AboutRoadmapPayload = Omit<AboutRoadmapRow, "id" | "sort_order" | "first_published_at">;

export const EMPTY_ROADMAP_ITEM: AboutRoadmapPayload = {
  ...emptyL("title"),
  title_ru: "",
  ...emptyL("description"),
  ...emptyL("change_note"),
  status: "planned",
  category: "travellers",
  progress: null,
  target_date: null,
  target_precision: null,
  promised_on: null,
  completed_on: null,
  is_active: true,
};

export function roadmapPayload(r: AboutRoadmapRow): AboutRoadmapPayload {
  const { id: _id, sort_order: _order, first_published_at: _published, ...rest } = r;
  return rest;
}

export function useSaveAboutRoadmapItem() {
  const invalidate = useInvalidateAbout();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string | null; payload: AboutRoadmapPayload }) =>
      rpc<string>("admin_save_about_roadmap_item", { p_id: id, p_data: payload }),
    onSettled: invalidate,
  });
}

export function useDeleteAboutRoadmapItem() {
  const invalidate = useInvalidateAbout();
  return useMutation({
    mutationFn: (id: string) => rpc<null>("admin_delete_about_roadmap_item", { p_id: id }),
    onSettled: invalidate,
  });
}

/* ---------------- Files ---------------- */

export const ABOUT_PHOTO_LIMITS = {
  types: ["image/jpeg", "image/png", "image/webp"] as readonly string[],
  maxBytes: 10 * 1024 * 1024,
  /** The hero photo fills the screen; a portrait is shown at 320 px at most. */
  heroMaxSide: 2000,
  heroMinWidth: 1200,
  portraitSide: 800,
  portraitMinSide: 400,
  deckMaxBytes: 20 * 1024 * 1024,
};

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new MediaFileError("Не получилось открыть фото. Попробуйте другой файл."));
    };
    img.src = url;
  });
}

/** `width`×`height` from the middle of the image (a crop that keeps the aspect), as WebP or JPEG. */
async function encodeCrop(
  img: HTMLImageElement,
  width: number,
  height: number,
  aspect: number | null,
): Promise<Blob> {
  const srcAspect = img.naturalWidth / img.naturalHeight;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (aspect && srcAspect > aspect) sw = Math.round(sh * aspect);
  else if (aspect && srcAspect < aspect) sh = Math.round(sw / aspect);
  const sx = Math.round((img.naturalWidth - sw) / 2);
  const sy = Math.round((img.naturalHeight - sh) / 2);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new MediaFileError("Не получилось подготовить фото. Попробуйте другой браузер.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
  const toBlob = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  const webp = await toBlob("image/webp", 0.82);
  const blob = webp?.type === "image/webp" ? webp : await toBlob("image/jpeg", 0.85);
  if (!blob) throw new MediaFileError("Не получилось подготовить фото. Попробуйте другой файл.");
  return blob;
}

function checkPhotoFile(file: File) {
  if (!ABOUT_PHOTO_LIMITS.types.includes(file.type))
    throw new MediaFileError("Фото — только JPG, PNG или WebP.");
  if (file.size > ABOUT_PHOTO_LIMITS.maxBytes)
    throw new MediaFileError("Фото весит больше 10 МБ — уменьшите файл.");
}

/**
 * The hero photo: at least 1200 px wide, resized to 2000 px on the long
 * side, uploaded to site-media/about/. Returns its URL.
 */
export async function uploadAboutHeroPhoto(file: File): Promise<string> {
  checkPhotoFile(file);
  const img = await loadImage(file);
  try {
    if (img.naturalWidth < ABOUT_PHOTO_LIMITS.heroMinWidth)
      throw new MediaFileError(
        `Фото ${img.naturalWidth} пикселей в ширину — нужно не меньше ${ABOUT_PHOTO_LIMITS.heroMinWidth}.`,
      );
    const scale = Math.min(
      1,
      ABOUT_PHOTO_LIMITS.heroMaxSide / Math.max(img.naturalWidth, img.naturalHeight),
    );
    const blob = await encodeCrop(
      img,
      Math.round(img.naturalWidth * scale),
      Math.round(img.naturalHeight * scale),
      null,
    );
    return await uploadSiteMedia(blob, "about");
  } finally {
    URL.revokeObjectURL(img.src);
  }
}

/** A team portrait: the middle square, 800×800, uploaded to site-media/about/. */
export async function uploadAboutPortrait(file: File): Promise<string> {
  checkPhotoFile(file);
  const img = await loadImage(file);
  try {
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (side < ABOUT_PHOTO_LIMITS.portraitMinSide)
      throw new MediaFileError(
        `Фото ${img.naturalWidth}×${img.naturalHeight} — нужно не меньше ${ABOUT_PHOTO_LIMITS.portraitMinSide} пикселей по короткой стороне.`,
      );
    const size = Math.min(side, ABOUT_PHOTO_LIMITS.portraitSide);
    const blob = await encodeCrop(img, size, size, 1);
    return await uploadSiteMedia(blob, "about");
  } finally {
    URL.revokeObjectURL(img.src);
  }
}

/** The investor deck: a PDF up to 20 MB, uploaded as it is. */
export async function uploadAboutDeck(file: File): Promise<string> {
  if (file.type !== "application/pdf") throw new MediaFileError("Презентация — только PDF.");
  if (file.size > ABOUT_PHOTO_LIMITS.deckMaxBytes)
    throw new MediaFileError("Презентация весит больше 20 МБ — уменьшите файл.");
  return uploadSiteMedia(file, "about");
}

/** The path inside site-media of an about file URL; null for any other URL. */
export function aboutFilePath(url: string | null | undefined): string | null {
  const m = /\/storage\/v1\/object\/public\/site-media\/(about\/[^?#]+)/.exec(url ?? "");
  return m ? decodeURIComponent(m[1]!) : null;
}

/** Removes about files from site-media; a file left behind is harmless, so this never fails. */
export async function removeAboutFiles(urls: readonly (string | null | undefined)[]) {
  const paths = [...new Set(urls.map(aboutFilePath).filter((p): p is string => !!p))];
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(SITE_MEDIA_BUCKET).remove(paths);
  if (error) console.warn("[about] could not remove files", paths, error);
}

/* ---------------- Links ---------------- */

/** «linkedin.com/in/name», «in/name», «name» → https://www.linkedin.com/in/name. */
export function normalizeLinkedin(value: string): string {
  const v = value.trim();
  if (!v) return "";
  const id =
    /^(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/([A-Za-z0-9_%.-]{1,100})\/?(?:[?#].*)?$/i.exec(
      v,
    )?.[1] ?? /^(?:in\/)?([A-Za-z0-9_%.-]{1,100})$/.exec(v)?.[1];
  return id ? `https://www.linkedin.com/in/${id}` : v;
}
