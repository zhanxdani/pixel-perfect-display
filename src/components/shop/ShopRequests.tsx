import { Link } from "@tanstack/react-router";
import { Backpack, Clock, Loader2, MapPin, Package, Pencil, Star } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { WhatsAppLogo } from "@/components/auth/WhatsAppSignIn";
import { ErrorBlock } from "@/components/LoadingBlock";
import { Stars } from "@/components/reviews/Stars";
import { ShopReviewDialog } from "@/components/shop/ShopReviews";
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
import { formatNumberIn, localePath, routeTo, useLang, useT } from "@/i18n";
import { waLink } from "@/lib/contactLinks";
import { isIphoneApp } from "@/lib/iosApp";
import { absolute } from "@/lib/seo";
import {
  shopDay,
  shopErrorMessage,
  useCancelShopRequest,
  useMyShopRequests,
  type ShopRequest,
  type ShopRequestStatus,
} from "@/lib/shop";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<ShopRequestStatus, string> = {
  new: "bg-warning/15 text-warning",
  accepted: "bg-success/15 text-success",
  done: "bg-secondary text-primary",
  rejected: "bg-destructive/10 text-destructive",
  cancelled: "bg-muted text-muted-foreground",
};

export function ShopStatusBadge({ status }: { status: ShopRequestStatus }) {
  const t = useT().shop.status;
  return (
    <span
      data-testid="shop-request-status"
      className={cn(
        "inline-flex h-7 shrink-0 items-center rounded-full px-3 text-[13px] font-semibold",
        STATUS_STYLE[status],
      )}
    >
      {t[status]}
    </span>
  );
}

/**
 * «Мои заявки» → «Снаряжение» (docs/shop.md): the traveller's requests to the
 * shops with their status, where to pick the thing up and the shop's
 * WhatsApp. A request the shop has not answered yet can be taken back. Once
 * the thing is handed over, the traveller rates the shop («Оставить отзыв»,
 * 60 days) and may change the review for a week.
 */
export function ShopRequests() {
  const lang = useLang();
  const t = useT().shop;
  const requests = useMyShopRequests(lang);
  const [cancelling, setCancelling] = useState<ShopRequest | null>(null);

  if (requests.isPending) return <ListSkeleton />;
  if (requests.isError) return <ErrorBlock onRetry={() => void requests.refetch()} />;
  if (requests.data.length === 0) {
    return (
      <div className="flex flex-col items-start gap-5 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)] md:p-10">
        <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
          <Backpack className="h-6 w-6" />
        </span>
        <div>
          <h2 className="h2-display text-foreground">{t.my.emptyTitle}</h2>
          <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.my.emptyText}</p>
        </div>
        <Link
          to={routeTo(lang, "/shop")}
          className="inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {t.my.toShop}
        </Link>
      </div>
    );
  }

  return (
    <>
      <ul className="flex flex-col gap-4">
        {requests.data.map((r) => (
          <li key={r.id}>
            <RequestCard request={r} onCancel={() => setCancelling(r)} />
          </li>
        ))}
      </ul>
      <CancelDialog request={cancelling} onClose={() => setCancelling(null)} />
    </>
  );
}

function RequestCard({ request: r, onCancel }: { request: ShopRequest; onCancel: () => void }) {
  const lang = useLang();
  const t = useT().shop;
  const n = (v: number) => formatNumberIn(lang, v);
  const [reviewing, setReviewing] = useState(false);
  const review = r.review ?? null;
  const facts = [
    r.mode === "rent" && r.date_from && r.date_to
      ? t.my.rent
          .replace("{from}", shopDay(lang, r.date_from))
          .replace("{to}", shopDay(lang, r.date_to))
      : t.my.buy,
    t.my.pieces.replace("{n}", String(r.quantity)),
    r.size ? t.my.size.replace("{size}", r.size) : null,
  ].filter(Boolean);
  // The iPhone app has no shop to open: the names are only read there.
  const inShop = !isIphoneApp();
  const title =
    r.item.slug && inShop ? (
      <Link
        to={routeTo(lang, "/shop/$seller/$item")}
        params={{ seller: r.seller.slug, item: r.item.slug }}
        className="hover:text-primary"
      >
        {r.item.title}
      </Link>
    ) : (
      r.item.title
    );
  const message = t.whatsappMessage
    .replace("{title}", r.item.title)
    .replace(
      "{url}",
      absolute(
        localePath(
          lang,
          r.item.slug ? `/shop/${r.seller.slug}/${r.item.slug}` : `/shop/sellers/${r.seller.slug}`,
        ),
      ),
    );

  return (
    <article
      data-testid="shop-request"
      className="rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5"
    >
      <div className="flex gap-4">
        <span className="image-placeholder relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-[12px] text-primary sm:h-24 sm:w-24">
          {r.item.photo ? (
            <img src={r.item.photo} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            <Package className="h-8 w-8" aria-hidden />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="min-w-0 text-[17px] font-semibold leading-snug text-foreground">
              {title}
            </h2>
            <ShopStatusBadge status={r.status} />
          </div>
          <p className="mt-1 text-[14px] text-muted-foreground">{facts.join(" · ")}</p>
          <p className="mt-1 text-[16px] font-bold text-foreground">
            {t.my.total.replace("{total}", n(r.total))}
            {r.deposit ? (
              <span className="ml-2 text-[14px] font-normal text-muted-foreground">
                + {t.my.deposit.replace("{price}", n(r.deposit))}
              </span>
            ) : null}
          </p>
          {r.item.slug ? null : (
            <p className="mt-1 text-[13px] text-muted-foreground">{t.my.removed}</p>
          )}
        </div>
      </div>

      {r.seller_note ? (
        <p className="mt-4 rounded-[12px] bg-secondary px-4 py-3 text-[15px] text-foreground">
          {t.my.note.replace("{note}", r.seller_note)}
        </p>
      ) : null}

      {review ? (
        <div
          data-testid="shop-my-review"
          className="mt-4 rounded-[12px] border border-border px-4 py-3"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t.reviews.yours}
            </span>
            <Stars value={review.rating} />
            {review.status === "hidden" ? (
              <span className="text-[13px] font-semibold text-destructive">{t.reviews.hidden}</span>
            ) : null}
            {review.can_edit ? (
              <button
                type="button"
                onClick={() => setReviewing(true)}
                className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3 text-[14px] font-semibold text-primary hover:bg-secondary"
              >
                <Pencil className="h-3.5 w-3.5" />
                {t.reviews.edit}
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
              <span className="font-semibold text-primary">{t.reviews.reply}: </span>
              {review.reply}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 border-t border-border pt-4">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
          {t.my.pickup}
        </p>
        <p className="mt-1.5 text-[15px] font-semibold text-foreground">
          {r.seller.deleted || !inShop ? (
            r.seller.name
          ) : (
            <Link
              to={routeTo(lang, "/shop/sellers/$slug")}
              params={{ slug: r.seller.slug }}
              className="hover:text-primary"
            >
              {r.seller.name}
            </Link>
          )}
        </p>
        {/* The staff deleted the shop (docs/shop.md, «Удалить магазин»): no page, no contacts. */}
        {r.seller.deleted ? (
          <p
            data-testid="shop-request-seller-deleted"
            className="mt-1 text-[14px] text-muted-foreground"
          >
            {t.my.sellerDeleted}
          </p>
        ) : null}
        <ul className="mt-1 flex flex-col gap-1 text-[14px] text-muted-foreground">
          {r.seller.city || r.seller.address ? (
            <li className="flex gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {[r.seller.city, r.seller.address].filter(Boolean).join(", ")}
            </li>
          ) : null}
          {r.seller.hours ? (
            <li className="flex gap-2">
              <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {r.seller.hours}
            </li>
          ) : null}
        </ul>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {r.seller.whatsapp && !r.seller.deleted ? (
            <a
              href={waLink(r.seller.whatsapp, message)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground hover:bg-secondary"
            >
              <WhatsAppLogo className="h-5 w-5" />
              {t.whatsapp}
            </a>
          ) : null}
          {r.status === "new" ? (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex h-11 items-center rounded-[12px] px-4 text-[15px] font-semibold text-destructive hover:bg-destructive/10"
            >
              {t.my.cancel}
            </button>
          ) : null}
          {r.can_review ? (
            <button
              type="button"
              onClick={() => setReviewing(true)}
              className="inline-flex h-11 items-center gap-2 rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
            >
              <Star className="h-4 w-4" />
              {t.reviews.leave}
            </button>
          ) : null}
          <span className="ml-auto text-[13px] text-muted-foreground">
            {t.my.sentAt.replace("{date}", shopDay(lang, r.created_at.slice(0, 10)))}
          </span>
        </div>
      </div>
      {/* Open, it stays: a refusal («the shop was deleted») is read in the dialog itself. */}
      {r.can_review || review?.can_edit || reviewing ? (
        <ShopReviewDialog
          open={reviewing}
          onOpenChange={setReviewing}
          target={
            review
              ? { mode: "edit", id: review.id, rating: review.rating, text: review.text ?? "" }
              : { mode: "create", request: r.id }
          }
          about={`${r.item.title} · ${r.seller.name}`}
        />
      ) : null}
    </article>
  );
}

function CancelDialog({ request, onClose }: { request: ShopRequest | null; onClose: () => void }) {
  const lang = useLang();
  const t = useT().shop.my;
  const cancel = useCancelShopRequest();
  const confirm = () => {
    if (!request) return;
    cancel.mutate(request.id, {
      onSuccess: () => {
        toast.success(t.cancelled);
        onClose();
      },
      onError: (e) => toast.error(shopErrorMessage(e, lang)),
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
