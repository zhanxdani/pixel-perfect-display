import { Bell, BellOff, ChevronRight } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { count, UNITS, useLang, useT } from "@/i18n";
import { bookingErrorMessage } from "@/lib/booking";
import {
  departureDate,
  useDepartureWaitlist,
  type TourDeparture,
  type TourDepartures,
} from "@/lib/departures";
import { cn } from "@/lib/utils";

const SHOWN = 4;

/**
 * «Ближайшие выезды» on the tour page (docs/departures.md): the date, the
 * seats left and what can be done — book (opens the form with the date
 * chosen), wait for a seat on a full one, nothing on a closed one.
 * `onBook` null: booking is not possible now (one's own tour, a request
 * already open); `onWait` null: the visitor cannot wait (one's own tour).
 */
export function DepartureList({
  tourId,
  data,
  onBook,
  onWait,
}: {
  tourId: string;
  data: TourDepartures;
  onBook: ((departureId: string) => void) | null;
  /** Called instead of waiting when the visitor must sign in first. */
  onWait: (() => boolean) | null;
}) {
  const lang = useLang();
  const t = useT().booking.departures;
  const [all, setAll] = useState(false);
  const waitlist = useDepartureWaitlist(tourId);
  const list = data.departures;
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, SHOWN);

  const toggleWait = (d: TourDeparture) => {
    if (onWait && !onWait()) return;
    waitlist.mutate(
      { departureId: d.id, on: !d.waiting },
      {
        onSuccess: (on) => {
          if (on) toast.success(t.waitlistOn);
        },
        onError: (e) => toast.error(bookingErrorMessage(e, lang)),
      },
    );
  };

  return (
    <section aria-labelledby="departures-title" data-testid="departures">
      <h2 id="departures-title" className="text-[15px] font-semibold text-foreground">
        {t.title}
      </h2>
      <ul className="mt-2 flex flex-col gap-2">
        {shown.map((d) => {
          const date = departureDate(lang, d.starts_on);
          const left = t.seatsLeft.replace("{seats}", count(lang, d.seats_left, UNITS.seat));
          if (d.status === "open") {
            const body = (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-foreground">{date}</span>
                  <span
                    className={cn(
                      "block text-[13px]",
                      d.seats_left <= 3 ? "font-semibold text-warning" : "text-muted-foreground",
                    )}
                  >
                    {left}
                  </span>
                </span>
                {onBook ? <ChevronRight className="h-5 w-5 text-muted-foreground" /> : null}
              </>
            );
            return (
              <li key={d.id} data-testid="departure" data-status="open">
                {onBook ? (
                  <button
                    type="button"
                    onClick={() => onBook(d.id)}
                    className="press flex w-full items-center gap-3 rounded-[12px] border border-border bg-card px-4 py-2.5 text-left text-[15px] hover:border-primary/50 hover:bg-secondary/50"
                  >
                    {body}
                  </button>
                ) : (
                  <div className="flex items-center gap-3 rounded-[12px] border border-border px-4 py-2.5 text-[15px]">
                    {body}
                  </div>
                )}
              </li>
            );
          }
          return (
            <li
              key={d.id}
              data-testid="departure"
              data-status={d.status}
              className="flex flex-col gap-1.5 rounded-[12px] border border-dashed border-border px-4 py-2.5 text-[15px]"
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="font-semibold text-muted-foreground">{date}</span>
                <span className="text-[13px] font-semibold text-muted-foreground">
                  {d.status === "full" ? t.full : t.closed}
                </span>
              </span>
              {d.status === "full" && onWait ? (
                <button
                  type="button"
                  disabled={waitlist.isPending}
                  onClick={() => toggleWait(d)}
                  data-testid="departure-wait"
                  aria-pressed={d.waiting}
                  className={cn(
                    "inline-flex items-center gap-1.5 self-start text-[14px] font-semibold disabled:opacity-60",
                    d.waiting ? "text-muted-foreground" : "text-primary hover:underline",
                  )}
                >
                  {d.waiting ? (
                    <BellOff className="h-4 w-4" aria-hidden />
                  ) : (
                    <Bell className="h-4 w-4" aria-hidden />
                  )}
                  {d.waiting ? t.waiting : t.waitlist}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {list.length > SHOWN ? (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="mt-2 text-[14px] font-semibold text-primary hover:underline"
        >
          {all ? t.less : t.more.replace("{count}", String(list.length))}
        </button>
      ) : null}
    </section>
  );
}
