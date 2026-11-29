import { Link } from "@tanstack/react-router";
import { ArrowRight, Timer } from "lucide-react";
import ru from "@/i18n/ru";
import { useOrganizerResponseStats } from "@/lib/organizer";
import { cn } from "@/lib/utils";

const t = ru.cabinet.organizer.home.response;
const DAY_MINUTES = 24 * 60;

/** «45 мин», «3 ч 20 мин», «1 д 4 ч». */
function formatWait(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return t.minutes.replace("{n}", String(m));
  if (m < DAY_MINUTES) {
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return [t.hours.replace("{n}", String(h)), rest ? t.minutes.replace("{n}", String(rest)) : ""]
      .filter(Boolean)
      .join(" ");
  }
  const d = Math.floor(m / DAY_MINUTES);
  const h = Math.floor((m % DAY_MINUTES) / 60);
  return [t.days.replace("{n}", String(d)), h ? t.hours.replace("{n}", String(h)) : ""]
    .filter(Boolean)
    .join(" ");
}

/**
 * «Среднее время ответа за 30 дней» (docs/booking-emails.md, «Время ответа»):
 * the average and the median time to accept or decline a request, and the
 * requests waiting more than a day. A hint when the average is over a day.
 * Nothing without requests in 30 days or before the migration.
 */
export function ResponseTimeCard() {
  const stats = useOrganizerResponseStats();
  const s = stats.data;
  if (!s || !s.requests) return null;
  const slow = (s.avg_minutes ?? 0) > DAY_MINUTES;
  return (
    <section
      className="rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]"
      data-testid="response-time"
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-primary",
            slow && "text-warning",
          )}
        >
          <Timer className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] text-muted-foreground">{t.title}</h2>
          {s.avg_minutes === null ? (
            <p className="mt-1 text-[15px] text-muted-foreground">{t.none}</p>
          ) : (
            <>
              <p
                className={cn(
                  "mt-1 text-[28px] font-bold leading-none",
                  slow ? "text-warning" : "text-foreground",
                )}
              >
                {formatWait(s.avg_minutes)}
              </p>
              {s.median_minutes !== null ? (
                <p className="mt-1.5 text-[13px] text-muted-foreground">
                  {t.median.replace("{value}", formatWait(s.median_minutes))}
                </p>
              ) : null}
            </>
          )}
        </div>
      </div>
      {slow ? <p className="mt-4 text-[14px] text-foreground">{t.slow}</p> : null}
      {s.waiting_over_day > 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-secondary px-4 py-3">
          <span className="text-[14px] text-foreground">
            {t.waiting}: <b className="tabular-nums">{s.waiting_over_day}</b>
          </span>
          <Link
            to="/organizer/bookings"
            className="inline-flex min-h-10 items-center gap-1 text-[14px] font-semibold text-primary hover:underline"
          >
            {t.openBookings}
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      ) : null}
    </section>
  );
}
