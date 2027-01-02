import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { Result } from "@/components/game/engine/game";
import type { OtaraResult } from "@/components/game/otara/scene";
import type { SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { flaggedHead } from "@/lib/pageSeo";
import { rpc } from "@/lib/rpc";
import { loadSiteFlags, searchLangs } from "@/lib/siteFlags";

/*
 * The games (docs/game.md) and the account: a run begins with game_start and
 * ends with game_finish or game_finish_otara, which check its figures and turn
 * the points into experience up to the day's limit, one for both games
 * (supabase/migrations/20270103100000_cc_game.sql, 20270104100000_cc_game_otara.sql).
 */

/** «Галоп по джайлоо» and «Отара». */
export type GameId = "jailoo" | "otara";
export const GAME_PATHS = { jailoo: "/game", otara: "/game/otara" } as const;

/** my_game(): the record of the game and the day of both, which begins in Bishkek at midnight. */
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

export const gameKey = (game: GameId, uid: string | null) => ["game", game, uid] as const;

export function useMyGame(game: GameId, enabled = true) {
  const uid = useAuth().user?.id ?? null;
  return useQuery({
    queryKey: gameKey(game, uid),
    enabled: enabled && !!uid,
    staleTime: 60_000,
    queryFn: () => rpc<GameState>("my_game", { p_game: game }),
  });
}

/** Seconds before asking again. The database takes a start that came up to a minute late. */
const AGAIN = [1.5, 3, 6, 12, 20];

/** Opens a run, the horse does not wait for it. The answer is the run's id. */
export async function startRun(game: GameId): Promise<string> {
  for (const wait of AGAIN) {
    try {
      return await rpc<string>("game_start", { p_game: game });
    } catch (e) {
      if (refused(e)) throw e;
      await new Promise((go) => setTimeout(go, wait * 1000));
    }
  }
  return rpc<string>("game_start", { p_game: game });
}

export const finishRun = (run: string, r: Result) =>
  rpc<GameAnswer>("game_finish", {
    p_run: run,
    p_metres: r.metres,
    p_coins: r.coins,
    p_points: r.score,
    p_seconds: r.seconds,
  });

export const finishOtara = (run: string, r: OtaraResult) =>
  rpc<GameAnswer>("game_finish_otara", {
    p_run: run,
    p_sheep: r.best,
    p_taken: r.taken,
    p_place: r.place,
    p_points: r.score,
    p_seconds: r.seconds,
  });

/** The database said no (not the network): asking again gives the same. */
export const refused = (e: unknown) => !!(e as { hint?: string | null } | null)?.hint;

const BEST = {
  jailoo: "tourricon:game-best",
  otara: "tourricon:game-best-otara",
} as const satisfies Record<GameId, string>;

/** The record of this browser: a guest's, and a traveller's until the account answers. */
export function browserBest(game: GameId): number {
  try {
    return Number(window.localStorage.getItem(BEST[game])) || 0;
  } catch {
    return 0;
  }
}

export function keepBrowserBest(game: GameId, score: number) {
  try {
    if (score > browserBest(game)) window.localStorage.setItem(BEST[game], String(score));
  } catch {
    // A browser without storage: the record lives as long as the page.
  }
}

/** What the loader of a game's page gives its head: the languages the switch «game» is open to everyone in. */
export type GameLoaderData = { langs: readonly SiteLang[] };

export const loadGamePage = async (queryClient?: QueryClient): Promise<GameLoaderData> => ({
  langs: searchLangs(await loadSiteFlags(queryClient), "game"),
});

/** head() of a game's page: noindex while the switch is not open to everyone. */
export const gameHead = (
  lang: SiteLang,
  data: GameLoaderData | undefined,
  game: GameId = "jailoo",
) => flaggedHead(lang, game === "otara" ? "otara" : "game", GAME_PATHS[game], data?.langs ?? []);
