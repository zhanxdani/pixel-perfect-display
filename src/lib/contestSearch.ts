/**
 * Search params of the contest routes. Kept apart from the page components:
 * route files import these for validateSearch, and anything they import is
 * bundled with every page.
 */
import type { ContestFilter, ContestSort } from "@/types/contests";

/** /contests?tab= */
export function parseContestTab(search: Record<string, unknown>): { tab?: ContestFilter } {
  const tab = search["tab"];
  return tab === "upcoming" || tab === "finished" ? { tab } : {};
}

const SORTS: ContestSort[] = ["random", "popular", "new"];

/** /contests/:slug/entries/:id?sort=&seed= — prev / next follow the gallery's order. */
export function parseEntrySearch(search: Record<string, unknown>): {
  sort?: ContestSort;
  seed?: number;
} {
  const sort = search["sort"];
  const seed = Number(search["seed"]);
  return {
    ...(SORTS.includes(sort as ContestSort) ? { sort: sort as ContestSort } : {}),
    ...(Number.isInteger(seed) && seed > 0 ? { seed } : {}),
  };
}

/** /admin/contests/:id?tab= */
export const CONTEST_ADMIN_TABS = [
  "moderation",
  "entries",
  "votes",
  "comments",
  "results",
  "export",
] as const;
export type ContestAdminTab = (typeof CONTEST_ADMIN_TABS)[number];
