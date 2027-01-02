import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Check,
  CloudOff,
  Download,
  Languages,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Printer,
  UserX,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { dbErrorMessage } from "@/i18n/errors";
import { useOrganizerWhatsappLink } from "@/lib/booking";
import { downloadCsv } from "@/lib/csv";
import { departureDate } from "@/lib/departures";
import { hasNativeTabs } from "@/lib/iosApp";
import { canSaveFiles } from "@/lib/saveFile";
import { useMyOrganizer } from "@/lib/organizer";
import {
  groupNames,
  isDateKey,
  participantsCsv,
  participantsFileName,
  telLink,
  useMarkAttendance,
  useParticipants,
  type Attendance,
  type Participant,
  type ParticipantsList,
} from "@/lib/participants";
import { staffHead } from "@/lib/seo";
import { useFlag, useSiteFlagsQuery } from "@/lib/siteFlags";
import { plural } from "@/lib/tours";
import { cn } from "@/lib/utils";

const t = staffTexts.organizer.participants;

export const Route = createFileRoute("/organizer/_cabinet/tours/$tourId/departures/$departureId")({
  head: staffHead((s) => `${s.organizer.participants.title} — Tourricon`),
  component: ParticipantsPage,
});

const errorText = (e: unknown) => dbErrorMessage(e, "ru", t.errors);

const toolButton =
  "press inline-flex h-11 items-center justify-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground hover:bg-secondary disabled:opacity-60";

const savedTime = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

/** «Едут 5 человек». */
function goingText(n: number) {
  return `${plural(n, t.going.one, t.going.many, t.going.many)} ${n} ${plural(n, ...t.people)}`;
}

/**
 * «Участники выезда» (docs/departures.md): the guide's list before and on the
 * day of a departure — the confirmed bookings with «Позвонить», «WhatsApp»
 * and the marks «Пришёл» / «Не пришёл», the new requests apart, a print
 * version and a CSV file. `departureId` is a departure's id, or a date
 * (yyyy-MM-dd) for the bookings of a day without a departure. The last list
 * stays in the browser: without the network it is shown with its time. The
 * apps' pages have no print and no CSV: a web view prints nothing and opens no
 * file made on the page.
 */
function ParticipantsPage() {
  const { tourId, departureId } = Route.useParams();
  const flags = useSiteFlagsQuery();
  const on = useFlag("participants_list");
  const q = useParticipants(tourId, departureId, on);

  if (!on) {
    if (flags.isPending) return <LoadingBlock />;
    return <BackOnly tourId={tourId} text={t.unavailable} />;
  }
  // A list once shown stays on a failed refresh.
  if (q.data) {
    return <ParticipantsView key={departureId} list={q.data.list} savedAt={q.data.savedAt} />;
  }
  if (q.isPending) return <LoadingBlock />;
  const hint = (q.error as { hint?: string } | null)?.hint;
  if (hint === "departure_not_found" || hint === "tour_not_found" || hint === "tour") {
    return <BackOnly tourId={tourId} text={t.notFound} />;
  }
  return <ErrorBlock onRetry={() => void q.refetch()} />;
}

function BackLink({ tourId }: { tourId: string }) {
  return (
    <Link
      to="/organizer/tours/$tourId/departures"
      params={{ tourId }}
      className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-muted-foreground hover:text-primary"
    >
      <ArrowLeft className="h-4 w-4" />
      {t.back}
    </Link>
  );
}

function BackOnly({ tourId, text }: { tourId: string; text: string }) {
  return (
    <div className="flex flex-col gap-3" data-testid="participants-unavailable">
      <BackLink tourId={tourId} />
      <h1 className="h2-display text-foreground">{text}</h1>
    </div>
  );
}

function ParticipantsView({ list, savedAt }: { list: ParticipantsList; savedAt: string | null }) {
  const { departureId } = Route.useParams();
  const organizerName = useMyOrganizer().data?.display_name ?? "";
  const date = departureDate("ru", list.date);
  const d = list.departure;

  return (
    <div className="flex flex-col gap-6" data-testid="participants-page">
      <div className="flex flex-col gap-3">
        <BackLink tourId={list.tour.id} />
        <div>
          <h1 className="h2-display text-foreground">
            {isDateKey(departureId) ? t.titleDate : t.title}
          </h1>
          <p className="mt-1 text-[16px] font-semibold text-foreground">{list.tour.title}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-muted-foreground">
            <span className="font-semibold text-foreground" data-testid="participants-date">
              {date}
            </span>
            {d ? (
              <span data-testid="participants-taken">
                {t.taken.replace("{taken}", String(d.taken)).replace("{seats}", String(d.seats))}
              </span>
            ) : null}
            {d?.status === "cancelled" ? (
              <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 text-[12px] font-semibold text-destructive">
                {t.cancelledBadge}
              </span>
            ) : null}
          </p>
          <p className="mt-2 flex items-start gap-2 text-[15px] text-foreground">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span>
              <span className="font-semibold">{t.startPoint}:</span>{" "}
              {list.tour.start_point?.trim() || (
                <span className="text-muted-foreground">{t.noStartPoint}</span>
              )}
            </span>
          </p>
        </div>
      </div>

      {savedAt ? (
        <p
          className="flex items-center gap-2 rounded-[12px] bg-warning/15 px-4 py-3 text-[15px] font-semibold text-foreground"
          role="status"
          data-testid="participants-offline"
        >
          <CloudOff className="h-5 w-5 shrink-0 text-warning" aria-hidden />
          {t.offline.replace("{time}", savedTime.format(new Date(savedAt)))}
        </p>
      ) : null}

      <section
        className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-secondary p-4"
        aria-label={t.title}
      >
        <div>
          <p className="text-[22px] font-bold text-foreground" data-testid="participants-going">
            {goingText(list.going)}
          </p>
          <p className="flex flex-wrap gap-x-3 text-[14px] text-muted-foreground">
            {list.present ? <span>{t.present.replace("{n}", String(list.present))}</span> : null}
            {list.no_show ? <span>{t.noShow.replace("{n}", String(list.no_show))}</span> : null}
            {list.waiting ? <span>{t.waiting.replace("{n}", String(list.waiting))}</span> : null}
          </p>
        </div>
        {hasNativeTabs() ? null : (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={toolButton}
              onClick={() => window.print()}
              data-testid="participants-print"
            >
              <Printer className="h-4 w-4" aria-hidden />
              {t.print}
            </button>
            {canSaveFiles() ? (
              <button
                type="button"
                className={toolButton}
                onClick={() => downloadCsv(participantsCsv(list), participantsFileName(list))}
                data-testid="participants-csv"
              >
                <Download className="h-4 w-4" aria-hidden />
                {t.csv}
              </button>
            ) : null}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-[20px] font-bold text-foreground">{t.acceptedTitle}</h2>
        {!list.can_mark && list.accepted.length ? (
          <p className="text-[14px] text-muted-foreground">{t.markHint}</p>
        ) : null}
        {list.accepted.length ? (
          <ul className="flex flex-col gap-3" data-testid="participants-accepted">
            {list.accepted.map((p) => (
              <ParticipantCard
                key={p.id}
                p={p}
                list={list}
                organizerName={organizerName}
                canMark={list.can_mark && !savedAt}
              />
            ))}
          </ul>
        ) : (
          <p className="rounded-[12px] border border-dashed border-border px-4 py-6 text-center text-[15px] text-muted-foreground">
            {t.acceptedEmpty}
          </p>
        )}
      </section>

      {list.new.length ? (
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="text-[20px] font-bold text-foreground">{t.newTitle}</h2>
            <p className="text-[14px] text-muted-foreground">
              {t.newHint}{" "}
              <Link to="/organizer/bookings" className="font-semibold text-primary hover:underline">
                {t.toBookings}
              </Link>
            </p>
          </div>
          <ul className="flex flex-col gap-3" data-testid="participants-new">
            {list.new.map((p) => (
              <ParticipantCard
                key={p.id}
                p={p}
                list={list}
                organizerName={organizerName}
                canMark={false}
              />
            ))}
          </ul>
        </section>
      ) : null}

      <PrintSheet list={list} />
    </div>
  );
}

function ParticipantCard({
  p,
  list,
  organizerName,
  canMark,
}: {
  p: Participant;
  list: ParticipantsList;
  organizerName: string;
  canMark: boolean;
}) {
  const tel = telLink(p.contact_phone);
  const wa = useOrganizerWhatsappLink({
    phone: p.contact_phone,
    name: p.contact_name,
    language: p.language,
    tourTitle: list.tour.title,
    date: list.date,
    organizerName,
  });
  const langName = (ru.langNames as Record<string, string>)[p.language];

  return (
    <li
      className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-4"
      data-testid="participant"
      data-booking={p.id}
      data-attendance={p.attendance ?? ""}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[17px] font-bold text-foreground">{p.contact_name}</p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-muted-foreground">
            <span className="inline-flex items-center gap-1 font-semibold text-foreground">
              <Users className="h-4 w-4 text-primary" aria-hidden />
              {t.peopleCount.replace("{n}", String(p.participants_count))}
            </span>
            {p.contact_phone ? <span>{p.contact_phone}</span> : <span>{t.noPhone}</span>}
            {p.contact_email ? (
              <a
                href={`mailto:${p.contact_email}`}
                className="inline-flex items-center gap-1 hover:text-primary"
              >
                <Mail className="h-3.5 w-3.5" aria-hidden />
                {p.contact_email}
              </a>
            ) : null}
            {p.status === "completed" ? (
              <span className="rounded-full bg-secondary px-2 py-0.5 text-[12px] font-semibold">
                {t.completed}
              </span>
            ) : null}
          </p>
        </div>
        {canMark ? <AttendanceButtons p={p} tourId={list.tour.id} /> : null}
      </div>

      {p.language !== "ru" && langName ? (
        <p className="inline-flex items-center gap-1.5 text-[14px] text-foreground">
          <Languages className="h-4 w-4 text-primary" aria-hidden />
          {t.language.replace("{lang}", langName)}
        </p>
      ) : null}
      {p.group ? (
        <p className="text-[14px] text-foreground" data-testid="participant-group">
          {p.group.supplement
            ? t.groupSupplement
            : t.group.replace("{names}", groupNames(p.group) || "—")}
        </p>
      ) : null}
      {p.comment ? (
        <p className="whitespace-pre-line rounded-[10px] bg-secondary px-3 py-2 text-[14px] text-foreground">
          {p.comment}
        </p>
      ) : null}

      {tel || wa ? (
        <div className="flex flex-wrap gap-2">
          {tel ? (
            <a
              href={tel}
              className="press inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground hover:bg-secondary sm:flex-none"
              data-testid="participant-call"
            >
              <Phone className="h-4 w-4" aria-hidden />
              {t.call}
            </a>
          ) : null}
          {wa ? (
            <a
              href={wa}
              target="_blank"
              rel="noreferrer"
              className="press inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[12px] bg-success px-4 text-[15px] font-semibold text-primary-foreground hover:opacity-90 sm:flex-none"
              data-testid="participant-whatsapp"
            >
              <MessageCircle className="h-4 w-4" aria-hidden />
              {t.whatsapp}
            </a>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** «Пришёл» / «Не пришёл»; pressing the chosen one again takes the mark back. */
function AttendanceButtons({ p, tourId }: { p: Participant; tourId: string }) {
  const { departureId } = Route.useParams();
  const mark = useMarkAttendance(tourId, departureId);
  const set = (status: Attendance) => {
    const next = p.attendance === status ? null : status;
    mark.mutate(
      { bookingId: p.id, status: next },
      {
        onSuccess: () => toast.success(next ? t.markSaved : t.markCleared),
        onError: (e) => toast.error(errorText(e)),
      },
    );
  };
  const button = (status: Attendance, label: string, Icon: typeof Check, active: string) => (
    <button
      type="button"
      aria-pressed={p.attendance === status}
      disabled={mark.isPending}
      onClick={() => set(status)}
      className={cn(
        "press inline-flex h-11 items-center gap-1.5 rounded-[10px] border px-3 text-[14px] font-semibold disabled:opacity-60",
        p.attendance === status
          ? active
          : "border-border bg-card text-foreground hover:bg-secondary",
      )}
      data-testid={status === "present" ? "mark-present" : "mark-no-show"}
    >
      <Icon className="h-4 w-4" aria-hidden />
      {label}
    </button>
  );
  return (
    <div className="flex gap-2">
      {button("present", t.markPresent, Check, "border-success bg-success text-primary-foreground")}
      {button(
        "no_show",
        t.markNoShow,
        UserX,
        "border-destructive bg-destructive text-destructive-foreground",
      )}
    </div>
  );
}

/**
 * The print version (src/styles.css, «Печать»): one table on one page, right
 * under <body> so that the cabinet around it is not printed. Mounted in the
 * browser only.
 */
function PrintSheet({ list }: { list: ParticipantsList }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  const rows = [...list.accepted, ...list.new];
  const c = t.columns;
  return createPortal(
    <div className="print-sheet" data-print-root data-testid="participants-print-sheet">
      <h1>
        {t.printTitle}: {list.tour.title}
      </h1>
      <p>
        {t.printDate}: <b>{departureDate("ru", list.date)}</b>
        {" · "}
        {t.startPoint}: <b>{list.tour.start_point?.trim() || "—"}</b>
        {" · "}
        {t.printGoing}: <b>{list.going}</b>
      </p>
      <table>
        <thead>
          <tr>
            <th>{c.n}</th>
            <th>{c.name}</th>
            <th>{c.people}</th>
            <th>{c.phone}</th>
            <th>{c.comment}</th>
            <th>{c.mark}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p, i) => (
            <tr key={p.id} className={p.status === "new" ? "print-new" : undefined}>
              <td>{i + 1}</td>
              <td>
                {p.contact_name}
                {p.status === "new" ? ` (${t.printNew})` : ""}
                {p.group && !p.group.supplement && groupNames(p.group)
                  ? ` — ${groupNames(p.group)}`
                  : ""}
              </td>
              <td>{p.participants_count}</td>
              <td>{p.contact_phone}</td>
              <td>{p.comment}</td>
              <td>
                {p.attendance === "present"
                  ? t.markPresent
                  : p.attendance === "no_show"
                    ? t.markNoShow
                    : "☐"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="print-foot">{t.printPrinted.replace("{time}", savedTime.format(new Date()))}</p>
    </div>,
    document.body,
  );
}
