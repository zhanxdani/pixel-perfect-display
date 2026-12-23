import { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { useT } from "@/i18n";
import { addDays } from "@/lib/hotelDates";
import { hotelToday } from "@/lib/hotelCabinet";
import { HOTELS_MAX_GUESTS, stayOk, type HotelsSearch } from "@/lib/hotels";

export type HotelsPatch = { [K in keyof HotelsSearch]?: HotelsSearch[K] | undefined };

const dateClass =
  "h-12 w-full min-w-0 rounded-[12px] border border-input bg-card px-3.5 text-[16px] text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive";

/**
 * The two date fields. They live in the address: two days a request can be made
 * for go there together, anything else stays in the fields with a hint. Until
 * they are `settled` the prices on the page are for other dates.
 */
export function useStayDates(search: HotelsSearch, onSearch: (patch: HotelsPatch) => void) {
  const [from, setFrom] = useState(search.in ?? "");
  const [to, setTo] = useState(search.out ?? "");
  useEffect(() => {
    setFrom(search.in ?? "");
    setTo(search.out ?? "");
  }, [search.in, search.out]);
  const valid = stayOk(from, to);
  return {
    from,
    to,
    valid,
    settled: from === (search.in ?? "") && to === (search.out ?? ""),
    change: (nextFrom: string, nextTo: string) => {
      // A later check-in moves the check-out along.
      const moved =
        nextTo && nextFrom >= nextTo && stayOk(nextFrom, addDays(nextFrom, 1))
          ? addDays(nextFrom, 1)
          : nextTo;
      setFrom(nextFrom);
      setTo(moved);
      if (stayOk(nextFrom, moved)) onSearch({ in: nextFrom, out: moved });
      else if (!nextFrom && !moved) onSearch({ in: undefined, out: undefined });
    },
  };
}

/** The dates and the guests, on the list and on a property's page. */
export function StayFields({
  id,
  stay: { from, to, valid, change },
  guests,
  onGuests,
}: {
  /** The fields' id prefix: the page may have two forms. */
  id: string;
  stay: ReturnType<typeof useStayDates>;
  guests: number;
  onGuests: (n: number) => void;
}) {
  const t = useT().hotels.guest;
  const tomorrow = addDays(hotelToday(), 1);
  const bad = !!from && !!to && !valid;

  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="flex min-w-0 flex-col gap-1.5 text-[14px] font-semibold text-foreground">
        {t.checkIn}
        <input
          id={`${id}-in`}
          type="date"
          value={from}
          min={tomorrow}
          aria-invalid={bad}
          onChange={(e) => change(e.target.value, to)}
          className={dateClass}
        />
      </label>
      <label className="flex min-w-0 flex-col gap-1.5 text-[14px] font-semibold text-foreground">
        {t.checkOut}
        <input
          id={`${id}-out`}
          type="date"
          value={to}
          min={from ? addDays(from, 1) : addDays(tomorrow, 1)}
          aria-invalid={bad}
          onChange={(e) => change(from, e.target.value)}
          className={dateClass}
        />
      </label>
      {bad ? (
        <p role="alert" className="col-span-2 text-[14px] text-destructive">
          {t.datesHint}
        </p>
      ) : null}
      <div className="col-span-2 flex flex-wrap items-center justify-between gap-3">
        <span className="text-[14px] font-semibold text-foreground">{t.guests}</span>
        <Stepper
          value={guests}
          min={1}
          max={HOTELS_MAX_GUESTS}
          less={t.fewer}
          more={t.moreGuests}
          testId={`${id}-guests`}
          onChange={onGuests}
        />
      </div>
    </div>
  );
}

export function Stepper({
  value,
  min,
  max,
  less,
  more,
  testId,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  less: string;
  more: string;
  testId: string;
  onChange: (n: number) => void;
}) {
  const button =
    "inline-flex h-11 w-11 items-center justify-center rounded-[9px] text-foreground hover:bg-secondary disabled:opacity-40";
  return (
    <span className="inline-flex items-center gap-1 rounded-[12px] border border-border bg-card p-0.5">
      <button
        type="button"
        aria-label={less}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
        className={button}
      >
        <Minus className="h-4 w-4" />
      </button>
      <output
        data-testid={testId}
        className="w-8 text-center text-[16px] font-semibold tabular-nums"
      >
        {value}
      </output>
      <button
        type="button"
        aria-label={more}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
        className={button}
      >
        <Plus className="h-4 w-4" />
      </button>
    </span>
  );
}
