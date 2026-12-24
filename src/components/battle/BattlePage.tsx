import { Link, useNavigate } from "@tanstack/react-router";
import { Clock3, Crown, MousePointerClick, Share2, Trophy, X, Zap } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { BattleArenaMap } from "@/components/battle/BattleArenaMap";
import { BattleCountdown } from "@/components/battle/BattleCountdown";
import { BattleEarn } from "@/components/battle/BattleEarn";
import { BattleFeedList } from "@/components/battle/BattleFeedList";
import { BattleIcon } from "@/components/battle/BattleIcon";
import { BattleMe } from "@/components/battle/BattleMe";
import { BattleRace } from "@/components/battle/BattleRace";
import { BattleTop } from "@/components/battle/BattleTop";
import { JoinBattleDialog } from "@/components/battle/JoinBattleDialog";
import { Odometer } from "@/components/battle/Odometer";
import { NotFoundPage } from "@/components/NotFoundPage";
import { secondaryBtn } from "@/components/social/ProfileActions";
import { ShareSheet } from "@/components/xp/ShareSheet";
import { put } from "@/components/xp/text";
import {
  count,
  formatNumberIn,
  localePath,
  pluralWord,
  routeTo,
  UNITS,
  useT,
  type SiteLang,
} from "@/i18n";
import { useLive, usePageVisible } from "@/hooks/use-live";
import { useAuth } from "@/lib/auth";
import {
  battleDate,
  daysLeft,
  regionName,
  regionNameFor,
  seasonName,
  useBattle,
  type Battle,
  type BattleOpen,
  type BattleRegion,
  type BattleRegionScore,
  type BattleSearch,
} from "@/lib/battle";
import { liveFeed, useBattleFeed, useBattleNews } from "@/lib/battleFeed";
import { useFlag } from "@/lib/siteFlags";
import { cn } from "@/lib/utils";
import { xpInviteUrl } from "@/lib/xp";
import { drawBattleImage, xpImageFile } from "@/lib/xpImage";

/** Where the page goes: a season, a region (undefined drops it). */
type Nav = { season?: string | undefined; region?: BattleRegion | undefined };

/** «Сейчас в батле» on /battle: the list and its place-holder share the grid. */
const FEED_GRID = "grid gap-2 sm:grid-cols-2 lg:grid-cols-4";
const FEED_ITEM = "max-sm:[&:nth-child(n+4)]:hidden";

const card = "rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5";

/**
 * «Батл областей» (docs/battle.md, spec 8.4): the dark hero with the season
 * and the countdown, the map (colour — the place, label — the points; a
 * region's card by the mouse or a tap), «Сейчас в батле», the race of regions,
 * my region, «Лучшие» (everyone or a region), «Как заработать очки», joining,
 * sharing and past seasons. One read of get_battle per view; a guest starts
 * from the server's read. The season going on is live: get_battle_feed is
 * asked every 45 s while a live part of the page is on screen in a visible tab
 * (src/lib/battleFeed.ts); a past season has no live parts.
 */
export function BattlePage({
  lang,
  search,
  initial,
}: {
  lang: SiteLang;
  search: BattleSearch;
  initial: Battle | undefined;
}) {
  const t = useT().battle;
  const on = useFlag("battle");
  const { user, profile, loading } = useAuth();
  const uid = user?.id ?? null;
  const season = search.season ?? null;
  const region = search.region ?? null;
  const q = useBattle(uid, season, region, initial, on && !loading);
  // While the session is read, the guest's view from the server stands in.
  const b = q.data ?? initial;
  const navigate = useNavigate();

  const go = (next: Nav) => {
    const params = new URLSearchParams();
    if (next.season) params.set("season", next.season);
    if (next.region) params.set("region", next.region);
    const qs = params.toString();
    void navigate({
      href: `${localePath(lang, "/battle")}${qs ? `?${qs}` : ""}`,
      resetScroll: false,
    });
  };

  if (!on) return <NotFoundPage />;
  if (!b) {
    return (
      <div className="container-page py-10 md:py-14">
        {q.isError ? (
          <div className={cn(card, "text-center")}>
            <p className="text-[15px] text-muted-foreground">{t.failed}</p>
            <button
              type="button"
              className={cn(secondaryBtn, "mt-3")}
              onClick={() => void q.refetch()}
            >
              {t.retry}
            </button>
          </div>
        ) : (
          <div className="h-[480px] animate-pulse rounded-[16px] bg-muted motion-reduce:animate-none" />
        )}
      </div>
    );
  }
  if (!b.open) {
    return (
      <div className="container-page py-10 md:py-14">
        <h1 className="h2-display text-foreground">{t.title}</h1>
        <p className="mt-3 text-[16px] text-muted-foreground" data-testid="battle-closed">
          {t.closed}
        </p>
      </div>
    );
  }
  return (
    <BattleView
      lang={lang}
      b={b}
      readAt={q.dataUpdatedAt}
      region={region}
      go={(next) => go({ season: season ?? undefined, region: region ?? undefined, ...next })}
      // «me» is known only from the person's own read, not the guest's.
      meKnown={!loading && (!uid || !!q.data)}
      signedIn={!!uid}
      nick={profile?.username ?? null}
    />
  );
}

function BattleView({
  lang,
  b,
  readAt,
  region,
  go,
  meKnown,
  signedIn,
  nick,
}: {
  lang: SiteLang;
  b: BattleOpen;
  /** When get_battle was read: a later answer of the feed moves the regions on. */
  readAt: number;
  region: BattleRegion | null;
  go: (next: Nav) => void;
  meKnown: boolean;
  signedIn: boolean;
  nick: string | null;
}) {
  const t = useT().battle;
  const [joinFor, setJoinFor] = useState<BattleRegion | null | false>(false);
  const [share, setShare] = useState(false);
  const [hovered, setHovered] = useState<BattleRegion | null>(null);
  const s = b.season;
  const finished = s?.status === "finished";
  const active = s?.status === "active";
  // A season of the past is only looked at. The latest one is not past: between
  // the seasons the page shows it, and joining ahead, the settings and leaving stay.
  const past = finished && s.id !== b.seasons[0]?.id;
  const me = meKnown ? b.me : null;
  const joined = me?.joined ? me : null;

  // The season going on is live; a past one (and an upcoming one) is not. Every
  // moving part is live by itself — the hero's head, the map with the feed, the
  // race, the call in «my region» — so what is scrolled away stands still. The
  // feed is asked while one of the parts it moves is on screen in a visible
  // tab: at the bottom of the page («Лучшие», «Как заработать») and in a hidden
  // tab nothing is asked; on the way back — one read at once if the answer is old.
  const pageVisible = usePageVisible();
  const head = useLive<HTMLDivElement>();
  const arena = useLive<HTMLDivElement>();
  const race = useLive<HTMLElement>();
  const mine = useLive<HTMLElement>();
  const live = head.live || arena.live || race.live;
  const feedQuery = useBattleFeed({ live: live && active, enabled: active });
  const liveNow = liveFeed(feedQuery.data);
  const feed = active && liveNow && liveNow.season.id === s.id ? liveNow : null;
  const news = useBattleNews(feed ?? undefined);
  const regions = useLiveRegions(b.regions, feed && feedQuery.dataUpdatedAt > readAt ? feed : null);

  const scored = regions.filter((r) => r.points > 0);
  const selected = region ? regions.find((r) => r.code === region) : undefined;
  const few = !finished && s ? regions.filter((r) => r.few) : [];
  const winner = finished && b.winner ? regions.find((r) => r.code === b.winner) : undefined;
  const first = scored.find((r) => r.place === 1);

  const pageUrl = `https://tourricon.com${localePath(lang, "/battle")}`;
  const myRegion = joined ? regions.find((r) => r.code === joined.region) : undefined;
  const shareText = myRegion
    ? put(t.shareText, "region", regionNameFor(myRegion, lang))
    : put(t.shareTextGuest, "season", s ? seasonName(s, lang) : t.title);
  const canPicture = !!(joined && myRegion && s && joined.region_place && nick);
  const files = canPicture
    ? async () => {
        const opts = {
          lang,
          regionCode: joined!.region,
          regionName: regionName(myRegion!, lang),
          place: joined!.region_place!,
          seasonName: seasonName(s!, lang),
          nick: nick!,
          // The QR invites (docs/xp.md, «Приглашения»); the link beside the picture is this page.
          inviteUrl: xpInviteUrl(nick),
        };
        const [story, post] = await Promise.all([
          drawBattleImage({ ...opts, format: "story" }),
          drawBattleImage({ ...opts, format: "post" }),
        ]);
        return [
          xpImageFile(story, "battle", joined!.region, "story"),
          xpImageFile(post, "battle", joined!.region, "post"),
        ];
      }
    : undefined;

  const canJoin = signedIn && me && !me.joined && !me.banned_until;
  const openJoin = (code: BattleRegion | null) => setJoinFor(code);
  const pick = (code: BattleRegion) => go({ region: code === region ? undefined : code });

  // The region's card: under the mouse, else the chosen one, else mine or the leader.
  const shown =
    (hovered ? regions.find((r) => r.code === hovered) : undefined) ??
    selected ??
    myRegion ??
    first;
  const people = feed ? feed.participants : regions.reduce((n, r) => n + r.participants, 0);
  const points = regions.reduce((n, r) => n + r.points, 0);

  // The call to join, wherever it stands: a guest signs in first.
  const callText = me && !me.joined && me.left_region ? t.join.rejoin : t.join.cta;
  const wantsCall = !past && meKnown && (!signedIn || !!canJoin);
  const call = (testid: string, className: string, body?: ReactNode) =>
    !signedIn ? (
      <Link
        to={routeTo(lang, "/login")}
        search={{ redirect: localePath(lang, "/battle") }}
        className={className}
        data-testid={testid}
      >
        {body ?? (
          <>
            <BattleIcon plain />
            {t.join.guest}
          </>
        )}
      </Link>
    ) : (
      <button
        type="button"
        className={className}
        onClick={() => openJoin(null)}
        data-testid={testid}
      >
        {body ?? (
          <>
            <BattleIcon plain />
            {callText}
          </>
        )}
      </button>
    );

  return (
    <div data-testid="battle-page" data-live={pageVisible ? "on" : "off"}>
      <section className="battle-arena" aria-label={t.title}>
        <div className="container-page pb-6 pt-6 md:pb-10 md:pt-10">
          <div
            ref={head.ref}
            className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:gap-10"
            data-testid="battle-hero"
          >
            <header className="flex min-w-0 flex-col gap-2.5">
              <div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1.5">
                {active ? (
                  <span className="battle-live-chip">
                    <i className="battle-dot" aria-hidden />
                    {t.live.badge}
                  </span>
                ) : null}
                <SeasonLine lang={lang} b={b} />
              </div>
              <h1 className="text-[32px] font-extrabold leading-[1.1] tracking-[-0.015em] text-white md:text-[48px]">
                {t.title}
              </h1>
              <p className="max-w-[620px] text-[14px] leading-relaxed text-arena-muted md:text-[15px]">
                {put(t.lead, "top", String(b.top_per_region))}
              </p>
              {b.seasons.length > 1 && (
                <label className="inline-flex items-center gap-2 text-[14px] text-arena-muted">
                  {t.seasonPicker}
                  <select
                    data-testid="battle-season-picker"
                    value={s?.id ?? ""}
                    onChange={(e) => go({ season: e.target.value, region: undefined })}
                    className="h-10 min-w-0 rounded-[10px] border border-white/20 bg-arena-2 px-3 text-[14px] font-semibold text-white"
                  >
                    {b.seasons.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.status === "active"
                          ? put(t.current, "season", seasonName(x, lang))
                          : seasonName(x, lang)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!past && (
                <div className="mt-1.5 flex flex-wrap gap-2.5" data-testid="battle-hero-actions">
                  {/*
                    The call's place is kept while it is not known who looks (the
                    session is being read): as wide as the longest of its texts,
                    a row of its own on a phone — the call comes into it and
                    nothing moves. Who has no call (a participant, a closed
                    access) gets «Поделиться» in the same place.
                  */}
                  <span
                    className={cn(
                      "battle-cta-slot max-sm:w-full",
                      !meKnown && "rounded-[12px] bg-white/[0.08]",
                    )}
                  >
                    {[t.join.guest, t.join.cta, t.join.rejoin].map((label) => (
                      <span
                        key={label}
                        aria-hidden
                        className="invisible flex h-12 items-center gap-2 whitespace-nowrap px-[22px] text-[15px] font-bold"
                      >
                        <i className="block h-5 w-5 flex-none" />
                        {label}
                      </span>
                    ))}
                    {wantsCall ? (
                      call("battle-hero-cta", "battle-cta w-full")
                    ) : meKnown ? (
                      <button
                        type="button"
                        className="battle-ghost w-full"
                        onClick={() => setShare(true)}
                        data-testid="battle-hero-share"
                      >
                        <Share2 aria-hidden className="h-4 w-4" />
                        {t.share}
                      </button>
                    ) : null}
                  </span>
                  <a href="#battle-earn" className="battle-ghost max-sm:w-full">
                    {t.live.howTo}
                  </a>
                </div>
              )}
            </header>

            <div className="flex min-w-0 flex-col gap-4 lg:items-end">
              {active ? (
                <div className="min-w-0 lg:flex lg:flex-col lg:items-end">
                  <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase leading-none tracking-[0.08em] text-arena-muted">
                    <Clock3 aria-hidden className="h-3.5 w-3.5" />
                    {t.live.untilEnd}
                  </p>
                  <BattleCountdown endsAt={s.ends_at} live={head.live} fill />
                </div>
              ) : null}
              <dl
                className="grid grid-cols-3 gap-4 text-left lg:text-right"
                data-testid="battle-stats"
              >
                <Stat
                  value={<Odometer text={formatNumberIn(lang, people)} />}
                  label={pluralWord(lang, people, UNITS.participant)}
                />
                <Stat
                  value={<Odometer text={formatNumberIn(lang, points)} />}
                  label={t.live.pointsTotal}
                />
                <Stat
                  value={
                    <span className="block truncate text-battle-gold">
                      {first ? t.short[first.code] : "—"}
                    </span>
                  }
                  label={t.live.leads}
                />
              </dl>
            </div>
          </div>

          <div ref={arena.ref} data-testid="battle-arena-live">
            <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-5">
              <div className="battle-pane min-w-0 p-2.5 sm:p-4">
                <BattleArenaMap
                  regions={regions}
                  hot={feed?.hot}
                  news={news}
                  live={!!feed}
                  selected={region ?? undefined}
                  highlight={joined?.region}
                  onSelect={pick}
                  onHover={setHovered}
                />
                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-arena-muted">
                  <span className="inline-flex items-center gap-2">
                    <i
                      aria-hidden
                      className="block h-2 w-14 rounded-full bg-[linear-gradient(90deg,var(--battle-map-hi),var(--battle-map-lo))]"
                    />
                    {t.live.legendPlaces}
                  </span>
                  {active ? (
                    <span className="inline-flex items-center gap-2">
                      <i aria-hidden className="block h-2 w-2 rounded-full bg-battle-gold" />
                      {t.live.legendHot}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="flex min-w-0 flex-col gap-2">
                <p className="hidden items-center gap-1.5 text-[12px] font-semibold text-arena-muted lg:flex">
                  <MousePointerClick aria-hidden className="h-3.5 w-3.5" />
                  {t.live.hover}
                </p>
                <p className="flex items-center gap-1.5 text-[12px] font-semibold text-arena-muted lg:hidden">
                  <MousePointerClick aria-hidden className="h-3.5 w-3.5" />
                  {t.live.tap}
                </p>
                {shown ? (
                  <RegionPanel
                    lang={lang}
                    r={shown}
                    regions={regions}
                    // Phones: the card comes with a tap, not before it.
                    className={shown === selected ? undefined : "hidden lg:block"}
                    onClose={shown === selected ? () => go({ region: undefined }) : undefined}
                    action={
                      !past && canJoin ? (
                        <button
                          type="button"
                          className="battle-ghost h-11 w-full whitespace-normal text-[14px] leading-tight"
                          onClick={() => openJoin(shown.code)}
                        >
                          {put(t.join.ctaFor, "region", regionNameFor(shown, lang))}
                        </button>
                      ) : null
                    }
                  />
                ) : null}
              </div>
            </div>

            {/*
            «Сейчас в батле» belongs to the season going on, and that is known
            from get_battle — with the page. Its place is kept from the first
            paint: the feed comes later (it is not read on the server) and
            stands in it, the race under the arena does not move. The box is as
            high as a full list: three rows on a phone, two by two, four in a row.
          */}
            {active ? (
              <div className="mt-6">
                <h2 className="flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-[0.1em] text-arena-aqua">
                  <i className="battle-dot" aria-hidden />
                  {t.live.now}
                </h2>
                <div className="mt-3 min-h-[178px] sm:min-h-[116px] lg:min-h-[54px]">
                  {feed ? (
                    <BattleFeedList
                      feed={feed}
                      news={news}
                      limit={4}
                      className={FEED_GRID}
                      itemClassName={FEED_ITEM}
                    />
                  ) : feedQuery.isPending ? (
                    <ul className={cn("battle-feed-ghost", FEED_GRID)} aria-hidden>
                      {[0, 1, 2, 3].map((i) => (
                        <li key={i} className={cn("battle-feed-item", FEED_ITEM)} />
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[14px] text-arena-muted">{t.live.quiet}</p>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <div className="container-page py-6 md:py-10">
        <div className="flex flex-col gap-6 md:gap-8">
          {winner && (
            <div
              className={cn(card, "flex items-center gap-3 border-primary/30")}
              data-testid="battle-winner"
            >
              <Trophy aria-hidden className="h-6 w-6 shrink-0 text-rating" />
              <div>
                <p className="text-[16px] font-bold text-foreground">
                  {put(t.winner, "region", regionName(winner, lang))}
                </p>
                <p className="text-[14px] text-muted-foreground">{t.past.top10}</p>
              </div>
            </div>
          )}

          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <section
              ref={race.ref}
              className={card}
              aria-labelledby="battle-regions-title"
              data-testid="battle-race"
            >
              <div className="flex items-start justify-between gap-3">
                <h2 id="battle-regions-title" className="text-[22px] font-bold text-foreground">
                  {t.live.race}
                </h2>
                {feed ? (
                  <span className="inline-flex h-7 shrink-0 items-center gap-2 rounded-full bg-[color-mix(in_oklch,var(--spark)_12%,var(--card))] px-3 text-[12px] font-bold text-spark-ink">
                    <i className="battle-dot" aria-hidden />
                    {t.live.liveNow}
                  </span>
                ) : null}
              </div>
              <p className="mt-1 max-w-[560px] text-[14px] text-muted-foreground">
                {put(t.live.raceLead, "top", String(b.top_per_region))}
              </p>
              <BattleRace
                lang={lang}
                regions={regions}
                mine={joined?.region ?? null}
                active={region}
                onPick={pick}
              />
              {scored.length === 0 && (
                <p className="mt-2 text-[14px] text-muted-foreground">{t.noPoints}</p>
              )}
            </section>

            <div className="flex min-w-0 flex-col gap-6">
              {!past && (
                <section
                  ref={mine.ref}
                  className={cn(
                    joined || !meKnown || (me && !me.joined && me.banned_until)
                      ? card
                      : "battle-arena overflow-hidden rounded-[16px] p-4 sm:p-5",
                  )}
                  data-testid="battle-me"
                >
                  {!meKnown ? (
                    <div className="h-16 animate-pulse rounded-[12px] bg-muted motion-reduce:animate-none" />
                  ) : joined && myRegion ? (
                    <BattleMe lang={lang} me={joined} region={myRegion} regions={regions} />
                  ) : me && !me.joined && me.banned_until ? (
                    <p className="text-[15px] text-muted-foreground">
                      {put(t.me.banned, "date", battleDate(lang, me.banned_until))}
                    </p>
                  ) : (
                    <div className="flex flex-col gap-3">
                      <h2 className="text-[22px] font-bold leading-tight text-white">
                        {t.live.meTitle}
                      </h2>
                      <p className="text-[14px] leading-relaxed text-arena-muted">
                        {t.join.guestText}
                      </p>
                      {!signedIn
                        ? call("battle-guest-cta", "battle-cta w-full", t.join.guest)
                        : call("battle-join", "battle-cta w-full", callText)}
                    </div>
                  )}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={
                        joined || !meKnown || (me && !me.joined && me.banned_until)
                          ? secondaryBtn
                          : "battle-ghost h-11 text-[14px]"
                      }
                      onClick={() => setShare(true)}
                      data-testid="battle-share"
                    >
                      <Share2 aria-hidden className="h-4 w-4" />
                      {t.share}
                    </button>
                  </div>
                </section>
              )}

              {few.length > 0 && (
                <section
                  className="rounded-[16px] border border-dashed border-[color-mix(in_oklch,var(--battle-gold)_80%,var(--foreground))] bg-[color-mix(in_oklch,var(--battle-gold)_12%,var(--card))] p-4 sm:p-5"
                  data-testid="battle-be-first"
                >
                  <h2 className="text-[16px] font-bold text-foreground">{t.beFirstTitle}</h2>
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {few.map((r) => (
                      <li key={r.code} className="max-w-full">
                        <button
                          type="button"
                          onClick={() => (canJoin ? openJoin(r.code) : go({ region: r.code }))}
                          className="press inline-flex min-h-9 max-w-full items-center rounded-full border border-border bg-card px-3 py-1.5 text-left text-[13px] font-semibold leading-tight text-foreground hover:bg-secondary"
                        >
                          {put(t.beFirst, "region", regionNameFor(r, lang))}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </div>

          <BattleTop
            lang={lang}
            b={b}
            region={region}
            myRegion={joined?.region ?? null}
            onRegion={(code) => go({ region: code ?? undefined })}
          />

          {!past && <BattleEarn />}
        </div>
      </div>

      {wantsCall ? (
        <StickyCall people={people} compact={!signedIn}>
          {signedIn
            ? call("battle-sticky-cta", "battle-cta w-full shadow-[0_10px_30px_oklch(0_0_0/0.3)]")
            : call(
                "battle-sticky-cta",
                "battle-cta shadow-[0_10px_30px_oklch(0_0_0/0.3)]",
                <>
                  <BattleIcon plain />
                  {t.join.cta}
                </>,
              )}
        </StickyCall>
      ) : null}

      {joinFor !== false && me && !me.joined && (
        <JoinBattleDialog
          lang={lang}
          open
          onOpenChange={(open) => !open && setJoinFor(false)}
          regions={regions}
          initialRegion={joinFor ?? me.left_region ?? null}
          hasNick={me.has_nick}
        />
      )}
      <ShareSheet
        open={share}
        onOpenChange={setShare}
        title={t.shareTitle}
        text={shareText}
        url={pageUrl}
        files={files}
        analytics={{ type: "battle" }}
      />
    </div>
  );
}

/**
 * The regions as the page shows them: get_battle's, moved on by a later
 * answer of the feed (points, places, participants) — so the race and the map
 * change between two reads of the page. Names, «few» and the rest stay.
 */
function useLiveRegions(
  regions: BattleRegionScore[],
  feed: {
    regions: { code: BattleRegion; points: number; place: number; participants: number }[];
  } | null,
): BattleRegionScore[] {
  if (!feed) return regions;
  const fresh = new Map(feed.regions.map((r) => [r.code, r]));
  return regions
    .map((r) => {
      const f = fresh.get(r.code);
      if (!f || (f.points === r.points && f.place === r.place && f.participants === r.participants))
        return r;
      return {
        ...r,
        points: f.points,
        place: f.place,
        participants: f.participants,
        avg: f.participants > 0 ? Math.round(f.points / f.participants) : 0,
      };
    })
    .sort((a, b) => a.place - b.place);
}

function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="min-w-0">
      <dd className="text-[20px] font-extrabold leading-tight text-white md:text-[24px]">
        {value}
      </dd>
      <dt className="truncate text-[11px] font-semibold leading-tight text-arena-muted md:text-[12px]">
        {label}
      </dt>
    </div>
  );
}

/**
 * Phones: «Выйти на батл» pinned to the bottom once the hero's own button has
 * scrolled away — above the tab bar and the home indicator
 * (--tabbar-offset, --safe-bottom: docs/app-shell.md). Signed in — across the
 * screen, and the helper (KochkorHelper) stands higher on this page so the two
 * never meet (html.has-battle-call → --kochkor-lift). A guest — `compact`: a
 * short button in the left corner, on one line with the helper in the right
 * one, above the card «Войти / Регистрация» (which sets --tabbar-offset).
 */
function StickyCall({
  people,
  compact,
  children,
}: {
  people: number;
  compact: boolean;
  children: ReactNode;
}) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (compact) return;
    const root = document.documentElement;
    root.classList.add("has-battle-call");
    return () => root.classList.remove("has-battle-call");
  }, [compact]);
  useEffect(() => {
    const hero = document.querySelector('[data-testid="battle-hero-actions"]');
    if (!hero || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setAway(!e?.isIntersecting));
    io.observe(hero);
    return () => io.disconnect();
  }, []);
  return (
    <div
      className="battle-sticky md:hidden"
      data-compact={compact ? "" : undefined}
      data-hidden={away ? undefined : ""}
      data-people={people}
    >
      {children}
    </div>
  );
}
function SeasonLine({ lang, b }: { lang: SiteLang; b: BattleOpen }) {
  const t = useT().battle;
  const s = b.season;
  let text: ReactNode;
  if (!s) {
    text = b.next
      ? put(
          put(t.upcoming, "season", seasonName(b.next, lang)),
          "date",
          battleDate(lang, b.next.starts_at),
        )
      : t.noSeason;
  } else if (s.status === "upcoming") {
    text = put(
      put(t.upcoming, "season", seasonName(s, lang)),
      "date",
      battleDate(lang, s.starts_at),
    );
  } else if (s.status === "finished") {
    text = `${put(t.season, "season", seasonName(s, lang))} · ${t.finished}`;
  } else {
    const days = daysLeft(s.ends_at);
    text = `${put(t.season, "season", seasonName(s, lang))} · ${
      days < 1 ? t.lastDay : put(t.left, "days", count(lang, days, UNITS.day))
    }`;
  }
  return (
    // Plain text on the arena itself (no chip): e2e reads its contrast against the surface under it.
    <p
      className="text-[15px] font-semibold leading-snug text-arena-text"
      data-testid="battle-season"
    >
      {text}
    </p>
  );
}

function RegionPanel({
  lang,
  r,
  regions,
  onClose,
  action,
  className,
}: {
  lang: SiteLang;
  r: BattleRegionScore;
  regions: BattleRegionScore[];
  /** The chosen region can be let go. */
  onClose?: (() => void) | undefined;
  action: ReactNode;
  className?: string | undefined;
}) {
  const t = useT().battle;
  const scored = r.points > 0;
  const above = scored
    ? regions.filter((x) => x.place < r.place && x.points > 0).at(-1)
    : undefined;
  const below = scored ? regions.find((x) => x.place > r.place && x.points > 0) : undefined;
  const gap = above
    ? put(
        put(t.live.toNext, "place", String(above.place)),
        "points",
        count(lang, Math.max(0, above.points - r.points), UNITS.point),
      )
    : below
      ? put(
          put(t.live.ahead, "place", String(below.place)),
          "points",
          count(lang, r.points - below.points, UNITS.point),
        )
      : null;
  return (
    <section
      className={cn("battle-pane relative p-4", className)}
      data-testid="battle-region-panel"
      aria-live="polite"
    >
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label={t.region.close}
          className="press absolute right-1.5 top-1.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-arena-muted hover:bg-white/10 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
      ) : scored && r.place === 1 ? (
        <Crown
          aria-hidden
          className="absolute right-4 top-4 h-5 w-5 fill-current text-battle-gold"
        />
      ) : null}
      <h2 className="pr-10 text-[18px] font-bold leading-tight text-white">
        {regionName(r, lang)}
      </h2>
      <p className="mt-0.5 min-h-5 text-[13px] text-arena-muted">
        {scored ? put(t.region.place, "place", String(r.place)) : t.noPoints}
      </p>
      <dl className="mt-3 grid grid-cols-3 gap-2">
        {(
          [
            [formatNumberIn(lang, r.points), pluralWord(lang, r.points, UNITS.point)],
            [
              formatNumberIn(lang, r.participants),
              pluralWord(lang, r.participants, UNITS.participant),
            ],
            [formatNumberIn(lang, r.avg), put(t.avg, "points", "").trim()],
          ] as const
        ).map(([value, label], i) => (
          <div key={i} className="min-w-0 rounded-[12px] bg-white/[0.07] px-2.5 py-2">
            <dd className="truncate text-[18px] font-extrabold tabular-nums leading-tight text-white">
              {value}
            </dd>
            <dt className="truncate text-[11px] leading-tight text-arena-muted">{label}</dt>
          </div>
        ))}
      </dl>
      <p className="mt-3 flex min-h-5 items-center gap-1.5 text-[13px] text-arena-text">
        {gap ? (
          <>
            <Zap aria-hidden className="h-3.5 w-3.5 shrink-0 fill-current text-spark" />
            {gap}
          </>
        ) : null}
      </p>
      {r.few && (
        <p className="mt-1 text-[13px] font-semibold text-battle-gold">
          {put(t.beFirst, "region", regionNameFor(r, lang))}
        </p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </section>
  );
}
