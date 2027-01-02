import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { CircleCheck, Loader2, MailWarning, UsersRound } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ResendConfirmationButton } from "@/components/auth/ResendConfirmationButton";
import { LoadingBlock } from "@/components/LoadingBlock";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePagePart } from "@/hooks/use-page-part";
import { formatNumberIn, routeTo, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { useMyOpenBooking, type PublicTour } from "@/lib/booking";
import { departuresOnly, hasOpenDeparture, useTourDepartures } from "@/lib/departures";
import { DepartureList } from "@/components/booking/DepartureList";
import {
  canGoTogether,
  socialErrorMessage,
  useSocialInstalled,
  useSocialOn,
  useTripAction,
} from "@/lib/social";
import { accountPath } from "@/components/account/paths";
import { EsimSuggestion } from "@/components/world/WorldDetails";
import { ApproxPrice } from "@/components/ApproxPrice";
import { TourWhatsAppButton } from "@/components/tours/WhatsAppButton";
import { TourLeagueDiscount } from "@/components/xp/TourLeagueDiscount";

const primaryButton =
  "press inline-flex h-12 w-full items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 active:bg-primary/85";
const secondaryButton =
  "press inline-flex h-12 w-full items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground hover:bg-secondary active:bg-secondary";

// The booking form (calendar, date-fns) is not in the tour page's bundle: it
// loads for signed-in tourists only, once the page is up (docs/seo.md, «Скорость»).
const loadBookingSheet = () =>
  import("@/components/booking/BookingSheet").then((m) => m.BookingSheet);
// «Поехать с друзьями» (docs/social.md): the trip form with its calendar, on demand.
const loadTripSheet = () =>
  import("@/components/social/CreateTripSheet").then((m) => m.CreateTripSheet);

/** Price + «Оставить заявку» with the right state for the current visitor. */
export function BookingCard({ tour }: { tour: PublicTour }) {
  const lang = useLang();
  const dict = useT();
  const t = dict.booking;
  const { loading, user, profile } = useAuth();
  const href = useRouterState({ select: (s) => s.location.href });
  const [guestOpen, setGuestOpen] = useState(false);
  const {
    Part: BookingSheet,
    open: sheetOpen,
    setOpen: setSheetOpen,
    prepare: prepareSheet,
    opening,
  } = usePagePart(loadBookingSheet, { failed: t.sheetFailed, id: "booking-sheet" });
  const {
    Part: TripSheet,
    open: tripOpen,
    setOpen: setTripOpen,
    opening: tripOpening,
  } = usePagePart(loadTripSheet, { failed: t.sheetFailed, id: "trip-sheet" });
  // The departure chosen in «Ближайшие выезды» (docs/departures.md).
  const [departureId, setDepartureId] = useState<string | null>(null);
  const departures = useTourDepartures(tour.id, tour.format === "group").data;
  // Only departures and none open now: nothing to book until the organizer adds one.
  const noDates = departuresOnly(departures) && !hasOpenDeparture(departures);
  const departureParam = useRouterState({
    select: (s) => (s.location.search as Record<string, unknown>)["departure"],
  });
  const socialOn = useSocialOn();
  const socialInstalled = useSocialInstalled(!loading && !user).data;

  // Any signed-in account can book — except on its own tours.
  const isOwnTour = !!profile?.organizer_id && profile.organizer_id === tour.organizer?.id;
  const isTourist = !!profile && !isOwnTour;
  const confirmed = !!user?.email_confirmed_at;
  const openBooking = useMyOpenBooking(tour.id, isTourist && confirmed);
  const canBook = isTourist && confirmed;
  useEffect(() => {
    if (canBook) prepareSheet();
  }, [canBook, prepareSheet]);
  const cardRef = useRef<HTMLDivElement>(null);
  const cardInView = useInView(cardRef);
  // «Поехать с друзьями»: a group needs room for two (not on a one-seat tour, not
  // from a request that already takes every seat).
  const tripAction = useTripAction();
  const navigate = useNavigate();
  const groupable = canGoTogether(tour, openBooking.data?.participants_count ?? 1);
  const withFriends = () => {
    if (!user) return setGuestOpen(true);
    const from = openBooking.data?.id;
    if (!from) return setTripOpen(true);
    // A request for this tour is already open: the friends join that one.
    tripAction.mutate(
      { kind: "create", tourId: tour.id, date: null, seats: null, note: null, fromBooking: from },
      {
        onSuccess: (r) => {
          const code = (r as { code?: string } | null)?.code;
          if (code) void navigate({ to: routeTo(lang, "/trips/$code"), params: { code } });
        },
        onError: (e) => toast.error(socialErrorMessage(e, lang)),
      },
    );
  };
  // What «Оставить заявку» does now, when it is offered at all.
  const book =
    noDates ||
    loading ||
    (user && (!isTourist || !confirmed || openBooking.isPending || openBooking.data))
      ? null
      : user
        ? () => {
            // The form of a chosen date did not load: this tap opens it, with the date.
            if (BookingSheet) setDepartureId(null);
            setSheetOpen(true);
          }
        : () => setGuestOpen(true);
  // A departure from the list: the form opens with it chosen.
  const bookDeparture = book
    ? (id: string) => {
        if (!user) return setGuestOpen(true);
        setDepartureId(id);
        setSheetOpen(true);
      }
    : null;
  // «Освободилось место» leads here with ?departure=<id>: the form opens with it.
  useEffect(() => {
    if (typeof departureParam !== "string" || !canBook || !departures || openBooking.data) return;
    if (!departures.departures.some((d) => d.id === departureParam && d.status === "open")) return;
    setDepartureId(departureParam);
    setSheetOpen(true);
  }, [departureParam, canBook, departures, openBooking.data, setSheetOpen]);
  const free = tour.price_kgs <= 0;
  const price = free
    ? dict.catalog.free
    : dict.catalog.from.replace("{price}", formatNumberIn(lang, tour.price_kgs));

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
          to={accountPath(lang, "bookings")}
          search={{ id: openBooking.data.id }}
          className="text-[15px] font-semibold text-primary hover:underline"
        >
          {t.alreadySentLink}
        </Link>
        {/* A trip abroad: the internet for it (docs/world-tours.md). */}
        <EsimSuggestion world={tour.world} compact />
      </div>
    );
  } else if (noDates) {
    action = (
      <p
        className="rounded-[12px] bg-secondary px-4 py-3 text-center text-[15px] font-semibold text-muted-foreground"
        data-testid="no-departures"
      >
        {t.departures.none}
      </p>
    );
  } else {
    action = (
      <button type="button" className={primaryButton} aria-busy={opening} onClick={() => book?.()}>
        {opening ? <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden /> : null}
        {t.cta}
      </button>
    );
  }

  return (
    <div
      ref={cardRef}
      className="flex flex-col gap-5 rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)]"
    >
      <div>
        <p className="text-[28px] font-bold leading-tight text-foreground">{price}</p>
        <p className="text-[14px] text-muted-foreground">{t.perPerson}</p>
        {free ? null : <ApproxPrice som={tour.price_kgs} long className="block text-[14px]" />}
      </div>
      {/* The organizer's league discount (docs/xp.md, «Награды»), not on one's own tour. */}
      {free || isOwnTour ? null : <TourLeagueDiscount tourId={tour.id} />}
      {departures?.departures.length ? (
        <DepartureList
          tourId={tour.id}
          data={departures}
          onBook={bookDeparture}
          onWait={
            isOwnTour
              ? null
              : () => {
                  if (user) return true;
                  setGuestOpen(true);
                  return false;
                }
          }
        />
      ) : null}
      {action}
      {/* «Написать в WhatsApp» (docs/whatsapp-button.md): not on one's own tour. */}
      {isOwnTour ? null : <TourWhatsAppButton tour={tour} />}
      {/* «Поехать с друзьями»: one request for the whole group (docs/social.md).
          A guest signs in first and comes back here. */}
      {!loading &&
      !isOwnTour &&
      groupable &&
      !departuresOnly(departures) &&
      (user ? socialOn && isTourist && confirmed : socialInstalled) ? (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className={secondaryButton}
            data-testid="go-with-friends"
            disabled={tripAction.isPending}
            aria-busy={tripOpening}
            onClick={withFriends}
          >
            {tripOpening ? (
              <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden />
            ) : (
              <UsersRound className="mr-2 h-5 w-5" aria-hidden />
            )}
            {dict.social.tour.withFriends}
          </button>
          <p className="text-center text-[13px] text-muted-foreground">
            {dict.social.tour.withFriendsHint}
          </p>
        </div>
      ) : null}

      <Dialog open={guestOpen} onOpenChange={setGuestOpen}>
        <DialogContent className="max-w-[420px] rounded-[16px]">
          <DialogHeader>
            <DialogTitle className="text-[20px] leading-snug">{t.guestTitle}</DialogTitle>
            <DialogDescription className="text-[15px]">{t.guestText}</DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex flex-col gap-3">
            <Link
              to={routeTo(lang, "/login")}
              search={{ redirect: href }}
              className={primaryButton}
            >
              {t.login}
            </Link>
            <Link
              to={routeTo(lang, "/register")}
              search={{ redirect: href }}
              className={secondaryButton}
            >
              {t.register}
            </Link>
          </div>
        </DialogContent>
      </Dialog>

      {canBook && BookingSheet ? (
        <BookingSheet
          tour={tour}
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          departures={departures}
          departureId={departureId}
        />
      ) : null}

      {tripOpen && TripSheet ? (
        <TripSheet
          tour={{
            id: tour.id,
            title: tour.title,
            min_participants: tour.min_participants,
            max_participants: tour.max_participants,
          }}
          open={tripOpen}
          onOpenChange={setTripOpen}
        />
      ) : null}

      {book && !cardInView ? (
        <BookingBar
          price={price}
          som={free ? 0 : tour.price_kgs}
          perPerson={free ? null : t.perPerson}
          label={t.cta}
          busy={opening}
          onBook={book}
          whatsapp={isOwnTour ? null : <TourWhatsAppButton tour={tour} compact />}
        />
      ) : null}
    </div>
  );
}

/** Whether the element is on screen; true until known, so nothing flashes. */
function useInView(ref: React.RefObject<HTMLElement | null>) {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setInView(!!entry?.isIntersecting));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return inView;
}

/**
 * Phones: the price and «Оставить заявку» stay at hand while the booking card
 * (at the end of the page) is off screen — above the tab bar when there is
 * one (--tabbar-offset, docs/app-shell.md). In <body>, so page transitions
 * (which move the main column) do not move it.
 */
function BookingBar({
  price,
  som,
  perPerson,
  label,
  busy,
  onBook,
  whatsapp,
}: {
  price: string;
  /** For «≈ $29» after «за человека» (src/lib/currency.ts). */
  som: number;
  perPerson: string | null;
  label: string;
  /** Tapped, and the form is still loading. */
  busy: boolean;
  onBook: () => void;
  /** The WhatsApp icon button next to «Оставить заявку», when the tour has a number. */
  whatsapp?: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(
    <div
      data-booking-bar
      className="app-floating fixed z-30 flex items-center gap-3 rounded-[16px] border border-border bg-card py-2.5 pl-4 pr-2.5 shadow-[var(--shadow-card-hover)] lg:hidden"
      style={{ bottom: "max(var(--tabbar-offset), calc(12px + var(--safe-bottom)))" }}
    >
      {/* The amount is never cut («1 250 000 сом» at 320 px): the button gives way and wraps. */}
      <div className="shrink-0">
        <p className="whitespace-nowrap text-[17px] font-bold leading-tight text-foreground">
          {price}
        </p>
        {perPerson ? (
          <p className="whitespace-nowrap text-[13px] text-muted-foreground">
            {perPerson}
            <ApproxPrice som={som} className="ml-1" />
          </p>
        ) : null}
      </div>
      {whatsapp ? <div className="ml-auto">{whatsapp}</div> : null}
      <button
        type="button"
        onClick={onBook}
        aria-busy={busy}
        className="press ml-auto inline-flex min-h-11 min-w-0 items-center justify-center rounded-[12px] bg-primary px-4 py-2 text-center text-[15px] font-semibold leading-tight text-primary-foreground hover:bg-primary/90 active:bg-primary/85"
      >
        {busy ? <Loader2 className="mr-2 h-5 w-5 shrink-0 animate-spin" aria-hidden /> : null}
        {label}
      </button>
    </div>,
    document.body,
  );
}
