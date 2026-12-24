import { Loader2, Phone } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { dialogButton, dialogField, Tag } from "@/components/admin/AdminUi";
import { WhatsAppLogo } from "@/components/auth/WhatsAppSignIn";
import { ShopStatusBadge } from "@/components/shop/ShopRequests";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { formatDateTime } from "@/lib/admin";
import { waDigits, waLink } from "@/lib/contactLinks";
import { errorText } from "@/lib/errors";
import { shopDay, useSetShopRequestStatus, type AdminShopRequest } from "@/lib/shop";
import { useSellerSetRequestStatus } from "@/lib/shopCabinet";
import { cn } from "@/lib/utils";

/*
 * A traveller's request as the people who answer it see it (docs/shop.md):
 * the staff in /admin/shop and a shop in «Мой магазин» → «Заявки». The same
 * card and the same dialog; a shop answers only its own requests and rejects
 * only with a reason.
 */

const t = staffTexts.admin.shop;
const message = (e: unknown) => errorText(e) || ru.auth.errors.generic;
const n = (v: number) => new Intl.NumberFormat("ru-RU").format(v);

export type ShopRequestAction = {
  request: AdminShopRequest;
  status: "accepted" | "rejected" | "done";
};
type Action = ShopRequestAction;

/** `own`: the shop's own cabinet — its name is not repeated on every card. */
export function ShopRequestRow({
  request: x,
  onAction,
  own = false,
}: {
  request: AdminShopRequest;
  onAction: (status: Action["status"]) => void;
  own?: boolean;
}) {
  const r = t.requests;
  const wa = waDigits(x.phone);
  const facts = [
    x.mode === "rent" && x.date_from && x.date_to
      ? r.rent
          .replace("{from}", shopDay("ru", x.date_from))
          .replace("{to}", shopDay("ru", x.date_to))
      : r.buy,
    r.pieces.replace("{n}", String(x.quantity)),
    x.size ? r.size.replace("{size}", x.size) : null,
  ].filter(Boolean);
  return (
    <article
      data-testid="admin-shop-request"
      className="rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold text-foreground">
            {x.item.slug ? (
              <a
                href={`/shop/${x.seller.slug}/${x.item.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-primary hover:underline"
              >
                {x.item.title}
              </a>
            ) : (
              <>
                {x.item.title} <Tag>{r.removed}</Tag>
              </>
            )}
          </h2>
          {own ? null : (
            <p className="mt-0.5 text-[14px] text-muted-foreground">
              {x.seller.name}
              {x.seller_phone ? ` · ${x.seller_phone}` : ""}
            </p>
          )}
        </div>
        <ShopStatusBadge status={x.status} />
      </div>

      <div className="mt-3 grid gap-3 text-[14px] sm:grid-cols-2">
        <div>
          <p className="font-semibold text-foreground">{x.name}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <a
              href={`tel:${x.phone.replace(/[^\d+]/g, "")}`}
              className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
            >
              <Phone className="h-3.5 w-3.5" />
              {x.phone}
            </a>
            {wa ? (
              <a
                href={waLink(wa)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={r.whatsapp}
                title={r.whatsapp}
                className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
              >
                <WhatsAppLogo className="h-4 w-4" />
                WhatsApp
              </a>
            ) : null}
          </p>
          {x.tour ? (
            <p className="mt-1 text-muted-foreground">
              {r.fromTour.replace("{title}", x.tour.title)}
            </p>
          ) : null}
        </div>
        <div>
          <p className="text-foreground">{facts.join(" · ")}</p>
          <p className="mt-1 font-semibold text-foreground">
            {r.total.replace("{total}", n(x.total))}
            {x.deposit ? (
              <span className="ml-2 font-normal text-muted-foreground">
                + {r.deposit.replace("{price}", n(x.deposit))}
              </span>
            ) : null}
          </p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {r.sentAt.replace("{date}", formatDateTime(x.created_at))}
          </p>
        </div>
      </div>
      {x.comment ? (
        <p className="mt-3 whitespace-pre-line rounded-[10px] bg-muted/60 px-3 py-2 text-[14px] text-foreground">
          {x.comment}
        </p>
      ) : null}
      {x.seller_note ? (
        <p className="mt-2 text-[13px] text-muted-foreground">
          {ru.shop.my.note.replace("{note}", x.seller_note)}
        </p>
      ) : null}

      {x.status === "new" || x.status === "accepted" ? (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
          {x.status === "new" ? (
            <button
              type="button"
              onClick={() => onAction("accepted")}
              className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
            >
              {r.accept}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onAction("done")}
              className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
            >
              {r.done}
            </button>
          )}
          <button
            type="button"
            onClick={() => onAction("rejected")}
            className={cn(
              dialogButton,
              "border border-border bg-card text-destructive hover:bg-destructive/10",
            )}
          >
            {r.reject}
          </button>
        </div>
      ) : null}
    </article>
  );
}

/**
 * Confirms a change of status with a message for the traveller. `own`: the
 * shop answers its own request — a rejection needs a reason.
 */
export function ShopRequestNoteDialog({
  action,
  onClose,
  own = false,
}: {
  action: Action | null;
  onClose: () => void;
  own?: boolean;
}) {
  const r = t.requests;
  const byStaff = useSetShopRequestStatus();
  const byShop = useSellerSetRequestStatus();
  const change = own ? byShop : byStaff;
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState(action);
  if (action && action !== last) {
    setLast(action);
    setNote("");
    setError(null);
  }
  const shown = action ?? last;

  const confirm = () => {
    if (!action) return;
    setError(null);
    if (own && action.status === "rejected" && !note.trim()) {
      setError(r.reasonRequired);
      return;
    }
    change.mutate(
      {
        id: action.request.id,
        status: action.status,
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      {
        onSuccess: () => {
          toast.success(r.changed[action.status]);
          onClose();
        },
        onError: (e) => setError(message(e)),
      },
    );
  };

  return (
    <Dialog open={!!action} onOpenChange={(v) => !v && !change.isPending && onClose()}>
      <DialogContent className="max-w-[480px] rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[20px]">
            {shown ? r.noteTitle[shown.status] : ""}
          </DialogTitle>
          <DialogDescription className="text-[14px]">
            {shown ? `${shown.request.item.title} · ${shown.request.name}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="shop-note" className="text-[14px] font-semibold text-foreground">
            {r.noteLabel}
          </label>
          <textarea
            id="shop-note"
            rows={3}
            maxLength={500}
            value={note}
            placeholder={shown ? r.notePlaceholder[shown.status] : ""}
            onChange={(e) => setNote(e.target.value)}
            className={cn(dialogField, "resize-y")}
          />
          <p className="text-[13px] text-muted-foreground">{r.noteHint}</p>
          {error ? (
            <p role="alert" className="text-[13px] text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={change.isPending}
            className={cn(
              dialogButton,
              "border border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {t.cancel}
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={change.isPending}
            className={cn(
              dialogButton,
              shown?.status === "rejected"
                ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                : "bg-primary text-primary-foreground hover:bg-primary/90",
            )}
          >
            {change.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {shown
              ? r[
                  shown.status === "accepted"
                    ? "accept"
                    : shown.status === "done"
                      ? "done"
                      : "reject"
                ]
              : ""}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
