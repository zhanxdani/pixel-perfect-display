import { Link } from "@tanstack/react-router";
import { ArrowRight, CalendarClock, Hourglass, MapPinned, Star, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/account/EmptyState";
import { ProfileHub } from "@/components/account/ProfileHub";
import { BookingStatusBadge } from "@/components/booking/BookingStatusBadge";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ReviewDialog } from "@/components/reviews/ReviewDialog";
import { MyProfileCard } from "@/components/social/MyProfileCard";
import { useGroupAdditionIds } from "@/lib/social";
import { useAuth } from "@/lib/auth";
import { canReview } from "@/lib/reviews";
import { useEffect, useState } from "react";
import {
  formatBookingDate,
  todayISO,
  useMyBookings,
  useMyReviewedBookingIds,
  type MyBooking,
} from "@/lib/booking";
import { ListSkeleton } from "@/components/Skeletons";
import { accountPath } from "@/components/account/paths";
import { useLang, useT } from "@/i18n";

/** The traveller's cabinet home: /account and /en/account. */
export function AccountHome() {
  const t = useT().cabinet.account.home;
  const { profile } = useAuth();
  const name = profile?.name?.trim();
  const bookings = useMyBookings();
  const reviewed = useMyReviewedBookingIds();

  const all = bookings.data ?? [];
  const today = todayISO();
  const upcoming = all
    .filter((b) => b.status === "accepted" && b.desired_date >= today)
    .sort((a, b) => a.desired_date.localeCompare(b.desired_date));
  const pending = all.filter((b) => b.status === "new");
  // «Дополнение к группе» is reviewed through its trip's main booking (docs/social.md).
  const additions = useGroupAdditionIds(useLang());
  const awaitingReview = all.filter((b) => !additions.has(b.id) && canReview(b, reviewed.data));
  // Kept here (not in the list item) so the dialog survives the item leaving the list.
  const [reviewing, setReviewing] = useState<MyBooking | null>(null);

  return (
    <>
      {/* Phones: «Профиль» — the two sides and the sections (docs/app-shell.md). */}
      <ProfileHub className="md:hidden" />
      <div className="hidden md:block">
        <h1 className="h2-display text-foreground">
          {name ? t.greeting.replace("{name}", name) : t.greetingNoName}
        </h1>
        <p className="mt-3 text-[17px] text-muted-foreground">{t.subtitle}</p>

        <div className="mt-8">
          {/* The traveller profile (docs/social.md): only when it is there. */}
          <MyProfileCard className="mb-6" />
          {bookings.isPending ? (
            <ListSkeleton count={2} />
          ) : bookings.isError ? (
            <ErrorBlock onRetry={() => void bookings.refetch()} />
          ) : (
            <div className="grid gap-5 lg:grid-cols-3">
              <Block
                icon={CalendarClock}
                title={t.upcoming.title}
                text={t.upcoming.text}
                items={upcoming}
              />
              <Block
                icon={Hourglass}
                title={t.pending.title}
                text={t.pending.text}
                items={pending}
              />
              <Block
                icon={Star}
                title={t.awaitingReview.title}
                text={t.awaitingReview.text}
                items={awaitingReview}
                onReview={setReviewing}
              />
            </div>
          )}
        </div>

        {profile && !profile.organizer_id ? <BecomeOrganizerCard /> : null}
      </div>

      {reviewing ? (
        <ReviewDialog
          open
          onOpenChange={(open) => !open && setReviewing(null)}
          target={{ mode: "create", bookingId: reviewing.id }}
          tour={reviewing.tour}
        />
      ) : null}
    </>
  );
}

const HIDE_KEY = "tourricon:hide-become-organizer";

function BecomeOrganizerCard() {
  const t = useT().cabinet.account.home;
  const c = t.becomeOrganizer;
  // Read after hydration: the choice lives in browser storage.
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    setHidden(window.localStorage.getItem(HIDE_KEY) === "1");
  }, []);
  if (hidden) return null;
  return (
    <section className="relative mt-10 flex flex-col gap-4 rounded-[16px] border border-border bg-card p-6 pr-14 shadow-[var(--shadow-card)] sm:flex-row sm:items-center">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-primary">
        <MapPinned className="h-5 w-5" />
      </span>
      <p className="flex-1 text-[16px] font-semibold text-foreground">{c.title}</p>
      <Link
        to="/organizer/onboarding"
        className="inline-flex h-11 shrink-0 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
      >
        {c.button}
      </Link>
      <button
        type="button"
        aria-label={c.hide}
        title={c.hide}
        onClick={() => {
          window.localStorage.setItem(HIDE_KEY, "1");
          setHidden(true);
        }}
        className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-[10px] text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </section>
  );
}

const MAX_ITEMS = 3;

function Block({
  icon: Icon,
  title,
  text,
  items,
  onReview,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  items: MyBooking[];
  /** When set, each item gets an «Оставить отзыв» button. */
  onReview?: (b: MyBooking) => void;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.cabinet.account.home;
  if (items.length === 0) return <EmptyState compact icon={Icon} title={title} text={text} />;

  return (
    <section className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-primary">
          <Icon className="h-5 w-5" />
        </span>
        <h2 className="h3-display flex-1 text-foreground">{title}</h2>
        <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-secondary px-2 text-[13px] font-bold text-primary">
          {items.length}
        </span>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {items.slice(0, MAX_ITEMS).map((b) => (
          <li key={b.id}>
            <Link
              to={accountPath(lang, "bookings")}
              search={{ id: b.id }}
              className="flex flex-col gap-1 py-3 transition-colors duration-150 hover:text-primary"
            >
              <span className="line-clamp-2 text-[15px] font-semibold text-foreground">
                {b.tour?.title ?? dict.booking.tourUnavailable}
              </span>
              <span className="flex flex-wrap items-center gap-2 text-[14px] text-muted-foreground">
                {formatBookingDate(b.desired_date, lang)}
                <BookingStatusBadge status={b.status} className="px-2 py-0.5 text-[12px]" />
              </span>
            </Link>
            {onReview ? (
              <button
                type="button"
                onClick={() => onReview(b)}
                className="mb-3 inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-primary px-3 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
              >
                <Star className="h-4 w-4" />
                {dict.reviews.leave}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <Link
        to={accountPath(lang, "bookings")}
        className="mt-auto inline-flex min-h-10 items-center gap-1 text-[15px] font-semibold text-primary hover:underline"
      >
        {t.showAll}
        <ArrowRight className="h-4 w-4" />
      </Link>
    </section>
  );
}
