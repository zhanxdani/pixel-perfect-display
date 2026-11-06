import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { accountPath } from "@/components/account/paths";
import { FeedItem } from "@/components/social/FeedList";
import { smallBtn } from "@/components/social/ProfileActions";
import { PersonAvatar, SeatsBar } from "@/components/social/SocialBits";
import { formatDate, routeTo, useLang, useT } from "@/i18n";
import { parseISODate } from "@/lib/booking";
import { getImageUrl } from "@/lib/images";
import { firstName, socialErrorMessage, useHomeSocialStrip, useTripAction } from "@/lib/social";
import { cn } from "@/lib/utils";

/**
 * «У друзей» on the home page, after «Туры на Tourricon» (docs/social.md):
 * a friend's open trip with free seats and at most two feed events, built
 * like the contest teaser. Read in the browser after the page is up; nothing
 * for guests or when there is nothing to show (no empty state here).
 */
export function HomeFriendsSection() {
  const lang = useLang();
  const dict = useT();
  const t = dict.social;
  const strip = useHomeSocialStrip(lang).data;
  const action = useTripAction();
  if (!strip || (!strip.trip && strip.events.length === 0)) return null;
  const trip = strip.trip;

  return (
    <section
      className="container-page py-4 md:py-6"
      aria-labelledby="home-friends-title"
      data-testid="home-friends"
    >
      <div className="flex items-end justify-between gap-4">
        <h2 id="home-friends-title" className="h2-display text-foreground">
          {t.home.title}
        </h2>
        <Link
          to={accountPath(lang, "friends")}
          className="inline-flex min-h-10 items-center gap-1 text-[15px] font-semibold text-primary hover:underline"
        >
          {t.home.all}
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {trip ? (
          <article className="flex gap-4 rounded-[16px] border border-border bg-card p-3 shadow-[var(--shadow-card)] sm:p-4">
            <Link
              to={routeTo(lang, "/trips/$code")}
              params={{ code: trip.code }}
              className="relative aspect-square w-20 shrink-0 self-start overflow-hidden rounded-[12px] bg-muted sm:aspect-[16/9] sm:w-40"
              tabIndex={-1}
              aria-hidden
            >
              {trip.tour.cover_url ? (
                <img
                  src={getImageUrl(trip.tour.cover_url, { width: 320 })}
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              ) : null}
            </Link>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <PersonAvatar person={trip.host} className="h-6 w-6" textClassName="text-[9px]" />
                <span className="truncate">
                  {t.home.collects.replace("{name}", firstName(trip.host))}
                </span>
              </p>
              <Link
                to={routeTo(lang, "/trips/$code")}
                params={{ code: trip.code }}
                className="line-clamp-2 text-[16px] font-bold leading-snug text-foreground hover:text-primary"
              >
                {trip.tour.title}
              </Link>
              {trip.desired_date ? (
                <p className="text-[13px] text-muted-foreground">
                  {formatDate(lang, parseISODate(trip.desired_date), {
                    day: "numeric",
                    month: "long",
                  })}
                </p>
              ) : null}
              {trip.seats != null && trip.taken != null ? (
                <SeatsBar taken={trip.taken} seats={trip.seats} />
              ) : null}
              <div>
                <button
                  type="button"
                  className={cn(smallBtn, "bg-primary text-primary-foreground hover:bg-primary/90")}
                  disabled={action.isPending}
                  onClick={() =>
                    action.mutate(
                      { kind: "join", code: trip.code },
                      {
                        onSuccess: (r) =>
                          toast.success(
                            (r as { status?: string } | null)?.status === "joined"
                              ? t.trips.joined
                              : t.trips.requested,
                          ),
                        onError: (e) => toast.error(socialErrorMessage(e, lang)),
                      },
                    )
                  }
                >
                  {t.feed.join}
                </button>
              </div>
            </div>
          </article>
        ) : null}
        {strip.events.map((e) => (
          <FeedItem key={e.id} event={e} compact />
        ))}
      </div>
    </section>
  );
}
