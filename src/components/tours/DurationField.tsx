import { Minus, Plus } from "lucide-react";
import { useCabinetLang, useCabinetT } from "@/i18n/cabinet";
import { count, UNITS } from "@/i18n";
import { cn } from "@/lib/utils";

const MAX_DAYS = 60;

/**
 * The tour's length as days and hours, each with − / +. The tour keeps hours
 * as before: duration_hours = days × 24 + hours. Hours carry over: + at 23 h
 * is the next day, − at 0 h the day before; typing 36 hours makes it 1 day
 * 12 hours.
 */
export function DurationField({
  id,
  value,
  error,
  onChange,
}: {
  id: string;
  /** Hours as a string, "" — not set. */
  value: string;
  error?: string | undefined;
  onChange: (hours: string) => void;
}) {
  const lang = useCabinetLang();
  const t = useCabinetT().tourEditor;
  const total = Number(value) > 0 ? Number(value) : 0;
  const days = Math.floor(total / 24);
  const hours = total % 24;
  const set = (d: number, h: number) => {
    const next = Math.min(MAX_DAYS * 24 + 23, Math.max(0, d * 24 + h));
    onChange(next > 0 ? String(next) : "");
  };
  const summary =
    total > 0
      ? [days ? count(lang, days, UNITS.day) : "", hours ? count(lang, hours, UNITS.hour) : ""]
          .filter(Boolean)
          .join(" ")
      : "";

  return (
    // A row of the editor's grid to itself: two steppers side by side, the whole width on a
    // phone, 400 px wider up (− and + stay close to the number).
    <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0 sm:col-span-2">
      <legend className="mb-2 p-0 text-[15px] font-semibold text-foreground">{t.duration}</legend>
      <div className="grid grid-cols-2 gap-3 sm:max-w-[400px]">
        <Stepper
          id={`${id}-days`}
          label={t.durationDays}
          value={days}
          invalid={!!error}
          onType={(n) => set(n, hours)}
          onLess={() => set(days - 1, hours)}
          onMore={() => set(days + 1, hours)}
          lessDisabled={days === 0}
          moreDisabled={days >= MAX_DAYS}
        />
        <Stepper
          id={id}
          label={t.durationHours}
          value={hours}
          invalid={!!error}
          onType={(n) => set(days, n)}
          onLess={() => set(days, hours - 1)}
          onMore={() => set(days, hours + 1)}
          lessDisabled={total === 0}
          moreDisabled={days >= MAX_DAYS && hours === 23}
        />
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-[14px] text-destructive">
          {error}
        </p>
      ) : (
        <p className="text-[14px] text-muted-foreground" aria-live="polite">
          {summary ? t.durationTotal.replace("{value}", summary) : t.durationHint}
        </p>
      )}
    </fieldset>
  );
}

function Stepper({
  id,
  label,
  value,
  invalid,
  onType,
  onLess,
  onMore,
  lessDisabled,
  moreDisabled,
}: {
  id: string;
  label: string;
  value: number;
  invalid: boolean;
  onType: (n: number) => void;
  onLess: () => void;
  onMore: () => void;
  lessDisabled: boolean;
  moreDisabled: boolean;
}) {
  const t = useCabinetT().tourEditor;
  const button =
    "flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-primary transition-colors duration-150 hover:bg-secondary disabled:text-muted-foreground disabled:opacity-40 disabled:hover:bg-transparent";
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-semibold text-muted-foreground">
        {label}
      </label>
      <div
        className={cn(
          "flex h-12 items-center rounded-[12px] border bg-card px-0.5 transition-colors duration-150 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/20",
          invalid ? "border-destructive" : "border-input",
        )}
      >
        <button
          type="button"
          onClick={onLess}
          disabled={lessDisabled}
          aria-label={t.durationLess.replace("{unit}", label.toLowerCase())}
          className={button}
        >
          <Minus className="h-4 w-4" />
        </button>
        <input
          id={id}
          inputMode="numeric"
          value={String(value)}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => onType(Number(e.target.value.replace(/\D/g, "").slice(-3)) || 0)}
          aria-invalid={invalid}
          className="h-full w-full min-w-0 border-0 bg-transparent text-center text-[17px] font-bold tabular-nums text-foreground outline-none"
        />
        <button
          type="button"
          onClick={onMore}
          disabled={moreDisabled}
          aria-label={t.durationMore.replace("{unit}", label.toLowerCase())}
          className={button}
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
