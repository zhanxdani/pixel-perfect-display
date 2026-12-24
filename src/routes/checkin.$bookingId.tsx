import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Phone, Users, UserX } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { RequireRole } from "@/components/auth/RequireRole";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import staffTexts from "@/i18n/staffTexts";
import { dbErrorMessage } from "@/i18n/errors";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { departureDate } from "@/lib/departures";
import {
  telLink,
  useMarkAttendance,
  useParticipants,
  type Attendance,
  type Participant,
  type ParticipantsList,
} from "@/lib/participants";
import { staffHead } from "@/lib/seo";
import { useFlag } from "@/lib/siteFlags";

const t = staffTexts.organizer.checkin;
const common = staffTexts.organizer.participants;

/**
 * What the QR code of a traveller's ticket opens (docs/departures.md, «Отметка
 * по билету»): the guide points the phone's camera at it and marks «Пришёл».
 * It works for the organizer of the tour only. Anyone else, and an id without
 * a booking, gets the same answer, with nothing about the booking.
 */
export const Route = createFileRoute("/checkin/$bookingId")({
  head: staffHead((s) => `${s.organizer.checkin.title} — Tourricon`),
  component: () => (
    <RequireRole need="user">
      <div className="container-page section-y">
        <div className="mx-auto flex max-w-md flex-col gap-5" data-testid="checkin">
          <CheckIn />
        </div>
      </div>
    </RequireRole>
  ),
});

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const markTime = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Asia/Bishkek",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

/** Where the booking is on the organizer's lists; null: not one of their tours, or there is no such booking. */
function useOwnBooking(id: string) {
  const { profile } = useAuth();
  const organizerId = profile?.organizer_id ?? null;
  return useQuery({
    queryKey: ["checkin", organizerId, id],
    queryFn: async () => {
      if (!organizerId || !UUID.test(id)) return null;
      const { data, error } = await supabase
        .from("bookings")
        .select("status, tour_id, departure_id, desired_date, tours!inner(organizer_id)")
        .eq("id", id)
        .eq("tours.organizer_id", organizerId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

function CheckIn() {
  const { bookingId } = Route.useParams();
  const booking = useOwnBooking(bookingId);
  if (booking.isPending) return <LoadingBlock />;
  if (booking.isError) return <ErrorBlock onRetry={() => void booking.refetch()} />;
  const b = booking.data;
  if (!b) {
    return (
      <Notice title={t.notYours} text={t.notYoursText}>
        <Link to="/" className={quietButton}>
          {t.home}
        </Link>
      </Notice>
    );
  }
  if (b.status === "new") {
    return (
      <Notice title={t.newTitle} text={t.newText}>
        <Link to="/organizer/bookings" className={quietButton}>
          {t.toBookings}
        </Link>
      </Notice>
    );
  }
  if (b.status !== "accepted" && b.status !== "completed") {
    return <Notice title={t.cancelledTitle} text={t.cancelledText} />;
  }
  return <Ticket id={bookingId} tourId={b.tour_id} day={b.departure_id ?? b.desired_date} />;
}

const quietButton =
  "press inline-flex h-12 items-center justify-center gap-2 rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground hover:bg-secondary disabled:opacity-60";

function Notice({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3" data-testid="checkin-notice">
      <h1 className="h2-display text-foreground">{title}</h1>
      <p className="text-[16px] text-muted-foreground">{text}</p>
      {children}
    </div>
  );
}

function Ticket({ id, tourId, day }: { id: string; tourId: string; day: string }) {
  const list = useParticipants(tourId, day);
  if (list.isPending) return <LoadingBlock />;
  const p = list.data?.list.accepted.find((one) => one.id === id.toLowerCase());
  if (!list.data || !p) return <ErrorBlock onRetry={() => void list.refetch()} />;
  // Without the network the list is a saved copy: a mark could not be sent.
  return <TicketView p={p} list={list.data.list} day={day} online={!list.data.savedAt} />;
}

function TicketView({
  p,
  list,
  day,
  online,
}: {
  p: Participant;
  list: ParticipantsList;
  day: string;
  online: boolean;
}) {
  const listOpen = useFlag("participants_list");
  const mark = useMarkAttendance(list.tour.id, day);
  const set = (status: Attendance | null) =>
    mark.mutate(
      { bookingId: p.id, status },
      {
        onSuccess: () => toast.success(status ? common.markSaved : common.markCleared),
        onError: (e) => toast.error(dbErrorMessage(e, "ru", common.errors)),
      },
    );
  const tel = telLink(p.contact_phone);
  const time = p.marked_at ? markTime.format(new Date(p.marked_at)) : "";

  return (
    <>
      <div>
        <h1 className="text-[15px] font-semibold text-muted-foreground">{t.title}</h1>
        <p className="mt-1 text-[17px] font-bold text-foreground">{list.tour.title}</p>
        <p className="text-[15px] text-muted-foreground">{departureDate("ru", list.date)}</p>
      </div>

      <section className="flex flex-col gap-4 rounded-[20px] border border-border bg-card p-5">
        <div>
          <p className="h2-display break-words text-foreground" data-testid="checkin-name">
            {p.contact_name}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-[17px] font-semibold text-foreground">
            <Users className="h-5 w-5 text-primary" aria-hidden />
            {common.peopleCount.replace("{n}", String(p.participants_count))}
          </p>
        </div>

        {p.attendance ? (
          <>
            <p
              className={
                p.attendance === "present"
                  ? "flex items-center gap-3 rounded-[16px] bg-success px-5 py-4 text-[20px] font-bold text-primary-foreground"
                  : "flex items-center gap-3 rounded-[16px] bg-destructive px-5 py-4 text-[20px] font-bold text-destructive-foreground"
              }
              role="status"
              data-testid="checkin-mark"
            >
              {p.attendance === "present" ? (
                <Check className="h-7 w-7 shrink-0" aria-hidden />
              ) : (
                <UserX className="h-7 w-7 shrink-0" aria-hidden />
              )}
              {(p.attendance === "present" ? t.present : t.noShow).replace("{time}", time)}
            </p>
            <button
              type="button"
              className={quietButton}
              disabled={mark.isPending || !online}
              onClick={() => set(null)}
            >
              {t.clear}
            </button>
          </>
        ) : list.can_mark ? (
          <>
            <button
              type="button"
              className="press inline-flex h-16 items-center justify-center gap-3 rounded-[16px] bg-success px-5 text-[20px] font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60"
              disabled={mark.isPending || !online}
              onClick={() => set("present")}
            >
              <Check className="h-7 w-7" aria-hidden />
              {t.markPresent}
            </button>
            <button
              type="button"
              className={quietButton}
              disabled={mark.isPending || !online}
              onClick={() => set("no_show")}
            >
              {t.markNoShow}
            </button>
          </>
        ) : (
          <p className="rounded-[12px] bg-secondary px-4 py-3 text-[15px] text-foreground">
            {common.markHint}
          </p>
        )}

        {tel ? (
          <a href={tel} className={quietButton}>
            <Phone className="h-4 w-4" aria-hidden />
            {p.contact_phone}
          </a>
        ) : null}
        {p.comment ? (
          <p className="whitespace-pre-line rounded-[10px] bg-secondary px-3 py-2 text-[14px] text-foreground">
            {p.comment}
          </p>
        ) : null}
      </section>

      {listOpen ? (
        <Link
          to="/organizer/tours/$tourId/departures/$departureId"
          params={{ tourId: list.tour.id, departureId: day }}
          className={quietButton}
        >
          <Users className="h-4 w-4" aria-hidden />
          {t.toList}
        </Link>
      ) : null}
    </>
  );
}
