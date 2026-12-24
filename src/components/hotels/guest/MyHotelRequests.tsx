import { Link } from "@tanstack/react-router";
import { BedDouble, Loader2, MapPin, Pencil, Star } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { WhatsAppLogo } from "@/components/auth/WhatsAppSignIn";
import {
  dangerButtonClass,
  noteClass,
  primaryButtonClass,
  secondaryButtonClass,
  textareaClass,
} from "@/components/hotels/styles";
import { ErrorBlock } from "@/components/LoadingBlock";
import { Stars } from "@/components/organizer/ReviewCard";
import { StarRatingInput } from "@/components/reviews/StarRatingInput";
import { ListSkeleton } from "@/components/Skeletons";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { count, formatNumberIn, routeTo, UNITS, useLang, useT } from "@/i18n";
import { waLink } from "@/lib/contactLinks";
import { hotelErrorMessage, type HotelRequestStatus } from "@/lib/hotelCabinet";
import {
  HOTEL_REVIEW,
  useCancelHotelRequest,
  useMyHotelRequests,
  useSubmitHotelReview,
  useUpdateHotelReview,
  type MyHotelRequest,
} from "@/lib/hotels";
import { shopDay } from "@/lib/shop";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<HotelRequestStatus, string> = {
  new: "bg-warning/15 text-warning",
  accepted: "bg-success/15 text-success",
  rejected: "bg-destructive/10 text-destructive",
  cancelled: "bg-muted text-muted-foreground",
  expired: "bg-muted text-muted-foreground",
};

/**
 * «Мои заявки» → «Отели» (docs/hotels-plan.md, О5): the status, the address and
 * the owner's WhatsApp once the request is accepted, the cancellation before the
 * day of the check-in and the review after the check-out. It works with the
 * section closed too: a request made does not depend on it.
 */
export function MyHotelRequests() {
  const lang = useLang();
  const t = useT().hotels.my;
  const requests = useMyHotelRequests(lang);
  const [cancelling, setCancelling] = useState<MyHotelRequest | null>(null);
  const [reviewing, setReviewing] = useState<MyHotelRequest | null>(null);

  if (requests.isPending) return <ListSkeleton />;
  if (requests.isError) return <ErrorBlock onRetry={() => void requests.refetch()} />;
  if (requests.data.length === 0) {
    return (
      <div className="flex flex-col items-start gap-5 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)] md:p-10">
        <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
          <BedDouble className="h-6 w-6" aria-hidden />
        </span>
        <div>
          <h2 className="h2-display text-foreground">{t.emptyTitle}</h2>
          <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.emptyText}</p>
        </div>
        <Link to={routeTo(lang, "/hotels")} className={primaryButtonClass}>
          {t.toHotels}
        </Link>
      </div>
    );
  }
  return (
    <>
      <ul className="flex flex-col gap-4">
        {requests.data.map((r) => (
          <li key={r.id}>
            <RequestCard
              request={r}
              onCancel={() => setCancelling(r)}
              onReview={() => setReviewing(r)}
            />
          </li>
        ))}
      </ul>
      <CancelDialog request={cancelling} onClose={() => setCancelling(null)} />
      {reviewing ? (
        <ReviewDialog key={reviewing.id} request={reviewing} onClose={() => setReviewing(null)} />
      ) : null}
    </>
  );
}

function RequestCard({
  request: r,
  onCancel,
  onReview,
}: {
  request: MyHotelRequest;
  onCancel: () => void;
  onReview: () => void;
}) {
  const lang = useLang();
  const dict = useT().hotels;
  const t = dict.my;
  const c = r.contacts;
  const dates = `${shopDay(lang, r.check_in)} — ${shopDay(lang, r.check_out)}`;
  return (
    <article
      data-testid="my-hotel-request"
      className="rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5"
    >
      <div className="flex gap-4">
        <span className="image-placeholder relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-[12px] text-primary sm:h-24 sm:w-24">
          {r.hotel.photo ? (
            <img src={r.hotel.photo} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            <BedDouble className="h-8 w-8" aria-hidden />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="min-w-0 text-[17px] font-semibold leading-snug text-foreground [overflow-wrap:anywhere]">
              <Link
                to={routeTo(lang, "/hotels/$slug")}
                params={{ slug: r.hotel.slug }}
                className="hover:text-primary"
              >
                {r.hotel.title}
              </Link>
            </h2>
            <span
              className={cn(
                "inline-flex h-7 shrink-0 items-center rounded-full px-3 text-[13px] font-semibold",
                STATUS_STYLE[r.status],
              )}
            >
              {t.status[r.status]}
            </span>
          </div>
          <p className="mt-1 text-[14px] text-muted-foreground [overflow-wrap:anywhere]">
            {[
              dates,
              count(lang, r.nights, UNITS.night),
              dict.guest.places.replace("{n}", String(r.quantity)).replace("{unit}", r.unit.title),
              count(lang, r.guests, UNITS.person),
            ].join(" · ")}
          </p>
          <p className="mt-1 text-[16px] font-bold text-foreground">
            {t.total.replace("{total}", formatNumberIn(lang, r.total))}
          </p>
        </div>
      </div>

      {r.host_message ? (
        <p dir="auto" className={cn(noteClass, "mt-4 [overflow-wrap:anywhere]")}>
          {t.message.replace("{text}", r.host_message)}
        </p>
      ) : null}

      {c ? (
        <div className="mt-4 border-t border-border pt-4" data-testid="hotel-contacts">
          <h3 className="text-[15px] font-semibold text-foreground">{t.contacts}</h3>
          <p className="mt-1 text-[15px] text-foreground [overflow-wrap:anywhere]">
            {[c.host_name, c.place, c.address].filter(Boolean).join(", ")}
          </p>
          <p className="text-[14px] text-muted-foreground">
            {dict.page.arrival.replace("{from}", c.check_in_time).replace("{to}", c.check_out_time)}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {c.whatsapp ? (
              <a
                href={waLink(
                  c.whatsapp,
                  t.whatsappMessage.replace("{title}", r.hotel.title).replace("{dates}", dates),
                )}
                target="_blank"
                rel="noopener noreferrer"
                className={secondaryButtonClass}
              >
                <WhatsAppLogo className="h-5 w-5" />
                {t.whatsapp}
              </a>
            ) : null}
            {c.lat !== null && c.lng !== null ? (
              <a
                href={`https://www.google.com/maps?q=${c.lat},${c.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className={secondaryButtonClass}
              >
                <MapPin className="h-4 w-4" aria-hidden />
                {t.map}
              </a>
            ) : null}
          </div>
        </div>
      ) : null}

      {r.review ? (
        <div className="mt-4 rounded-[12px] border border-border px-4 py-3">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] font-semibold text-muted-foreground">
            {t.yourReview}
            <Stars value={r.review.rating} />
            {r.review.status === "hidden" ? (
              <span className="text-destructive">{t.reviewHidden}</span>
            ) : null}
            {r.review.can_edit ? (
              <button
                type="button"
                onClick={onReview}
                className="ml-auto inline-flex h-11 items-center gap-1.5 rounded-[10px] px-3 text-primary hover:bg-secondary lg:h-9"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden />
                {t.reviewEdit}
              </button>
            ) : null}
          </p>
          {r.review.text ? (
            <p className="mt-2 whitespace-pre-line text-[15px] text-foreground [overflow-wrap:anywhere]">
              {r.review.text}
            </p>
          ) : null}
          {r.review.reply ? (
            <p className="mt-2 rounded-[10px] bg-secondary px-3 py-2 text-[14px] text-foreground [overflow-wrap:anywhere]">
              <span className="font-semibold text-primary">{dict.page.reply}: </span>
              {r.review.reply}
            </p>
          ) : null}
        </div>
      ) : null}

      {r.can_cancel || r.can_review ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {r.can_review ? (
            <button type="button" onClick={onReview} className={primaryButtonClass}>
              <Star className="h-4 w-4" aria-hidden />
              {t.review}
            </button>
          ) : null}
          {r.can_cancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex h-11 items-center rounded-[12px] px-4 text-[15px] font-semibold text-destructive hover:bg-destructive/10"
            >
              {t.cancel}
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function CancelDialog({
  request,
  onClose,
}: {
  request: MyHotelRequest | null;
  onClose: () => void;
}) {
  const lang = useLang();
  const t = useT().hotels.my;
  const cancel = useCancelHotelRequest();
  const confirm = () => {
    if (!request) return;
    cancel.mutate(request.id, {
      onSuccess: () => toast.success(t.cancelled),
      onError: (e) => toast.error(hotelErrorMessage(e, lang)),
      onSettled: onClose,
    });
  };
  return (
    <AlertDialog open={!!request} onOpenChange={(v) => !v && !cancel.isPending && onClose()}>
      <AlertDialogContent className="max-w-[440px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">{t.cancelTitle}</AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">{t.cancelText}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel
            disabled={cancel.isPending}
            className="h-11 rounded-[12px] px-4 text-[15px] font-semibold"
          >
            {t.cancelKeep}
          </AlertDialogCancel>
          <button
            type="button"
            onClick={confirm}
            disabled={cancel.isPending}
            className={dangerButtonClass}
          >
            {cancel.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {t.cancelConfirm}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The stars, and a text if they wish: a new review, or the one already left. */
function ReviewDialog({ request, onClose }: { request: MyHotelRequest; onClose: () => void }) {
  const lang = useLang();
  const t = useT().hotels.my;
  const create = useSubmitHotelReview();
  const update = useUpdateHotelReview();
  const pending = create.isPending || update.isPending;
  const former = request.review;
  const [rating, setRating] = useState(former?.rating ?? 0);
  const [text, setText] = useState(former?.text ?? "");
  const [error, setError] = useState<string | null>(null);
  const hint = t.reviewHint
    .replace("{min}", String(HOTEL_REVIEW.min))
    .replace("{max}", String(HOTEL_REVIEW.max));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const length = text.trim().length;
    if (!rating) return setError(t.reviewRating);
    if (length && (length < HOTEL_REVIEW.min || length > HOTEL_REVIEW.max)) return setError(hint);
    setError(null);
    try {
      if (former) await update.mutateAsync({ id: former.id, rating, text: text.trim() });
      else await create.mutateAsync({ request: request.id, rating, text: text.trim(), lang });
      toast.success(former ? t.reviewSaved : t.reviewSent);
      onClose();
    } catch (err) {
      // In the window itself: a toast over it could not be dismissed.
      setError(hotelErrorMessage(err, lang));
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-[520px] overflow-y-auto rounded-[16px]">
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-5">
          <DialogHeader className="text-left">
            <DialogTitle className="text-[20px]">
              {former ? t.reviewEdit : t.reviewTitle}
            </DialogTitle>
            <DialogDescription className="text-[15px] [overflow-wrap:anywhere]">
              {request.hotel.title}
            </DialogDescription>
          </DialogHeader>
          <StarRatingInput value={rating} onChange={setRating} invalid={!!error && !rating} />
          <label className="flex flex-col gap-1.5 text-[14px] font-semibold text-foreground">
            {t.reviewText}
            <textarea
              rows={4}
              value={text}
              maxLength={HOTEL_REVIEW.max}
              onChange={(e) => setText(e.target.value)}
              className={cn(textareaClass, "font-normal")}
            />
            <span className="text-[13px] font-normal text-muted-foreground">{hint}</span>
          </label>
          {error ? (
            <p
              role="alert"
              className="rounded-[12px] bg-destructive/10 px-4 py-3 text-[14px] text-destructive"
            >
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={pending} className={primaryButtonClass}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {former ? t.reviewSave : t.reviewSend}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
