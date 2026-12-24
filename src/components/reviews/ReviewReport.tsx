import { CircleCheck, Flag } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { FormAlert, SubmitButton } from "@/components/auth/AuthForm";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLang, type SiteLang } from "@/i18n";
import type { ReportReason } from "@/lib/reviews";
import { cn } from "@/lib/utils";

/*
 * «Пожаловаться» on a review of a shop (docs/shop.md) and of a property
 * (docs/hotels.md): the button and the window. The words and the call to the
 * database are the section's own.
 */

const REPORT_REASONS: readonly ReportReason[] = ["insult", "spam", "off_topic", "other"];

export type ReviewReportTexts = {
  close: string;
  report: string;
  reported: string;
  reportTitle: string;
  reportText: string;
  reportReasons: Record<ReportReason, string>;
  reportComment: string;
  reportReasonRequired: string;
  reportCommentRequired: string;
  reportSubmit: string;
  reportThanks: string;
};

/** A flag by a review, filled once the report is sent. */
export function ReviewReportButton({
  texts: t,
  reported,
  onClick,
}: {
  texts: Pick<ReviewReportTexts, "report" | "reported">;
  reported: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={reported}
      aria-label={reported ? t.reported : t.report}
      title={reported ? t.reported : t.report}
      className="flex h-10 w-10 items-center justify-center rounded-[8px] text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-destructive disabled:text-destructive/60"
    >
      <Flag className={reported ? "h-4 w-4 fill-current" : "h-4 w-4"} />
    </button>
  );
}

/**
 * A report on a review: a reason, and a comment («other» needs one). `reviewId`
 * null: closed.
 */
export function ReviewReportDialog({
  texts: t,
  reviewId,
  send,
  errorMessage,
  onClose,
  onSent,
}: {
  texts: ReviewReportTexts;
  reviewId: string | null;
  send: (report: { id: string; reason: ReportReason; comment: string }) => Promise<unknown>;
  errorMessage: (error: unknown, lang: SiteLang) => string;
  onClose: () => void;
  onSent?: ((id: string) => void) | undefined;
}) {
  const lang = useLang();
  const [sending, setSending] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!reviewId) return;
    setReason(null);
    setComment("");
    setError(null);
    setDone(false);
  }, [reviewId]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviewId) return;
    setError(null);
    if (!reason) return setError(t.reportReasonRequired);
    if (reason === "other" && !comment.trim()) return setError(t.reportCommentRequired);
    setSending(true);
    try {
      await send({ id: reviewId, reason, comment });
      onSent?.(reviewId);
      setDone(true);
    } catch (err) {
      setError(errorMessage(err, lang));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={!!reviewId} onOpenChange={(v) => !v && !sending && onClose()}>
      <DialogContent className="max-w-[440px] rounded-[16px]">
        {done ? (
          <div className="flex flex-col items-center gap-4 py-4 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-success/12 text-success">
              <CircleCheck className="h-6 w-6" />
            </span>
            <DialogHeader className="items-center text-center">
              <DialogTitle className="text-[20px]">{t.reportThanks}</DialogTitle>
              <DialogDescription className="sr-only">{t.reportThanks}</DialogDescription>
            </DialogHeader>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground"
            >
              {t.close}
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <DialogHeader className="text-left">
              <DialogTitle className="text-[20px]">{t.reportTitle}</DialogTitle>
              <DialogDescription className="text-[15px]">{t.reportText}</DialogDescription>
            </DialogHeader>
            <div role="radiogroup" className="flex flex-col gap-2">
              {REPORT_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={reason === r}
                  onClick={() => setReason(r)}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-[12px] border px-4 py-2 text-left text-[15px] transition-colors duration-150",
                    reason === r
                      ? "border-primary bg-secondary font-semibold text-foreground"
                      : "border-border bg-card text-foreground hover:bg-secondary/50",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                      reason === r ? "border-primary" : "border-input",
                    )}
                  >
                    {reason === r ? <span className="h-2 w-2 rounded-full bg-primary" /> : null}
                  </span>
                  {t.reportReasons[r]}
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-2">
              <span className="text-[15px] font-semibold text-foreground">{t.reportComment}</span>
              <textarea
                rows={3}
                maxLength={1000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className="w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
              />
            </label>
            {error ? <FormAlert>{error}</FormAlert> : null}
            <SubmitButton loading={sending}>{t.reportSubmit}</SubmitButton>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
