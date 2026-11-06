import { Link, useNavigate } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { primaryBtn } from "@/components/social/ProfileActions";
import {
  AvatarStack,
  PersonAvatar,
  SeatsBar,
  TripStatusBadge,
} from "@/components/social/SocialBits";
import { routeTo, useLang, useT } from "@/i18n";
import { formatBookingDate } from "@/lib/booking";
import { getImageUrl } from "@/lib/images";
import {
  firstName,
  socialErrorMessage,
  useMyGroupTrips,
  useTripAction,
  type MyGroupTrip,
} from "@/lib/social";
import { cn } from "@/lib/utils";

const OPEN = new Set(["gathering", "requested", "accepted"]);

/** Open trips I'm in, invited to or asked to join — the «Поездки вместе» list. */
export function useOpenGroupTrips(lang: ReturnType<typeof useLang>) {
  const trips = useMyGroupTrips(lang);
  return { ...trips, open: (trips.data ?? []).filter((x) => OPEN.has(x.status)) };
}

/**
 * «Поездки вместе» at the top of «Поездки» (docs/social.md): trip cards with
 * the photo, the status, the members and the seats; invitations with
 * «Я в деле». Nothing when there are none.
 */
export function TripsTogetherSection({ trips }: { trips: MyGroupTrip[] }) {
  const t = useT().social.trips;
  if (trips.length === 0) return null;
  const invites = trips.filter((x) => x.my_status === "invited");
  const mine = trips.filter((x) => x.my_status !== "invited");
  return (
    <section className="flex flex-col gap-3" data-testid="trips-together">
      <h2 className="h3-display text-foreground">{t.sectionTitle}</h2>
      {invites.map((x) => (
        <InvitationRow key={x.id} trip={x} />
      ))}
      {mine.map((x) => (
        <TripCard key={x.id} trip={x} />
      ))}
    </section>
  );
}

function TripCard({ trip: x }: { trip: MyGroupTrip }) {
  const lang = useLang();
  const t = useT().social.trips;
  return (
    <Link
      to={routeTo(lang, "/trips/$code")}
      params={{ code: x.code }}
      className="group flex flex-col overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)] sm:flex-row"
    >
      <div className="aspect-[16/9] shrink-0 bg-muted sm:aspect-auto sm:w-44">
        {x.tour.cover_url ? (
          <img
            src={getImageUrl(x.tour.cover_url, { width: 400 })}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <span className="text-[17px] font-bold leading-snug text-foreground group-hover:text-primary">
            {x.tour.title}
          </span>
          <TripStatusBadge status={x.status} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[14px] text-muted-foreground">
          <span>
            {[
              x.desired_date ? formatBookingDate(x.desired_date, lang) : null,
              x.is_host ? t.youCollect : t.collects.replace("{name}", firstName(x.host)),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <AvatarStack people={x.members} max={4} />
        </div>
        {x.seats != null && x.taken != null ? <SeatsBar taken={x.taken} seats={x.seats} /> : null}
        {x.my_status === "requested" ? (
          <span className="text-[13px] font-semibold text-muted-foreground">{t.requested}</span>
        ) : null}
      </div>
    </Link>
  );
}

function InvitationRow({ trip: x }: { trip: MyGroupTrip }) {
  const lang = useLang();
  const t = useT().social.trips;
  const action = useTripAction();
  const navigate = useNavigate();
  return (
    <article className="flex items-center gap-3 rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)]">
      <PersonAvatar person={x.host} />
      <Link
        to={routeTo(lang, "/trips/$code")}
        params={{ code: x.code }}
        className="min-w-0 flex-1 hover:text-primary"
      >
        <span className="block text-[15px] font-semibold text-foreground">
          {t.invitation.replace("{name}", firstName(x.host))}
        </span>
        <span className="block truncate text-[14px] text-muted-foreground">
          {[
            x.tour.title,
            x.desired_date ? formatBookingDate(x.desired_date, lang) : null,
            x.seats != null && x.taken != null
              ? t.seats.replace("{taken}", String(x.taken)).replace("{seats}", String(x.seats))
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </Link>
      <button
        type="button"
        className={cn(primaryBtn, "h-10 shrink-0 px-3 text-[14px]")}
        disabled={action.isPending}
        data-testid="trip-invite-accept"
        onClick={() =>
          action.mutate(
            { kind: "respond", tripId: x.id, accept: true },
            {
              onSuccess: () => {
                toast.success(t.joined);
                void navigate({ to: routeTo(lang, "/trips/$code"), params: { code: x.code } });
              },
              onError: (e) => toast.error(socialErrorMessage(e, lang)),
            },
          )
        }
      >
        <Check className="h-4 w-4" />
        {t.imIn}
      </button>
    </article>
  );
}
