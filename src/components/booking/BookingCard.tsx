import { Link, useRouterState } from "@tanstack/react-router";
import { CircleCheck, MailWarning } from "lucide-react";
import { useState } from "react";
import { ResendConfirmationButton } from "@/components/auth/ResendConfirmationButton";
import { BookingSheet } from "@/components/booking/BookingSheet";
import { LoadingBlock } from "@/components/LoadingBlock";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatNumberIn, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { useMyOpenBooking, type PublicTour } from "@/lib/booking";

const primaryButton =
  "inline-flex h-12 w-full items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90";
const secondaryButton =
  "inline-flex h-12 w-full items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary";

/** Price + «Оставить заявку» with the right state for the current visitor. */
export function BookingCard({ tour }: { tour: PublicTour }) {
  const lang = useLang();
  const dict = useT();
  const t = dict.booking;
  const { loading, user, profile } = useAuth();
  const href = useRouterState({ select: (s) => s.location.href });
  const [guestOpen, setGuestOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Any signed-in account can book — except on its own tours.
  const isOwnTour = !!profile?.organizer_id && profile.organizer_id === tour.organizer?.id;
  const isTourist = !!profile && !isOwnTour;
  const confirmed = !!user?.email_confirmed_at;
  const openBooking = useMyOpenBooking(tour.id, isTourist && confirmed);

  let action: React.ReactNode;
  if (loading || (isTourist && confirmed && openBooking.isPending)) {
    action = <LoadingBlock />;
  } else if (!user) {
    action = (
      <button type="button" className={primaryButton} onClick={() => setGuestOpen(true)}>
        {t.cta}
      </button>
    );
  } else if (isOwnTour) {
    action = (
      <div className="flex flex-col gap-3">
        <p className="rounded-[12px] bg-secondary px-4 py-3 text-center text-[15px] font-semibold text-foreground">
          {t.ownTour}
        </p>
        <Link
          to="/organizer/tours/$tourId/edit"
          params={{ tourId: tour.id }}
          className={secondaryButton}
        >
          {t.editTour}
        </Link>
      </div>
    );
  } else if (!isTourist) {
    action = <LoadingBlock />;
  } else if (!confirmed) {
    const [before, after] = t.unconfirmed.split("{email}");
    action = (
      <div className="flex flex-col gap-3 rounded-[12px] border border-warning/30 bg-warning/10 p-4 text-[15px]">
        <p className="flex gap-2 text-foreground">
          <MailWarning className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
          <span>
            {before}
            <span className="font-semibold">{user.email}</span>
            {after}
          </span>
        </p>
        {user.email ? <ResendConfirmationButton email={user.email} /> : null}
      </div>
    );
  } else if (openBooking.data) {
    action = (
      <div className="flex flex-col gap-3 rounded-[12px] bg-secondary p-4">
        <p className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
          <CircleCheck className="h-5 w-5 shrink-0 text-success" />
          {t.alreadySent}
        </p>
        <Link
          to="/account/bookings"
          search={{ id: openBooking.data.id }}
          className="text-[15px] font-semibold text-primary hover:underline"
        >
          {t.alreadySentLink}
        </Link>
      </div>
    );
  } else {
    action = (
      <button type="button" className={primaryButton} onClick={() => setSheetOpen(true)}>
        {t.cta}
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-5 rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)]">
      <div>
        <p className="text-[28px] font-bold leading-tight text-foreground">
          {dict.catalog.from.replace("{price}", formatNumberIn(lang, tour.price_kgs))}
        </p>
        <p className="text-[14px] text-muted-foreground">{t.perPerson}</p>
      </div>
      {action}

      <Dialog open={guestOpen} onOpenChange={setGuestOpen}>
        <DialogContent className="max-w-[420px] rounded-[16px]">
          <DialogHeader>
            <DialogTitle className="text-[20px] leading-snug">{t.guestTitle}</DialogTitle>
            <DialogDescription className="text-[15px]">{t.guestText}</DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex flex-col gap-3">
            <Link
              to={lang === "en" ? "/en/login" : "/login"}
              search={{ redirect: href }}
              className={primaryButton}
            >
              {t.login}
            </Link>
            <Link
              to={lang === "en" ? "/en/register" : "/register"}
              search={{ redirect: href }}
              className={secondaryButton}
            >
              {t.register}
            </Link>
          </div>
        </DialogContent>
      </Dialog>

      {isTourist && confirmed ? (
        <BookingSheet tour={tour} open={sheetOpen} onOpenChange={setSheetOpen} />
      ) : null}
    </div>
  );
}
