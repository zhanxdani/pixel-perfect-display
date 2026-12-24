import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  CalendarDays,
  ExternalLink,
  Loader2,
  Lock,
  LockOpen,
  Users,
  X,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ReasonDialog } from "@/components/booking/ReasonDialog";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";
import staffTexts from "@/i18n/staffTexts";
import { dbErrorMessage } from "@/i18n/errors";
import { toISODate, tomorrow } from "@/lib/booking";
import {
  departureDate,
  seriesDates,
  useAddDepartures,
  useCancelDeparture,
  useOrganizerDepartures,
  useSetAllowCustomDate,
  useUpdateDeparture,
  type OrganizerDeparture,
} from "@/lib/departures";
import { staffHead } from "@/lib/seo";
import { useFlag } from "@/lib/siteFlags";
import { cn } from "@/lib/utils";

const t = staffTexts.organizer.departures;

export const Route = createFileRoute("/organizer/_cabinet/tours/$tourId/departures/")({
  head: staffHead((s) => `${s.organizer.departures.title} — Tourricon`),
  component: DeparturesPage,
});

const errorText = (e: unknown) => dbErrorMessage(e, "ru", t.errors);

const field =
  "h-11 rounded-[10px] border border-input bg-card px-3 text-[15px] text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";
const primaryButton =
  "press inline-flex h-11 items-center justify-center gap-2 rounded-[10px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60";
const smallButton =
  "inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3 text-[14px] font-semibold transition-colors duration-150 hover:bg-secondary disabled:opacity-50";

/** Monday first, as in the calendar; the values are Date.getDay(). */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/**
 * «Выезды» of a group tour (docs/departures.md): the dates travellers book
 * with their seats. Add one date or a weekly series, change seats, close the
 * booking, cancel a departure (its bookings are cancelled with a reason the
 * travellers get by email and Telegram), turn «Другая дата» on and off.
 * With the flag participants_list: «Участники» of each departure and of a
 * date without one (docs/departures.md, «Участники выезда»).
 */
function DeparturesPage() {
  const { tourId } = Route.useParams();
  const q = useOrganizerDepartures(tourId);
  const participants = useFlag("participants_list");

  if (q.isPending) return <LoadingBlock />;
  if (q.isError) {
    if (/tour_not_found/.test(String((q.error as { message?: string })?.message))) {
      return <BackOnly text={t.errors.tour_not_found} />;
    }
    return <ErrorBlock onRetry={() => void q.refetch()} />;
  }
  const { tour, departures } = q.data;
  const upcoming = departures.filter((d) => !d.past);
  const past = departures.filter((d) => d.past);
  const group = tour.format === "group";

  return (
    <div className="flex flex-col gap-6" data-testid="departures-page">
      <div>
        <Link
          to="/organizer/tours"
          className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-muted-foreground hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          {t.back}
        </Link>
        <h1 className="mt-3 h2-display text-foreground">{t.title}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[16px] text-muted-foreground">
          <span className="font-semibold text-foreground">{tour.title}</span>
          {tour.status === "published" ? (
            <a
              href={`/tours/${tour.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[14px] font-semibold text-primary hover:underline"
            >
              {t.openTour}
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : null}
        </p>
      </div>

      {!group ? (
        <>
          <p className="rounded-[12px] bg-secondary px-4 py-3 text-[15px] text-foreground">
            {t.groupOnly}
          </p>
          {participants ? <OtherDateParticipants tourId={tour.id} /> : null}
        </>
      ) : (
        <>
          <p className="max-w-[720px] text-[15px] text-muted-foreground">{t.lead}</p>
          <AddDepartures tourId={tour.id} defaultSeats={tour.max_participants ?? 10} />
          <CustomDateSwitch tourId={tour.id} allow={tour.allow_custom_date} />
          <section className="flex flex-col gap-3">
            <h2 className="text-[20px] font-bold text-foreground">{t.listTitle}</h2>
            {upcoming.length ? (
              <ul className="flex flex-col gap-3" data-testid="organizer-departures">
                {upcoming.map((d) => (
                  <DepartureRow key={d.id} tourId={tour.id} d={d} participants={participants} />
                ))}
              </ul>
            ) : (
              <p className="rounded-[12px] border border-dashed border-border px-4 py-6 text-center text-[15px] text-muted-foreground">
                {t.empty}
              </p>
            )}
          </section>
          {past.length ? (
            <section className="flex flex-col gap-3">
              <h2 className="text-[17px] font-bold text-muted-foreground">{t.pastTitle}</h2>
              <ul className="flex flex-col gap-2">
                {past.map((d) => (
                  <li
                    key={d.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 rounded-[12px] border border-border px-4 py-2.5 text-[15px] text-muted-foreground"
                    data-testid="past-departure"
                  >
                    <span className="font-semibold">{departureDate("ru", d.starts_on)}</span>
                    <span className="flex flex-wrap items-baseline gap-x-3">
                      {t.taken
                        .replace("{taken}", String(d.taken))
                        .replace("{seats}", String(d.seats))}
                      {participants ? <ParticipantsLink tourId={tour.id} id={d.id} /> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {participants && tour.allow_custom_date ? (
            <OtherDateParticipants tourId={tour.id} />
          ) : null}
        </>
      )}
    </div>
  );
}

function BackOnly({ text }: { text: string }) {
  return (
    <div>
      <h1 className="h2-display text-foreground">{text}</h1>
      <Link
        to="/organizer/tours"
        className="mt-4 inline-block font-semibold text-primary hover:underline"
      >
        {t.back}
      </Link>
    </div>
  );
}

/** «Одна дата» or «Каждую неделю» with seats. */
function AddDepartures({ tourId, defaultSeats }: { tourId: string; defaultSeats: number }) {
  const add = useAddDepartures(tourId);
  const min = toISODate(tomorrow());
  const [mode, setMode] = useState<"one" | "weekly">("one");
  const [date, setDate] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [days, setDays] = useState<number[]>([6]);
  const [seats, setSeats] = useState(String(defaultSeats));
  const [error, setError] = useState<string | null>(null);

  const series = mode === "weekly" && from && to ? seriesDates(from, to, days, 121) : [];
  const dates = mode === "one" ? (date ? [date] : []) : series;
  const tooMany = series.length > 120;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const n = Number(seats);
    if (!Number.isInteger(n) || n < 1 || n > 500) return setError(t.errors.departure_invalid_seats);
    if (!dates.length || tooMany) return setError(t.errors.departure_invalid_dates);
    add.mutate(
      { dates, seats: n },
      {
        onSuccess: (count) => {
          toast.success(count ? t.added.replace("{count}", String(count)) : t.addedNone);
          setDate("");
        },
        onError: (err) => setError(errorText(err)),
      },
    );
  };

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]"
      data-testid="add-departures"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[18px] font-bold text-foreground">{t.addTitle}</h2>
        <div className="inline-flex rounded-[10px] bg-secondary p-1" role="tablist">
          {(["one", "weekly"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                "h-9 rounded-[8px] px-3 text-[14px] font-semibold",
                mode === m ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              {m === "one" ? t.modeOne : t.modeWeekly}
            </button>
          ))}
        </div>
      </div>

      {mode === "one" ? (
        <label className="flex flex-col gap-1.5 text-[14px] font-semibold text-foreground">
          {t.date}
          <input
            type="date"
            min={min}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={cn(field, "max-w-[220px]")}
            data-testid="departure-date"
          />
        </label>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold text-foreground">{t.weekdays}</span>
            <div className="flex flex-wrap gap-1.5">
              {WEEK.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={days.includes(d)}
                  onClick={() =>
                    setDays((v) => (v.includes(d) ? v.filter((x) => x !== d) : [...v, d]))
                  }
                  className={cn(
                    "h-10 w-11 rounded-[10px] border text-[14px] font-semibold",
                    days.includes(d)
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-foreground hover:bg-secondary",
                  )}
                >
                  {t.weekdayShort[d]}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <label className="flex flex-col gap-1.5 text-[14px] font-semibold text-foreground">
              {t.from}
              <input
                type="date"
                min={min}
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className={field}
                data-testid="series-from"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-[14px] font-semibold text-foreground">
              {t.to}
              <input
                type="date"
                min={from || min}
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className={field}
                data-testid="series-to"
              />
            </label>
          </div>
          {from && to ? (
            <p className="text-[14px] text-muted-foreground" data-testid="series-preview">
              {tooMany
                ? t.seriesTooMany
                : series.length
                  ? t.seriesPreview
                      .replace("{count}", String(series.length))
                      .replace("{from}", departureDate("ru", series[0]!))
                      .replace("{to}", departureDate("ru", series[series.length - 1]!))
                  : t.seriesEmpty}
            </p>
          ) : null}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1.5 text-[14px] font-semibold text-foreground">
          {t.seats}
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={500}
            value={seats}
            onChange={(e) => setSeats(e.target.value)}
            className={cn(field, "w-24")}
            data-testid="departure-seats"
          />
        </label>
        <button type="submit" className={primaryButton} disabled={add.isPending}>
          {add.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {t.add}
        </button>
      </div>
      {error ? (
        <p className="text-[14px] text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function CustomDateSwitch({ tourId, allow }: { tourId: string; allow: boolean }) {
  const set = useSetAllowCustomDate(tourId);
  return (
    <label className="flex max-w-[720px] items-start gap-3 rounded-[16px] border border-border bg-card p-5">
      <Switch
        checked={allow}
        disabled={set.isPending}
        onCheckedChange={(v) => set.mutate(v, { onError: (e) => toast.error(errorText(e)) })}
        data-testid="allow-custom-date"
        className="mt-0.5"
      />
      <span>
        <span className="block text-[15px] font-semibold text-foreground">{t.customTitle}</span>
        <span className="block text-[14px] text-muted-foreground">{t.customHint}</span>
      </span>
    </label>
  );
}

/** «Участники» of a departure (`id`) or of a date (yyyy-MM-dd). */
function ParticipantsLink({ tourId, id }: { tourId: string; id: string }) {
  return (
    <Link
      to="/organizer/tours/$tourId/departures/$departureId"
      params={{ tourId, departureId: id }}
      className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-primary hover:underline"
      data-testid="departure-participants"
    >
      <Users className="h-4 w-4" aria-hidden />
      {t.participants}
    </Link>
  );
}

/** The list of a date without a departure: «Другая дата» or an individual tour. */
function OtherDateParticipants({ tourId }: { tourId: string }) {
  const navigate = useNavigate();
  const [date, setDate] = useState("");
  const open = (e: FormEvent) => {
    e.preventDefault();
    if (!date) return;
    void navigate({
      to: "/organizer/tours/$tourId/departures/$departureId",
      params: { tourId, departureId: date },
    });
  };
  return (
    <form
      onSubmit={open}
      className="flex max-w-[720px] flex-col gap-3 rounded-[16px] border border-border bg-card p-5"
      data-testid="other-date-participants"
    >
      <div>
        <h2 className="text-[17px] font-bold text-foreground">{t.otherDateTitle}</h2>
        <p className="mt-1 text-[14px] text-muted-foreground">{t.otherDateHint}</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1.5 text-[14px] font-semibold text-foreground">
          {t.date}
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={cn(field, "max-w-[220px]")}
            data-testid="other-date"
          />
        </label>
        <button type="submit" className={primaryButton} disabled={!date}>
          <Users className="h-4 w-4" aria-hidden />
          {t.otherDateOpen}
        </button>
      </div>
    </form>
  );
}

function DepartureRow({
  tourId,
  d,
  participants,
}: {
  tourId: string;
  d: OrganizerDeparture;
  participants: boolean;
}) {
  const update = useUpdateDeparture(tourId);
  const cancel = useCancelDeparture(tourId);
  const [seats, setSeats] = useState(String(d.seats));
  const [confirm, setConfirm] = useState(false);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const date = departureDate("ru", d.starts_on);
  const active = d.new_count + d.accepted_count > 0;
  const full = d.taken >= d.seats;

  const saveSeats = () => {
    const n = Number(seats);
    if (!Number.isInteger(n) || n === d.seats) return;
    update.mutate(
      { id: d.id, seats: n },
      {
        onSuccess: () => toast.success(t.saved),
        onError: (e) => {
          toast.error(errorText(e));
          setSeats(String(d.seats));
        },
      },
    );
  };
  const doCancel = (reason: string | null) => {
    setCancelError(null);
    cancel.mutate(
      { id: d.id, reason },
      {
        onSuccess: (n) => {
          setConfirm(false);
          setReasonOpen(false);
          toast.success(n ? t.cancelled.replace("{count}", String(n)) : t.removed);
        },
        onError: (e) => setCancelError(errorText(e)),
      },
    );
  };

  return (
    <li
      className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-4 sm:flex-row sm:items-center"
      data-testid="organizer-departure"
      data-date={d.starts_on}
    >
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-[16px] font-bold text-foreground">
          <CalendarDays className="h-4 w-4 text-primary" aria-hidden />
          {date}
          {d.status === "closed" ? (
            <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[12px] font-semibold text-muted-foreground">
              {t.closedBadge}
            </span>
          ) : full ? (
            <span className="rounded-full bg-warning/15 px-2.5 py-0.5 text-[12px] font-semibold text-warning">
              {t.fullBadge}
            </span>
          ) : null}
        </p>
        <p className="mt-1 flex flex-wrap gap-x-3 text-[14px] text-muted-foreground">
          <span data-testid="departure-taken">
            {t.taken.replace("{taken}", String(d.taken)).replace("{seats}", String(d.seats))}
          </span>
          {d.new_count ? (
            <Link to="/organizer/bookings" className="font-semibold text-primary hover:underline">
              {t.newCount.replace("{count}", String(d.new_count))}
            </Link>
          ) : null}
          {d.accepted_count ? (
            <span>{t.acceptedCount.replace("{count}", String(d.accepted_count))}</span>
          ) : null}
          {d.waitlist ? <span>{t.waitlist.replace("{count}", String(d.waitlist))}</span> : null}
          {participants ? <ParticipantsLink tourId={tourId} id={d.id} /> : null}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="inline-flex items-center gap-1.5 text-[14px] text-muted-foreground">
          {t.editSeats}
          <input
            type="number"
            min={Math.max(1, d.taken)}
            max={500}
            value={seats}
            onChange={(e) => setSeats(e.target.value)}
            onBlur={saveSeats}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                saveSeats();
              }
            }}
            className={cn(field, "h-9 w-20")}
            aria-label={`${t.editSeats}: ${date}`}
          />
        </label>
        <button
          type="button"
          disabled={update.isPending}
          onClick={() =>
            update.mutate(
              { id: d.id, status: d.status === "open" ? "closed" : "open" },
              { onError: (e) => toast.error(errorText(e)) },
            )
          }
          className={cn(smallButton, "text-foreground")}
        >
          {d.status === "open" ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
          {d.status === "open" ? t.close : t.reopen}
        </button>
        <button
          type="button"
          onClick={() => (active ? setReasonOpen(true) : setConfirm(true))}
          className={cn(smallButton, "text-destructive hover:bg-destructive/5")}
          data-testid="cancel-departure"
        >
          <X className="h-4 w-4" />
          {t.cancel}
        </button>
      </div>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.cancelTitle.replace("{date}", date)}</AlertDialogTitle>
            <AlertDialogDescription>{t.cancelEmpty}</AlertDialogDescription>
          </AlertDialogHeader>
          {cancelError ? <p className="text-[14px] text-destructive">{cancelError}</p> : null}
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancelKeep}</AlertDialogCancel>
            <button
              type="button"
              disabled={cancel.isPending}
              onClick={() => doCancel(null)}
              className="inline-flex h-10 items-center justify-center rounded-[10px] bg-destructive px-4 text-[14px] font-semibold text-destructive-foreground hover:bg-destructive/90 disabled:opacity-60"
            >
              {t.cancelConfirm}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ReasonDialog
        open={reasonOpen}
        title={t.cancelReasonTitle}
        description={t.cancelReasonText.replace("{date}", date)}
        reasons={t.cancelReasons}
        pending={cancel.isPending}
        error={cancelError}
        onCancel={() => setReasonOpen(false)}
        onSubmit={(reason) => doCancel(reason)}
      />
    </li>
  );
}
