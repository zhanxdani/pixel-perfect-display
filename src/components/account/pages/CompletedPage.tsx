import { CalendarCheck, Star, Users } from "lucide-react";
import { useState } from "react";
import { EmptyState, SectionTitle } from "@/components/account/EmptyState";
import { TouristBookingCard } from "@/components/booking/TouristBookingCard";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ReviewDialog } from "@/components/reviews/ReviewDialog";
import { TourRow } from "@/components/social/TourRow";
import { canReview } from "@/lib/reviews";
import {
  formatBookingDate,
  useMyBookingContacts,
  useMyBookings,
  useMyReviewedBookingIds,
} from "@/lib/booking";
import { firstName, useMyGroupTrips, type MyGroupTrip } from "@/lib/social";
import { ListSkeleton } from "@/components/Skeletons";
import { useLang, useT } from "@/i18n";

/** «Завершённые туры» / Past tours: /account/completed and /en/account/completed. */
export function CompletedPage() {
  const t = useT().cabinet.account.completed;
  const bookings = useMyBookings();
  const contacts = useMyBookingContacts();
  const reviewed = useMyReviewedBookingIds();
  const completed = (bookings.data ?? []).filter((b) => b.status === "completed");
  // Group trips I was in but did not gather (docs/social.md): the host has the booking.
  const lang = useLang();
  const groupTrips = useMyGroupTrips(lang).data ?? [];
  const trips = groupTrips.filter(
    (x) => x.status === "completed" && !x.is_host && x.my_status === "joined",
  );
  // «Дополнение к группе» is the same trip: one review, on its main booking.
  const additions = new Set(
    groupTrips
      .filter((x) => x.is_host)
      .flatMap((x) => (x.bookings ?? []).filter((b) => b.id !== x.booking_id).map((b) => b.id)),
  );

  return (
    <div>
      <SectionTitle>{t.title}</SectionTitle>
      <div className="mt-8">
        {bookings.isPending ? (
          <ListSkeleton />
        ) : bookings.isError ? (
          <ErrorBlock onRetry={() => void bookings.refetch()} />
        ) : completed.length === 0 && trips.length === 0 ? (
          <EmptyState icon={CalendarCheck} title={t.emptyTitle} text={t.emptyText} />
        ) : (
          <ul className="flex flex-col gap-4">
            {trips.map((x) => (
              <li key={x.id}>
                <GroupTripDone trip={x} />
              </li>
            ))}
            {completed.map((b) => (
              <li key={b.id}>
                <TouristBookingCard
                  booking={b}
                  contacts={contacts.data?.get(b.id)}
                  reviewable={!additions.has(b.id) && canReview(b, reviewed.data)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** A group trip that took place, for a member: the tour and «Оставить отзыв». */
function GroupTripDone({ trip: x }: { trip: MyGroupTrip }) {
  const lang = useLang();
  const dict = useT();
  const [open, setOpen] = useState(false);
  const canWrite =
    !!x.booking_id && !x.reviewed && (!x.review_until || new Date(x.review_until) > new Date());
  return (
    <>
      <TourRow
        tour={x.tour}
        meta={[
          x.desired_date ? formatBookingDate(x.desired_date, lang) : null,
          dict.social.trips.collects.replace("{name}", firstName(x.host)),
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-[12px] font-semibold text-primary">
          <Users className="h-3.5 w-3.5" aria-hidden />
          {dict.social.trips.sectionTitle}
        </span>
        {canWrite ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-primary px-3 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
          >
            <Star className="h-4 w-4" />
            {dict.reviews.leave}
          </button>
        ) : null}
      </TourRow>
      {x.booking_id ? (
        <ReviewDialog
          open={open}
          onOpenChange={setOpen}
          target={{ mode: "create", bookingId: x.booking_id }}
          tour={{ title: x.tour.title, cover_url: x.tour.cover_url }}
        />
      ) : null}
    </>
  );
}
