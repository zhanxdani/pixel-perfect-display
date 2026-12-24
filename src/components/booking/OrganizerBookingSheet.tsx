import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExperiencedBadge, LeagueBadge } from "@/components/xp/LeagueBadge";
import { leagueDefs, useOrganizerBookingLeagues, useXpCatalog } from "@/lib/xp";
import type { OrganizerGroup } from "@/lib/social";
import { untypedSupabase } from "@/lib/tours";
import {
  CalendarDays,
  Check,
  CheckCheck,
  Flag,
  Languages,
  Mail,
  MessageCircle,
  Phone,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { ChatButton } from "@/components/booking/BookingChat";
import { BookingStatusBadge } from "@/components/booking/BookingStatusBadge";
import { ReasonDialog } from "@/components/booking/ReasonDialog";
import { LoadingBlock } from "@/components/LoadingBlock";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import {
  allowedActions,
  bookingStatusErrorMessage,
  formatBookingDate,
  useBookingHistory,
  useChangeBookingStatus,
  useOrganizerWhatsappLink,
  type BookingStatus,
  type OrganizerBooking,
} from "@/lib/booking";
import { formatPrice } from "@/lib/organizer";
import { useFlag } from "@/lib/siteFlags";
import { LeagueDiscountNote } from "@/components/xp/LeagueDiscountNote";
import { useDisputeXpMark, useOrganizerXpMarks, xpDisputeErrorCode } from "@/lib/xpMarks";

const t = ru.booking;
const o = staffTexts.organizer.bookings;

const dateTime = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

export function OrganizerBookingSheet({
  booking: b,
  group = null,
  organizerName,
  onClose,
  onChat,
}: {
  booking: OrganizerBooking | null;
  /** A booking of a group trip (docs/social.md): first names, no contacts. */
  group?: OrganizerGroup | null;
  organizerName: string;
  onClose: () => void;
  /** «Написать туристу»: the chat of the booking (docs/booking-chat.md). */
  onChat?: ((bookingId: string) => void) | undefined;
}) {
  return (
    <Sheet open={!!b} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-[480px]"
      >
        {b ? (
          <Details
            key={b.id}
            booking={b}
            group={group}
            organizerName={organizerName}
            onChat={onChat && b.has_account ? () => onChat(b.id) : undefined}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function Details({
  booking: b,
  group,
  organizerName,
  onChat,
}: {
  booking: OrganizerBooking;
  group: OrganizerGroup | null;
  organizerName: string;
  onChat?: (() => void) | undefined;
}) {
  const change = useChangeBookingStatus();
  const history = useBookingHistory(b.id);
  const [reasonFor, setReasonFor] = useState<"rejected" | "cancelled" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const actions = allowedActions(b, "organizer");

  const run = (status: BookingStatus, reason?: string) => {
    setError(null);
    change.mutate(
      { id: b.id, status, ...(reason ? { reason } : {}) },
      {
        onSuccess: () => setReasonFor(null),
        onError: (e) => setError(bookingStatusErrorMessage(e)),
      },
    );
  };

  // The message is in the tourist's language (Russian, English or Kyrgyz).
  const wa = useOrganizerWhatsappLink({
    phone: b.contact_phone,
    name: b.contact_name,
    language: b.language,
    tourTitle: b.tour?.title ?? "",
    date: b.desired_date,
    organizerName,
  });

  return (
    <>
      <SheetHeader className="space-y-2 border-b border-border p-6 pr-12 text-left">
        <div className="flex items-center gap-2">
          <SheetTitle className="text-[22px] font-bold text-foreground">
            {o.detailsTitle}
          </SheetTitle>
          <BookingStatusBadge status={b.status} />
        </div>
        <SheetDescription asChild>
          <div className="text-[15px] text-muted-foreground">
            {b.tour ? (
              <Link
                to="/tours/$slug"
                params={{ slug: b.tour.slug }}
                target="_blank"
                className="font-semibold text-primary hover:underline"
              >
                {b.tour.title}
              </Link>
            ) : (
              t.tourUnavailable
            )}
          </div>
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-1 flex-col gap-6 p-6">
        <DepartureNote bookingId={b.id} tourId={b.tour?.id ?? null} />
        <dl className="grid grid-cols-2 gap-4">
          <Fact icon={CalendarDays} label={o.date} value={formatBookingDate(b.desired_date)} />
          <Fact
            icon={Users}
            label={o.participants}
            value={
              t.people.replace("{count}", String(b.participants_count)) +
              (b.tour
                ? ` · ${t.total.replace("{total}", formatPrice(b.tour.price_kgs * b.participants_count))}`
                : "")
            }
          />
        </dl>

        {/* The league discount, fixed in the booking (docs/xp.md, «Награды»). */}
        {b.league_discount ? <LeagueDiscountNote snapshot={b.league_discount} /> : null}

        {group ? (
          <section
            className="flex flex-col gap-1.5 rounded-[12px] bg-secondary p-4"
            data-testid="organizer-group"
          >
            <h3 className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-primary">
              <Users className="h-4 w-4" />
              {group.supplement
                ? `${o.groupSupplement} · ${t.people.replace("{count}", String(b.participants_count))}`
                : o.group.replace("{count}", String(b.participants_count))}
            </h3>
            <p className="text-[15px] font-semibold text-foreground">
              {group.names.join(", ")}
              {group.without_account > 0
                ? ` ${o.groupWithout.replace("{count}", String(group.without_account))}`
                : ""}
            </p>
            <p className="text-[13px] text-muted-foreground">{o.groupNote}</p>
          </section>
        ) : null}

        {b.comment ? (
          <section>
            <h3 className="text-[14px] font-semibold text-muted-foreground">{t.comment}</h3>
            <p className="mt-1 whitespace-pre-line text-[15px] text-foreground">{b.comment}</p>
          </section>
        ) : null}

        <section className="rounded-[12px] border border-border p-4">
          <h3 className="text-[14px] font-semibold text-muted-foreground">{o.tourist}</h3>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-[17px] font-bold text-foreground">
            {b.contact_name}
            <TravellerLeague bookingId={b.id} />
          </p>
          {b.language !== "ru" ? (
            <p className="mt-2 flex items-start gap-2 rounded-[10px] bg-secondary px-3 py-2 text-[14px] text-foreground">
              <Languages className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              {o.languageHint.replace("{lang}", ru.langNames[b.language])}
            </p>
          ) : null}
          <div className="mt-2 flex flex-col gap-1.5 text-[15px]">
            {/* A deleted account's closed request has no phone (docs/account-deletion.md). */}
            {b.contact_phone ? (
              <a
                href={`tel:${b.contact_phone.replace(/[^\d+]/g, "")}`}
                className="inline-flex min-h-10 items-center gap-2 font-semibold text-foreground hover:text-primary"
              >
                <Phone className="h-4 w-4 text-muted-foreground" />
                {b.contact_phone}
              </a>
            ) : null}
            {b.contact_email ? (
              <a
                href={`mailto:${b.contact_email}`}
                className="inline-flex items-center gap-2 text-foreground hover:text-primary"
              >
                <Mail className="h-4 w-4 text-muted-foreground" />
                {b.contact_email}
              </a>
            ) : null}
          </div>
          {wa ? (
            <a
              href={wa}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-[12px] bg-success px-4 text-[15px] font-semibold text-primary-foreground transition-opacity duration-150 hover:opacity-90"
            >
              <MessageCircle className="h-5 w-5" />
              {t.actions.whatsapp}
            </a>
          ) : null}
          {onChat ? (
            <div className="mt-3">
              <ChatButton bookingId={b.id} role="organizer" onOpen={onChat} />
            </div>
          ) : null}
        </section>

        {b.cancel_reason && (b.status === "rejected" || b.status === "cancelled") ? (
          <p className="rounded-[10px] bg-muted px-3 py-2 text-[14px] text-muted-foreground">
            {t.reasonLabel.replace("{reason}", b.cancel_reason)}
          </p>
        ) : null}

        {b.status === "completed" ? <XpMarkNote bookingId={b.id} /> : null}

        <section>
          <h3 className="text-[14px] font-semibold text-muted-foreground">{t.history.title}</h3>
          {history.isPending ? (
            <LoadingBlock className="mt-2" />
          ) : (
            <ol className="mt-3 flex flex-col gap-3 border-l border-border pl-4">
              {(history.data ?? []).map((h) => (
                <li key={h.id} className="relative">
                  <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-primary" />
                  <p className="text-[15px] font-semibold text-foreground">
                    {h.from_status === null
                      ? t.history.created
                      : (t.status[h.to_status as BookingStatus] ?? h.to_status)}
                    {h.changed_by_role === "tourist" ||
                    h.changed_by_role === "organizer" ||
                    h.changed_by_role === "admin" ? (
                      <span className="font-normal text-muted-foreground">
                        {" "}
                        ·{" "}
                        {h.changed_by_role === "tourist"
                          ? t.history.byTourist
                          : h.changed_by_role === "admin"
                            ? t.history.byAdmin
                            : t.history.byOrganizer}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    {dateTime.format(new Date(h.created_at))}
                  </p>
                  {h.reason ? (
                    <p className="mt-0.5 text-[14px] text-muted-foreground">{h.reason}</p>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {actions.length > 0 ? (
        <div className="sticky bottom-0 flex flex-col gap-2 border-t border-border bg-card p-6 pb-[calc(1.5rem+var(--safe-bottom))]">
          {error && !reasonFor ? (
            <p role="alert" className="text-[14px] text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {actions.includes("accepted") ? (
              <ActionButton
                primary
                onClick={() => run("accepted")}
                disabled={change.isPending}
                icon={Check}
              >
                {t.actions.accept}
              </ActionButton>
            ) : null}
            {actions.includes("completed") ? (
              <ActionButton
                primary
                onClick={() => run("completed")}
                disabled={change.isPending}
                icon={CheckCheck}
              >
                {t.actions.complete}
              </ActionButton>
            ) : null}
            {actions.includes("rejected") ? (
              <ActionButton
                onClick={() => setReasonFor("rejected")}
                disabled={change.isPending}
                icon={X}
              >
                {t.actions.reject}
              </ActionButton>
            ) : null}
            {actions.includes("cancelled") ? (
              <ActionButton
                onClick={() => setReasonFor("cancelled")}
                disabled={change.isPending}
                icon={X}
              >
                {t.actions.cancel}
              </ActionButton>
            ) : null}
          </div>
        </div>
      ) : null}

      <ReasonDialog
        open={!!reasonFor}
        title={reasonFor === "rejected" ? t.reasonDialog.rejectTitle : t.reasonDialog.cancelTitle}
        audience="tourist"
        reasons={
          reasonFor === "rejected" ? t.reasonDialog.organizerReject : t.reasonDialog.organizerCancel
        }
        pending={change.isPending}
        error={reasonFor ? error : null}
        onCancel={() => setReasonFor(null)}
        onSubmit={(reason) => reasonFor && run(reasonFor, reason)}
      />
    </>
  );
}

function Fact({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof CalendarDays;
  label: string;
  value: string;
}) {
  return (
    <div>
      <dt className="flex items-center gap-1.5 text-[14px] font-semibold text-muted-foreground">
        <Icon className="h-4 w-4" />
        {label}
      </dt>
      <dd className="mt-1 text-[15px] font-semibold text-foreground">{value}</dd>
    </div>
  );
}

function ActionButton({
  primary = false,
  icon: Icon,
  children,
  ...props
}: {
  primary?: boolean;
  icon: typeof Check;
  children: string;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      {...props}
      className={
        primary
          ? "inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60"
          : "inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-destructive transition-colors duration-150 hover:bg-destructive/5 disabled:opacity-60"
      }
    >
      <Icon className="h-4 w-4" />
      {children}
    </button>
  );
}

/**
 * «Турист отметил тур состоявшимся» (docs/xp.md, «Отметка туриста»): the
 * participants get experience after a week unless the organizer disputes the
 * mark here. Nothing when the organizer marked it, or before the migration.
 */
function XpMarkNote({ bookingId }: { bookingId: string }) {
  const x = o.xpMark;
  const mark = useOrganizerXpMarks(true).data?.get(bookingId);
  const dispute = useDisputeXpMark();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!mark) return null;

  const submit = () => {
    setError(null);
    dispute.mutate(
      { bookingId, note: note.trim() || null },
      {
        onSuccess: () => setOpen(false),
        onError: (e) => {
          const code = xpDisputeErrorCode(e);
          setError(
            code === "xp_dispute_too_late" ||
              code === "xp_dispute_already" ||
              code === "xp_dispute_note_too_long"
              ? x.errors[code]
              : x.errors.other,
          );
        },
      },
    );
  };

  return (
    <section
      className="flex flex-col gap-2 rounded-[12px] border border-border p-4"
      data-testid="xp-mark"
    >
      <h3 className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-foreground">
        <Flag className="h-4 w-4 text-primary" aria-hidden />
        {x.title}
      </h3>
      {mark.disputed_at ? (
        <p className="text-[14px] text-muted-foreground" data-testid="xp-mark-disputed">
          {x.disputed.replace("{date}", dateTime.format(new Date(mark.disputed_at)))}
        </p>
      ) : mark.can_dispute ? (
        <>
          <p className="text-[14px] text-muted-foreground">
            {x.text.replace("{date}", dateTime.format(new Date(mark.award_after)))}
          </p>
          {open ? (
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1 text-[14px] font-semibold text-muted-foreground">
                {x.noteLabel}
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={500}
                  rows={3}
                  className="rounded-[12px] border border-input bg-card px-3 py-2 text-[15px] font-normal text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
                />
              </label>
              {error ? (
                <p role="alert" className="text-[14px] text-destructive">
                  {error}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <ActionButton onClick={submit} disabled={dispute.isPending} icon={Flag}>
                  {x.confirm}
                </ActionButton>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  disabled={dispute.isPending}
                  className="inline-flex h-11 flex-1 items-center justify-center rounded-[12px] px-4 text-[15px] font-semibold text-muted-foreground hover:bg-secondary disabled:opacity-60"
                >
                  {x.cancel}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex">
              <ActionButton onClick={() => setOpen(true)} disabled={false} icon={Flag}>
                {x.dispute}
              </ActionButton>
            </div>
          )}
        </>
      ) : (
        <p className="text-[14px] text-muted-foreground">
          {x.closed.replace("{date}", dateTime.format(new Date(mark.award_after)))}
        </p>
      )}
    </section>
  );
}

/**
 * A booking on a departure (docs/departures.md): «Запись на выезд», a link
 * to the tour's departures and, with the flag participants_list, to the
 * departure's participants. Read on its own so the list of bookings works on
 * a database without the departures migration.
 */
function DepartureNote({ bookingId, tourId }: { bookingId: string; tourId: string | null }) {
  // The participants of the departure (docs/departures.md, «Участники выезда»).
  const participants = useFlag("participants_list");
  const q = useQuery({
    queryKey: ["bookings", "departure", bookingId],
    queryFn: async () => {
      const { data, error } = await untypedSupabase
        .from("bookings")
        .select("departure_id")
        .eq("id", bookingId)
        .maybeSingle();
      return error
        ? null
        : ((data as { departure_id: string | null } | null)?.departure_id ?? null);
    },
  });
  if (!q.data || !tourId) return null;
  return (
    <p
      className="flex flex-wrap items-center gap-x-2 rounded-[12px] bg-secondary px-4 py-2.5 text-[14px] text-foreground"
      data-testid="booking-departure"
    >
      <span className="font-semibold">{o.departure}</span>
      <Link
        to="/organizer/tours/$tourId/departures"
        params={{ tourId }}
        className="font-semibold text-primary hover:underline"
      >
        {o.departureLink}
      </Link>
      {participants ? (
        <Link
          to="/organizer/tours/$tourId/departures/$departureId"
          params={{ tourId, departureId: q.data }}
          className="font-semibold text-primary hover:underline"
          data-testid="booking-participants"
        >
          {staffTexts.organizer.departures.participants}
        </Link>
      ) : null}
    </p>
  );
}

/**
 * The traveller's league and «Опытный турист» (Gold and up) at the name in the
 * organizer's booking (spec 6 and 10.3; docs/xp.md), behind the flag «battle».
 */
function TravellerLeague({ bookingId }: { bookingId: string }) {
  const league = useOrganizerBookingLeagues([bookingId])[bookingId];
  const catalog = useXpCatalog(!!league).data;
  if (!league) return null;
  const leagues = leagueDefs(catalog);
  return (
    <>
      <LeagueBadge league={league} size="sm" />
      <ExperiencedBadge league={league} leagues={leagues} />
    </>
  );
}
