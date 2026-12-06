import { Link } from "@tanstack/react-router";
import { BadgePercent, Smartphone } from "lucide-react";
import { formatNumberIn, routeTo, useLang, useT } from "@/i18n";
import { useMyLeagueRewards } from "@/lib/leagueRewards";
import { LeagueBadge } from "./LeagueBadge";
import { put } from "./text";

/**
 * «Мои награды» of /account/xp (spec 9.3, 10): the eSIM discount of the league
 * now and the tours whose organizers give a discount to it. Nothing before
 * the migration.
 */
export function MyRewards() {
  const lang = useLang();
  const xp = useT().xp;
  const t = xp.rewards;
  const r = useMyLeagueRewards().data;
  if (!r) return null;
  const num = (n: number) => formatNumberIn(lang, n);
  return (
    <section
      data-testid="my-rewards"
      aria-labelledby="my-rewards-title"
      className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="my-rewards-title" className="text-[20px] font-bold text-foreground">
          {t.myTitle}
        </h2>
        <LeagueBadge league={r.league} size="sm" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-secondary px-4 py-3">
        <p className="inline-flex items-center gap-2 text-[15px] font-semibold text-foreground">
          <Smartphone className="h-5 w-5 shrink-0 text-primary" aria-hidden />
          {!r.esim_enabled
            ? t.myEsimOff
            : r.esim_percent > 0
              ? put(t.myEsim, "percent", String(r.esim_percent))
              : t.myEsimNone}
        </p>
        {r.esim_enabled && r.esim_percent > 0 ? (
          <Link
            to={routeTo(lang, "/esim")}
            className="text-[14px] font-semibold text-primary hover:underline"
          >
            {t.myBuyEsim}
          </Link>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-[16px] font-semibold text-foreground">{t.myTours}</h3>
        {r.tours.length === 0 ? (
          <p className="text-[14px] text-muted-foreground">{t.myToursNone}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {r.tours.map((tour) => (
              <li key={tour.id}>
                <Link
                  to={routeTo(lang, "/tours/$slug")}
                  params={{ slug: tour.slug }}
                  className="flex items-center justify-between gap-3 rounded-[12px] border border-border px-4 py-3 transition-colors duration-150 hover:bg-secondary"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold text-foreground">
                      {tour.title}
                    </span>
                    <span className="block text-[14px] text-muted-foreground">
                      {put(
                        put(t.myTourPrice, "price", num(tour.discounted_kgs)),
                        "old",
                        num(tour.price_kgs),
                      )}
                    </span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[15px] font-bold text-primary">
                    <BadgePercent className="h-4 w-4" aria-hidden />−{tour.percent}%
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
