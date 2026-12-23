import { Link, useRouterState } from "@tanstack/react-router";
import { CircleCheck, Loader2, MailWarning } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ApproxPrice } from "@/components/ApproxPrice";
import { accountPath } from "@/components/account/paths";
import { ResendConfirmationButton } from "@/components/auth/ResendConfirmationButton";
import { StayFields, Stepper, type HotelsPatch } from "@/components/hotels/guest/StayFields";
import { SelectBox } from "@/components/hotels/SelectBox";
import {
  noteClass,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
  textareaClass,
} from "@/components/hotels/styles";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { count, formatNumberIn, routeTo, UNITS, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { HOTEL_LIMITS, hotelErrorMessage } from "@/lib/hotelCabinet";
import {
  placesLeft,
  stayTotal,
  unitsFor,
  useSubmitHotelRequest,
  type HotelPage,
  type HotelPageUnit,
  type HotelsSearch,
} from "@/lib/hotels";
import { cn } from "@/lib/utils";

const inputClass =
  "h-12 w-full rounded-[12px] border border-input bg-card px-3.5 text-[16px] text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive";

/** What the database takes for a phone: 7–15 digits, 40 characters. */
const phoneOk = (v: string) => /^\d{7,15}$/.test(v.replace(/\D/g, ""));

type Draft = { unit: string; quantity: number; comment: string };
const draftKey = (hotel: string) => `tourricon:hotel-request:${hotel}`;

/** What a guest filled in before signing in comes back after it; the dates are in the address. */
function readDraft(hotel: string): Partial<Draft> | null {
  try {
    const raw = sessionStorage.getItem(draftKey(hotel));
    return raw ? (JSON.parse(raw) as Partial<Draft>) : null;
  } catch {
    return null;
  }
}
function writeDraft(hotel: string, draft: Draft | null) {
  try {
    if (draft) sessionStorage.setItem(draftKey(hotel), JSON.stringify(draft));
    else sessionStorage.removeItem(draftKey(hotel));
  } catch {
    // Private mode: the form simply starts empty after the sign-in.
  }
}

/**
 * «Заявка» on a property's page (docs/hotels-plan.md, О5): the dates and the
 * guests, the place, how many, the name and the phone, and the sum of the whole
 * stay. The sum is sent with the request: the database refuses when it counts
 * another one, and the page then shows the new sum. Nothing is paid here.
 */
export function HotelRequestForm({
  hotel,
  search,
  unit,
  onUnit,
  onSearch,
  updating,
}: {
  hotel: HotelPage;
  search: HotelsSearch;
  unit: HotelPageUnit;
  onUnit: (id: string) => void;
  onSearch: (patch: HotelsPatch) => void;
  /** The prices on the screen are being read again. */
  updating: boolean;
}) {
  const lang = useLang();
  const dict = useT().hotels;
  const t = dict.request;
  const { loading, user, profile } = useAuth();
  const href = useRouterState({ select: (s) => s.location.href });
  const submit = useSubmitHotelRequest();
  const [wanted, setWanted] = useState(1);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [comment, setComment] = useState("");
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [guestOpen, setGuestOpen] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    const draft = readDraft(hotel.id);
    if (!draft) return;
    if (draft.unit && hotel.units.some((u) => u.id === draft.unit)) onUnit(draft.unit);
    if (draft.quantity) setWanted(draft.quantity);
    if (draft.comment) setComment(draft.comment);
    // Once, when the property opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotel.id]);
  useEffect(() => {
    setName((v) => v || profile?.name || "");
    setPhone((v) => v || profile?.phone || "");
  }, [profile?.name, profile?.phone]);

  const guests = search.guests ?? 1;
  const need = unitsFor(unit, guests);
  const left = placesLeft(unit);
  // A price per person: no more places than people.
  const most = unit.price_basis === "person" ? Math.min(left, guests) : left;
  const quantity = Math.max(need, Math.min(wanted, most));
  // The answer on the screen may still be for other dates.
  const current =
    !!search.in &&
    hotel.dates?.check_in === search.in &&
    hotel.dates.check_out === search.out &&
    !updating;
  const enough = left >= need;
  const total = current && enough ? stayTotal(unit, quantity, guests) : null;
  const nights = count(lang, hotel.dates?.nights ?? 0, UNITS.night);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (total === null || !search.in || !search.out) {
      setFormError(search.in && !enough ? t.notEnough : t.pickDates);
      return;
    }
    if (!user) {
      writeDraft(hotel.id, { unit: unit.id, quantity, comment });
      setGuestOpen(true);
      return;
    }
    const next = {
      ...(name.trim() ? {} : { name: t.nameRequired }),
      ...(phoneOk(phone) ? {} : { phone: t.phoneRequired }),
    };
    setErrors(next);
    if (Object.keys(next).length) return;
    try {
      await submit.mutateAsync({
        unit: unit.id,
        from: search.in,
        to: search.out,
        quantity,
        guests,
        total,
        name: name.trim(),
        phone: phone.trim(),
        comment: comment.trim(),
        lang,
      });
      writeDraft(hotel.id, null);
      setSent(true);
    } catch (err) {
      setFormError(hotelErrorMessage(err, lang));
    }
  };

  if (sent) {
    return (
      <div role="status" data-testid="hotel-request-sent" className="flex flex-col gap-4">
        <p className="flex items-center gap-2 text-[17px] font-semibold text-foreground">
          <CircleCheck className="h-5 w-5 shrink-0 text-success" aria-hidden />
          {t.sentTitle}
        </p>
        <p className="text-[15px] text-muted-foreground">{t.sentText}</p>
        <Link
          to={accountPath(lang, "bookings")}
          search={{ tab: "hotels" }}
          className={primaryButtonClass}
        >
          {t.toRequests}
        </Link>
      </div>
    );
  }

  const back = `${href.split("#")[0]}#hotel-request`;
  return (
    <form
      onSubmit={(e) => void onSubmit(e)}
      noValidate
      className="flex flex-col gap-4"
      data-testid="hotel-request-form"
    >
      <StayFields id="hotel" search={search} onSearch={onSearch} />
      {hotel.units.length > 1 ? (
        <Field id="hotel-unit" label={t.unit}>
          <SelectBox>
            <select
              id="hotel-unit"
              value={unit.id}
              onChange={(e) => onUnit(e.target.value)}
              className={selectClass}
            >
              {hotel.units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.title}
                </option>
              ))}
            </select>
          </SelectBox>
        </Field>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-[14px] font-semibold text-foreground">{t.quantity}</span>
        <Stepper
          value={quantity}
          min={need}
          max={most}
          less={t.fewer}
          more={t.more}
          testId="hotel-quantity"
          onChange={setWanted}
        />
      </div>
      {user ? (
        <>
          <Field id="hotel-name" label={t.name} error={errors.name}>
            <input
              id="hotel-name"
              value={name}
              maxLength={120}
              autoComplete="name"
              aria-invalid={!!errors.name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field id="hotel-phone" label={t.phone} error={errors.phone}>
            <input
              id="hotel-phone"
              type="tel"
              inputMode="tel"
              value={phone}
              maxLength={40}
              autoComplete="tel"
              placeholder="+996 …"
              aria-invalid={!!errors.phone}
              onChange={(e) => setPhone(e.target.value)}
              className={inputClass}
            />
          </Field>
        </>
      ) : null}
      <Field id="hotel-comment" label={t.comment}>
        <textarea
          id="hotel-comment"
          rows={2}
          value={comment}
          maxLength={HOTEL_LIMITS.messageMax}
          placeholder={t.commentPlaceholder}
          onChange={(e) => setComment(e.target.value)}
          className={textareaClass}
        />
      </Field>

      <div className={noteClass} data-testid="hotel-total" aria-live="polite">
        <p className="flex items-baseline justify-between gap-3">
          <span className="text-[14px] text-muted-foreground">{t.total}</span>
          <span className="text-[20px] font-bold">
            {total === null ? "—" : dict.guest.som.replace("{price}", formatNumberIn(lang, total))}
          </span>
        </p>
        {total !== null ? (
          <>
            <ApproxPrice som={total} className="block text-right text-[14px]" />
            <p className="text-[14px] text-muted-foreground [overflow-wrap:anywhere]">
              {(unit.price_basis === "person" ? t.calcPerson : t.calcUnit)
                .replace("{nights}", nights)
                .replace("{guests}", count(lang, guests, UNITS.person))
                .replace("{n}", String(quantity))
                .replace("{unit}", unit.title)}
            </p>
          </>
        ) : !search.in ? (
          <p className="text-[14px] text-muted-foreground">{t.pickDates}</p>
        ) : current && !enough ? (
          <p className="text-[14px] text-destructive">{t.notEnough}</p>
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

      {user && !user.email_confirmed_at ? (
        <div className="flex flex-col gap-3 rounded-[12px] border border-warning/30 bg-warning/10 p-4 text-[15px]">
          <p className="flex gap-2 text-foreground [overflow-wrap:anywhere]">
            <MailWarning className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
            <span>{t.unconfirmed.replace("{email}", user.email ?? "")}</span>
          </p>
          {user.email ? <ResendConfirmationButton email={user.email} /> : null}
        </div>
      ) : (
        <button
          type="submit"
          className={cn(primaryButtonClass, "h-12")}
          disabled={loading || submit.isPending || (!!search.in && !current)}
        >
          {submit.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          {submit.isPending ? t.sending : user ? t.submit : t.cta}
        </button>
      )}
      <p className="text-center text-[13px] text-muted-foreground">{t.payNote}</p>

      <Dialog open={guestOpen} onOpenChange={setGuestOpen}>
        <DialogContent className="max-w-[420px] rounded-[16px]">
          <DialogHeader>
            <DialogTitle className="text-[20px] leading-snug">{t.guestTitle}</DialogTitle>
            <DialogDescription className="text-[15px]">{t.guestText}</DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex flex-col gap-3">
            <Link
              to={routeTo(lang, "/login")}
              search={{ redirect: back }}
              className={primaryButtonClass}
            >
              {t.login}
            </Link>
            <Link
              to={routeTo(lang, "/register")}
              search={{ redirect: back }}
              className={secondaryButtonClass}
            >
              {t.register}
            </Link>
          </div>
        </DialogContent>
      </Dialog>
    </form>
  );
}

function Field({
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
      {error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
