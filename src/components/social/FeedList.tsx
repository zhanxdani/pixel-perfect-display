import { Link } from "@tanstack/react-router";
import { Star } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { smallBtn } from "@/components/social/ProfileActions";
import { AvatarStack, PersonAvatar, SeatsBar, TimeAgo } from "@/components/social/SocialBits";
import { TourRow } from "@/components/social/TourRow";
import { count, routeTo, UNITS, useLang, useT } from "@/i18n";
import {
  firstName,
  monthLabel,
  socialErrorMessage,
  useToggleGoWith,
  useTripAction,
  type FeedEvent,
  type Person,
} from "@/lib/social";
import { cn } from "@/lib/utils";

/** A person's name as a link to the profile. */
export function PersonLink({ person, className }: { person: Partial<Person>; className?: string }) {
  const lang = useLang();
  const name = firstName(person);
  if (!person.username)
    return <span className={cn("font-semibold text-foreground", className)}>{name}</span>;
  return (
    <Link
      to={routeTo(lang, "/u/$username")}
      params={{ username: person.username }}
      className={cn("font-semibold text-foreground hover:text-primary", className)}
    >
      {name}
    </Link>
  );
}

/** Fills «{name}», «{tour}»… in a sentence with nodes. */
export function fill(template: string, parts: Record<string, ReactNode>): ReactNode[] {
  return template.split(/(\{[a-z]+\})/).map((chunk, i) => {
    const key = /^\{([a-z]+)\}$/.exec(chunk)?.[1];
    return key && key in parts ? <span key={i}>{parts[key]}</span> : chunk;
  });
}

/** The friends' feed (docs/social.md): no likes or comments, only actions. */
export function FeedItem({ event: e, compact = false }: { event: FeedEvent; compact?: boolean }) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.feed;
  const goWith = useToggleGoWith(e.actor.username ?? "");
  const action = useTripAction();
  const fail = (err: unknown) => toast.error(socialErrorMessage(err, lang));
  const tourName = (title: string) => (
    <span className="font-semibold text-foreground">{title}</span>
  );

  let text: ReactNode[] = [];
  let body: ReactNode = null;
  switch (e.kind) {
    case "completed":
      text = fill(t.completed, {
        name: <PersonLink person={e.actor} />,
        tour: tourName(e.tour?.title ?? ""),
      });
      if (e.tour && !compact) {
        body = (
          <TourRow
            tour={e.tour}
            meta={[e.tour.region, monthLabel(e.month, lang)].filter(Boolean).join(" · ")}
          />
        );
      }
      break;
    case "wish": {
      const tours = e.tours ?? [];
      const one = (e.count ?? tours.length) === 1 && tours[0];
      text = one
        ? fill(t.wishOne, {
            name: <PersonLink person={e.actor} />,
            tour: tourName(tours[0]!.title),
          })
        : fill(t.wishMany, {
            name: <PersonLink person={e.actor} />,
            count: (
              <span className="font-semibold text-foreground">
                {count(lang, e.count ?? tours.length, UNITS.tourAcc)}
              </span>
            ),
          });
      if (!compact) {
        body = (
          <div className="flex flex-col gap-2">
            {tours.slice(0, one ? 1 : 3).map((tour) => (
              <TourRow key={tour.id} tour={tour} meta={tour.region}>
                {one ? (
                  <button
                    type="button"
                    aria-pressed={!!e.go_with}
                    className={cn(
                      smallBtn,
                      e.go_with
                        ? "border border-border bg-card text-foreground hover:bg-secondary"
                        : "bg-primary text-primary-foreground hover:bg-primary/90",
                    )}
                    disabled={goWith.isPending}
                    onClick={() =>
                      goWith.mutate({ owner: e.actor.id, tourId: tour.id }, { onError: fail })
                    }
                  >
                    {e.go_with
                      ? `✓ ${dict.social.profile.goingTogether}`
                      : dict.social.profile.goWith}
                  </button>
                ) : null}
              </TourRow>
            ))}
          </div>
        );
      }
      break;
    }
    case "trip": {
      const trip = e.trip;
      text = fill(t.trip, {
        name: <PersonLink person={e.actor} />,
        tour: tourName(e.tour?.title ?? ""),
        taken: String(trip?.taken ?? 0),
        seats: String(trip?.seats ?? 0),
      });
      if (trip && e.tour) {
        const st = trip.viewer_status;
        body = (
          <div className="flex flex-col gap-3">
            {!compact ? <TourRow tour={e.tour} meta={e.tour.region} /> : null}
            <SeatsBar taken={trip.taken} seats={trip.seats} />
            <div className="flex flex-wrap gap-2">
              {st === "joined" || st === "requested" ? (
                <Link
                  to={routeTo(lang, "/trips/$code")}
                  params={{ code: trip.code }}
                  className={cn(smallBtn, "bg-secondary text-primary hover:bg-secondary/70")}
                >
                  {st === "joined" ? t.youAreIn : dict.social.profile.wantSent}
                </Link>
              ) : (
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
                              ? dict.social.trips.joined
                              : dict.social.trips.requested,
                          ),
                        onError: fail,
                      },
                    )
                  }
                >
                  {t.join}
                </button>
              )}
              <Link
                to={routeTo(lang, "/trips/$code")}
                params={{ code: trip.code }}
                className={cn(smallBtn, "border border-border bg-card hover:bg-secondary")}
              >
                {t.openTrip}
              </Link>
            </div>
          </div>
        );
      }
      break;
    }
    case "review":
      text = fill(t.review, {
        name: <PersonLink person={e.actor} />,
        tour: tourName(e.tour?.title ?? ""),
      });
      body = (
        <div className="flex flex-col gap-1">
          <span className="inline-flex gap-0.5" aria-label={`${e.review?.rating ?? 0}/5`}>
            {Array.from({ length: 5 }, (_, i) => (
              <Star
                key={i}
                className={cn(
                  "h-4 w-4",
                  i < (e.review?.rating ?? 0) ? "fill-rating text-rating" : "text-border",
                )}
                aria-hidden
              />
            ))}
          </span>
          {e.review?.text && !compact ? (
            <p className="line-clamp-3 text-[14px] text-foreground">{e.review.text}</p>
          ) : null}
          {e.tour && !compact ? (
            <Link
              to={routeTo(lang, "/tours/$slug")}
              params={{ slug: e.tour.slug }}
              className="text-[14px] font-semibold text-primary hover:underline"
            >
              {t.openTour}
            </Link>
          ) : null}
        </div>
      );
      break;
    case "friends":
      text = fill(dict.social.feed.friends, {
        a: <PersonLink person={e.actor} />,
        b: e.other ? <PersonLink person={e.other} /> : "",
      });
      break;
  }

  return (
    <article
      className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)]"
      data-testid="feed-event"
      data-kind={e.kind}
    >
      <div className="flex items-start gap-3">
        {e.kind === "friends" && e.other ? (
          <AvatarStack people={[e.actor, e.other]} size="h-10 w-10" />
        ) : (
          <PersonAvatar person={e.actor} />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-snug text-muted-foreground">{text}</p>
          <TimeAgo iso={e.created_at} />
        </div>
      </div>
      {body}
    </article>
  );
}
