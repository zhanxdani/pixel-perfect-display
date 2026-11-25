import { Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { CalendarDays, CircleCheck, Minus, Plus, X } from "lucide-react";
import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { ApproxPrice } from "@/components/ApproxPrice";
import { Field, FormAlert, SubmitButton, TextInput, isEmail } from "@/components/auth/AuthForm";
import { Calendar } from "@/components/ui/calendar";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { formatNumberIn, useLang, useT } from "@/i18n";
import { DATE_LOCALES, LONG_DATE_FORMAT } from "@/i18n/dateLocale";
import { isProfileComplete, isServiceEmail, useAuth } from "@/lib/auth";
import {
  DEFAULT_MAX_PARTICIPANTS,
  bookingErrorMessage,
  toISODate,
  tomorrow,
  useCreateBooking,
  type PublicTour,
} from "@/lib/booking";
import { isPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { accountPath } from "@/components/account/paths";

/*
 * The booking form. On a phone it is a bottom drawer (vaul, like the catalog's
 * filters): it follows the finger, a swipe down closes it, the keyboard pushes
 * it up. From 768 px it is the side sheet. The form, the «complete your
 * profile» screen and the «sent» screen are the same in both.
 */

const COMMENT_MAX = 1000;

type Errors = Partial<Record<"name" | "phone" | "email" | "date" | "comment", string>>;

const primaryButton =
  "press inline-flex h-12 items-center justify-center rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 active:bg-primary/85";
const secondaryButton =
  "press inline-flex h-12 items-center justify-center rounded-[12px] border border-border bg-card px-6 text-[15px] font-semibold text-foreground hover:bg-secondary active:bg-secondary";
const counterButton =
  "press flex h-12 w-12 items-center justify-center rounded-[12px] border border-border bg-card text-foreground hover:bg-secondary active:bg-secondary disabled:opacity-40";

export function BookingSheet({
  tour,
  open,
  onOpenChange,
}: {
  tour: PublicTour;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.booking;
  const dateLocale = DATE_LOCALES[lang];
  const { user, profile } = useAuth();
  const create = useCreateBooking(lang);
  const mobile = useIsMobile();
  const max = tour.max_participants ?? DEFAULT_MAX_PARTICIPANTS;

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [date, setDate] = useState<Date | undefined>();
  const [dateOpen, setDateOpen] = useState(false);
  const [count, setCount] = useState(1);
  const [comment, setComment] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  // Prefill from the profile each time the panel opens (unless already sent).
  useEffect(() => {
    if (!open || sent) return;
    setName((v) => v || profile?.name || "");
    setPhone((v) => v || profile?.phone || "");
    // Not the service address of a Telegram account: the booking's emails would go there.
    setEmail((v) => v || (isServiceEmail(user?.email) ? "" : (user?.email ?? "")));
  }, [open, sent, profile?.name, profile?.phone, user?.email]);

  const total = count * tour.price_kgs;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const next: Errors = {};
    if (!name.trim()) next.name = dict.auth.errors.nameRequired;
    if (!phone.trim()) next.phone = t.phoneRequired;
    else if (!isPhone(phone)) next.phone = t.phoneInvalid;
    if (email.trim() && !isEmail(email)) next.email = dict.auth.errors.emailInvalid;
    if (!date) next.date = t.dateRequired;
    if (comment.trim().length > COMMENT_MAX) next.comment = t.commentTooLong;
    setErrors(next);
    if (Object.keys(next).length > 0 || !date) return;

    try {
      await create.mutateAsync({
        tour_id: tour.id,
        contact_name: name.trim(),
        contact_phone: phone.trim(),
        contact_email: email.trim() || null,
        desired_date: toISODate(date),
        participants_count: count,
        comment: comment.trim() || null,
      });
      setSent(true);
    } catch (err) {
      // Shown beside the submit button; a toast over the sheet could not be
      // dismissed and a tap on it closed the sheet.
      setFormError(bookingErrorMessage(err, lang));
    }
  };

  // The title and the description of whichever panel is open: both libraries
  // need their own for the dialog's name.
  const Title = mobile ? DrawerTitle : SheetTitle;
  const Description = mobile ? DrawerDescription : SheetDescription;

  let body: ReactNode;
  if (user && profile && !isProfileComplete(profile)) {
    body = (
      <div className="flex flex-1 flex-col items-start justify-center gap-5 p-6 md:p-8">
        <div className="flex flex-col gap-2 text-left">
          <Title className="h2-display text-foreground">{t.completeProfile.title}</Title>
          <Description className="text-[17px] text-muted-foreground">
            {t.completeProfile.text}
          </Description>
        </div>
        <Link
          to={accountPath(lang, "complete")}
          search={typeof window === "undefined" ? {} : { next: window.location.pathname }}
          className={primaryButton}
        >
          {t.completeProfile.button}
        </Link>
      </div>
    );
  } else if (sent) {
    // A rare moment: the mark and the title together, the text a beat later,
    // the buttons after that (styles.css, rise-in).
    body = (
      <div className="flex flex-1 flex-col items-start justify-center gap-5 p-6 md:p-8">
        <span className="rise-in flex h-14 w-14 items-center justify-center rounded-full bg-success/12 text-success">
          <CircleCheck className="h-7 w-7" />
        </span>
        <div className="rise-in flex flex-col gap-2 text-left">
          <Title className="h2-display text-foreground">{t.successTitle}</Title>
          <Description
            className="rise-in text-[17px] text-muted-foreground"
            style={{ "--i": 1 } as CSSProperties}
          >
            {t.successText}
          </Description>
        </div>
        <div
          className="rise-in flex w-full flex-col gap-3 sm:flex-row"
          style={{ "--i": 2 } as CSSProperties}
        >
          <Link to={accountPath(lang, "bookings")} className={primaryButton}>
            {t.myBookings}
          </Link>
          <button type="button" onClick={() => onOpenChange(false)} className={secondaryButton}>
            {t.close}
          </button>
        </div>
      </div>
    );
  } else {
    body = (
      <form onSubmit={onSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-col gap-1 border-b border-border p-6 pr-14 text-left">
          <Title className="text-[22px] font-bold text-foreground">{t.sheetTitle}</Title>
          <Description className="text-[15px] text-muted-foreground">{tour.title}</Description>
        </div>

        {/* The fields scroll; the price and the button stay in view. */}
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain p-6">
          <Field id="bk-name" label={t.name} error={errors.name}>
            <TextInput
              id="bk-name"
              autoComplete="name"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={!!errors.name}
            />
          </Field>
          <Field id="bk-phone" label={t.phone} error={errors.phone}>
            <TextInput
              id="bk-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder={t.phonePlaceholder}
              value={phone}
              maxLength={24}
              onChange={(e) => setPhone(e.target.value)}
              aria-invalid={!!errors.phone}
            />
          </Field>
          <Field id="bk-email" label={t.email} error={errors.email}>
            <TextInput
              id="bk-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={!!errors.email}
            />
          </Field>

          <Field id="bk-date" label={t.date} error={errors.date}>
            <Popover open={dateOpen} onOpenChange={setDateOpen}>
              <PopoverTrigger asChild>
                <button
                  id="bk-date"
                  type="button"
                  aria-invalid={!!errors.date}
                  className={cn(
                    "flex h-12 w-full items-center justify-between rounded-[12px] border border-input bg-card px-4 text-left text-[16px] transition-colors duration-150 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive",
                    date ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {date
                    ? format(date, LONG_DATE_FORMAT[lang], {
                        locale: dateLocale,
                      })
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
                    setErrors(({ date: _cleared, ...rest }) => rest);
                  }}
                />
              </PopoverContent>
            </Popover>
          </Field>

          <div className="flex flex-col gap-2">
            <span className="text-[15px] font-semibold text-foreground">{t.participants}</span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setCount((c) => Math.max(1, c - 1))}
                disabled={count <= 1}
                aria-label={t.decrease}
                className={counterButton}
              >
                <Minus className="h-5 w-5" />
              </button>
              <output
                aria-live="polite"
                className="min-w-[3ch] text-center text-[20px] font-bold text-foreground"
              >
                {count}
              </output>
              <button
                type="button"
                onClick={() => setCount((c) => Math.min(max, c + 1))}
                disabled={count >= max}
                aria-label={t.increase}
                className={counterButton}
              >
                <Plus className="h-5 w-5" />
              </button>
              <span className="text-[14px] text-muted-foreground">
                {t.participantsHint.replace("{max}", String(max))}
              </span>
            </div>
          </div>

          <Field id="bk-comment" label={t.comment} error={errors.comment}>
            <textarea
              id="bk-comment"
              rows={3}
              placeholder={t.commentPlaceholder}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              aria-invalid={!!errors.comment}
              className="w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive"
            />
          </Field>
        </div>

        <div className="flex flex-col gap-3 border-t border-border bg-card p-6 pb-[calc(1.5rem+var(--safe-bottom))]">
          <div>
            <p className="text-[17px] font-bold text-foreground">
              {t.summary
                .replace("{count}", String(count))
                .replace("{price}", formatNumberIn(lang, tour.price_kgs))
                .replace("{total}", formatNumberIn(lang, total))}
              <ApproxPrice som={total} className="ml-2 text-[14px] font-normal" />
            </p>
            <p className="text-[14px] text-muted-foreground">{t.payDirect}</p>
          </div>
          {formError ? <FormAlert>{formError}</FormAlert> : null}
          <SubmitButton loading={create.isPending}>{t.submit}</SubmitButton>
        </div>
      </form>
    );
  }

  if (mobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange} shouldScaleBackground={false}>
        <DrawerContent className="max-h-[94dvh] rounded-t-[24px] border-0 bg-card">
          <DrawerClose
            aria-label={t.close}
            className="press absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <X className="h-5 w-5" />
          </DrawerClose>
          {body}
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[480px]"
      >
        {body}
      </SheetContent>
    </Sheet>
  );
}
