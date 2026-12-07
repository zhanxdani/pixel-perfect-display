import { Link } from "@tanstack/react-router";
import { Clock, Home, Loader2, MapPin, Pencil, Phone, Star } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { WhatsAppLogo } from "@/components/auth/WhatsAppSignIn";
import { HomeReviewDialog } from "@/components/homes/HomeReviews";
import { ErrorBlock } from "@/components/LoadingBlock";
import { Stars } from "@/components/organizer/ReviewCard";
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
import { count, formatNumberIn, localePath, routeTo, UNITS, useLang, useT } from "@/i18n";
import { formatBookingDate } from "@/lib/booking";
import { waLink } from "@/lib/contactLinks";
import type { HomeRequestStatus } from "@/lib/homes";
import {
  canEditHomeReview,
  guestHomeErrorMessage,
  useCancelHomeRequest,
  useMyHomeRequests,
  type MyHomeRequest,
} from "@/lib/nomadHomes";
import { absolute } from "@/lib/seo";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<HomeRequestStatus, string> = {
  new: "bg-warning/15 text-warning",
  accepted: "bg-success/15 text-success",
  rejected: "bg-destructive/10 text-destructive",
  cancelled: "bg-muted text-muted-foreground",
};

/**
 * «Мои поездки» → «Дома» (docs/nomad-homes.md, «Гостям»): the guest's requests
 * on homes with their status. Once the host accepts, the address, the host's
 * WhatsApp and phone and the check-in times appear. A request may be taken
 * back while it waits and, once accepted, until the check-in day. After the
 * stay the guest rates the home (60 days) and may change the review for a week.
 * ?id= (the Telegram buttons) highlights a request.
 */
export function MyHomeRequests({ highlight }: { highlight?: string | undefined }) {
  const lang = useLang();
  const t = useT().homes.mine;
  const requests = useMyHomeRequests(lang);
  const [cancelling, setCancelling] = useState<MyHomeRequest | null>(null);

  useEffect(() => {
    if (!highlight || !requests.data) return;
    document.getElementById(`home-request-${highlight}`)?.scrollIntoView({ block: "center" });
  }, [highlight, requests.data]);

  if (requests.isPending) return <ListSkeleton />;
  if (requests.isError) return <ErrorBlock onRetry={() => void requests.refetch()} />;
  if (requests.data.length === 0) {
    return (
      <div
        className="flex flex-col items-start gap-5 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)] md:p-10"
        data-testid="my-home-requests-empty"
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
          <Home className="h-6 w-6" />
        </span>
        <div>
          <h2 className="h2-display text-foreground">{t.emptyTitle}</h2>
          <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.emptyText}</p>
        </div>
        <Link
          to={routeTo(lang, "/nomad-homes")}
          className="inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {t.browse}
        </Link>
      </div>
    );
  }

  return (
    <>
      <ul className="flex flex-col gap-4" data-testid="my-home-requests">
        {requests.data.map((r) => (
          <li key={r.id} id={`home-request-${r.id}`} className="scroll-mt-28">
            <RequestCard
              request={r}
              highlighted={r.id === highlight}
              onCancel={() => setCancelling(r)}
            />
          </li>
        ))}
      </ul>
      <CancelDialog request={cancelling} onClose={() => setCancelling(null)} />
    </>
  );
}

function RequestCard({
  request: r,
  highlighted,
  onCancel,
}: {
  request: MyHomeRequest;
  highlighted: boolean;
  onCancel: () => void;
}) {
  const lang = useLang();
  const d = useT();
  const t = d.homes.mine;
  const n = (v: number) => formatNumberIn(lang, v);
  const [reviewing, setReviewing] = useState(false);
  const review = r.review;
  const canEdit = !!review && review.status === "published" && canEditHomeReview(review);
  const slug = r.home?.slug;
  const dates = `${formatBookingDate(r.check_in, lang)} — ${formatBookingDate(r.check_out, lang)}`;
  const c = r.contacts;
  const message = t.whatsappMessage
    .replace("{title}", r.home_title)
    .replace("{in}", formatBookingDate(r.check_in, lang))
    .replace("{out}", formatBookingDate(r.check_out, lang))
    .replace("{url}", slug ? absolute(localePath(lang, `/nomad-homes/${slug}`)) : "");

  return (
    <article
      data-testid="my-home-request"
      className={cn(
        "rounded-[16px] border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5",
        highlighted ? "border-primary" : "border-border",
      )}
    >
      <div className="flex gap-4">
        <span className="image-placeholder relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-[12px] text-primary sm:h-24 sm:w-24">
          {r.home?.photo ? (
            <img src={r.home.photo} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            <Home className="h-8 w-8" aria-hidden />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="min-w-0 text-[17px] font-semibold leading-snug text-foreground">
              {slug ? (
                <Link
                  to={routeTo(lang, "/nomad-homes/$slug")}
                  params={{ slug }}
                  className="hover:text-primary"
                >
                  {r.home?.title ?? r.home_title}
                </Link>
              ) : (
                r.home_title
              )}
            </h2>
            <span
              data-testid="my-home-request-status"
              className={cn(
                "inline-flex h-7 shrink-0 items-center rounded-full px-3 text-[13px] font-semibold",
                STATUS_STYLE[r.status],
              )}
            >
              {t.status[r.status]}
            </span>
          </div>
          <p className="mt-1 text-[14px] text-muted-foreground">
            {dates} · {count(lang, r.nights, UNITS.night)} ·{" "}
            {t.guests.replace("{n}", String(r.guests))}
          </p>
          <p className="mt-1 text-[16px] font-bold text-foreground">
            {t.total.replace("{price}", `${n(r.total)} ${d.seo.som}`)}
          </p>
        </div>
      </div>

      {r.status === "cancelled" ? (
        <p className="mt-3 text-[14px] text-muted-foreground">
          {r.cancelled_by === "host" ? t.cancelledByHost : t.cancelledByYou}
        </p>
      ) : null}
      {r.host_message ? (
        <div
          className="mt-4 rounded-[12px] bg-secondary px-4 py-3"
          data-testid="my-home-request-message"
        >
          <p className="text-[13px] font-semibold text-primary">{t.hostMessage}</p>
          <p className="mt-1 wrap-anywhere whitespace-pre-line text-[15px] text-foreground">
            {r.host_message}
          </p>
        </div>
      ) : null}

      {c ? (
        <div className="mt-4 border-t border-border pt-4" data-testid="my-home-request-contacts">
          <p className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t.contacts}
          </p>
          <ul className="mt-2 flex flex-col gap-1.5 text-[15px] text-foreground">
            {c.address ? (
              <li className="flex gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                <span>
                  <span className="text-muted-foreground">{t.address}: </span>
                  {c.address}
                </span>
              </li>
            ) : null}
            {c.place ? (
              <li className="flex gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <span>
                  <span className="text-muted-foreground">{t.place}: </span>
                  {c.place}
                </span>
              </li>
            ) : null}
            <li className="flex gap-2">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              {t.times.replace("{in}", c.check_in_time).replace("{out}", c.check_out_time)}
            </li>
            {c.host_name ? (
              <li className="flex gap-2">
                <Home className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <span>
                  <span className="text-muted-foreground">{t.host}: </span>
                  {c.host_name}
                </span>
              </li>
            ) : null}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            {c.whatsapp ? (
              <a
                href={waLink(c.whatsapp, message)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground hover:bg-secondary"
              >
                <WhatsAppLogo className="h-5 w-5" />
                {t.whatsapp}
              </a>
            ) : null}
            {c.phone ? (
              <a
                href={`tel:+${c.phone.replace(/\D/g, "")}`}
                className="inline-flex h-11 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground hover:bg-secondary"
              >
                <Phone className="h-4 w-4" aria-hidden />
                {t.call}
              </a>
            ) : null}
          </div>
        </div>
      ) : null}

      {review ? (
        <div
          data-testid="my-home-review"
          className="mt-4 rounded-[12px] border border-border px-4 py-3"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t.yourReview}
            </span>
            <Stars value={review.rating} />
            {review.status === "hidden" ? (
              <span className="text-[13px] font-semibold text-destructive">{t.reviewHidden}</span>
            ) : null}
            {canEdit ? (
              <button
                type="button"
                onClick={() => setReviewing(true)}
                className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3 text-[14px] font-semibold text-primary hover:bg-secondary"
              >
                <Pencil className="h-3.5 w-3.5" />
                {t.editReview}
              </button>
            ) : null}
          </div>
          {review.text ? (
            <p className="mt-2 wrap-anywhere whitespace-pre-line text-[15px] text-foreground">
              {review.text}
            </p>
          ) : null}
          {review.reply ? (
            <p className="mt-2 rounded-[10px] bg-secondary px-3 py-2 text-[14px] text-foreground">
              <span className="font-semibold text-primary">{t.hostReply}: </span>
              {review.reply}
            </p>
          ) : null}
        </div>
      ) : null}

      {r.can_cancel || r.can_review ? (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
          {r.can_review ? (
            <button
              type="button"
              onClick={() => setReviewing(true)}
              data-testid="my-home-request-review"
              className="inline-flex h-11 items-center gap-2 rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
            >
              <Star className="h-4 w-4" />
              {t.review}
            </button>
          ) : null}
          {r.can_cancel ? (
            <button
              type="button"
              onClick={onCancel}
              data-testid="my-home-request-cancel"
              className="inline-flex h-11 items-center rounded-[12px] px-4 text-[15px] font-semibold text-destructive hover:bg-destructive/10"
            >
              {t.cancel}
            </button>
          ) : null}
        </div>
      ) : null}

      {r.can_review || canEdit ? (
        <HomeReviewDialog
          open={reviewing}
          onOpenChange={setReviewing}
          target={
            review
              ? { mode: "edit", id: review.id, rating: review.rating, text: review.text ?? "" }
              : { mode: "create", request: r.id }
          }
          about={r.home?.title ?? r.home_title}
        />
      ) : null}
    </article>
  );
}

function CancelDialog({
  request,
  onClose,
}: {
  request: MyHomeRequest | null;
  onClose: () => void;
}) {
  const lang = useLang();
  const t = useT().homes.mine;
  const cancel = useCancelHomeRequest();
  const confirm = () => {
    if (!request) return;
    cancel.mutate(request.id, {
      onSuccess: () => {
        toast.success(t.cancelled);
        onClose();
      },
      onError: (e) => toast.error(guestHomeErrorMessage(e, lang)),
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
            {t.cancelBack}
          </AlertDialogCancel>
          <button
            type="button"
            onClick={confirm}
            disabled={cancel.isPending}
            data-testid="my-home-request-cancel-confirm"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-destructive px-4 text-[15px] font-semibold text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 disabled:opacity-60"
          >
            {cancel.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.cancelConfirm}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
