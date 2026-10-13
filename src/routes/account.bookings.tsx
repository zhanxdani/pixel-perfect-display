import { createFileRoute } from "@tanstack/react-router";
import { ClipboardList } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { EmptyState, SectionTitle } from "@/components/account/EmptyState";
import { StatusFilter } from "@/components/booking/StatusFilter";
import { TouristBookingCard } from "@/components/booking/TouristBookingCard";
import { ErrorBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import { canReview } from "@/lib/reviews";
import {
  useMyBookingContacts,
  useMyBookings,
  useMarkTripsSeen,
  useMyReviewedBookingIds,
  type BookingStatus,
} from "@/lib/booking";
import { ListSkeleton } from "@/components/Skeletons";

const t = ru.cabinet.account.bookings;

export const Route = createFileRoute("/account/bookings")({
  validateSearch: (search: Record<string, unknown>): { id?: string } =>
    typeof search["id"] === "string" ? { id: search["id"] } : {},
  head: () => ({
    meta: [{ title: `${t.title} — Tourricon` }, { name: "robots", content: "noindex" }],
  }),
  component: BookingsPage,
});

function BookingsPage() {
  const { id } = Route.useSearch();
  const bookings = useMyBookings();
  const contacts = useMyBookingContacts();
  const reviewed = useMyReviewedBookingIds();
  const [filter, setFilter] = useState<BookingStatus | "all">("all");
  // Clears the «Поездки» badge in the tab bar.
  useMarkTripsSeen(bookings.data);

  useEffect(() => {
    if (!id || !bookings.data) return;
    document.getElementById(`booking-${id}`)?.scrollIntoView({ block: "center" });
  }, [id, bookings.data]);

  const counts = useMemo(() => {
    const c: Partial<Record<BookingStatus | "all", number>> = { all: bookings.data?.length ?? 0 };
    for (const b of bookings.data ?? []) c[b.status] = (c[b.status] ?? 0) + 1;
    return c;
  }, [bookings.data]);

  const visible = (bookings.data ?? []).filter((b) => filter === "all" || b.status === filter);

  return (
    <div>
      <SectionTitle>{t.title}</SectionTitle>
      <div className="mt-8">
        {bookings.isPending ? (
          <ListSkeleton />
        ) : bookings.isError ? (
          <ErrorBlock onRetry={() => void bookings.refetch()} />
        ) : bookings.data.length === 0 ? (
          <EmptyState icon={ClipboardList} title={t.emptyTitle} text={t.emptyText} />
        ) : (
          <div className="flex flex-col gap-5">
            <StatusFilter value={filter} onChange={setFilter} counts={counts} />
            {visible.length === 0 ? (
              <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-6 text-[15px] text-muted-foreground">
                {ru.cabinet.organizer.bookings.emptyFiltered}
              </p>
            ) : (
              <ul className="flex flex-col gap-4">
                {visible.map((b) => (
                  <li key={b.id}>
                    <TouristBookingCard
                      booking={b}
                      contacts={contacts.data?.get(b.id)}
                      reviewable={canReview(b, reviewed.data)}
                      highlighted={b.id === id}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
