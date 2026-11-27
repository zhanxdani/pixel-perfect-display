import { Link } from "@tanstack/react-router";
import {
  CalendarDays,
  CheckCheck,
  ImageOff,
  MessageCircle,
  Phone,
  Send,
  Star,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { ApproxPrice } from "@/components/ApproxPrice";
import { ChatButton } from "@/components/booking/BookingChat";
import { BookingStatusBadge } from "@/components/booking/BookingStatusBadge";
import { ReasonDialog } from "@/components/booking/ReasonDialog";
import { ReviewDialog } from "@/components/reviews/ReviewDialog";
import {
  allowedActions,
  bookingStatusErrorMessage,
  formatBookingDate,
  todayISO,
  useChangeBookingStatus,
  type MyBooking,
  type OrganizerContacts,
} from "@/lib/booking";
import { formatPrice } from "@/lib/organizer";
import { cn } from "@/lib/utils";
import { routeTo, useLang, useT } from "@/i18n";

export function TouristBookingCard({
  booking: b,
  contacts,
  highlighted = false,
  reviewable = false,
  group = null,
  onInvite,
  onChat,
}: {
  booking: MyBooking;
  contacts?: OrganizerContacts | undefined;
  highlighted?: boolean;
  /** Completed, not yet reviewed and still within the review window. */
  reviewable?: boolean;
  /** A booking of a group trip (docs/social.md): «Группа · N» and the trip. */
  group?: { code: string } | null;
  /** «Позвать друзей в эту поездку»: a trip from this booking. */
  onInvite?: (() => void) | undefined;
  /** «Написать организатору»: the chat of the booking (docs/booking-chat.md). */
  onChat?: (() => void) | undefined;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.booking;
  const change = useChangeBookingStatus();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const actions = allowedActions(b, "tourist");

  const cancel = (reason: string) => {
    setError(null);
    change.mutate(
      { id: b.id, status: "cancelled", reason },
      {
        onSuccess: () => setCancelOpen(false),
        onError: (e) => setError(bookingStatusErrorMessage(e, lang)),
      },
    );
  };

  const complete = () => {
    setError(null);
    change.mutate(
      { id: b.id, status: "completed" },
      { onError: (e) => setError(bookingStatusErrorMessage(e, lang)) },
    );
  };

  return (
    <article
      id={`booking-${b.id}`}
      className={cn(
        "overflow-hidden rounded-[16px] border bg-card shadow-[var(--shadow-card)]",
        highlighted ? "border-primary ring-1 ring-primary" : "border-border",
      )}
    >
      <div className="flex flex-col sm:flex-row">
        <div className="aspect-[16/9] shrink-0 bg-muted sm:aspect-auto sm:w-44">
          {b.tour?.cover_url ? (
            <img
              src={b.tour.cover_url}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full min-h-24 items-center justify-center text-muted-foreground">
              <ImageOff className="h-6 w-6" />
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-3 p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            {b.tour ? (
              <Link
                to={routeTo(lang, "/tours/$slug")}
                params={{ slug: b.tour.slug }}
                className="text-[17px] font-bold leading-snug text-foreground hover:text-primary"
              >
                {b.tour.title}
              </Link>
            ) : (
              <span className="text-[17px] font-bold text-muted-foreground">
                {t.tourUnavailable}
              </span>
            )}
            <span className="flex flex-wrap items-center gap-2">
              {group ? (
                <Link
                  to={routeTo(lang, "/trips/$code")}
                  params={{ code: group.code }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-[13px] font-semibold text-primary hover:bg-secondary/70"
                  data-testid="booking-group-badge"
                >
                  <Users className="h-3.5 w-3.5" aria-hidden />
                  {dict.social.trips.groupBadge.replace("{n}", String(b.participants_count))}
                </Link>
              ) : null}
              <BookingStatusBadge status={b.status} />
            </span>
          </div>

          <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[15px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="h-4 w-4" />
              {formatBookingDate(b.desired_date, lang)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-4 w-4" />
              {t.people.replace("{count}", String(b.participants_count))}
            </span>
            {b.tour ? (
              <span className="font-semibold text-foreground">
                {t.total.replace("{total}", formatPrice(b.tour.price_kgs * b.participants_count))}
                <ApproxPrice
                  som={b.tour.price_kgs * b.participants_count}
                  className="ml-1.5 font-normal"
                />
              </span>
            ) : null}
          </div>

          {b.cancel_reason && (b.status === "rejected" || b.status === "cancelled") ? (
            <p className="rounded-[10px] bg-muted px-3 py-2 text-[14px] text-muted-foreground">
              {t.reasonLabel.replace("{reason}", b.cancel_reason)}
            </p>
          ) : null}

          {contacts ? <ContactsBlock contacts={contacts} /> : null}

          {onChat ? (
            <div className="mt-1">
              <ChatButton bookingId={b.id} role="tourist" onOpen={onChat} />
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="text-[14px] text-destructive">
              {error}
            </p>
          ) : null}

          {reviewable ? (
            <button
              type="button"
              onClick={() => setReviewOpen(true)}
              className="mt-1 inline-flex h-10 items-center gap-2 self-start rounded-[12px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
            >
              <Star className="h-4 w-4" />
              {dict.reviews.leave}
            </button>
          ) : null}

          {onInvite &&
          !group &&
          (b.status === "new" || b.status === "accepted") &&
          b.desired_date >= todayISO() ? (
            <button
              type="button"
              onClick={onInvite}
              className="mt-1 inline-flex h-10 items-center gap-2 self-start rounded-[12px] border border-border bg-card px-4 text-[14px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary"
            >
              <Users className="h-4 w-4" />
              {dict.social.trips.fromBooking}
            </button>
          ) : null}

          {actions.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-2">
              {actions.includes("completed") ? (
                <button
                  type="button"
                  onClick={complete}
                  disabled={change.isPending}
                  className="inline-flex h-10 items-center gap-2 rounded-[12px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60"
                >
                  <CheckCheck className="h-4 w-4" />
                  {t.actions.tourHappened}
                </button>
              ) : null}
              {actions.includes("cancelled") ? (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setCancelOpen(true);
                  }}
                  disabled={change.isPending}
                  className="inline-flex h-10 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[14px] font-semibold text-destructive transition-colors duration-150 hover:bg-destructive/5 disabled:opacity-60"
                >
                  <X className="h-4 w-4" />
                  {t.actions.cancelBooking}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Stays mounted after the review is saved so the thank-you screen can show. */}
      {b.status === "completed" ? (
        <ReviewDialog
          open={reviewOpen}
          onOpenChange={setReviewOpen}
          target={{ mode: "create", bookingId: b.id }}
          tour={b.tour}
        />
      ) : null}

      <ReasonDialog
        open={cancelOpen}
        title={t.reasonDialog.cancelTitle}
        audience="organizer"
        reasons={t.reasonDialog.touristCancel}
        pending={change.isPending}
        error={cancelOpen ? error : null}
        onCancel={() => setCancelOpen(false)}
        onSubmit={cancel}
      />
    </article>
  );
}

function ContactsBlock({ contacts: c }: { contacts: OrganizerContacts }) {
  const t = useT().booking;
  const tg = c.telegram?.replace(/^@/, "");
  const wa = c.whatsapp?.replace(/\D/g, "");
  return (
    <div className="rounded-[12px] bg-secondary px-4 py-3">
      <p className="text-[13px] font-semibold text-primary">
        {t.contacts.title} · {c.organizer_name}
      </p>
      <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1.5 text-[15px]">
        {c.phone ? (
          <a
            href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}
            className="inline-flex min-h-10 items-center gap-1.5 font-semibold text-foreground hover:text-primary"
          >
            <Phone className="h-4 w-4" />
            {c.phone}
          </a>
        ) : null}
        {wa ? (
          <a
            href={`https://wa.me/${wa}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-10 items-center gap-1.5 font-semibold text-foreground hover:text-primary"
          >
            <MessageCircle className="h-4 w-4" />
            {t.contacts.whatsapp}
          </a>
        ) : null}
        {tg ? (
          <a
            href={`https://t.me/${tg}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-10 items-center gap-1.5 font-semibold text-foreground hover:text-primary"
          >
            <Send className="h-4 w-4" />
            {c.telegram}
          </a>
        ) : null}
      </div>
    </div>
  );
}
