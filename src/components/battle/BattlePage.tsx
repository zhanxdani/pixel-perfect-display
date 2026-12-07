import { Link, useNavigate } from "@tanstack/react-router";
import { Share2, Swords, Trophy, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { BattleEarn } from "@/components/battle/BattleEarn";
import { BattleMe } from "@/components/battle/BattleMe";
import { BattleTop } from "@/components/battle/BattleTop";
import { JoinBattleDialog } from "@/components/battle/JoinBattleDialog";
import { KyrgyzstanMap } from "@/components/battle/KyrgyzstanMap";
import { NotFoundPage } from "@/components/NotFoundPage";
import { primaryBtn, secondaryBtn } from "@/components/social/ProfileActions";
import { ShareSheet } from "@/components/xp/ShareSheet";
import { put } from "@/components/xp/text";
import { count, formatNumberIn, localePath, routeTo, UNITS, useT, type SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import {
  battleDate,
  daysLeft,
  regionName,
  regionNameFor,
  seasonName,
  shortPoints,
  useBattle,
  type Battle,
  type BattleOpen,
  type BattleRegion,
  type BattleRegionScore,
  type BattleSearch,
} from "@/lib/battle";
import { useFlag } from "@/lib/siteFlags";
import { cn } from "@/lib/utils";
import { drawBattleImage, xpImageFile } from "@/lib/xpImage";

/** Where the page goes: a season, a region (undefined drops it). */
type Nav = { season?: string | undefined; region?: BattleRegion | undefined };

/**
 * The fill of a region by its place: the first in the brand's colour, the
 * last close to the plain map. Regions without points keep the plain fill.
 */
function placeFill(place: number, of: number): string {
  const pct = Math.round(100 - ((place - 1) / Math.max(1, of - 1)) * 80);
  return `color-mix(in oklch, var(--color-primary) ${pct}%, var(--color-secondary))`;
}

const card = "rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5";

/**
 * «Батл областей» (docs/battle.md, spec 8.4): the season, the map (colour —
 * the place, label — the points), the regions' ranking, my region, «Лучшие»
 * (everyone or a region), joining, sharing and past seasons. One read of
 * get_battle per view; a guest starts from the server's read.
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
          <div className="mx-auto h-[480px] max-w-5xl animate-pulse rounded-[16px] bg-muted" />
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
  region,
  go,
  meKnown,
  signedIn,
  nick,
}: {
  lang: SiteLang;
  b: BattleOpen;
  region: BattleRegion | null;
  go: (next: Nav) => void;
  meKnown: boolean;
  signedIn: boolean;
  nick: string | null;
}) {
  const t = useT().battle;
  const [joinFor, setJoinFor] = useState<BattleRegion | null | false>(false);
  const [share, setShare] = useState(false);
  const s = b.season;
  const finished = s?.status === "finished";
  const me = meKnown ? b.me : null;
  const joined = me?.joined ? me : null;
  const scored = b.regions.filter((r) => r.points > 0);
  const selected = region ? b.regions.find((r) => r.code === region) : undefined;

  const fills: Partial<Record<BattleRegion, string>> = {};
  const labels: Partial<Record<BattleRegion, string>> = {};
  for (const r of b.regions) {
    if (r.points > 0) {
      fills[r.code] = placeFill(r.place, b.regions.length);
      labels[r.code] = shortPoints(lang, r.points, t.kilo);
    }
  }
  const few = !finished && s ? b.regions.filter((r) => r.few) : [];
  const winner = finished && b.winner ? b.regions.find((r) => r.code === b.winner) : undefined;

  const pageUrl = `https://tourricon.com${localePath(lang, "/battle")}`;
  const myRegion = joined ? b.regions.find((r) => r.code === joined.region) : undefined;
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
          inviteUrl: pageUrl,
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

  return (
    <div className="container-page py-8 md:py-12" data-testid="battle-page">
      <div className="mx-auto flex max-w-5xl flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="h2-display flex items-center gap-2 text-foreground">
            <Swords aria-hidden className="h-7 w-7 shrink-0 text-primary" />
            {t.title}
          </h1>
          <SeasonLine lang={lang} b={b} />
          <p className="max-w-[680px] text-[15px] text-muted-foreground">
            {put(t.lead, "top", String(b.top_per_region))}
          </p>
          {b.seasons.length > 1 && (
            <label className="mt-1 inline-flex items-center gap-2 text-[14px] text-muted-foreground">
              {t.seasonPicker}
              <select
                data-testid="battle-season-picker"
                value={s?.id ?? ""}
                onChange={(e) => go({ season: e.target.value, region: undefined })}
                className="h-10 rounded-[10px] border border-input bg-card px-3 text-[14px] font-semibold text-foreground"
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
        </header>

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

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <section className={card} aria-label={t.title}>
            <KyrgyzstanMap
              fills={fills}
              labels={labels}
              selected={region ?? undefined}
              highlight={joined?.region}
              onSelect={(code) => go({ region: code === region ? undefined : code })}
              className="mx-auto"
            />
            {few.length > 0 && (
              <div className="mt-3" data-testid="battle-be-first">
                <p className="text-[13px] font-semibold text-muted-foreground">{t.beFirstTitle}</p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {few.map((r) => (
                    <li key={r.code}>
                      <button
                        type="button"
                        onClick={() => (canJoin ? openJoin(r.code) : go({ region: r.code }))}
                        className="press inline-flex min-h-9 items-center rounded-full border border-dashed border-primary/50 px-3 text-[13px] font-semibold text-primary hover:bg-secondary"
                      >
                        {put(t.beFirst, "region", regionNameFor(r, lang))}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className={card} aria-labelledby="battle-regions-title">
            <h2 id="battle-regions-title" className="text-[18px] font-bold text-foreground">
              {t.regions}
            </h2>
            <ol className="mt-3 flex flex-col" data-testid="battle-regions">
              {b.regions.map((r) => (
                <RegionRow
                  key={r.code}
                  lang={lang}
                  r={r}
                  mine={joined?.region === r.code}
                  active={region === r.code}
                  onClick={() => go({ region: r.code === region ? undefined : r.code })}
                />
              ))}
            </ol>
            {scored.length === 0 && (
              <p className="mt-2 text-[14px] text-muted-foreground">{t.noPoints}</p>
            )}
          </section>
        </div>

        {selected && (
          <RegionPanel
            lang={lang}
            r={selected}
            onClose={() => go({ region: undefined })}
            action={
              !finished && canJoin ? (
                <button
                  type="button"
                  className={primaryBtn}
                  onClick={() => openJoin(selected.code)}
                >
                  {put(t.join.ctaFor, "region", regionNameFor(selected, lang))}
                </button>
              ) : null
            }
          />
        )}

        {!finished && (
          <section className={card} data-testid="battle-me">
            {!meKnown ? (
              <div className="h-16 animate-pulse rounded-[12px] bg-muted" />
            ) : !signedIn ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[15px] text-muted-foreground">{t.join.guestText}</p>
                <Link
                  to={routeTo(lang, "/login")}
                  search={{ redirect: localePath(lang, "/battle") }}
                  className={cn(primaryBtn, "shrink-0")}
                  data-testid="battle-guest-cta"
                >
                  {t.join.guest}
                </Link>
              </div>
            ) : joined && myRegion ? (
              <BattleMe lang={lang} me={joined} region={myRegion} regions={b.regions} />
            ) : me && !me.joined && me.banned_until ? (
              <p className="text-[15px] text-muted-foreground">
                {put(t.me.banned, "date", battleDate(lang, me.banned_until))}
              </p>
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[15px] text-muted-foreground">{t.join.guestText}</p>
                <button
                  type="button"
                  className={cn(primaryBtn, "shrink-0")}
                  onClick={() => openJoin(null)}
                  data-testid="battle-join"
                >
                  {me && !me.joined && me.left_region ? t.join.rejoin : t.join.cta}
                </button>
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                className={secondaryBtn}
                onClick={() => setShare(true)}
                data-testid="battle-share"
              >
                <Share2 aria-hidden className="h-4 w-4" />
                {t.share}
              </button>
              <BattleEarn />
            </div>
          </section>
        )}

        <BattleTop
          lang={lang}
          b={b}
          region={region}
          myRegion={joined?.region ?? null}
          onRegion={(code) => go({ region: code ?? undefined })}
        />
      </div>

      {joinFor !== false && me && !me.joined && (
        <JoinBattleDialog
          lang={lang}
          open
          onOpenChange={(open) => !open && setJoinFor(false)}
          regions={b.regions}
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
      days <= 1 ? t.lastDay : put(t.left, "days", count(lang, days, UNITS.day))
    }`;
  }
  return (
    <p className="text-[16px] font-semibold text-foreground" data-testid="battle-season">
      {text}
    </p>
  );
}

function RegionRow({
  lang,
  r,
  mine,
  active,
  onClick,
}: {
  lang: SiteLang;
  r: BattleRegionScore;
  mine: boolean;
  active: boolean;
  onClick: () => void;
}) {
  const t = useT().battle;
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        data-region-row={r.code}
        className={cn(
          "press flex w-full items-center gap-3 rounded-[10px] px-2 py-2 text-left transition-colors duration-150 hover:bg-secondary",
          active && "bg-secondary",
        )}
      >
        <span className="w-6 shrink-0 text-right text-[15px] font-bold tabular-nums text-muted-foreground">
          {r.points > 0 ? r.place : "—"}
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block truncate text-[15px] font-semibold",
              mine ? "text-primary" : "text-foreground",
            )}
          >
            {regionName(r, lang)}
          </span>
          <span className="block text-[13px] text-muted-foreground">
            {r.few
              ? put(t.beFirst, "region", regionNameFor(r, lang))
              : `${count(lang, r.participants, UNITS.participant)} · ${put(
                  t.avg,
                  "points",
                  formatNumberIn(lang, r.avg),
                )}`}
          </span>
        </span>
        <span className="shrink-0 text-[15px] font-bold tabular-nums text-foreground">
          {formatNumberIn(lang, r.points)}
        </span>
      </button>
    </li>
  );
}

function RegionPanel({
  lang,
  r,
  onClose,
  action,
}: {
  lang: SiteLang;
  r: BattleRegionScore;
  onClose: () => void;
  action: ReactNode;
}) {
  const t = useT().battle;
  return (
    <section className={cn(card, "relative")} data-testid="battle-region-panel" aria-live="polite">
      <button
        type="button"
        onClick={onClose}
        aria-label={t.region.close}
        className="press absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        <X className="h-5 w-5" />
      </button>
      <h2 className="pr-10 text-[20px] font-bold text-foreground">{regionName(r, lang)}</h2>
      <p className="mt-1 text-[15px] text-muted-foreground">
        {[
          ...(r.points > 0 ? [put(t.region.place, "place", String(r.place))] : []),
          count(lang, r.points, UNITS.point),
          count(lang, r.participants, UNITS.participant),
          put(t.avg, "points", formatNumberIn(lang, r.avg)),
        ].join(" · ")}
      </p>
      {r.few && (
        <p className="mt-1 text-[14px] font-semibold text-primary">
          {put(t.beFirst, "region", regionNameFor(r, lang))}
        </p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </section>
  );
}
