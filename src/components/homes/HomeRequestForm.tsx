import { Link, useRouterState } from "@tanstack/react-router";
import { CircleCheck, Loader2, MailWarning, Minus, Plus, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ApproxPrice } from "@/components/ApproxPrice";
import { accountPath } from "@/components/account/paths";
import { ResendConfirmationButton } from "@/components/auth/ResendConfirmationButton";
import { Calendar } from "@/components/ui/calendar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { count, formatNumberIn, routeTo, UNITS, useLang, useT } from "@/i18n";
import { DATE_LOCALES } from "@/i18n/dateLocale";
import { useAuth } from "@/lib/auth";
import { formatBookingDate, parseISODate, toISODate, tomorrow } from "@/lib/booking";
import {
  guestHomeErrorMessage,
  HOME_REQUEST_LIMITS,
  useSubmitHomeRequest,
  type NomadHome,
} from "@/lib/nomadHomes";
import { cn } from "@/lib/utils";

/**
 * «Заявка на проживание» on a home's page (docs/nomad-homes.md, «Гостям»):
 * the nights on a calendar where taken nights and months out of season are
 * closed, the guests, the name and phone, a note, and the sum — «4 500 × 3
 * ночи». Nothing is paid here: the host answers in a day and takes the money
 * on the spot. A guest sees the form and is asked to sign in on «Отправить»;
 * what they picked waits for them.
 */
export function HomeRequestForm({ home }: { home: NomadHome }) {
  const lang = useLang();
  const d = useT();
  const t = d.homes.request;
  const { loading, user, profile } = useAuth();
  const href = useRouterState({ select: (s) => s.location.href });
  const submit = useSubmitHomeRequest();

  const [checkIn, setCheckIn] = useState<string | null>(null);
  const [checkOut, setCheckOut] = useState<string | null>(null);
  const [guests, setGuests] = useState(Math.min(2, home.max_guests));
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [comment, setComment] = useState("");
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [guestOpen, setGuestOpen] = useState(false);
  const [sent, setSent] = useState(false);

  // After signing in: what the guest had picked.
  useEffect(() => {
    const draft = readDraft(home.id);
    if (!draft) return;
    if (draft.checkIn) setCheckIn(draft.checkIn);
    if (draft.checkOut) setCheckOut(draft.checkOut);
    if (draft.guests) setGuests(Math.min(Math.max(draft.guests, 1), home.max_guests));
    if (draft.comment) setComment(draft.comment);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home.id]);

  useEffect(() => {
    setName((v) => v || profile?.name || "");
    setPhone((v) => v || profile?.phone || "");
  }, [profile?.name, profile?.phone]);

  const nights = useNights(home);
  const firstFree = nights.firstFree;

  const pick = (day: Date) => {
    const iso = toISODate(day);
    setErrors(({ dates: _cleared, ...rest }) => rest);
    if (checkIn && !checkOut && iso > checkIn && nights.canStay(checkIn, iso)) {
      setCheckOut(iso);
      return;
    }
    if (!nights.off(iso)) {
      setCheckIn(iso);
      setCheckOut(null);
    }
  };

  const stay = checkIn && checkOut ? daysBetween(checkIn, checkOut) : 0;
  const total = stay * home.price_night;
  const n = (v: number) => formatNumberIn(lang, v);
  const nightsText = (v: number) => count(lang, v, UNITS.night);

  // Taken nights, the past, months out of season; while the check-out is
  // being picked, a day that ends a free stay is open too.
  const disabled = (date: Date) => {
    const iso = toISODate(date);
    if (checkIn && !checkOut && iso > checkIn && nights.canStay(checkIn, iso)) return false;
    return nights.off(iso);
  };

  const validate = () => {
    const next: Partial<Record<string, string>> = {};
    if (!checkIn || !checkOut) next["dates"] = t.validation.dates;
    else if (stay > HOME_REQUEST_LIMITS.nights) next["dates"] = t.validation.maxNights;
    else if (stay < home.min_nights)
      next["dates"] = t.validation.minNights.replace("{nights}", nightsText(home.min_nights));
    if (comment.trim().length > HOME_REQUEST_LIMITS.comment) next["comment"] = t.validation.comment;
    return next;
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const next = validate();
    if (!user) {
      setErrors(next);
      if (Object.keys(next).length > 0) return;
      try {
        const draft: Draft = { checkIn, checkOut, guests, comment };
        sessionStorage.setItem(draftKey(home.id), JSON.stringify(draft));
      } catch {
        // Private mode: the form simply starts empty after the sign-in.
      }
      setGuestOpen(true);
      return;
    }
    if (!name.trim()) next["name"] = t.validation.name;
    const digits = phone.replace(/\D/g, "").length;
    const [minDigits, maxDigits] = HOME_REQUEST_LIMITS.phoneDigits;
    if (digits < minDigits || digits > maxDigits) next["phone"] = t.validation.phone;
    setErrors(next);
    if (Object.keys(next).length > 0 || !checkIn || !checkOut) return;
    try {
      await submit.mutateAsync({
        home: home.id,
        checkIn,
        checkOut,
        guests,
        name,
        phone,
        comment,
        lang,
      });
      try {
        sessionStorage.removeItem(draftKey(home.id));
      } catch {
        // Nothing to clear.
      }
      setSent(true);
    } catch (err) {
      setFormError(guestHomeErrorMessage(err, lang));
    }
  };

  // The host's own home, a sample, a home not on the site: no form.
  const closed = home.own ? t.own : home.is_sample ? t.sample : home.preview ? t.preview : null;
  if (closed) {
    return (
      <div
        className="rounded-[12px] bg-secondary p-4 text-[15px] text-foreground"
        data-testid="home-request-closed"
      >
        {closed}
        {home.own ? (
          <Link
            to="/organizer/homes"
            className="mt-2 block font-semibold text-primary hover:underline"
          >
            {t.ownLink}
          </Link>
        ) : null}
      </div>
    );
  }

  if (sent) {
    return (
      <div
        role="status"
        data-testid="home-request-sent"
        className="flex flex-col gap-4 rounded-[12px] bg-secondary p-5"
      >
        <p className="flex items-center gap-2 text-[17px] font-semibold text-foreground">
          <CircleCheck className="h-5 w-5 shrink-0 text-success" />
          {t.sentTitle}
        </p>
        <p className="text-[15px] text-muted-foreground">{t.sentText}</p>
        <Link
          to={accountPath(lang, "bookings")}
          search={{ tab: "homes" }}
          className={primaryButton}
        >
          {t.sentLink}
        </Link>
      </div>
    );
  }

  const unconfirmed = !!user && !user.email_confirmed_at;
  const back = `${href.split("#")[0]}#home-request`;

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
      data-testid="home-request-form"
    >
      <fieldset className="min-w-0">
        <legend className="text-[14px] font-semibold text-foreground">{t.dates}</legend>
        <div className="mt-1.5 grid grid-cols-2 gap-2" data-testid="home-dates">
          <DateBox
            label={t.checkIn}
            value={checkIn ? formatBookingDate(checkIn, lang) : null}
            active={!checkIn || !!checkOut}
          />
          <DateBox
            label={t.checkOut}
            value={checkOut ? formatBookingDate(checkOut, lang) : null}
            active={!!checkIn && !checkOut}
          />
        </div>
        <p className="mt-2 text-[13px] text-muted-foreground" aria-live="polite">
          {!checkIn || checkOut ? (checkOut ? nightsText(stay) : t.pickCheckIn) : t.pickCheckOut}
        </p>
        <div
          className="mt-2 flex justify-center rounded-[12px] border border-border"
          data-testid="home-calendar"
        >
          <Calendar
            mode="range"
            aria-label={t.calendarLabel}
            locale={DATE_LOCALES[lang]}
            weekStartsOn={1}
            showOutsideDays={false}
            selected={{
              from: checkIn ? parseISODate(checkIn) : undefined,
              to: checkOut ? parseISODate(checkOut) : undefined,
            }}
            onSelect={(_range, day) => pick(day)}
            defaultMonth={
              checkIn ? parseISODate(checkIn) : firstFree ? parseISODate(firstFree) : tomorrow()
            }
            startMonth={tomorrow()}
            endMonth={parseISODate(nights.last)}
            disabled={disabled}
            modifiers={{ busy: (date: Date) => nights.busy.has(toISODate(date)) }}
            modifiersClassNames={{ busy: "[&_button]:line-through" }}
            className="[--cell-size:2.4rem]"
          />
        </div>
        <div className="mt-2 flex items-center justify-between gap-3 text-[13px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="line-through">12</span> — {t.busy}
          </span>
          {checkIn ? (
            <button
              type="button"
              onClick={() => {
                setCheckIn(null);
                setCheckOut(null);
              }}
              className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
              {t.clearDates}
            </button>
          ) : null}
        </div>
        {errors["dates"] ? <FieldError>{errors["dates"]}</FieldError> : null}
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <span className="text-[14px] font-semibold text-foreground">{t.guests}</span>
        <div className="flex items-center gap-3">
          <div className="inline-flex items-center gap-1 rounded-[12px] border border-border p-1">
            <button
              type="button"
              aria-label={t.fewer}
              disabled={guests <= 1}
              onClick={() => setGuests((g) => Math.max(1, g - 1))}
              className="inline-flex h-9 w-9 items-center justify-center rounded-[9px] text-foreground hover:bg-secondary disabled:opacity-40"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span
              className="w-8 text-center text-[16px] font-semibold text-foreground"
              data-testid="home-guests"
            >
              {guests}
            </span>
            <button
              type="button"
              aria-label={t.more}
              disabled={guests >= home.max_guests}
              onClick={() => setGuests((g) => Math.min(home.max_guests, g + 1))}
              className="inline-flex h-9 w-9 items-center justify-center rounded-[9px] text-foreground hover:bg-secondary disabled:opacity-40"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <span className="text-[13px] text-muted-foreground">
            {t.maxGuests.replace("{guests}", count(lang, home.max_guests, UNITS.guestUpTo))}
          </span>
        </div>
      </div>

      {user ? (
        <>
          <Labeled id="hr-name" label={t.name} error={errors["name"]}>
            <input
              id="hr-name"
              value={name}
              maxLength={HOME_REQUEST_LIMITS.name}
              autoComplete="name"
              aria-invalid={!!errors["name"]}
              onChange={(e) => setName(e.target.value)}
              className={field}
            />
          </Labeled>
          <Labeled id="hr-phone" label={t.phone} error={errors["phone"]}>
            <input
              id="hr-phone"
              type="tel"
              inputMode="tel"
              value={phone}
              maxLength={40}
              autoComplete="tel"
              placeholder={t.phonePlaceholder}
              aria-invalid={!!errors["phone"]}
              onChange={(e) => setPhone(e.target.value)}
              className={field}
            />
          </Labeled>
        </>
      ) : null}

      <Labeled id="hr-comment" label={`${t.comment} (${t.optional})`} error={errors["comment"]}>
        <textarea
          id="hr-comment"
          rows={2}
          value={comment}
          maxLength={HOME_REQUEST_LIMITS.comment}
          placeholder={t.commentPlaceholder}
          onChange={(e) => setComment(e.target.value)}
          className={cn(field, "h-auto resize-y py-3")}
        />
      </Labeled>

      <div className="rounded-[12px] bg-secondary px-4 py-3" data-testid="home-total">
        <p className="flex items-baseline justify-between gap-3">
          <span className="text-[14px] text-muted-foreground">{t.total}</span>
          <span className="text-[20px] font-bold text-foreground">
            {stay ? `${n(total)} ${d.seo.som}` : "—"}
          </span>
        </p>
        {stay ? (
          <>
            <ApproxPrice som={total} className="block text-right text-[14px]" />
            <p className="mt-0.5 text-[14px] text-muted-foreground">
              {t.totalLine
                .replace("{price}", `${n(home.price_night)} ${d.seo.som}`)
                .replace("{nights}", nightsText(stay))}
            </p>
          </>
        ) : null}
      </div>

      {formError ? (
        <p
          role="alert"
          className="rounded-[12px] bg-destructive/10 px-4 py-3 text-[14px] text-destructive"
        >
          {formError}
        </p>
      ) : null}

      {unconfirmed ? (
        <div className="flex flex-col gap-3 rounded-[12px] border border-warning/30 bg-warning/10 p-4 text-[15px]">
          <p className="flex gap-2 text-foreground">
            <MailWarning className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            <span>
              <b className="font-semibold">{t.emailTitle}.</b> {t.emailText}
            </span>
          </p>
          {user.email ? <ResendConfirmationButton email={user.email} /> : null}
        </div>
      ) : (
        <button
          type="submit"
          className={primaryButton}
          disabled={loading || submit.isPending}
          data-testid="home-request-submit"
        >
          {submit.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {t.submit}
        </button>
      )}
      <p className="text-center text-[13px] text-muted-foreground">{t.payNote}</p>

      <Dialog open={guestOpen} onOpenChange={setGuestOpen}>
        <DialogContent className="max-w-[420px] rounded-[16px]">
          <DialogHeader>
            <DialogTitle className="text-[20px] leading-snug">{t.loginTitle}</DialogTitle>
            <DialogDescription className="text-[15px]">{t.loginText}</DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex flex-col gap-3">
            <Link
              to={routeTo(lang, "/login")}
              search={{ redirect: back }}
              className={primaryButton}
            >
              {t.login}
            </Link>
            <Link
              to={routeTo(lang, "/register")}
              search={{ redirect: back }}
              className={secondaryButton}
            >
              {t.register}
            </Link>
          </div>
        </DialogContent>
      </Dialog>
    </form>
  );
}

/** The nights of the home a guest may take: from tomorrow, a year ahead, in season, not taken. */
function useNights(home: NomadHome) {
  const busyKey = home.busy_days.join(",");
  const seasonKey = home.season_months.join(",");
  return useMemo(() => {
    const busy = new Set(home.busy_days);
    const season = new Set(home.season_months);
    const first = toISODate(tomorrow());
    const lastDay = tomorrow();
    lastDay.setDate(lastDay.getDate() + HOME_REQUEST_LIMITS.daysAhead);
    const last = toISODate(lastDay);
    const off = (iso: string) =>
      iso < first || iso > last || busy.has(iso) || !season.has(Number(iso.slice(5, 7)));
    /** Check-in `from`, check-out `to`: every night between is free, at most 30. */
    const canStay = (from: string, to: string) => {
      const n = daysBetween(from, to);
      if (n < 1 || n > HOME_REQUEST_LIMITS.nights) return false;
      const d = parseISODate(from);
      for (let i = 0; i < n; i++) {
        if (off(toISODate(d))) return false;
        d.setDate(d.getDate() + 1);
      }
      return true;
    };
    let firstFree: string | null = null;
    const d = tomorrow();
    for (let i = 0; i <= HOME_REQUEST_LIMITS.daysAhead; i++) {
      const iso = toISODate(d);
      if (!off(iso)) {
        firstFree = iso;
        break;
      }
      d.setDate(d.getDate() + 1);
    }
    return { busy, off, canStay, firstFree, last };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busyKey, seasonKey]);
}

/** Nights between two yyyy-MM-dd days. */
function daysBetween(from: string, to: string) {
  return Math.round(
    (Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10)) -
      Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))) /
      86_400_000,
  );
}

function DateBox({
  label,
  value,
  active,
}: {
  label: string;
  value: string | null;
  active: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-[12px] border px-3 py-2",
        active ? "border-primary bg-card" : "border-border bg-card",
      )}
    >
      <span className="block text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <span
        className={cn(
          "block truncate text-[15px] font-semibold",
          value ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {value ?? "—"}
      </span>
    </div>
  );
}

function Labeled({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[14px] font-semibold text-foreground">
        {label}
      </label>
      {children}
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}

function FieldError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mt-1.5 text-[13px] text-destructive">
      {children}
    </p>
  );
}

const field =
  "h-12 w-full rounded-[12px] border border-input bg-card px-3.5 text-[16px] text-foreground placeholder:text-muted-foreground transition-colors duration-150 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive";
const primaryButton =
  "press inline-flex h-12 w-full items-center justify-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 active:bg-primary/85 disabled:opacity-60";
const secondaryButton =
  "press inline-flex h-12 w-full items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground hover:bg-secondary active:bg-secondary";

type Draft = { checkIn: string | null; checkOut: string | null; guests: number; comment: string };
const draftKey = (homeId: string) => `tourricon:home-request:${homeId}`;

/** What a guest picked before signing in comes back after it. */
function readDraft(homeId: string): Partial<Draft> | null {
  try {
    const raw = sessionStorage.getItem(draftKey(homeId));
    return raw ? (JSON.parse(raw) as Partial<Draft>) : null;
  } catch {
    return null;
  }
}
