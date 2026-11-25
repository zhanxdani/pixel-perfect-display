import { Link, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CircleCheck, Loader2, MailWarning, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApproxPrice } from "@/components/ApproxPrice";
import { accountPath } from "@/components/account/paths";
import { ResendConfirmationButton } from "@/components/auth/ResendConfirmationButton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { count, formatNumberIn, routeTo, UNITS, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { useMyBookings } from "@/lib/booking";
import {
  isoDay,
  rentDays,
  shopErrorMessage,
  useSubmitShopRequest,
  type ShopItem,
  type ShopMode,
} from "@/lib/shop";
import { untypedSupabase } from "@/lib/tours";
import { cn } from "@/lib/utils";

const field =
  "h-12 w-full rounded-[12px] border border-input bg-card px-3.5 text-[16px] text-foreground placeholder:text-muted-foreground transition-colors duration-150 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive";
const primaryButton =
  "press inline-flex h-12 w-full items-center justify-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 active:bg-primary/85 disabled:opacity-60";
const secondaryButton =
  "press inline-flex h-12 w-full items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground hover:bg-secondary active:bg-secondary";

const COMMENT_MAX = 500;
const MAX_DAYS = 60;
const isPhone = (v: string) => {
  const digits = v.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
};

type Draft = {
  mode: ShopMode;
  from: string;
  to: string;
  quantity: number;
  size: string;
  comment: string;
};
const draftKey = (itemId: string) => `tourricon:shop-request:${itemId}`;

/** What a guest filled in before signing in comes back after it. */
function readDraft(itemId: string): Partial<Draft> | null {
  try {
    const raw = sessionStorage.getItem(draftKey(itemId));
    return raw ? (JSON.parse(raw) as Partial<Draft>) : null;
  } catch {
    return null;
  }
}

/**
 * The dates of the traveller's open booking of the tour they came from
 * (`?from=<its slug>`): the day of the trip and as many days as the tour
 * lasts. null — no such tour or booking.
 */
function useTourDates(tourSlug: string | undefined) {
  const { user } = useAuth();
  const bookings = useMyBookings();
  const tour = useQuery({
    queryKey: ["shop", "from-tour", tourSlug],
    enabled: !!tourSlug && !!user,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await untypedSupabase
        .from("tours")
        .select("id, title, duration_hours")
        .eq("slug", tourSlug!)
        .maybeSingle();
      if (error) throw error;
      return data as { id: string; title: string; duration_hours: number | null } | null;
    },
  });
  if (!tour.data || !bookings.data) return null;
  const tomorrow = isoDay(1);
  const booking = bookings.data.find(
    (b) =>
      b.tour?.id === tour.data!.id &&
      (b.status === "new" || b.status === "accepted") &&
      b.desired_date >= tomorrow,
  );
  if (!booking) return null;
  const days = Math.min(Math.max(Math.ceil((tour.data.duration_hours ?? 24) / 24), 1), MAX_DAYS);
  const end = new Date(`${booking.desired_date}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + days - 1);
  return { from: booking.desired_date, to: end.toISOString().slice(0, 10), title: tour.data.title };
}

/**
 * «Заявка в магазин» on an item's page (docs/shop.md): «Напрокат / Купить»,
 * the dates, how many, the size, a comment, and the sum — «3 дня × 300 = 900
 * сом, залог 5 000 сом». Nothing is paid here: the shop confirms the request
 * and takes the money when it hands the thing over. A guest sees the form and
 * is asked to sign in on «Оставить заявку»; what they filled in waits for them.
 */
export function ShopRequestForm({
  item,
  initialMode,
  fromTour,
}: {
  item: ShopItem;
  initialMode?: ShopMode | undefined;
  /** The slug of the tour the traveller came from. */
  fromTour?: string | undefined;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.shop.request;
  const { loading, user, profile } = useAuth();
  const href = useRouterState({ select: (s) => s.location.href });
  const submit = useSubmitShopRequest();
  const canRent = item.rent_price_day != null;
  const canBuy = item.sale_price != null;

  const [mode, setMode] = useState<ShopMode>(
    initialMode === "buy" && canBuy ? "buy" : canRent ? "rent" : "buy",
  );
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [size, setSize] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [comment, setComment] = useState("");
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [guestOpen, setGuestOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const touchedDates = useRef(false);

  // After signing in: what the guest had filled in.
  useEffect(() => {
    const draft = readDraft(item.id);
    if (!draft) return;
    if (draft.mode === "buy" ? canBuy : draft.mode === "rent" && canRent) setMode(draft.mode!);
    if (draft.from) setFrom(draft.from);
    if (draft.to) setTo(draft.to);
    if (draft.from || draft.to) touchedDates.current = true;
    if (draft.quantity) setQuantity(Math.min(Math.max(draft.quantity, 1), 10));
    if (draft.size && item.sizes.includes(draft.size)) setSize(draft.size);
    if (draft.comment) setComment(draft.comment);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  useEffect(() => {
    setName((v) => v || profile?.name || "");
    setPhone((v) => v || profile?.phone || "");
  }, [profile?.name, profile?.phone]);

  // The dates of the tour the traveller came from, until they pick their own.
  const tourDates = useTourDates(canRent ? fromTour : undefined);
  const [fromTourTitle, setFromTourTitle] = useState<string | null>(null);
  useEffect(() => {
    if (!tourDates || touchedDates.current) return;
    setFrom(tourDates.from);
    setTo(tourDates.to);
    setFromTourTitle(tourDates.title);
  }, [tourDates?.from, tourDates?.to, tourDates?.title]); // eslint-disable-line react-hooks/exhaustive-deps

  const days = mode === "rent" ? rentDays(from, to) : 0;
  const price = mode === "rent" ? (item.rent_price_day ?? 0) : (item.sale_price ?? 0);
  const total = mode === "rent" ? price * days * quantity : price * quantity;
  const deposit = mode === "rent" && item.rent_deposit ? item.rent_deposit * quantity : 0;
  const n = (v: number) => formatNumberIn(lang, v);
  const daysText = (d: number) => count(lang, d, UNITS.day);
  const calc = mode === "buy" ? t.calcBuy : quantity > 1 ? t.calcQty : t.calc;
  const calcLine =
    mode === "rent" && days === 0
      ? null
      : calc
          .replace("{days}", daysText(days))
          .replace("{price}", n(price))
          .replace("{qty}", String(quantity))
          .replace("{total}", n(total));

  const validate = () => {
    const next: Partial<Record<string, string>> = {};
    if (mode === "rent") {
      const tomorrow = isoDay(1);
      if (!from || !to || from < tomorrow) next["dates"] = t.validation.dates;
      else if (to < from) next["dates"] = t.validation.order;
      else if (days > MAX_DAYS) next["dates"] = t.validation.maxDays;
      else if (days < item.rent_min_days)
        next["dates"] = t.validation.minDays.replace("{days}", daysText(item.rent_min_days));
    }
    if (item.sizes.length && !size) next["size"] = t.validation.size;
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
        const draft: Draft = { mode, from, to, quantity, size, comment };
        sessionStorage.setItem(draftKey(item.id), JSON.stringify(draft));
      } catch {
        // Private mode: the form simply starts empty after the sign-in.
      }
      setGuestOpen(true);
      return;
    }
    if (!name.trim()) next["name"] = t.validation.name;
    if (!isPhone(phone)) next["phone"] = t.validation.phone;
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    try {
      await submit.mutateAsync({
        item: item.id,
        mode,
        dateFrom: from || null,
        dateTo: to || null,
        quantity,
        size: size || null,
        name: name.trim(),
        phone: phone.trim(),
        comment: comment.trim(),
        tourSlug: fromTour ?? null,
        lang,
      });
      try {
        sessionStorage.removeItem(draftKey(item.id));
      } catch {
        // Nothing to clear.
      }
      setSent(true);
    } catch (err) {
      setFormError(shopErrorMessage(err, lang));
    }
  };

  if (sent) {
    return (
      <div
        role="status"
        data-testid="shop-request-sent"
        className="flex flex-col gap-4 rounded-[12px] bg-secondary p-5"
      >
        <p className="flex items-center gap-2 text-[17px] font-semibold text-foreground">
          <CircleCheck className="h-5 w-5 shrink-0 text-success" />
          {t.sentTitle}
        </p>
        <p className="text-[15px] text-muted-foreground">{t.sentText}</p>
        <Link to={accountPath(lang, "bookings")} search={{ tab: "gear" }} className={primaryButton}>
          {t.toRequests}
        </Link>
      </div>
    );
  }

  const unconfirmed = !!user && !user.email_confirmed_at;
  const back = `${href.split("#")[0]}#shop-request`;

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
      data-testid="shop-request-form"
    >
      {canRent && canBuy ? (
        <div
          role="group"
          aria-label={t.mode}
          className="grid grid-cols-2 gap-1 rounded-[12px] bg-secondary p-1"
        >
          {(["rent", "buy"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                "h-10 rounded-[9px] text-[15px] font-semibold transition-colors duration-150",
                mode === m
                  ? "bg-card text-foreground shadow-[var(--shadow-card)]"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m === "rent" ? dict.shop.mode.rent : dict.shop.mode.buy}
            </button>
          ))}
        </div>
      ) : null}

      {mode === "rent" ? (
        <div>
          <div className="grid grid-cols-2 gap-3">
            <Labeled id="sr-from" label={t.dateFrom}>
              <input
                id="sr-from"
                type="date"
                value={from}
                min={isoDay(1)}
                aria-invalid={!!errors["dates"]}
                onChange={(e) => {
                  touchedDates.current = true;
                  setFromTourTitle(null);
                  setFrom(e.target.value);
                  if (to && e.target.value > to) setTo(e.target.value);
                }}
                className={field}
              />
            </Labeled>
            <Labeled id="sr-to" label={t.dateTo}>
              <input
                id="sr-to"
                type="date"
                value={to}
                min={from || isoDay(1)}
                aria-invalid={!!errors["dates"]}
                onChange={(e) => {
                  touchedDates.current = true;
                  setFromTourTitle(null);
                  setTo(e.target.value);
                }}
                className={field}
              />
            </Labeled>
          </div>
          {errors["dates"] ? <FieldError>{errors["dates"]}</FieldError> : null}
          {fromTourTitle ? (
            <p className="mt-2 text-[13px] text-muted-foreground" data-testid="shop-tour-dates">
              {t.tourDates.replace("{title}", fromTourTitle)}
            </p>
          ) : null}
        </div>
      ) : null}

      {item.sizes.length ? (
        <div>
          <p id="sr-size-label" className="mb-1.5 text-[14px] font-semibold text-foreground">
            {t.size}
          </p>
          <div role="radiogroup" aria-labelledby="sr-size-label" className="flex flex-wrap gap-2">
            {item.sizes.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={size === s}
                onClick={() => setSize(s)}
                className={cn(
                  "h-11 min-w-11 rounded-[10px] border px-3 text-[15px] font-semibold transition-colors duration-150",
                  size === s
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-secondary",
                )}
              >
                {s}
              </button>
            ))}
          </div>
          {errors["size"] ? <FieldError>{errors["size"]}</FieldError> : null}
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-3">
        <span className="text-[14px] font-semibold text-foreground">{t.quantity}</span>
        <span className="inline-flex items-center gap-1 rounded-[12px] border border-border bg-card p-1">
          <button
            type="button"
            aria-label="−1"
            disabled={quantity <= 1}
            onClick={() => setQuantity((q) => Math.max(1, q - 1))}
            className="inline-flex h-9 w-9 items-center justify-center rounded-[9px] text-foreground hover:bg-secondary disabled:opacity-40"
          >
            <Minus className="h-4 w-4" />
          </button>
          <output
            className="w-8 text-center text-[16px] font-semibold tabular-nums"
            data-testid="shop-quantity"
          >
            {quantity}
          </output>
          <button
            type="button"
            aria-label="+1"
            disabled={quantity >= 10}
            onClick={() => setQuantity((q) => Math.min(10, q + 1))}
            className="inline-flex h-9 w-9 items-center justify-center rounded-[9px] text-foreground hover:bg-secondary disabled:opacity-40"
          >
            <Plus className="h-4 w-4" />
          </button>
        </span>
      </div>

      {user ? (
        <>
          <Labeled id="sr-name" label={t.name} error={errors["name"]}>
            <input
              id="sr-name"
              value={name}
              maxLength={120}
              autoComplete="name"
              aria-invalid={!!errors["name"]}
              onChange={(e) => setName(e.target.value)}
              className={field}
            />
          </Labeled>
          <Labeled id="sr-phone" label={t.phone} error={errors["phone"]}>
            <input
              id="sr-phone"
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

      <Labeled id="sr-comment" label={t.comment}>
        <textarea
          id="sr-comment"
          rows={2}
          value={comment}
          maxLength={COMMENT_MAX}
          placeholder={t.commentPlaceholder}
          onChange={(e) => setComment(e.target.value)}
          className={cn(field, "h-auto resize-y py-3")}
        />
      </Labeled>

      <div className="rounded-[12px] bg-secondary px-4 py-3" data-testid="shop-total">
        <p className="flex items-baseline justify-between gap-3">
          <span className="text-[14px] text-muted-foreground">{t.total}</span>
          <span className="text-[20px] font-bold text-foreground">
            {mode === "rent" && days === 0 ? "—" : dict.shop.price.som.replace("{price}", n(total))}
          </span>
        </p>
        {mode === "rent" && days === 0 ? null : (
          <ApproxPrice som={total} className="block text-right text-[14px]" />
        )}
        {calcLine ? <p className="mt-0.5 text-[14px] text-muted-foreground">{calcLine}</p> : null}
        {deposit ? (
          <p className="text-[14px] text-muted-foreground">
            + {t.deposit.replace("{price}", n(deposit))}
          </p>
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
            <span>{t.unconfirmed.replace("{email}", user.email ?? "")}</span>
          </p>
          {user.email ? <ResendConfirmationButton email={user.email} /> : null}
        </div>
      ) : (
        <button type="submit" className={primaryButton} disabled={loading || submit.isPending}>
          {submit.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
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
