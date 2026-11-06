import { useNavigate } from "@tanstack/react-router";
import { format } from "date-fns";
import { CalendarDays, Minus, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Field, FormAlert, SubmitButton } from "@/components/auth/AuthForm";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { routeTo, useLang, useT } from "@/i18n";
import { DATE_LOCALES, LONG_DATE_FORMAT } from "@/i18n/dateLocale";
import { toISODate, tomorrow } from "@/lib/booking";
import { socialErrorMessage, useTripAction } from "@/lib/social";
import { cn } from "@/lib/utils";

const NOTE_MAX = 300;

export type TripTour = {
  id: string;
  title: string;
  min_participants: number | null;
  max_participants: number | null;
};

/** Seats a trip may have: from the tour's minimum (at least 2) to its maximum (none — 50). */
export function seatRange(tour: TripTour) {
  const min = Math.max(tour.min_participants ?? 1, 2);
  const max = tour.max_participants ?? 50;
  return { min, max, initial: Math.min(Math.max(tour.max_participants ?? 6, min), max) };
}

/**
 * «Поездка вместе»: the date, the seats and a note; the trip opens on its own
 * page, where the host invites friends (docs/social.md). The price does not
 * change: one request to the organizer for everyone.
 */
export function CreateTripSheet({
  tour,
  open,
  onOpenChange,
}: {
  tour: TripTour;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.trips;
  const navigate = useNavigate();
  const action = useTripAction();
  const range = seatRange(tour);
  const [date, setDate] = useState<Date | undefined>();
  const [dateOpen, setDateOpen] = useState(false);
  const [seats, setSeats] = useState(range.initial);
  const [note, setNote] = useState("");
  const [dateError, setDateError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dateLocale = DATE_LOCALES[lang];

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!date) {
      setDateError(dict.booking.errors.invalid_date ?? t.datePlaceholder);
      return;
    }
    action.mutate(
      { kind: "create", tourId: tour.id, date: toISODate(date), seats, note: note.trim() || null },
      {
        onSuccess: (r) => {
          const code = (r as { code?: string } | null)?.code;
          toast.success(t.created);
          onOpenChange(false);
          if (code) void navigate({ to: routeTo(lang, "/trips/$code"), params: { code } });
        },
        onError: (err) => setError(socialErrorMessage(err, lang)),
      },
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-[480px]"
      >
        <form onSubmit={onSubmit} noValidate className="flex flex-1 flex-col">
          <SheetHeader className="space-y-1 border-b border-border p-6 pr-12 text-left">
            <SheetTitle className="text-[22px] font-bold text-foreground">
              {t.createTitle}
            </SheetTitle>
            <SheetDescription className="text-[15px] text-muted-foreground">
              {tour.title}
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-1 flex-col gap-5 p-6">
            <p className="text-[15px] text-muted-foreground">{t.createText}</p>
            {error ? <FormAlert>{error}</FormAlert> : null}
            <Field id="trip-date" label={t.date} error={dateError ?? undefined}>
              <Popover open={dateOpen} onOpenChange={setDateOpen}>
                <PopoverTrigger asChild>
                  <button
                    id="trip-date"
                    type="button"
                    data-testid="trip-date"
                    aria-invalid={!!dateError}
                    className={cn(
                      "flex h-12 w-full items-center justify-between rounded-[12px] border border-input bg-card px-4 text-left text-[16px] transition-colors duration-150 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive",
                      date ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {date
                      ? format(date, LONG_DATE_FORMAT[lang], { locale: dateLocale })
                      : t.datePlaceholder}
                    <CalendarDays className="h-5 w-5 text-muted-foreground" />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-auto rounded-[12px] p-0">
                  <Calendar
                    mode="single"
                    locale={dateLocale}
                    weekStartsOn={1}
                    selected={date}
                    defaultMonth={date ?? tomorrow()}
                    disabled={{ before: tomorrow() }}
                    onSelect={(d) => {
                      setDate(d);
                      setDateOpen(false);
                      setDateError(null);
                    }}
                  />
                </PopoverContent>
              </Popover>
            </Field>
            <div className="flex flex-col gap-2">
              <span className="text-[15px] font-semibold text-foreground">{t.seatsLabel}</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSeats((c) => Math.max(range.min, c - 1))}
                  disabled={seats <= range.min}
                  aria-label={dict.booking.decrease}
                  className="flex h-12 w-12 items-center justify-center rounded-[12px] border border-border bg-card text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-40"
                >
                  <Minus className="h-5 w-5" />
                </button>
                <output
                  aria-live="polite"
                  className="min-w-[3ch] text-center text-[20px] font-bold text-foreground"
                >
                  {seats}
                </output>
                <button
                  type="button"
                  onClick={() => setSeats((c) => Math.min(range.max, c + 1))}
                  disabled={seats >= range.max}
                  aria-label={dict.booking.increase}
                  className="flex h-12 w-12 items-center justify-center rounded-[12px] border border-border bg-card text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-40"
                >
                  <Plus className="h-5 w-5" />
                </button>
                <span className="text-[14px] text-muted-foreground">
                  {t.seatsHint
                    .replace("{min}", String(range.min))
                    .replace("{max}", String(range.max))}
                </span>
              </div>
            </div>
            <Field id="trip-note" label={t.note}>
              <textarea
                id="trip-note"
                rows={3}
                maxLength={NOTE_MAX}
                placeholder={t.notePlaceholder}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
              />
            </Field>
          </div>
          <div className="sticky bottom-0 border-t border-border bg-card p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <SubmitButton loading={action.isPending}>{t.create}</SubmitButton>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
