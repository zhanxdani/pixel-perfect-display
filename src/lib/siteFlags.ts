import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { rpc } from "@/lib/rpc";
import { serverCached } from "@/lib/serverCache";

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

const KEY = ["site-flags"] as const;
const STALE = 60_000;

/** The switches as the database has them; a database without them: none. */
const readSiteFlags = (): Promise<Partial<SiteFlags>> =>
  rpc<Partial<SiteFlags>>("get_site_flags").catch(() => ({}));

export function useSiteFlagsQuery() {
  return useQuery({ queryKey: KEY, staleTime: STALE, queryFn: readSiteFlags });
}

/**
 * For a loader (health audit HA-0022). On the server: through the server's
 * short memory (src/lib/serverCache.ts, up to a minute), not into the
 * request's query cache — the header drawn on the server must not see
 * switches the browser does not have yet. In the browser: the query the
 * header has already made, so a click on a filter asks nothing again.
 */
export async function loadSiteFlags(queryClient?: QueryClient): Promise<Partial<SiteFlags>> {
  if (typeof window !== "undefined" && queryClient) {
    return queryClient.ensureQueryData({ queryKey: KEY, queryFn: readSiteFlags });
  }
  // A failed read is not kept by serverCached: it throws there and becomes «none» here.
  return serverCached("site-flags", () => rpc<Partial<SiteFlags>>("get_site_flags")).catch(
    () => ({}),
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
