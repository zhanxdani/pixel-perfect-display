import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader, getResponseHeader } from "@tanstack/react-start/server";
import { useRouterState } from "@tanstack/react-router";
import { createContext, useContext } from "react";
import { SITE_LANGS, useLang, type SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { BUCKET_ATTR, bucketFromCookie, bucketSlot, parseBucket } from "@/lib/bucket";
import { isMissingFunction, rpc } from "@/lib/rpc";
import { serverCached } from "@/lib/serverCache";
import { loaderRead } from "@/lib/loaderRead";
import { isStaff } from "@/lib/staff";

/**
 * Yes/no switches of the site everyone reads (get_site_flags): rent in
 * «Магазин для туристов», the footer's «Инвесторам» link, the whole section
 * for visitors (docs/shop.md, «Скрыть раздел») and the footer's «Дирижёр …
 * и оркестр AI-Agents» (docs/agents-demo.md, «Выключатель»). Their own module,
 * not the shop's: the footer and the panel read them too (health audit HA-0024).
 */
export type SiteFlags = {
  shop_rent: boolean;
  investors_link: boolean;
  shop: boolean;
  agents_credit: boolean;
};
const FLAGS_ON: SiteFlags = {
  shop_rent: true,
  investors_link: true,
  shop: true,
  agents_credit: true,
};
export type SiteFlagKey = "shop" | "agents_credit";

/**
 * Flags rolled out in stages (docs/flags.md): off, the staff, a share of the
 * visitors, everyone — optionally on some languages only. A new feature adds
 * its key here and in a migration (the key check and a row with audience
 * 'off'), then asks useFlag(key).
 */
export const ROLLOUT_FLAGS = [
  "weather_widget",
  "web_push",
  "organizer_analytics",
  "participants_list",
  "reply_templates",
  "review_diff",
  // Experience, leagues and the Battle of Regions (docs/xp.md).
  "battle",
  // The header's «Батл» tab and the menu's card: shown with «battle» on too.
  "battle_nav",
  "xp_claims",
  "league_discounts",
  // «Отели» (docs/hotels-plan.md): so far «Отельный бизнес», the owner's side.
  "hotels",
  // The site page of the hike guide articles, /guides (docs/hike-guides.md).
  "hike_guides",
  // The page of the Android app, /app, and the ways to it (docs/android-app.md).
  "android_app",
  // «Галоп по джайлоо», /game, and the ways to it (docs/game.md).
  "game",
] as const;
export type FlagKey = (typeof ROLLOUT_FLAGS)[number];
export type FlagAudience = "all" | "staff" | "percent" | "off";
/** A rollout flag as get_site_flags() gives it. */
export type FlagRollout = {
  audience: FlagAudience;
  /** 0–100, for «percent» only. */
  percent: number | null;
  /** null: every language. */
  langs: SiteLang[] | null;
};
/** get_site_flags(): the switches as true / false, the rollout flags as objects. */
export type SiteFlagsAnswer = Partial<SiteFlags> & Partial<Record<FlagKey, FlagRollout>>;

const KEY = ["site-flags"] as const;
const STALE = 60_000;

/**
 * The switches as the database has them; a database without the function:
 * none. A failed read is an error, not «none» (health audit HA-0078): the query
 * keeps what it knew and asks again, so an open section does not close over
 * what a visitor is filling in because the network blinked.
 */
export const readSiteFlags = (): Promise<SiteFlagsAnswer> =>
  rpc<SiteFlagsAnswer>("get_site_flags").catch((e: unknown) => {
    if (isMissingFunction(e)) return {};
    throw e;
  });

export function useSiteFlagsQuery() {
  return useQuery({ queryKey: KEY, staleTime: STALE, queryFn: readSiteFlags });
}

/** How long a loader waits for the flags (docs/seo.md, «Ответ сервера»). */
const LOADER_FLAGS_TIMEOUT_MS = 1500;

/**
 * For a loader (health audit HA-0022). On the server: through the server's
 * short memory (src/lib/serverCache.ts, up to a minute), not into the
 * request's query cache — the header drawn on the server must not see
 * switches the browser does not have yet. In the browser: the query the
 * header has already made, so a click on a filter asks nothing again.
 *
 * That query asks four times before it gives up, about 7 seconds: the loader
 * does not wait for it. Not read, or not in time — null, «not known», for this
 * page's loader only; the page has the query itself. Null is not «none»: a
 * page does not tell the robots to forget it because the network blinked
 * (searchLangs, health audit HA-0096).
 */
export async function loadSiteFlags(queryClient?: QueryClient): Promise<SiteFlagsAnswer | null> {
  if (typeof window === "undefined" || !queryClient) {
    return serverCached("site-flags", readSiteFlags).catch(() => null);
  }
  return loaderRead({
    queryKey: KEY,
    read: () => queryClient.ensureQueryData({ queryKey: KEY, queryFn: readSiteFlags }),
    timeoutMs: LOADER_FLAGS_TIMEOUT_MS,
    label: "site flags",
  });
}

/** The languages a rollout flag is open to every visitor in. */
export function openLangs(flags: SiteFlagsAnswer, key: FlagKey): readonly SiteLang[] {
  const flag = flags[key];
  if (flag?.audience !== "all") return [];
  return flag.langs?.length ? SITE_LANGS.filter((l) => flag.langs!.includes(l)) : SITE_LANGS;
}

/**
 * The languages in which search may show a page behind a rollout flag, from
 * the answer of the page's loader: those the flag is open to every visitor
 * in. The flags could not be read (null): every language — the page stays as
 * the robots know it, and the next visit says for sure. No loader's answer at
 * all (undefined: the page failed): none.
 */
export function searchLangs(
  flags: SiteFlagsAnswer | null | undefined,
  key: FlagKey,
): readonly SiteLang[] {
  if (flags === undefined) return [];
  return flags ? openLangs(flags, key) : SITE_LANGS;
}

/**
 * For the root loader (src/routes/__root.tsx): the flags for the page drawn
 * on the server, never holding it up. Not in time — none: every rollout flag
 * is off on the server and in the browser's first render alike, and the
 * browser's own query brings them a moment later. Not put into the request's
 * query cache (health audit HA-0022, loaderRead).
 */
export async function loadRootSiteFlags(queryClient?: QueryClient): Promise<SiteFlagsAnswer> {
  return (
    (await loaderRead({
      queryKey: KEY,
      read: () => loadSiteFlags(queryClient),
      timeoutMs: LOADER_FLAGS_TIMEOUT_MS,
      label: "site flags",
    })) ?? {}
  );
}

/**
 * The loader's switches for the pages of the shop's section (ShopGate provides
 * them): used until the browser has read them again, so the server and the
 * browser draw the same page — rent off included.
 */
export const LoaderSiteFlags = createContext<Partial<SiteFlags>>({});

/**
 * Everything is on until the answer comes (inside the shop's section: the
 * loader's switches until then), and on a database without the switches.
 */
export function useSiteFlags(): SiteFlags {
  const fromLoader = useContext(LoaderSiteFlags);
  return { ...FLAGS_ON, ...(useSiteFlagsQuery().data ?? fromLoader) };
}

/* ---------------- Rollout flags ---------------- */

/**
 * The visitor's bucket (src/lib/bucket.ts): on the server from the request,
 * or from the answer's Set-Cookie when this very request got a new one
 * (src/start.ts); in the browser from the page's <html data-bucket> the server
 * wrote — the same number on both sides.
 */
export const visitorBucket = createIsomorphicFn()
  .server(
    (): number | null =>
      bucketFromCookie(getRequestHeader("cookie")) ??
      bucketFromCookie(getResponseHeader("set-cookie")),
  )
  .client((): number | null => {
    try {
      return (
        parseBucket(document.documentElement.getAttribute(BUCKET_ATTR)) ??
        bucketFromCookie(document.cookie)
      );
    } catch {
      return null;
    }
  });

/** Who is looking at the page, for a rollout flag. */
export type FlagViewer = { staff: boolean; bucket: number | null; lang: SiteLang };

/**
 * Is the flag on for this viewer: the page's language first (if the flag
 * names languages), then the audience. The staff are in every share, so a
 * feature rolled out to 5 % of visitors stays on for those who check it. A
 * flag the database does not have is off.
 */
export function flagOn(key: FlagKey, rollout: FlagRollout | undefined, who: FlagViewer): boolean {
  if (!rollout) return false;
  if (rollout.langs?.length && !rollout.langs.includes(who.lang)) return false;
  switch (rollout.audience) {
    case "all":
      return true;
    case "staff":
      return who.staff;
    case "percent":
      return (
        who.staff || (who.bucket !== null && bucketSlot(who.bucket, key) < (rollout.percent ?? 0))
      );
    default:
      return false;
  }
}

/**
 * The flags the root loader read for the page drawn on the server
 * (src/routes/__root.tsx): the browser gets the same ones with the page, so
 * its first render decides like the server's did.
 */
function useRootSiteFlags(): SiteFlagsAnswer | undefined {
  return useRouterState({
    select: (s) =>
      (s.matches[0]?.loaderData as { siteFlags?: SiteFlagsAnswer } | undefined)?.siteFlags,
  });
}

/**
 * Is a rollout flag on for the one looking at the page (docs/flags.md). Off
 * until the flags are known. A guest sees the same answer on the server and in
 * the browser (no flash); the staff — once their profile is known in the
 * browser (the server does not know who is signed in).
 */
export function useFlag(key: FlagKey): boolean {
  return flagOn(key, useFlagRollouts()[key], useFlagViewer());
}

/** Every rollout flag as the database has it: the browser's fresh read, else the page's. */
export function useFlagRollouts(): Partial<Record<FlagKey, FlagRollout>> {
  const fresh = useSiteFlagsQuery().data;
  const fromRoot = useRootSiteFlags();
  return fresh ?? fromRoot ?? {};
}

/** The one looking at the page: staff or not, the bucket, the page's language. */
export function useFlagViewer(): FlagViewer {
  const { profile } = useAuth();
  return { staff: isStaff(profile), bucket: visitorBucket(), lang: useLang() };
}

/** A flag's audience, share and languages (administrators). */
export function useSetFlagRollout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { key: FlagKey } & FlagRollout) =>
      rpc<FlagRollout>("admin_set_site_flag_rollout", {
        p_key: v.key,
        p_audience: v.audience,
        p_percent: v.audience === "percent" ? v.percent : null,
        p_langs: v.langs ?? [],
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

/** The shop's section or the credit on or off (administrators). */
export function useSetSiteFlag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { key: SiteFlagKey; on: boolean }) =>
      rpc<boolean>("admin_set_site_flag", { p_key: v.key, p_on: v.on }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

/** The footer's «Инвесторам» link: shown or hidden (administrators). */
export function useSetInvestorsLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => rpc<boolean>("admin_set_investors_link", { p_on: on }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}
