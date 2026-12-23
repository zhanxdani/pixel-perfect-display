import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field, TextInput } from "@/components/auth/AuthForm";
import { EmptyPanel, SelectBox } from "@/components/hotels/cabinet/fields";
import type { GoTo } from "@/components/hotels/cabinet/search";
import { dayRu, som } from "@/components/hotels/cabinet/words";
import {
  panelClass,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
} from "@/components/hotels/styles";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import { toISODate } from "@/lib/booking";
import {
  calendarRange,
  hotelErrorMessage,
  hotelToday,
  useHostHotel,
  useHostHotels,
  useSetUnitBlocks,
  useUnitCalendar,
  type HotelUnit,
  type UnitDay,
} from "@/lib/hotelCabinet";
import { cn } from "@/lib/utils";

const t = ru.hotelCabinet.calendar;
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const monthTitle = new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric" });
/** Two months are shown at a time, a year ahead in all. */
const MAX_OFFSET = 11;

/**
 * «Календарь» (docs/hotels-plan.md, О3): how many of a place are free each
 * night. A tap closes the chosen number of them or opens the night again; the
 * places of accepted requests are taken by themselves.
 */
export function HotelCalendarTab({
  canEdit,
  hotelId,
  unitId,
  go,
}: {
  canEdit: boolean;
  hotelId: string | null;
  unitId: string | null;
  go: GoTo;
}) {
  const hotels = useHostHotels(true);
  const list = hotels.data ?? [];
  // The chosen one; else the first that has something to rent out.
  const chosen = list.find((h) => h.id === hotelId) ?? list.find((h) => h.units > 0) ?? list[0];
  const hotel = useHostHotel(chosen?.id ?? null);
  const units = hotel.data?.units ?? [];
  const unit =
    units.find((u) => u.id === unitId) ?? units.find((u) => u.is_active) ?? units[0] ?? null;

  if (hotels.isPending || (chosen && hotel.isPending)) return <LoadingBlock />;
  if (hotels.isError || hotel.isError) {
    return (
      <ErrorBlock
        onRetry={() => {
          void hotels.refetch();
          if (chosen) void hotel.refetch();
        }}
      />
    );
  }
  if (!list.some((h) => h.units > 0)) {
    return (
      <EmptyPanel icon={CalendarDays} title={t.emptyTitle} text={t.emptyText}>
        <button type="button" onClick={() => go({})} className={primaryButtonClass}>
          {t.emptyCta}
        </button>
      </EmptyPanel>
    );
  }

  return (
    <div className="flex flex-col gap-5" data-testid="hotel-calendar">
      <div className="grid gap-4 sm:grid-cols-2">
        {list.length > 1 ? (
          <Field id="calendar-hotel" label={t.hotel}>
            <SelectBox>
              <select
                id="calendar-hotel"
                value={chosen?.id ?? ""}
                onChange={(e) => go({ tab: "calendar", hotel: e.target.value }, true)}
                className={selectClass}
              >
                {list.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.title}
                  </option>
                ))}
              </select>
            </SelectBox>
          </Field>
        ) : null}
        {units.length && chosen ? (
          <Field id="calendar-unit" label={t.unit}>
            <SelectBox>
              <select
                id="calendar-unit"
                value={unit?.id ?? ""}
                onChange={(e) =>
                  go({ tab: "calendar", hotel: chosen.id, unit: e.target.value }, true)
                }
                className={selectClass}
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.title}
                  </option>
                ))}
              </select>
            </SelectBox>
          </Field>
        ) : null}
      </div>
      {unit ? (
        <UnitCalendar key={unit.id} unit={unit} canEdit={canEdit} />
      ) : (
        <p className={cn(panelClass, "text-[15px] text-muted-foreground")}>{t.emptyText}</p>
      )}
    </div>
  );
}

function UnitCalendar({ unit, canEdit }: { unit: HotelUnit; canEdit: boolean }) {
  const today = hotelToday();
  const [offset, setOffset] = useState(0);
  const { months, from, to } = calendarRange(today, offset);
  const calendar = useUnitCalendar(unit.id, from, to);
  const block = useSetUnitBlocks(unit.id, from, to);
  /** How many places a tap closes, as typed. */
  const [amount, setAmount] = useState("1");
  const closing = Math.min(Math.max(Number(amount) || 1, 1), unit.quantity);

  const days = new Map((calendar.data ?? []).map((d) => [d.day, d]));

  const tap = (d: UnitDay) => {
    const quantity = Math.min(closing, d.quantity - d.booked);
    block.mutate(
      { day: d.day, quantity: d.blocked === quantity ? 0 : quantity },
      { onError: (e) => toast.error(hotelErrorMessage(e)) },
    );
  };

  const turn = "h-11 w-11 shrink-0 rounded-full px-0 lg:h-10 lg:w-10";
  return (
    <div className={cn(panelClass, "flex flex-col gap-5 px-3 sm:px-5")}>
      {unit.quantity > 1 ? (
        <div className="flex flex-col gap-2">
          <label htmlFor="calendar-quantity" className="text-[15px] font-semibold text-foreground">
            {t.closeLabel}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <TextInput
              id="calendar-quantity"
              inputMode="numeric"
              value={amount}
              disabled={!canEdit}
              onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 3))}
              onBlur={() => setAmount(String(closing))}
              className="h-11 w-24"
            />
            <span className="text-[15px] text-muted-foreground">
              {t.of.replace("{n}", String(unit.quantity))}
            </span>
            <button
              type="button"
              disabled={!canEdit}
              aria-pressed={closing === unit.quantity}
              onClick={() => setAmount(String(unit.quantity))}
              className={cn(
                secondaryButtonClass,
                closing === unit.quantity && "border-primary text-primary",
              )}
            >
              {t.closeAll}
            </button>
          </div>
        </div>
      ) : null}
      <p className="text-[14px] text-muted-foreground">{unit.quantity > 1 ? t.hint : t.single}</p>

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOffset((o) => Math.max(0, o - 1))}
          disabled={offset === 0}
          aria-label={t.prev}
          className={cn(secondaryButtonClass, turn)}
        >
          <ChevronLeft className="h-5 w-5" aria-hidden />
        </button>
        {calendar.isPending ? <LoadingBlock /> : null}
        <button
          type="button"
          onClick={() => setOffset((o) => Math.min(MAX_OFFSET, o + 1))}
          disabled={offset >= MAX_OFFSET}
          aria-label={t.next}
          className={cn(secondaryButtonClass, turn)}
        >
          <ChevronRight className="h-5 w-5" aria-hidden />
        </button>
      </div>

      {calendar.isError ? (
        <ErrorBlock onRetry={() => void calendar.refetch()} />
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {months.map((month, i) => (
            <Month
              key={toISODate(month)}
              month={month}
              className={i === 1 ? "hidden md:block" : undefined}
              days={days}
              today={today}
              basePrice={unit.price}
              canEdit={canEdit}
              onTap={tap}
            />
          ))}
        </div>
      )}

      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[14px] text-foreground">
        <Legend className={cn("border", tone.free)}>{t.legend.free}</Legend>
        {unit.quantity > 1 ? (
          <Legend className={cn("border", tone.some)}>{t.legend.some}</Legend>
        ) : null}
        <Legend className={cn("border", tone.none)}>{t.legend.none}</Legend>
        <Legend className={cn("border", tone.off)}>{t.legend.off}</Legend>
        <li className="inline-flex items-center gap-2">
          <span className="mx-1 h-2 w-2 rounded-full bg-primary" aria-hidden />
          {t.legend.price}
        </li>
      </ul>
    </div>
  );
}

const tone = {
  free: "border-border bg-card text-foreground",
  some: "border-warning/40 bg-warning/15 text-foreground",
  none: "border-destructive/20 bg-destructive/10 text-destructive",
  off: "border-dashed border-border bg-muted text-muted-foreground",
} as const;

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
  days,
  today,
  basePrice,
  canEdit,
  onTap,
}: {
  month: Date;
  className?: string | undefined;
  days: ReadonlyMap<string, UnitDay>;
  today: string;
  basePrice: number;
  canEdit: boolean;
  onTap: (day: UnitDay) => void;
}) {
  const title = monthTitle.format(month).replace(/\s*г\.$/, "");
  const lead = (month.getDay() + 6) % 7; // Monday first
  const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return (
    <section className={className} aria-label={title}>
      <h2 className="mb-3 text-center text-[16px] font-bold text-foreground first-letter:uppercase">
        {title}
      </h2>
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
        {Array.from({ length }, (_, i) => {
          const iso = toISODate(new Date(month.getFullYear(), month.getMonth(), i + 1));
          return (
            <Night
              key={iso}
              iso={iso}
              number={i + 1}
              day={iso < today ? undefined : days.get(iso)}
              basePrice={basePrice}
              canEdit={canEdit}
              onTap={onTap}
            />
          );
        })}
      </div>
    </section>
  );
}

/** A night: the day, how many are free, a dot when its price is special. */
function Night({
  iso,
  number,
  day: d,
  basePrice,
  canEdit,
  onTap,
}: {
  iso: string;
  number: number;
  /** Undefined: the night is over, or the calendar is still loading. */
  day: UnitDay | undefined;
  basePrice: number;
  canEdit: boolean;
  onTap: (day: UnitDay) => void;
}) {
  const box =
    "relative flex min-h-[58px] min-w-0 flex-col items-center justify-center rounded-[10px] border py-1 tabular-nums";
  if (!d) {
    return (
      <span
        data-day={iso}
        className={cn(box, "border-transparent text-[15px] text-muted-foreground/60")}
      >
        {number}
      </span>
    );
  }
  const special = d.price !== basePrice;
  const label = [
    t.day
      .replace("{date}", dayRu(iso))
      .replace("{free}", String(d.free))
      .replace("{n}", String(d.quantity)),
    d.blocked ? t.dayBlocked.replace("{n}", String(d.blocked)) : null,
    d.booked ? t.dayBooked.replace("{n}", String(d.booked)) : null,
    d.in_season ? null : t.dayOff,
    special ? som(d.price) : null,
  ]
    .filter(Boolean)
    .join(", ");
  const look = !d.in_season
    ? tone.off
    : d.free === 0
      ? tone.none
      : d.free < d.quantity
        ? tone.some
        : tone.free;
  return (
    <button
      type="button"
      data-day={iso}
      data-free={d.free}
      disabled={!canEdit || d.booked >= d.quantity}
      aria-label={label}
      title={label}
      onClick={() => onTap(d)}
      className={cn(
        box,
        look,
        "transition-colors duration-150 enabled:hover:border-primary disabled:cursor-default",
      )}
    >
      <span className="text-[13px] leading-none text-muted-foreground">{number}</span>{" "}
      <span className="mt-1 text-[16px] font-bold leading-none">{d.free}</span>{" "}
      <span className="mt-0.5 text-[10px] leading-none text-muted-foreground">
        {t.of.replace("{n}", String(d.quantity))}
      </span>
      {special ? (
        <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
      ) : null}
    </button>
  );
}
