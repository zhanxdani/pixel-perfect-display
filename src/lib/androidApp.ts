import { useQuery, type QueryClient } from "@tanstack/react-query";
import { formatNumberIn, type SiteLang } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { loaderRead } from "@/lib/loaderRead";
import { staticHead } from "@/lib/pageSeo";
import { serverCached } from "@/lib/serverCache";
import { loadSiteFlags } from "@/lib/siteFlags";

/*
 * The version of the Android app on the site (docs/android-app.md, «Выпуск на
 * сайт»): scripts/android-release.mjs puts the file and its description
 * android.json into the open storage «app». The app reads the same description
 * (android/, features/updates/Updates.kt).
 */

const BUCKET = "app";
const DESCRIPTION = "android.json";
const FILE_NAME = /^[A-Za-z0-9._-]+\.apk$/;

export type AndroidRelease = {
  versionName: string;
  /** The oldest Android it installs on: an API level. */
  minSdk: number;
  /** The file's own name, next to the description. */
  file: string;
  size: number;
  sha256: string;
  /** yyyy-MM-dd */
  date: string;
  notes: Partial<Record<SiteLang, string[]>>;
};
/** No release: the first version is not on the site yet. */
export type AndroidReleaseAnswer = { release: AndroidRelease | null };

const publicUrl = (name: string) => supabase.storage.from(BUCKET).getPublicUrl(name).data.publicUrl;
export const releaseUrl = (release: AndroidRelease) => publicUrl(release.file);

export async function fetchAndroidRelease(): Promise<AndroidReleaseAnswer> {
  const res = await fetch(publicUrl(DESCRIPTION));
  // The storage says 400 for a file that is not there.
  if (res.status === 400 || res.status === 404) return { release: null };
  if (!res.ok) throw new Error(`android.json: HTTP ${res.status}`);
  const release = (await res.json()) as AndroidRelease;
  if (!FILE_NAME.test(release.file)) throw new Error("android.json: the file's name");
  return { release };
}

const KEY = ["android-release"] as const;
const STALE_MS = 60_000;

export function useAndroidRelease(initial: AndroidReleaseAnswer | null, enabled = true) {
  return useQuery({
    queryKey: KEY,
    queryFn: fetchAndroidRelease,
    staleTime: STALE_MS,
    enabled,
    ...(initial ? { initialData: initial } : {}),
  });
}

/** What the loader of /app gives the page and its head. */
export type AndroidAppLoaderData = {
  answer: AndroidReleaseAnswer | null;
  /** The flag «android_app» is open to every visitor in this language. */
  open: boolean;
};

/** The loader of /app: the version within 2.5 s, or null — then the page reads it itself. */
export async function loadAndroidAppPage(
  lang: SiteLang,
  queryClient?: QueryClient,
): Promise<AndroidAppLoaderData> {
  const [flags, answer] = await Promise.all([
    loadSiteFlags(queryClient),
    loaderRead({
      queryClient,
      queryKey: KEY,
      read: () => serverCached("android-release", fetchAndroidRelease),
      timeoutMs: 2500,
      label: "android release",
    }),
  ]);
  const flag = flags.android_app;
  const open = flag?.audience === "all" && (!flag.langs?.length || flag.langs.includes(lang));
  return { answer, open };
}

/** head() of /app: noindex while the flag is not open to everyone. */
export const androidAppHead = (lang: SiteLang, data: AndroidAppLoaderData | undefined) =>
  staticHead(lang, "androidApp", "/app", data?.open ? {} : { robots: "noindex,follow" });

/** People know Android by its version, the file by its API level. */
const ANDROID_VERSIONS: Record<number, string> = {
  26: "8.0",
  27: "8.1",
  28: "9",
  29: "10",
  30: "11",
  31: "12",
  32: "12L",
  33: "13",
  34: "14",
  35: "15",
  36: "16",
};
export const androidVersion = (api: number) => ANDROID_VERSIONS[api] ?? String(api - 20);

/** «12,4» — megabytes as phones count them. */
export const megabytes = (lang: SiteLang, bytes: number) =>
  formatNumberIn(lang, Math.max(0.1, Math.round(bytes / 100_000) / 10));
