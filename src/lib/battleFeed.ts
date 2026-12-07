/*
 * The battle «live» (docs/battle.md, «Лента и обгоны»): get_battle_feed() —
 * the season going on now, how many people are in the battle, the regions'
 * places, the last awards of the visible participants, the last overtakes and
 * where points were earned in the last 24 hours. No streams: the site asks
 * again every 45 seconds, and only while someone is looking.
 */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { BattleRegion } from "@/lib/battle";
import type { LeagueCode } from "@/lib/leagues";
import { isMissingFunction, rpc } from "@/lib/rpc";
import { useFlag } from "@/lib/siteFlags";
import type { LangText } from "@/lib/xp";

export type BattleFeedSeason = {
  id: string;
  names: LangText;
  starts_at: string;
  ends_at: string;
  status: "active";
};

export type BattleFeedRegion = {
  code: BattleRegion;
  points: number;
  place: number;
  participants: number;
};

/** An award of a visible participant. Hidden ones are not in the feed at all. */
export type BattleFeedEvent = {
  id: string;
  nick: string;
  league: LeagueCode;
  city: string | null;
  region: BattleRegion;
  points: number;
  at: string;
};

/** `region` overtook `passed` and stands at `place`. */
export type BattleOvertake = {
  id: number;
  region: BattleRegion;
  passed: BattleRegion;
  place: number;
  at: string;
};

export type BattleHot = { region: BattleRegion; points: number; at: string };

export type BattleFeedOpen = {
  open: true;
  /** The season going on now; null — none (then events, overtakes and hot are empty). */
  season: BattleFeedSeason | null;
  /** How many people are in the battle now (every region). */
  participants: number;
  /** The 9 regions in the order of their places in the season going on. */
  regions: BattleFeedRegion[];
  /** The last awards, newest first, up to 12. */
  events: BattleFeedEvent[];
  /** The last overtakes, newest first, up to 5. */
  overtakes: BattleOvertake[];
  /** Regions where points were earned in the last 24 hours, newest first. */
  hot: BattleHot[];
};

export type BattleFeed = BattleFeedOpen | { open: false };

export const CLOSED_FEED: BattleFeed = { open: false };

/** How often a live block asks again. */
export const BATTLE_FEED_INTERVAL_MS = 45_000;

/** One read; a missing function (the migration not applied yet) reads as closed. */
export async function fetchBattleFeed(): Promise<BattleFeed> {
  try {
    const data = await rpc<BattleFeed | null>("get_battle_feed");
    return data ?? CLOSED_FEED;
  } catch (error) {
    if (isMissingFunction(error)) return CLOSED_FEED;
    throw error;
  }
}

export const battleFeedKey = ["battle-feed"] as const;

/**
 * The feed, one query for every subscriber. A live one (the home block,
 * /battle) asks again every 45 s while `live` — its block is on screen in a
 * visible tab (useLive) — and once on the way back, if the answer is older
 * than that. A passive one (the header's tab) reads once and listens.
 * Nothing is asked while the flag «battle» is off.
 */
export function useBattleFeed(opts: { live?: boolean; enabled?: boolean } = {}) {
  const on = useFlag("battle");
  const polling = opts.live !== undefined;
  const live = opts.live ?? false;
  const q = useQuery({
    queryKey: battleFeedKey,
    queryFn: fetchBattleFeed,
    enabled: on && (opts.enabled ?? true),
    staleTime: polling ? BATTLE_FEED_INTERVAL_MS : 2 * BATTLE_FEED_INTERVAL_MS,
    refetchInterval: live ? BATTLE_FEED_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
    // The way back is this module's (below): one read, and only for a live block on screen.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
  // Back on screen or in a visible tab: one read at once if the answer is old.
  const { refetch, dataUpdatedAt, isFetching } = q;
  const was = useRef(live);
  useEffect(() => {
    const back = live && !was.current;
    was.current = live;
    if (!back || !on || isFetching || !dataUpdatedAt) return;
    if (Date.now() - dataUpdatedAt >= BATTLE_FEED_INTERVAL_MS) void refetch();
  }, [live, on, isFetching, dataUpdatedAt, refetch]);
  return q;
}

/** The feed with a season going on, or null. */
export function liveFeed(feed: BattleFeed | undefined):
  | (BattleFeedOpen & {
      season: BattleFeedSeason;
    })
  | null {
  return feed?.open && feed.season ? (feed as BattleFeedOpen & { season: BattleFeedSeason }) : null;
}

export type BattleNews = {
  /** Grows with every answer that brought something new: a key for one-shot animations. */
  tick: number;
  /** Events the last answer brought that the one before did not have, newest first. */
  events: BattleFeedEvent[];
  /** An overtake the last answer brought. */
  overtake: BattleOvertake | null;
};

const NO_NEWS: BattleNews = { tick: 0, events: [], overtake: null };

type Seen = { season: string; events: Set<string>; overtakes: Set<number> };
type NewsState = { feed: BattleFeed | undefined; seen: Seen | null; news: BattleNews };

function readNews(prev: NewsState, feed: BattleFeed | undefined): NewsState {
  const f = liveFeed(feed);
  if (!f) {
    return { feed, seen: null, news: { tick: prev.news.tick, events: [], overtake: null } };
  }
  const seen: Seen = {
    season: f.season.id,
    events: new Set(f.events.map((e) => e.id)),
    overtakes: new Set(f.overtakes.map((o) => o.id)),
  };
  const was = prev.seen;
  if (!was || was.season !== f.season.id) {
    return { feed, seen, news: { tick: prev.news.tick, events: [], overtake: null } };
  }
  const events = f.events.filter((e) => !was.events.has(e.id));
  const overtake = f.overtakes.find((o) => !was.overtakes.has(o.id)) ?? null;
  // What was seen once stays seen, even if an answer in between did not have it.
  for (const id of was.events) seen.events.add(id);
  for (const id of was.overtakes) seen.overtakes.add(id);
  const news =
    events.length > 0 || overtake ? { tick: prev.news.tick + 1, events, overtake } : prev.news;
  return { feed, seen, news };
}

/**
 * What an answer brought that the one before it did not have (by id). The
 * first answer is drawn as it is — no news, no «salute»; a new season starts
 * over. The news is worked out in the render that draws the answer (state
 * derived from the feed, not an effect): a new item is known as new in the
 * commit that puts it into the page, so it never stands a frame without its
 * entrance. It stays «new» until an answer brings the next news.
 */
export function useBattleNews(feed: BattleFeed | undefined): BattleNews {
  const [state, setState] = useState<NewsState>(() =>
    readNews({ feed: undefined, seen: null, news: NO_NEWS }, feed),
  );
  let now = state;
  if (now.feed !== feed) {
    now = readNews(state, feed);
    setState(now);
  }
  return now.news;
}

/** How fresh a region's last award is: rings while it is recent, a calm dot later. */
export type HotLevel = "now" | "recent" | "calm";

export function hotLevel(at: string, now = Date.now()): HotLevel {
  const age = now - Date.parse(at);
  if (age < 3_600_000) return "now";
  if (age < 6 * 3_600_000) return "recent";
  return "calm";
}
