import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarDays, ClipboardList, Users } from "lucide-react";
import { useEffect } from "react";
import { EmptyState, SectionTitle } from "@/components/account/EmptyState";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import { useMyBookings, type BookingStatus, type MyBooking } from "@/lib/booking";
import { formatPrice } from "@/lib/organizer";
import { cn } from "@/lib/utils";

const t = ru.cabinet.account.bookings;

export const Route = createFileRoute("/account/bookings")({
  validateSearch: (search: Record<string, unknown>): { id?: string } =>
    typeof search["id"] === "string" ? { id: search["id"] } : {},
  head: () => ({
    meta: [{ title: `${t.title} — Tourricon` }, { name: "robots", content: "noindex" }],
  }),
  component: BookingsPage,
});

const statusStyles: Record<BookingStatus, string> = {
  new: "bg-secondary text-primary",
  accepted: "bg-success/12 text-success",
  rejected: "bg-destructive/10 text-destructive",
  completed: "bg-muted text-foreground",
  cancelled: "bg-muted text-muted-foreground",
};

const longDate = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
});
const shortDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" });

/** yyyy-MM-dd → local Date (avoids the UTC shift of `new Date("yyyy-MM-dd")`). */
function parseISODate(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
}

function BookingsPage() {
  const { id } = Route.useSearch();
  const bookings = useMyBookings();

  useEffect(() => {
    if (!id || !bookings.data) return;
    document.getElementById(`booking-${id}`)?.scrollIntoView({ block: "center" });
  }, [id, bookings.data]);

  return (
    <div>
      <SectionTitle>{t.title}</SectionTitle>
      <div className="mt-8">
        {bookings.isPending ? (
          <LoadingBlock />
        ) : bookings.isError ? (
          <ErrorBlock onRetry={() => void bookings.refetch()} />
        ) : bookings.data.length === 0 ? (
          <EmptyState icon={ClipboardList} title={t.emptyTitle} text={t.emptyText} />
        ) : (
          <ul className="flex flex-col gap-4">
            {bookings.data.map((b) => (
              <li key={b.id}>
                <BookingItem booking={b} highlighted={b.id === id} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function BookingItem({ booking: b, highlighted }: { booking: MyBooking; highlighted: boolean }) {
  return (
    <article
      id={`booking-${b.id}`}
      className={cn(
        "rounded-[16px] border bg-card p-5 shadow-[var(--shadow-card)] transition-shadow duration-150",
        highlighted ? "border-primary ring-1 ring-primary" : "border-border",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        {b.tour ? (
          <Link
            to="/tours/$slug"
            params={{ slug: b.tour.slug }}
            className="text-[17px] font-bold text-foreground hover:text-primary"
          >
            {b.tour.title}
          </Link>
        ) : (
          <span className="text-[17px] font-bold text-muted-foreground">{t.tourUnavailable}</span>
        )}
        <span
          className={cn(
            "inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[13px] font-semibold",
            statusStyles[b.status],
          )}
        >
          {ru.booking.status[b.status]}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[15px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <CalendarDays className="h-4 w-4" />
          {longDate.format(parseISODate(b.desired_date))}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Users className="h-4 w-4" />
          {t.people.replace("{count}", String(b.participants_count))}
        </span>
        {b.tour ? (
          <span className="font-semibold text-foreground">
            {t.total.replace("{total}", formatPrice(b.tour.price_kgs * b.participants_count))}
          </span>
        ) : null}
      </div>

      {b.cancel_reason && (b.status === "rejected" || b.status === "cancelled") ? (
        <p className="mt-3 rounded-[10px] bg-muted px-3 py-2 text-[14px] text-muted-foreground">
          {t.reason.replace("{reason}", b.cancel_reason)}
        </p>
      ) : null}

      <p className="mt-3 text-[13px] text-muted-foreground">
        {t.sentAt.replace("{date}", shortDate.format(new Date(b.created_at)))}
      </p>
    </article>
  );
}
