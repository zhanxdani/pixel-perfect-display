import { Link, useRouterState } from "@tanstack/react-router";
import { BadgePercent } from "lucide-react";
import { formatNumberIn, routeTo, useLang, useT } from "@/i18n";
import { useTourLeagueDiscount } from "@/lib/leagueRewards";
import { LeagueBadge } from "./LeagueBadge";
import { put } from "./text";

/**
 * The organizer's league discount on the tour page (spec 10.2): «Скидка лиги
 * −7% для Золота и выше». A signed-in traveller of that league sees his own
 * price; one below it sees his league; a guest is asked to sign in. Nothing
 * when there is no discount or the flag league_discounts is off.
 */
export function TourLeagueDiscount({ tourId }: { tourId: string }) {
  const lang = useLang();
  const xp = useT().xp;
  const t = xp.rewards;
  const href = useRouterState({ select: (s) => s.location.href });
  const d = useTourLeagueDiscount(tourId).data;
  if (!d) return null;
  const num = (n: number) => formatNumberIn(lang, n);
  return (
    <div
      data-testid="tour-league-discount"
      className="flex flex-col gap-1.5 rounded-[12px] border border-primary/30 bg-primary/5 px-4 py-3"
    >
      <p className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-foreground">
        <BadgePercent className="h-4 w-4 shrink-0 text-primary" aria-hidden />
        {put(put(t.tourBadge, "percent", String(d.percent)), "from", t.fromLeague[d.min_league])}
      </p>
      {d.my ? (
        d.my.eligible ? (
          <p
            data-testid="tour-league-price"
            className="flex flex-wrap items-center gap-2 text-[14px]"
          >
            <LeagueBadge league={d.my.league} size="sm" />
            <span className="font-semibold text-foreground">
              {put(put(t.tourYourPrice, "price", num(d.my.price_kgs)), "old", num(d.price_kgs))}
            </span>
          </p>
        ) : (
          <p className="text-[14px] text-muted-foreground">
            {put(t.tourNotYet, "league", xp.leagues[d.my.league])}
          </p>
        )
      ) : (
        <Link
          to={routeTo(lang, "/login")}
          search={{ redirect: href }}
          className="self-start text-[14px] font-semibold text-primary hover:underline"
        >
          {t.tourGuest}
        </Link>
      )}
    </div>
  );
}
