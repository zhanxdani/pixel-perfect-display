import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { type SiteLang, UNITS, count, type Unit } from "@/i18n";
import { dbErrorByCode } from "@/i18n/errors";
import { errorText } from "@/lib/errors";
import { uploadSiteMedia } from "@/lib/livingHome";
import { isContinent, type Continent } from "@/lib/esimContinents";
import { preparePhoto, untypedSupabase } from "@/lib/tours";

/*
 * eSIM Travel (docs/extra.md): the catalogue on /esim, «Мои eSIM» and the
 * admin panel. Everything goes through database functions (the tables are
 * closed); the installation data comes from the edge function
 * esim-installation, only to the buyer, and is never cached or logged.
 */

export type EsimDestination = {
  code: string;
  packages: number;
  from_usd: number;
  countries: number;
};

export type EsimPackage = {
  id: string;
  name: string;
  destination_code: string;
  covered_country_codes: string[];
  data_allowance_type: string;
  data_volume_bytes: number | null;
  validity_days: number | null;
  fup_policy: string | null;
  activation_type: string | null;
  ip_location: string | null;
  networks: { countryCode: string; operators: { name: string; networkType: string }[] }[] | null;
  network_types: string | null;
  unused_validity_days: number | null;
  receives_sms: boolean | null;
  price_usd: number;
};

export type EsimStage =
  | "awaiting_payment"
  | "preparing"
  | "review"
  | "ready"
  | "refund_pending"
  | "refunded"
  | "cancelled";

export type MyEsimOrder = {
  id: string;
  number: number;
  package: {
    name: string;
    destination_code: string;
    covered_country_codes: string[];
    data_allowance_type: string;
    data_volume_bytes: number | null;
    validity_days: number | null;
  };
  price_usd: number;
  stage: EsimStage;
  created_at: string;
  iccid: string | null;
  esim_expires_at: string | null;
};

export type EsimPayment = {
  ru: string | null;
  en: string | null;
  ky: string | null;
  qr_url: string | null;
};

export type EsimInstallation = {
  activationCode: string;
  smdpAddress: string;
  matchingId: string;
  apn: string | null;
};

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await untypedSupabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

/* ---------------- Search params of /esim ---------------- */

/** /esim?to=GE — the chosen country or region. */
/** /esim?to=GE — the chosen country or region; /esim?part=europe — the continent shown. */
export const validateEsimSearch = (
  search: Record<string, unknown>,
): { to?: string; part?: Continent } => {
  const to = search["to"];
  const part = search["part"];
  return {
    ...(typeof to === "string" && /^[A-Za-z_]{2,40}$/.test(to) ? { to: to.toUpperCase() } : {}),
    ...(isContinent(part) ? { part } : {}),
  };
};

/* ---------------- Names, flags, volumes ---------------- */

const REGIONS: Record<string, Record<SiteLang, string>> = {
  EUROPE: { ru: "Европа", en: "Europe", ky: "Европа" },
  ASIA: { ru: "Азия", en: "Asia", ky: "Азия" },
  CENTRAL_ASIA: { ru: "Центральная Азия", en: "Central Asia", ky: "Борбордук Азия" },
  MIDDLE_EAST: { ru: "Ближний Восток", en: "Middle East", ky: "Жакынкы Чыгыш" },
  MENA: {
    ru: "Ближний Восток и Северная Африка",
    en: "Middle East & North Africa",
    ky: "Жакынкы Чыгыш жана Түндүк Африка",
  },
  AFRICA: { ru: "Африка", en: "Africa", ky: "Африка" },
  NORTH_AMERICA: { ru: "Северная Америка", en: "North America", ky: "Түндүк Америка" },
  SOUTH_AMERICA: { ru: "Южная Америка", en: "South America", ky: "Түштүк Америка" },
  LATAM: { ru: "Латинская Америка", en: "Latin America", ky: "Латын Америкасы" },
  CARIBBEAN: { ru: "Карибы", en: "Caribbean", ky: "Кариб аралдары" },
  BALKANS: { ru: "Балканы", en: "Balkans", ky: "Балкан" },
  OCEANIA: { ru: "Океания", en: "Oceania", ky: "Океания" },
  GLOBAL: { ru: "Весь мир", en: "Worldwide", ky: "Бүт дүйнө" },
  WORLD: { ru: "Весь мир", en: "Worldwide", ky: "Бүт дүйнө" },
};

const regionNames = new Map<SiteLang, Intl.DisplayNames | null>();
function displayNames(lang: SiteLang) {
  if (!regionNames.has(lang)) {
    try {
      regionNames.set(lang, new Intl.DisplayNames([lang], { type: "region" }));
    } catch {
      regionNames.set(lang, null);
    }
  }
  return regionNames.get(lang) ?? null;
}

/** «GE» → «Грузия» / "Georgia" / «Грузия»; «EUROPE» → «Европа». */
export function destinationName(lang: SiteLang, code: string): string {
  const upper = code.toUpperCase();
  const region = REGIONS[upper];
  if (region) return region[lang];
  if (/^[A-Z]{2}$/.test(upper)) {
    try {
      const name = displayNames(lang)?.of(upper);
      if (name && name !== upper) return name;
    } catch {
      // An unknown code: shown as it is.
    }
    return upper;
  }
  return upper
    .split("_")
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(" ");
}

export const isCountryCode = (code: string) => /^[A-Za-z]{2}$/.test(code);

/** The flag of a country; a globe for a region. */
export function destinationFlag(code: string): string {
  if (!isCountryCode(code)) return "🌍";
  const base = 0x1f1e6 - 65;
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => base + c.charCodeAt(0)));
}

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const VOLUME_UNITS: Record<SiteLang, { gb: string; mb: string }> = {
  ru: { gb: "ГБ", mb: "МБ" },
  en: { gb: "GB", mb: "MB" },
  ky: { gb: "ГБ", mb: "МБ" },
};

/** 1073741824 → «1 ГБ» / "1 GB"; 536870912 → «512 МБ». */
export function formatVolume(lang: SiteLang, bytes: number | null): string {
  if (!bytes || bytes <= 0) return "—";
  const u = VOLUME_UNITS[lang];
  if (bytes >= GB) {
    const gb = Math.round((bytes / GB) * 10) / 10;
    return `${gb.toLocaleString(lang === "en" ? "en-US" : "ru-RU")} ${u.gb}`;
  }
  return `${Math.round(bytes / MB)} ${u.mb}`;
}

/** A price in dollars for people: 2.34 → "$2.34". */
export const formatUsd = (v: number | string) => `$${Number(v).toFixed(2)}`;

export const UNIT_COUNTRY: Unit = {
  ru: ["стране", "странах", "странах"],
  en: ["country", "countries"],
  ky: "өлкөдө",
};
export const UNIT_PACKAGE: Unit = {
  ru: ["пакет", "пакета", "пакетов"],
  en: ["package", "packages"],
  ky: "пакет",
};

/** «в 5 странах» is built by the texts; here: «5 странах» / "5 countries" / «5 өлкөдө». */
export const countriesCount = (lang: SiteLang, n: number) => count(lang, n, UNIT_COUNTRY);

/** «1 ГБ · 7 дней», «1 ГБ в день · 30 дней». */
export function packageTitle(
  lang: SiteLang,
  perDayText: string,
  p: {
    data_allowance_type: string;
    data_volume_bytes: number | null;
    validity_days: number | null;
  },
) {
  const volume = formatVolume(lang, p.data_volume_bytes);
  const data = p.data_allowance_type === "PerDay" ? perDayText.replace("{volume}", volume) : volume;
  return p.validity_days ? `${data} · ${count(lang, p.validity_days, UNITS.day)}` : data;
}

/** A database error for the customer, in the page's language. */
export function esimErrorText(lang: SiteLang, error: unknown, generic: string): string {
  if (lang === "ru") return errorText(error) || generic;
  return dbErrorByCode(lang, error) || generic;
}

/* ---------------- Catalogue ---------------- */

export function useEsimDestinations() {
  return useQuery({
    queryKey: ["esim", "destinations"],
    staleTime: 5 * 60_000,
    queryFn: () =>
      rpc<{ enabled: boolean; destinations: EsimDestination[]; video_url?: string | null }>(
        "esim_destinations",
      ),
  });
}

/**
 * The «Купить eSIM» rows of the phone menu and «Профиль» (docs/extra.md): gone
 * while sales are closed — the page would only say «Страница в разработке».
 * Until the answer comes, and when it fails, they stay.
 */
export function useEsimSalesOpen(): boolean {
  return useEsimDestinations().data?.enabled !== false;
}

export function useEsimPackages(code: string | undefined) {
  return useQuery({
    queryKey: ["esim", "packages", code],
    enabled: !!code,
    staleTime: 5 * 60_000,
    queryFn: () => rpc<EsimPackage[]>("esim_packages_for", { p_code: code }),
  });
}

/* ---------------- The customer's orders ---------------- */

export const myEsimOrdersKey = ["esim", "my"] as const;

export function useMyEsimOrders(enabled = true) {
  return useQuery({
    queryKey: myEsimOrdersKey,
    enabled,
    queryFn: () => rpc<{ orders: MyEsimOrder[]; payment: EsimPayment }>("my_esim_orders"),
    // While an order is on its way, look again by itself.
    refetchInterval: (q) => {
      const orders = q.state.data?.orders ?? [];
      if (orders.some((o) => o.stage === "preparing")) return 10_000;
      if (orders.some((o) => o.stage === "awaiting_payment" || o.stage === "review")) return 60_000;
      return false;
    },
  });
}

/**
 * Asks the worker esim-orders to run now (docs/extra.md, «Фон»): there is no
 * schedule, the site starts it. The server lets one run start every 10 s;
 * a failed request changes nothing, so it is never reported.
 */
export function kickEsimWorker() {
  void supabase.functions.invoke("esim-orders", { body: {} }).catch(() => {});
}

export function useCreateEsimOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (packageId: string) =>
      rpc<string>("esim_create_order", { p_package_id: packageId }),
    // The team's email about the new order goes with the next run.
    onSuccess: kickEsimWorker,
    onSettled: () => void qc.invalidateQueries({ queryKey: myEsimOrdersKey }),
  });
}

export function useCancelEsimOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => rpc<null>("esim_cancel_order", { p_id: id }),
    onSettled: () => void qc.invalidateQueries({ queryKey: myEsimOrdersKey }),
  });
}

/** The installation data of the caller's issued eSIM (the edge function decrypts it). */
export async function fetchEsimInstallation(orderId: string): Promise<EsimInstallation> {
  const { data, error } = await supabase.functions.invoke<EsimInstallation>("esim-installation", {
    body: { orderId },
  });
  if (error || !data?.activationCode) throw new Error("esim installation unavailable");
  return data;
}

/** How to pay, in the page's language; the Russian text when there is none. */
export function paymentText(p: EsimPayment, lang: SiteLang): string | null {
  const own = p[lang];
  return own?.trim() ? own : p.ru?.trim() ? p.ru : null;
}

/* ---------------- Admin ---------------- */

export type AdminEsimOverview = {
  sales_enabled: boolean;
  markup_percent: number;
  low_balance_usd: number;
  alert_emails: string[];
  payment_instructions_ru: string | null;
  payment_instructions_en: string | null;
  payment_instructions_ky: string | null;
  payment_qr_url: string | null;
  install_video_url: string | null;
  paused_reason: string | null;
  paused_at: string | null;
  /** When the worker last started (the site starts it: kickEsimWorker). */
  last_run_at: string | null;
  balance_usd: number | null;
  reserved_usd: number | null;
  available_usd: number | null;
  balance_currency: string | null;
  balance_operations: {
    id: string;
    kind: string;
    amount: string;
    currency: string;
    order_id: string | null;
    created_at: string;
  }[];
  balance_checked_at: string | null;
  catalog_synced_at: string | null;
  packages_listed: number;
  packages_available: number;
  counts: Record<string, number>;
  admin_emails: string[];
};

export type AdminEsimOrderStatus =
  "awaiting_payment" | "paid" | "sent" | "issued" | "on_hold" | "failed" | "refunded" | "cancelled";

export type AdminEsimOrder = {
  id: string;
  number: number;
  status: AdminEsimOrderStatus;
  email: string | null;
  buyer_name: string | null;
  package: MyEsimOrder["package"];
  price_usd: number;
  cost_usd: number;
  hold_reason: string | null;
  failure_reason: string | null;
  last_error: string | null;
  uncertain: boolean;
  tp_order_id: string | null;
  tp_status: string | null;
  iccid: string | null;
  send_attempts: number;
  payment_note: string | null;
  refund_note: string | null;
  created_at: string;
  paid_at: string | null;
  issued_at: string | null;
  failed_at: string | null;
  refunded_at: string | null;
};

export type AdminEsimFilter = "action" | "active" | "done" | "all";

export const adminEsimKey = ["admin", "esim"] as const;

export function useAdminEsimOverview() {
  return useQuery({
    queryKey: [...adminEsimKey, "overview"],
    queryFn: () => rpc<AdminEsimOverview>("admin_esim_overview"),
    refetchInterval: 60_000,
  });
}

export function useAdminEsimOrders(filter: AdminEsimFilter, search: string) {
  return useQuery({
    queryKey: [...adminEsimKey, "orders", filter, search],
    queryFn: () =>
      rpc<{ total: number; orders: AdminEsimOrder[] }>("admin_esim_orders", {
        p_filter: filter === "all" ? null : filter,
        p_search: search.trim() || null,
        p_limit: 100,
        p_offset: 0,
      }),
    refetchInterval: 30_000,
  });
}

/** Orders that wait for an admin: the admin menu's counter. */
export function useAdminEsimWaiting(enabled = true) {
  return useQuery({
    queryKey: [...adminEsimKey, "waiting"],
    enabled,
    queryFn: () => rpc<number>("admin_esim_waiting"),
    refetchInterval: 60_000,
  });
}

/** `kick`: the action gives the worker something to do — start it at once. */
function useAdminEsimMutation<A>(fn: (args: A) => Promise<unknown>, kick = false) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    ...(kick ? { onSuccess: kickEsimWorker } : {}),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: adminEsimKey });
      // The shop's catalogue and prices too (a new markup, sales opened or closed):
      // else this tab shows the old ones on /esim for up to 5 minutes.
      void qc.invalidateQueries({ queryKey: ["esim"] });
    },
  });
}

/** «40,5 %» → «40.5»: the database takes digits and a dot only. */
export const esimDecimalInput = (v: string) => v.replace(/[%\s]/g, "").replace(",", ".");

/** The customer's price for a TransitPay price: the database's esim_customer_price. */
export function esimCustomerPrice(cost: number, markupPercent: number) {
  return Math.ceil(Math.round(cost * (1 + markupPercent / 100) * 1e6) / 1e4) / 100;
}

export type EsimSettingsPayload = {
  sales_enabled: boolean;
  markup_percent: string;
  low_balance_usd: string;
  alert_emails: string[];
  payment_instructions_ru: string;
  payment_instructions_en: string;
  payment_instructions_ky: string;
  payment_qr_url: string;
  /** An MP4 in site-media/esim/ or a YouTube link; empty — none. */
  install_video_url: string;
};

export const useSaveEsimSettings = () =>
  useAdminEsimMutation((p: EsimSettingsPayload) =>
    rpc("admin_esim_save_settings", {
      p_data: {
        ...p,
        markup_percent: esimDecimalInput(p.markup_percent),
        low_balance_usd: esimDecimalInput(p.low_balance_usd),
      },
    }),
  );
export const useMarkEsimPaid = () =>
  useAdminEsimMutation(
    (a: { id: string; note: string }) =>
      rpc("admin_esim_mark_paid", { p_id: a.id, p_note: a.note.trim() || null }),
    true,
  );
export const useCancelEsim = () =>
  useAdminEsimMutation((a: { id: string; note: string }) =>
    rpc("admin_esim_cancel", { p_id: a.id, p_note: a.note.trim() || null }),
  );
export const useResendEsim = () =>
  useAdminEsimMutation((id: string) => rpc("admin_esim_resend", { p_id: id }), true);
export const useMarkEsimRefunded = () =>
  useAdminEsimMutation((a: { id: string; note: string }) =>
    rpc("admin_esim_mark_refunded", { p_id: a.id, p_note: a.note.trim() || null }),
  );
export const useResumeEsim = () => useAdminEsimMutation(() => rpc("admin_esim_resume"), true);
export const useRefreshEsim = () => useAdminEsimMutation(() => rpc("admin_esim_refresh"), true);

/** The payment QR: a picture in site-media/esim/ (admin_esim_save_settings checks it). */
export async function uploadEsimQr(file: File): Promise<string> {
  const blob = await preparePhoto(file, 1200, "image/png");
  return uploadSiteMedia(blob, "esim");
}

/** The install video: an MP4 up to 15 MB in site-media/esim/ (admin_esim_save_settings checks it). */
export async function uploadEsimVideo(file: File, onProgress: (percent: number) => void) {
  return uploadSiteMedia(file, "esim", onProgress);
}

/** A YouTube link → its video id (for a privacy-enhanced embed); null for anything else. */
export function youtubeId(url: string): string | null {
  const m =
    /^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(
      url.trim(),
    );
  return m ? m[1]! : null;
}
