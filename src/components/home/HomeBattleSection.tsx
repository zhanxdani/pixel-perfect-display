import { ArrowRight, Clock3 } from "lucide-react";
import { BattleArenaMap } from "@/components/battle/BattleArenaMap";
import { BattleCountdown } from "@/components/battle/BattleCountdown";
import { BattleFeedList, BattleOvertakeLine } from "@/components/battle/BattleFeedList";
import { BattleIcon } from "@/components/battle/BattleIcon";
import { BattlePodium } from "@/components/battle/BattlePodium";
import { put } from "@/components/xp/text";
import { count, localePath, UNITS, useLang, useT } from "@/i18n";
import { useLive } from "@/hooks/use-live";
import { useAuth } from "@/lib/auth";
import { seasonName, useBattle, type BattleRegion } from "@/lib/battle";
import { liveFeed, useBattleFeed, useBattleNews, type BattleFeedRegion } from "@/lib/battleFeed";
import { useFlag } from "@/lib/siteFlags";
import { cn } from "@/lib/utils";

const NO_REGIONS: BattleFeedRegion[] = [];

/**
 * The battle on the home page, right under the first screen (docs/battle.md,
 * «Блок на главной»; the flag «battle»): the live map with pulses where points
 * are being earned, the line «обогнал», the three best regions, the countdown
 * to the season's end and «Выйти на батл» → /battle. A participant sees «Ты за
 * Нарын · 4-е место · до 3-го места 1 240 очков» in place of the invitation:
 * the place of his region and how far the region above is (the leader — how
 * far the second is behind).
 *
 * The server draws the block without the feed and without knowing who is
 * signed in, so every part has its own fixed box — the title, the two lines
 * under it, the countdown, the map (its ratio), the podium, the three rows of
 * the feed, the line «обогнал», the button — and what comes later is put into
 * those boxes: nothing under the block moves (CLS 0).
 *
 * One reader of get_battle_feed with the header (useBattleFeed), polled while
 * the block is on screen in a visible tab; off screen its animations and its
 * clock stand still (useLive).
 */
export function HomeBattleSection() {
  const on = useFlag("battle");
  const lang = useLang();
  const t = useT().battle;
  const { user } = useAuth();
  const { ref, live } = useLive<HTMLElement>();
  const q = useBattleFeed({ live });
  const feed = liveFeed(q.data);
  const news = useBattleNews(q.data);
  // My region: the same read as the card «Мой опыт» makes (one cache for both).
  const battle = useBattle(user?.id ?? null, null, null, undefined, on && !!user).data;
  const me = battle?.open && battle.me?.joined ? battle.me : null;
  if (!on) return null;

  const regions = feed?.regions ?? NO_REGIONS;
  // A participant between seasons is still «Ты за Нарын», without a place.
  const mine = me ? standing(regions, me.region) : null;
  const href = localePath(lang, "/battle");
  const lastOvertake = feed?.overtakes[0] ?? null;

  return (
    <section
      ref={ref}
      className="container-page pt-4 md:pt-6"
      data-testid="home-battle"
      aria-labelledby="home-battle-title"
    >
      <div className="battle-arena overflow-hidden rounded-[20px] p-4 sm:p-6 lg:rounded-[24px] lg:p-8">
        <div className="flex h-7 items-center gap-2">
          {feed ? (
            <>
              <span className="battle-live-chip">
                <i className="battle-dot" aria-hidden />
                {t.live.badge}
              </span>
              <span className="truncate text-[13px] font-semibold text-arena-muted">
                {put(t.season, "season", seasonName(feed.season, lang))}
              </span>
            </>
          ) : null}
        </div>

        <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:gap-8">
          <div className="min-w-0">
            <h2
              id="home-battle-title"
              className="truncate text-[28px] font-extrabold leading-[34px] tracking-[-0.01em] text-white lg:text-[36px] lg:leading-[42px]"
            >
              {t.title}
            </h2>
            {/* Two lines, whoever looks: the invitation, or the participant's place. */}
            <div className="mt-1.5 h-[66px] overflow-hidden sm:h-[44px]">
              {mine ? (
                <div data-testid="home-battle-me">
                  <p className="truncate text-[16px] font-bold leading-[22px] text-white">
                    {put(t.live.youFor, "region", t.short[mine.code])}
                    {mine.place ? ` · ${put(t.region.place, "place", String(mine.place))}` : ""}
                  </p>
                  <p className="line-clamp-2 text-[14px] leading-[22px] text-arena-muted sm:line-clamp-1">
                    {[
                      mine.gap
                        ? put(
                            put(
                              mine.gap.ahead ? t.live.ahead : t.live.toNext,
                              "place",
                              String(mine.gap.place),
                            ),
                            "points",
                            count(lang, mine.gap.points, UNITS.point),
                          )
                        : null,
                      me && me.points > 0
                        ? put(t.live.mine, "points", count(lang, me.points, UNITS.point))
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              ) : (
                <p className="line-clamp-3 max-w-[620px] text-[14px] leading-[22px] text-arena-muted sm:line-clamp-2 sm:text-[15px]">
                  {q.data?.open && !feed ? t.live.between : t.live.lead}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between lg:justify-end lg:gap-5">
            <div className={cn("min-w-0", !feed && "opacity-40")}>
              <p className="mb-2 flex h-4 items-center gap-1.5 text-[11px] font-bold uppercase leading-none tracking-[0.08em] text-arena-muted">
                <Clock3 aria-hidden className="h-3.5 w-3.5" />
                {t.live.untilEnd}
              </p>
              <BattleCountdown
                endsAt={feed?.season.ends_at ?? ""}
                live={live && !!feed}
                size="sm"
                fill
              />
            </div>
            <a
              href={href}
              data-testid="home-battle-cta"
              className={cn(
                "w-full sm:w-auto sm:min-w-[190px]",
                mine ? "battle-ghost" : "battle-cta",
              )}
            >
              <Cta joined={!!mine} />
            </a>
          </div>
        </div>

        <div className="mt-4 grid gap-4 lg:mt-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-5">
          <div className="battle-pane flex min-w-0 flex-col justify-between gap-2 p-2.5 sm:p-4">
            <BattleArenaMap
              regions={regions}
              hot={feed?.hot}
              news={news}
              live={!!feed}
              highlight={mine?.code}
            />
            <BattleOvertakeLine
              overtake={lastOvertake}
              isNew={!!lastOvertake && news.overtake?.id === lastOvertake.id}
            />
          </div>

          <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
            <div className="battle-pane px-3 pb-3 pt-3 sm:px-4">
              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-arena-aqua">
                {t.live.podium}
              </p>
              <BattlePodium regions={regions} className="mt-1" />
            </div>
            {/* The awards' feed: from 640 px; phones keep the map, «обогнал» and the podium. */}
            <div className="battle-pane hidden px-3 pb-3 pt-3 sm:block sm:px-4 lg:flex-1">
              <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.08em] text-arena-aqua">
                <i className="battle-dot" aria-hidden />
                {t.live.now}
              </p>
              <div className="mt-2 h-[116px] overflow-hidden lg:h-[178px]">
                {feed ? (
                  <BattleFeedList
                    feed={feed}
                    news={news}
                    limit={3}
                    overtakes={false}
                    className="flex flex-col gap-2"
                  />
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Cta({ joined }: { joined: boolean }) {
  const t = useT().battle;
  return joined ? (
    <>
      {t.live.open}
      <ArrowRight aria-hidden className="h-4 w-4" />
    </>
  ) : (
    <>
      <BattleIcon plain />
      {t.join.cta}
    </>
  );
}

/**
 * A region's standing among the regions: its place and the gap — to the region
 * above, or, for the leader, to the second. Without points — no place and no
 * gap: «Ты за Нарын» and the person's own points, if any.
 */
function standing(
  regions: BattleFeedRegion[],
  code: BattleRegion,
): {
  code: BattleRegion;
  place: number | null;
  gap: { place: number; points: number; ahead: boolean } | null;
} {
  const r = regions.find((x) => x.code === code);
  // No points — no place and no gap: «до 3-го места 0 очков» says nothing.
  if (!r || r.points <= 0) return { code, place: null, gap: null };
  const above = regions.filter((x) => x.place < r.place).at(-1);
  const below = regions.find((x) => x.place > r.place);
  if (above) {
    // Level on points with the region above (the tie is broken by the server): no gap to name.
    const points = above.points - r.points;
    return {
      code,
      place: r.place,
      gap: points > 0 ? { place: above.place, points, ahead: false } : null,
    };
  }
  return {
    code,
    place: r.place,
    gap: below ? { place: below.place, points: r.points - below.points, ahead: true } : null,
  };
}
