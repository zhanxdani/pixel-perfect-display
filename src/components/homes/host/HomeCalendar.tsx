import { Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { ru as ruLocale } from "date-fns/locale";
import { ArrowLeft, ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { panelClass, secondaryButtonClass } from "@/components/homes/host/styles";
import ru from "@/i18n/ru";
import { toISODate } from "@/lib/booking";
import { homeErrorMessage, useSetHomeBusy, type HostHome } from "@/lib/homes";
import { cn } from "@/lib/utils";

const t = ru.hostHomes.calendar;
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
/** How far ahead nights can be marked (host_set_home_busy: a year). */
const DAYS_AHEAD = 365;

type DayState = "past" | "booked" | "marked" | "free";

/**
 * The calendar of a home (docs/nomad-homes.md, «Дома»): a tap marks a night
 * busy or free at once (host_set_home_busy); the nights of accepted requests
 * are busy by themselves and cannot be freed here. Off-season months are
 * shaded: guests cannot choose them anyway.
 */
export function HomeCalendar({ home }: { home: HostHome }) {
  const setBusy = useSetHomeBusy(home.id);
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const todayIso = toISODate(today);
  const lastIso = toISODate(
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + DAYS_AHEAD),
  );
  const [offset, setOffset] = useState(0);

  const marked = new Set(home.marked_days);
  const busy = new Set(home.busy_days);
  const season = new Set(home.season_months);
  const stateOf = (iso: string): DayState => {
    if (iso < todayIso || iso > lastIso) return "past";
    if (marked.has(iso)) return "marked";
    if (busy.has(iso)) return "booked";
    return "free";
  };

  const toggle = (iso: string, state: DayState) => {
    if (state === "past" || state === "booked") return;
    setBusy.mutate(
      { days: [iso], busy: state === "free" },
      { onError: (err) => toast.error(homeErrorMessage(err)) },
    );
  };

  // Two months side by side from a tablet on, twelve months ahead in all.
  const months = [0, 1].map((i) => new Date(today.getFullYear(), today.getMonth() + offset + i, 1));
  const maxOffset = 11;

  return (
    <div className="flex flex-col gap-5">
      <Link
        to="/organizer/homes"
        className="inline-flex items-center gap-1.5 self-start text-[15px] font-semibold text-primary hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {ru.hostHomes.form.back}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="h2-display text-foreground">{t.title}</h1>
          <p className="mt-1 truncate text-[16px] font-semibold text-muted-foreground">
            {home.title}
          </p>
        </div>
        <Link
          to="/organizer/homes/$homeId/edit"
          params={{ homeId: home.id }}
          className={secondaryButtonClass}
        >
          <Pencil className="h-4 w-4 text-primary" aria-hidden />
          {ru.hostHomes.list.edit}
        </Link>
      </div>
      <p className="max-w-2xl text-[15px] text-foreground">{t.lead}</p>

      <div className={cn(panelClass, "flex flex-col gap-5")}>
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[14px] text-foreground">
          <Legend className="border border-border bg-card">{t.legendFree}</Legend>
          <Legend className="bg-destructive/15">{t.legendBusy}</Legend>
          <Legend className="bg-primary/20">{t.legendBooked}</Legend>
          <Legend className="bg-muted">{t.legendOff}</Legend>
        </ul>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setOffset((o) => Math.max(0, o - 1))}
            disabled={offset === 0}
            aria-label={t.prev}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-40"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </button>
          <p className="text-[14px] text-muted-foreground" data-testid="home-busy-count">
            {t.busyCount.replace("{count}", String(home.marked_days.length))}
          </p>
          <button
            type="button"
            onClick={() => setOffset((o) => Math.min(maxOffset, o + 1))}
            disabled={offset >= maxOffset}
            aria-label={t.next}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-40"
          >
            <ChevronRight className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {months.map((month, i) => (
            <Month
              key={month.toISOString()}
              month={month}
              className={i === 1 ? "hidden md:block" : undefined}
              inSeason={season.has(month.getMonth() + 1)}
              stateOf={stateOf}
              onToggle={toggle}
            />
          ))}
        </div>
        <p className="text-[14px] text-muted-foreground">{t.hint}</p>
      </div>
    </div>
  );
}

function Legend({ className, children }: { className: string; children: string }) {
  return (
    <li className="inline-flex items-center gap-2">
      <span className={cn("h-4 w-4 rounded-[5px]", className)} aria-hidden />
      {children}
    </li>
  );
}

function Month({
  month,
  className,
  inSeason,
  stateOf,
  onToggle,
}: {
  month: Date;
  className?: string | undefined;
  inSeason: boolean;
  stateOf: (iso: string) => DayState;
  onToggle: (iso: string, state: DayState) => void;
}) {
  const title = format(month, "LLLL yyyy", { locale: ruLocale });
  const lead = (month.getDay() + 6) % 7; // Monday first
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return (
    <section className={className} aria-label={title}>
      <h2 className="mb-3 text-center text-[16px] font-bold capitalize text-foreground">{title}</h2>
      <div className="grid grid-cols-7 gap-1 text-center text-[12px] font-semibold text-muted-foreground">
        {WEEKDAYS.map((w) => (
          <span key={w} aria-hidden>
            {w}
          </span>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${i}`} aria-hidden />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const date = new Date(month.getFullYear(), month.getMonth(), i + 1);
          const iso = toISODate(date);
          const state = stateOf(iso);
          const label = format(date, "d MMMM", { locale: ruLocale });
          return (
            <button
              key={iso}
              type="button"
              data-day={iso}
              data-state={state}
              disabled={state === "past" || state === "booked"}
              aria-pressed={state === "marked"}
              aria-label={state === "booked" ? t.bookedDay.replace("{date}", label) : label}
              onClick={() => onToggle(iso, state)}
              className={cn(
                "flex aspect-square min-h-10 items-center justify-center rounded-[10px] text-[15px] font-semibold tabular-nums transition-colors duration-150",
                state === "past" && "text-muted-foreground/50",
                state === "free" &&
                  (inSeason
                    ? "border border-border bg-card text-foreground hover:bg-secondary"
                    : "bg-muted text-muted-foreground hover:bg-secondary"),
                state === "marked" && "bg-destructive/15 text-destructive line-through",
                state === "booked" && "bg-primary/20 text-primary",
              )}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </section>
  );
}
