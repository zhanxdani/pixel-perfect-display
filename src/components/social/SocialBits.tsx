import { Link } from "@tanstack/react-router";
import { BriefcaseBusiness, Globe, Lock, EyeOff, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Progress } from "@/components/ui/progress";
import { LOCALES, routeTo, useLang, useT, type SiteLang, dictionary } from "@/i18n";
import {
  firstName,
  namesLine,
  useFriendsWanting,
  type ItemVisibility,
  type Person,
  type TripStatus,
} from "@/lib/social";
import { cn, nameInitials } from "@/lib/utils";

/*
 * Small pieces the social screens share (docs/social.md): the same initials
 * circle as the header's avatar, the avatar stack, «… тоже хотят», the
 * visibility chip, a trip's status badge and its seats bar.
 */

export function PersonAvatar({
  person,
  className,
  textClassName,
  oneLetter = false,
}: {
  person: Partial<Person> | null | undefined;
  className?: string;
  /** The initials' size: small faces need small letters. */
  textClassName?: string;
  /** One letter: in a stack the next face covers the second. */
  oneLetter?: boolean;
}) {
  const name = person?.name || person?.first_name || person?.username || "";
  const initials = nameInitials(name);
  return (
    <Avatar className={cn("h-10 w-10", className)}>
      {person?.avatar_url ? (
        <AvatarImage src={person.avatar_url} alt="" className="object-cover" />
      ) : null}
      <AvatarFallback
        className={cn("bg-secondary text-[13px] font-bold text-primary", textClassName)}
      >
        {oneLetter ? initials.slice(0, 1) : initials}
      </AvatarFallback>
    </Avatar>
  );
}

/** Up to three faces, overlapping. */
/**
 * «Организатор» next to a person's name (docs/social.md, «Значок
 * «Организатор»»): one account is a traveller and a tour operator, and this
 * says so. `withName` adds the company, `link` leads to its page.
 */
export function OrganizerBadge({
  organizer,
  withName = false,
  link = false,
  compact = false,
  className,
}: {
  organizer: Person["organizer"];
  withName?: boolean;
  link?: boolean;
  /** On a phone only the briefcase (the word is for screen readers): the name comes first. */
  compact?: boolean;
  className?: string;
}) {
  const lang = useLang();
  const t = useT().social;
  if (!organizer) return null;
  const label = withName ? t.organizerMarkOf.replace("{name}", organizer.name) : t.organizerMark;
  const classes = cn(
    "inline-flex h-5 min-w-0 max-w-full shrink-0 items-center gap-1 rounded-full bg-secondary px-2 text-[11px] font-semibold leading-none text-primary",
    className,
  );
  const body = (
    <>
      <BriefcaseBusiness className="h-3 w-3 shrink-0" aria-hidden />
      <span className={cn("truncate", compact && "sr-only sm:not-sr-only")}>{label}</span>
    </>
  );
  return link ? (
    <Link
      to={routeTo(lang, "/organizers/$slug")}
      params={{ slug: organizer.slug }}
      data-testid="organizer-badge"
      className={cn(classes, "hover:underline")}
    >
      {body}
    </Link>
  ) : (
    <span data-testid="organizer-badge" className={classes}>
      {body}
    </span>
  );
}

export function AvatarStack({
  people,
  max = 3,
  size = "h-6 w-6",
  className,
}: {
  people: Partial<Person>[];
  max?: number;
  size?: string;
  className?: string;
}) {
  if (people.length === 0) return null;
  // Small faces: one letter each, the next face would cover the second.
  const small = /\bh-[5-7]\b/.test(size);
  return (
    <span className={cn("flex shrink-0 items-center", className)} aria-hidden>
      {people.slice(0, max).map((p, i) => (
        <PersonAvatar
          key={p.id ?? i}
          person={p}
          className={cn(size, "border-2 border-card", i > 0 && "-ml-2")}
          textClassName={small ? "text-[10px]" : "text-[12px]"}
          oneLetter={small}
        />
      ))}
    </span>
  );
}

/** «Нурлан и Дана тоже хотят» (cards) or «… тоже хотят сюда» (the tour page). */
export function FriendsWantText({
  people,
  total,
  here = false,
}: {
  people: Partial<Person>[];
  total: number;
  here?: boolean;
}) {
  const t = useT().social;
  const names = namesLine(people, total, t);
  const one = total <= 1;
  const tpl = here
    ? one
      ? t.alsoWantHereOne
      : t.alsoWantHereMany
    : one
      ? t.alsoWantOne
      : t.alsoWantMany;
  const [before, after] = tpl.split("{names}");
  return (
    <span>
      {before}
      <span className="font-semibold text-foreground">{names}</span>
      {after}
    </span>
  );
}

const VIS_ICON: Record<ItemVisibility, LucideIcon> = {
  everyone: Globe,
  friends: Users,
  only_me: Lock,
  hidden: EyeOff,
};

/** The chip that cycles who sees a section or a tour (the owner's view). */
export function VisibilityChip({
  value,
  onClick,
  disabled,
  className,
  testId = "visibility-chip",
}: {
  value: ItemVisibility;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  testId?: string;
}) {
  const t = useT().social;
  const Icon = VIS_ICON[value];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={t.visibilityLabel.replace("{who}", t.visibilityWho[value])}
      data-testid={testId}
      data-value={value}
      className={cn(
        "chip inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap transition-colors duration-150 hover:bg-secondary/70 disabled:opacity-60",
        value === "hidden" && "text-muted-foreground",
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {t.visibility[value]}
    </button>
  );
}

const TRIP_STYLES: Record<TripStatus, string> = {
  gathering: "bg-secondary text-primary",
  requested: "bg-warning/15 text-warning",
  accepted: "bg-success/12 text-success",
  rejected: "bg-muted text-muted-foreground",
  cancelled: "bg-muted text-muted-foreground",
  completed: "bg-info/12 text-info",
};

/** The trip's status in the look of BookingStatusBadge. */
export function TripStatusBadge({ status, className }: { status: TripStatus; className?: string }) {
  const t = useT().social.trips;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[13px] font-semibold",
        TRIP_STYLES[status],
        className,
      )}
    >
      {t.status[status]}
    </span>
  );
}

/** «3 из 6 мест» and the bar. */
export function SeatsBar({
  taken,
  seats,
  className,
}: {
  taken: number;
  seats: number;
  className?: string;
}) {
  const t = useT().social.trips;
  const label = t.seats.replace("{taken}", String(taken)).replace("{seats}", String(seats));
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <span className="text-[14px] font-semibold text-foreground">{label}</span>
      <Progress
        value={seats > 0 ? Math.min(100, (taken / seats) * 100) : 0}
        aria-label={label}
        className="h-2 bg-secondary"
      />
    </div>
  );
}

/** «5 мин», «3 ч», «вчера», «4 дн.» — then the date. */
export function timeAgo(iso: string, lang: SiteLang, now = Date.now()): string {
  const t = dictionary(lang).social.timeAgo;
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return t.now;
  if (minutes < 60) return t.minutes.replace("{n}", String(minutes));
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t.hours.replace("{n}", String(hours));
  const days = Math.floor(hours / 24);
  if (days === 1) return t.yesterday;
  if (days < 7) return t.days.replace("{n}", String(days));
  return new Intl.DateTimeFormat(LOCALES[lang], {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Bishkek",
  }).format(new Date(iso));
}

/** The time of an event, updated with the language. */
export function TimeAgo({ iso, className }: { iso: string; className?: string }) {
  const lang = useLang();
  return (
    <time dateTime={iso} className={cn("text-[13px] text-muted-foreground", className)}>
      {timeAgo(iso, lang)}
    </time>
  );
}

/** «Нурлан» for a person, with @username as the fallback. */
export const nameOf = (p: Partial<Person> | null | undefined) => firstName(p);

/** Pill tabs in the site's look (the eSIM shop's continents, the booking filter). */
export function Segmented<K extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: K;
  options: { key: K; label: string; count?: number | null }[];
  onChange: (key: K) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn(
        "-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 md:mx-0 md:flex-wrap md:px-0",
        className,
      )}
    >
      {options.map((o) => {
        const selected = o.key === value;
        return (
          <button
            key={o.key}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(o.key)}
            className={cn(
              "inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-[14px] font-semibold transition-colors duration-150",
              selected
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:border-primary",
            )}
          >
            {o.label}
            {o.count ? (
              <span
                className={cn("tabular-nums", selected ? "opacity-80" : "text-muted-foreground")}
              >
                {o.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Under a card's price: «Нурлан и Дана тоже хотят» with their faces — only
 * friends whose 👍 the visitor may see (friends_wanting, one call per page).
 * Nothing for guests or people without friends.
 */
export function CardFriendsLine({ tourId, className }: { tourId: string; className?: string }) {
  const wanting = useFriendsWanting(tourId).data;
  if (!wanting || wanting.total === 0) return null;
  return (
    <p
      className={cn("flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground", className)}
      data-testid="card-friends"
    >
      <AvatarStack people={wanting.friends} size="h-5 w-5" />
      <span className="truncate">
        <FriendsWantText people={wanting.friends} total={wanting.total} />
      </span>
    </p>
  );
}

/** The tour page: the same, in a pill next to 👍. */
export function TourFriendsPill({ tourId, className }: { tourId: string; className?: string }) {
  const wanting = useFriendsWanting(tourId).data;
  if (!wanting || wanting.total === 0) return null;
  return (
    <p
      className={cn(
        "inline-flex min-h-10 items-center gap-2 rounded-full bg-secondary px-3 py-1.5 text-[14px] text-muted-foreground",
        className,
      )}
      data-testid="tour-friends"
    >
      <AvatarStack people={wanting.friends} />
      <FriendsWantText people={wanting.friends} total={wanting.total} here />
    </p>
  );
}
