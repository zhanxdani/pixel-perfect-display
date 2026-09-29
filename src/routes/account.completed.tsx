import { createFileRoute } from "@tanstack/react-router";
import { CalendarCheck } from "lucide-react";
import { EmptyState, SectionTitle } from "@/components/account/EmptyState";
import { TouristBookingCard } from "@/components/booking/TouristBookingCard";
import { ErrorBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import { canReview } from "@/lib/reviews";
import { useMyBookingContacts, useMyBookings, useMyReviewedBookingIds } from "@/lib/booking";
import { ListSkeleton } from "@/components/Skeletons";

const t = ru.cabinet.account.completed;

export const Route = createFileRoute("/account/completed")({
  head: () => ({
    meta: [{ title: `${t.title} — Tourricon` }, { name: "robots", content: "noindex" }],
  }),
  component: CompletedPage,
});

function CompletedPage() {
  const bookings = useMyBookings();
  const contacts = useMyBookingContacts();
  const reviewed = useMyReviewedBookingIds();
  const completed = (bookings.data ?? []).filter((b) => b.status === "completed");

  return (
    <div>
      <SectionTitle>{t.title}</SectionTitle>
      <div className="mt-8">
        {bookings.isPending ? (
          <ListSkeleton />
        ) : bookings.isError ? (
          <ErrorBlock onRetry={() => void bookings.refetch()} />
        ) : completed.length === 0 ? (
          <EmptyState icon={CalendarCheck} title={t.emptyTitle} text={t.emptyText} />
        ) : (
          <ul className="flex flex-col gap-4">
            {completed.map((b) => (
              <li key={b.id}>
                <TouristBookingCard
                  booking={b}
                  contacts={contacts.data?.get(b.id)}
                  reviewable={canReview(b, reviewed.data)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
