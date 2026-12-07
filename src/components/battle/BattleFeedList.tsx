import { Zap } from "lucide-react";
import { useRef } from "react";
import { PersonAvatar } from "@/components/social/SocialBits";
import { LeagueAvatarFrame } from "@/components/xp/LeagueAvatarFrame";
import { put } from "@/components/xp/text";
import { formatNumberIn, useLang, useT, type Dict, type SiteLang } from "@/i18n";
import { useFlip } from "@/hooks/use-flip";
import type { BattleFeedEvent, BattleFeedOpen, BattleNews, BattleOvertake } from "@/lib/battleFeed";
import { BATTLE_REGION_NAMES } from "@/lib/battleMap";
import { cn } from "@/lib/utils";

type Live = Dict["battle"]["live"];

/** «только что», «4 мин назад», «2 ч назад», «3 дн назад». */
export function battleAgo(t: Live, iso: string, now = Date.now()): string {
  const min = Math.floor((now - Date.parse(iso)) / 60_000);
  if (min < 1) return t.justNow;
  if (min < 60) return put(t.minAgo, "n", String(min));
  if (min < 1440) return put(t.hourAgo, "n", String(Math.floor(min / 60)));
  return put(t.dayAgo, "n", String(Math.floor(min / 1440)));
}

/** «Иссык-Куль обогнал Чуй» — the regions' short names. */
export function overtakeText(t: Dict["battle"], o: BattleOvertake): string {
  return put(put(t.live.overtook, "a", t.short[o.region]), "b", t.short[o.passed]);
}

type Item =
  | { kind: "event"; key: string; at: string; event: BattleFeedEvent }
  | { kind: "overtake"; key: string; at: string; overtake: BattleOvertake };

/**
 * What the list shows, newest first. People come first: among `limit` items
 * there is one overtake at most — the newest — while there are awards to fill
 * the rest; only a feed short of awards shows more, and never two overtakes of
 * one moment (one jump of a region is one piece of news).
 */
function feedItems(feed: BattleFeedOpen, limit: number, withOvertakes: boolean): Item[] {
  const byTime = (a: Item, b: Item) => Date.parse(b.at) - Date.parse(a.at);
  const events: Item[] = feed.events.map((e) => ({
    kind: "event",
    key: `e${e.id}`,
    at: e.at,
    event: e,
  }));
  if (!withOvertakes) return events.sort(byTime).slice(0, limit);
  const moments = new Set<string>();
  const overtakes: Item[] = [];
  for (const o of [...feed.overtakes].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    if (moments.has(o.at)) continue;
    moments.add(o.at);
    overtakes.push({ kind: "overtake", key: `o${o.id}`, at: o.at, overtake: o });
  }
  const shown = Math.max(Math.min(1, limit), limit - events.length);
  const newest = overtakes.slice(0, shown);
  return [...events, ...newest].sort(byTime).slice(0, limit);
}

/**
 * «Сейчас в батле»: the last awards of the visible participants and the last
 * overtakes, newest first — only what get_battle_feed gives (a nick, a league,
 * a town the person shows, a region, points, a moment). An item a poll brought
 * slides in and the rest move down by FLIP; the first answer is drawn as it is.
 */
export function BattleFeedList({
  feed,
  news,
  limit,
  overtakes = true,
  className,
  itemClassName,
}: {
  feed: BattleFeedOpen;
  news: BattleNews;
  limit: number;
  /** With the overtakes among the awards. */
  overtakes?: boolean;
  className?: string | undefined;
  itemClassName?: string | undefined;
}) {
  const lang = useLang();
  const t = useT().battle;
  const ref = useRef<HTMLUListElement>(null);
  const items = feedItems(feed, limit, overtakes);
  useFlip(ref, items.map((i) => i.key).join(","), 550);

  const fresh = new Set([
    ...news.events.map((e) => `e${e.id}`),
    ...(news.overtake ? [`o${news.overtake.id}`] : []),
  ]);

  if (items.length === 0) {
    return (
      <p className={cn("text-[14px] text-arena-muted", className)} data-testid="battle-feed">
        {t.live.quiet}
      </p>
    );
  }
  return (
    <ul ref={ref} className={className} data-testid="battle-feed" aria-label={t.live.now}>
      {items.map((item) => (
        <li
          key={item.key}
          data-flip={item.key}
          data-new={fresh.has(item.key) || undefined}
          data-testid={item.kind === "event" ? "battle-feed-item" : "battle-feed-overtake"}
          className={cn(
            "battle-feed-item",
            item.kind === "overtake" && "battle-overtake",
            itemClassName,
          )}
        >
          {item.kind === "event" ? (
            <EventRow lang={lang} t={t} e={item.event} />
          ) : (
            <OvertakeRow t={t} o={item.overtake} />
          )}
        </li>
      ))}
    </ul>
  );
}

function EventRow({ lang, t, e }: { lang: SiteLang; t: Dict["battle"]; e: BattleFeedEvent }) {
  const region = t.short[e.region];
  // «Бишкек · Бишкек»: a city that is the region's own name is said once.
  const city = e.city && e.city.trim().toLowerCase() !== region.toLowerCase() ? e.city : null;
  const sub = [city, region, battleAgo(t.live, e.at)].filter(Boolean).join(" · ");
  return (
    <>
      <span className="grid h-9 w-9 place-items-center">
        <LeagueAvatarFrame league={e.league} size={28}>
          <PersonAvatar person={{ username: e.nick }} textClassName="text-[12px]" oneLetter />
        </LeagueAvatarFrame>
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[14px] font-bold leading-snug text-arena-text">
          @{e.nick}
        </span>
        <span
          className="block truncate text-[12px] leading-snug text-arena-muted"
          title={BATTLE_REGION_NAMES[e.region][lang]}
        >
          {sub}
        </span>
      </span>
      <span className="whitespace-nowrap text-[14px] font-extrabold tabular-nums text-battle-gold">
        +{formatNumberIn(lang, e.points)}
      </span>
    </>
  );
}

function OvertakeRow({ t, o }: { t: Dict["battle"]; o: BattleOvertake }) {
  return (
    <>
      <span className="grid h-9 w-9 place-items-center rounded-full bg-spark text-spark-foreground">
        <Zap aria-hidden className="h-4 w-4 fill-current" />
      </span>
      <span className="col-span-2 min-w-0">
        <span className="block truncate text-[14px] font-bold leading-snug text-arena-text">
          {overtakeText(t, o)}
        </span>
        <span className="block truncate text-[12px] leading-snug text-spark-soft">
          {put(t.region.place, "place", String(o.place))} · {battleAgo(t.live, o.at)}
        </span>
      </span>
    </>
  );
}

/**
 * The line «обогнал»: the season's last overtake, one line. It stays until
 * the next one; nothing yet — the line is empty and keeps its height.
 */
export function BattleOvertakeLine({
  overtake,
  isNew,
  className,
}: {
  overtake: BattleOvertake | null;
  /** A poll has just brought it: it slides in once. */
  isNew?: boolean;
  className?: string | undefined;
}) {
  const t = useT().battle;
  return (
    <div className={cn("flex min-h-10 items-center", className)} aria-live="polite">
      {overtake ? (
        <p
          key={overtake.id}
          data-testid="battle-overtake"
          data-new={isNew || undefined}
          className="battle-feed-item battle-overtake !flex !min-h-10 w-full items-center gap-2.5 !rounded-full !py-1 !pl-1.5 !pr-4"
        >
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-spark text-spark-foreground">
            <Zap aria-hidden className="h-3.5 w-3.5 fill-current" />
          </span>
          <span className="min-w-0 flex-1 truncate text-[14px] font-bold text-arena-text max-[360px]:text-[13px]">
            {overtakeText(t, overtake)}
          </span>
          <span className="shrink-0 whitespace-nowrap text-[12px] font-semibold text-spark-soft max-[420px]:hidden">
            {battleAgo(t.live, overtake.at)}
          </span>
        </p>
      ) : null}
    </div>
  );
}
