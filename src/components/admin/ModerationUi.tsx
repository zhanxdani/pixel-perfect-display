import { Loader2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { dialogField } from "@/components/admin/AdminUi";
import { destructive, neutral, primary } from "@/components/admin/moderation";
import { WhatsAppLogo } from "@/components/auth/WhatsAppSignIn";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import staffTexts from "@/i18n/staffTexts";
import { formatWa, waLink } from "@/lib/contactLinks";
import { cn } from "@/lib/utils";

/*
 * What the queues of /admin/shop (docs/shop.md) and /admin/hotels
 * (docs/hotels-plan.md, О4) are made of: the filters over a list, the cards
 * with their facts and photos, the dialog of a decision.
 */

const t = staffTexts.admin.shop;

/** The filter's pills over a list. */
export function Filters<V extends string>({
  label,
  value,
  options,
  labels,
  onChange,
}: {
  label: string;
  value: V;
  options: readonly V[];
  labels: Record<V, string>;
  onChange: (value: V) => void;
}) {
  return (
    <div role="group" aria-label={label} className="mb-4 flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={value === o}
          onClick={() => onChange(o)}
          className={cn(
            "h-9 rounded-full border px-3.5 text-[14px] font-semibold transition-colors duration-150",
            value === o
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-secondary",
          )}
        >
          {labels[o]}
        </button>
      ))}
    </div>
  );
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="break-words text-foreground">{children}</dd>
    </div>
  );
}

export function Photos({ urls }: { urls: readonly string[] }) {
  if (urls.length === 0)
    return <span className="text-[14px] text-muted-foreground">{t.moderation.noPhotos}</span>;
  return (
    <ul className="flex flex-wrap gap-2">
      {urls.map((url) => (
        <li key={url}>
          <a href={url} target="_blank" rel="noopener noreferrer">
            <img
              src={url}
              alt=""
              loading="lazy"
              className="h-20 w-24 rounded-[10px] border border-border object-cover"
            />
          </a>
        </li>
      ))}
    </ul>
  );
}

/** A number that opens the chat with its owner. */
export function WhatsApp({ digits }: { digits: string }) {
  return (
    <a
      href={waLink(digits)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
    >
      <WhatsAppLogo className="h-4 w-4" />
      {formatWa(digits)}
    </a>
  );
}

/** «Одобрить» or «Отклонить» with a reason (needed for a rejection). */
export function DecisionDialog({
  open,
  approve,
  title,
  text,
  hint,
  confirmLabel,
  pending,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  approve: boolean;
  title: string;
  text: string;
  /** Who will read the reason; the shop's seller by default. */
  hint?: string;
  /** The button when it is neither «Одобрить» nor «Отклонить». */
  confirmLabel?: string | undefined;
  pending: boolean;
  error: string | null;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const d = t.decision;
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) {
    wasOpen.current = true;
    if (reason) setReason("");
    if (missing) setMissing(false);
  }
  if (!open && wasOpen.current) wasOpen.current = false;

  const confirm = () => {
    if (!approve && !reason.trim()) {
      setMissing(true);
      return;
    }
    onConfirm(reason.trim());
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="max-w-[480px] rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[20px]">{title}</DialogTitle>
          <DialogDescription className="text-[14px]">{text}</DialogDescription>
        </DialogHeader>
        {approve ? null : (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="decision-reason" className="text-[14px] font-semibold text-foreground">
              {d.reason}
            </label>
            <textarea
              id="decision-reason"
              rows={3}
              maxLength={500}
              value={reason}
              placeholder={d.reasonPlaceholder}
              aria-invalid={missing}
              onChange={(e) => {
                setReason(e.target.value);
                setMissing(false);
              }}
              className={cn(dialogField, "resize-y")}
            />
            <p className="text-[13px] text-muted-foreground">{hint ?? d.reasonHint}</p>
          </div>
        )}
        {missing || error ? (
          <p role="alert" className="text-[13px] text-destructive">
            {missing ? d.reasonRequired : error}
          </p>
        ) : null}
        <DialogFooter className="gap-2 sm:gap-2">
          <button type="button" onClick={onClose} disabled={pending} className={neutral}>
            {t.cancel}
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={pending}
            className={approve ? primary : destructive}
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {confirmLabel ?? (approve ? d.approve : d.reject)}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** «Скрыть отзыв?» with a comment for the journal. */
export function HideReviewDialog({
  text,
  open,
  words,
  pending,
  error,
  onConfirm,
  onClose,
}: {
  /** The review's own text. */
  text: string | null;
  open: boolean;
  words: { title: string; text: string; comment: string; confirm: string };
  pending: boolean;
  error: string | null;
  onConfirm: (comment: string) => void;
  onClose: () => void;
}) {
  const [comment, setComment] = useState("");
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) {
    wasOpen.current = true;
    if (comment) setComment("");
  }
  if (!open && wasOpen.current) wasOpen.current = false;
  return (
    <Dialog open={open} onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="max-w-[480px] rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[20px]">{words.title}</DialogTitle>
          <DialogDescription className="text-[14px]">{words.text}</DialogDescription>
        </DialogHeader>
        {text ? (
          <p className="max-h-32 overflow-y-auto whitespace-pre-line rounded-[10px] bg-muted/60 px-3 py-2 text-[14px] text-foreground">
            {text}
          </p>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="hide-comment" className="text-[14px] font-semibold text-foreground">
            {words.comment}
          </label>
          <textarea
            id="hide-comment"
            rows={2}
            maxLength={500}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            className={cn(dialogField, "resize-y")}
          />
          {error ? (
            <p role="alert" className="text-[13px] text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <button type="button" onClick={onClose} disabled={pending} className={neutral}>
            {t.cancel}
          </button>
          <button
            type="button"
            onClick={() => onConfirm(comment.trim())}
            disabled={pending}
            className={destructive}
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {words.confirm}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
