import { BOOKING_STATUSES, type BookingStatus } from "@/lib/booking";
import { cn } from "@/lib/utils";
import { useLang, useT } from "@/i18n";

/** Horizontal chip row: «Все» + every status, with optional counts. */
export function StatusFilter({
  value,
  onChange,
  counts,
}: {
  value: BookingStatus | "all";
  onChange: (value: BookingStatus | "all") => void;
  counts?: Partial<Record<BookingStatus | "all", number>>;
}) {
  const dict = useT();
  const options: (BookingStatus | "all")[] = ["all", ...BOOKING_STATUSES];
  return (
    <div
      role="radiogroup"
      aria-label={dict.booking.filterLabel}
      className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 md:mx-0 md:flex-wrap md:px-0"
    >
      {options.map((o) => {
        const selected = value === o;
        const count = counts?.[o];
        return (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(o)}
            className={cn(
              "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-semibold transition-colors duration-150",
              selected
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {o === "all" ? dict.booking.filterAll : dict.booking.status[o]}
            {count !== undefined ? (
              <span
                className={cn(selected ? "text-primary-foreground/80" : "text-muted-foreground")}
              >
                {count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
