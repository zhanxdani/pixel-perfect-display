import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { Result } from "@/components/game/engine/game";
import type { SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { flaggedHead } from "@/lib/pageSeo";
import { rpc } from "@/lib/rpc";
import { loadSiteFlags, searchLangs } from "@/lib/siteFlags";

/*
 * «Галоп по джайлоо» (docs/game.md) and the account: a run begins with
 * game_start and ends with game_finish, which checks its figures and turns the
 * points into experience up to the day's limit
 * (supabase/migrations/20270103100000_cc_game.sql).
 */

const GAME = "jailoo";

/** my_game(): the record and the day, which begins in Bishkek at midnight. */
export type GameState = {
  best: number;
  today_points: number;
  today_xp: number;
  /** Experience a day, at most; 0 — none. */
  day_xp: number;
  points_per_xp: number;
};
/** game_finish(): the same and the experience this run gave. */
export type GameAnswer = GameState & { xp: number };

export const gameKey = (uid: string | null) => ["game", GAME, uid] as const;

export function useMyGame(enabled = true) {
  const uid = useAuth().user?.id ?? null;
  return useQuery({
    queryKey: gameKey(uid),
    enabled: enabled && !!uid,
    staleTime: 60_000,
    queryFn: () => rpc<GameState>("my_game", { p_game: GAME }),
  });
}

/** Seconds before asking again. The database takes a start that came up to a minute late. */
const AGAIN = [1.5, 3, 6, 12, 20];

/** Opens a run, the horse does not wait for it. The answer is the run's id. */
export async function startRun(): Promise<string> {
  for (const wait of AGAIN) {
    try {
      return await rpc<string>("game_start", { p_game: GAME });
    } catch (e) {
      if (refused(e)) throw e;
      await new Promise((go) => setTimeout(go, wait * 1000));
    }
  }
  return rpc<string>("game_start", { p_game: GAME });
}

export const finishRun = (run: string, r: Result) =>
  rpc<GameAnswer>("game_finish", {
    p_run: run,
    p_metres: r.metres,
    p_coins: r.coins,
    p_points: r.score,
    p_seconds: r.seconds,
  });

/** The database said no (not the network): asking again gives the same. */
export const refused = (e: unknown) => !!(e as { hint?: string | null } | null)?.hint;

const BEST = "tourricon:game-best";

/** The record of this browser: a guest's, and a traveller's until the account answers. */
export function browserBest(): number {
  try {
    return Number(window.localStorage.getItem(BEST)) || 0;
  } catch {
    return 0;
  }
}

export function keepBrowserBest(score: number) {
  try {
    if (score > browserBest()) window.localStorage.setItem(BEST, String(score));
  } catch {
    // A browser without storage: the record lives as long as the page.
  }
}

/** What the loader of /game gives its head: the languages the switch «game» is open to everyone in. */
export type GameLoaderData = { langs: readonly SiteLang[] };

export const loadGamePage = async (queryClient?: QueryClient): Promise<GameLoaderData> => ({
  langs: searchLangs(await loadSiteFlags(queryClient), "game"),
});

/** head() of /game: noindex while the switch is not open to everyone. */
export const gameHead = (lang: SiteLang, data: GameLoaderData | undefined) =>
  flaggedHead(lang, "game", "/game", data?.langs ?? []);
