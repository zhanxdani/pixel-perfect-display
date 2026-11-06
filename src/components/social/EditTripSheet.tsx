import { format } from "date-fns";
import { CalendarDays, Minus, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Field, FormAlert, SubmitButton } from "@/components/auth/AuthForm";
import { seatRange } from "@/components/social/CreateTripSheet";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useLang, useT } from "@/i18n";
import { DATE_LOCALES, LONG_DATE_FORMAT } from "@/i18n/dateLocale";
import { parseISODate, toISODate, tomorrow } from "@/lib/booking";
import { socialErrorMessage, useTripAction, type GroupTrip } from "@/lib/social";
import { cn } from "@/lib/utils";

/**
 * The host edits a gathering trip: the date (unless it comes from a request —
 * the organizer changes that), the seats (not fewer than taken), the note.
 */
export function EditTripSheet({
  trip: g,
  open,
  onOpenChange,
}: {
  trip: GroupTrip;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.trips;
  const action = useTripAction();
  const range = seatRange(g.tour);
  const dateLocked = !!g.booking;
  const [date, setDate] = useState<Date | undefined>(
    g.desired_date ? parseISODate(g.desired_date) : undefined,
  );
  const [dateOpen, setDateOpen] = useState(false);
  const [seats, setSeats] = useState(g.seats ?? range.initial);
  const [note, setNote] = useState(g.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const min = Math.max(range.min, g.taken ?? 0);
  const dateLocale = DATE_LOCALES[lang];

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    action.mutate(
      {
        kind: "update",
        tripId: g.id,
        date: !dateLocked && date ? toISODate(date) : null,
        seats,
        note: note.trim(),
      },
      {
        onSuccess: () => {
          toast.success(t.saved);
          onOpenChange(false);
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
            <SheetTitle className="text-[22px] font-bold text-foreground">{t.editTitle}</SheetTitle>
            <SheetDescription className="text-[15px] text-muted-foreground">
              {g.tour.title}
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-1 flex-col gap-5 p-6">
            {error ? <FormAlert>{error}</FormAlert> : null}
            {!dateLocked ? (
              <Field id="trip-edit-date" label={t.date}>
                <Popover open={dateOpen} onOpenChange={setDateOpen}>
                  <PopoverTrigger asChild>
                    <button
                      id="trip-edit-date"
                      type="button"
                      className={cn(
                        "flex h-12 w-full items-center justify-between rounded-[12px] border border-input bg-card px-4 text-left text-[16px] transition-colors duration-150 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20",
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
                      }}
                    />
                  </PopoverContent>
                </Popover>
              </Field>
            ) : null}
            <div className="flex flex-col gap-2">
              <span className="text-[15px] font-semibold text-foreground">{t.seatsLabel}</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSeats((c) => Math.max(min, c - 1))}
                  disabled={seats <= min}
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
              </div>
            </div>
            <Field id="trip-edit-note" label={t.note}>
              <textarea
                id="trip-edit-note"
                rows={3}
                maxLength={300}
                placeholder={t.notePlaceholder}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
              />
            </Field>
          </div>
          <div className="sticky bottom-0 border-t border-border bg-card p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <SubmitButton loading={action.isPending}>{t.save}</SubmitButton>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
