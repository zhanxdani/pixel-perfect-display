import { CircleCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { FormAlert, SubmitButton } from "@/components/auth/AuthForm";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLang, useT } from "@/i18n";
import { contestErrorMessage, useReportContest } from "@/lib/contests";
import { cn } from "@/lib/utils";
import type { ContestReportReason, ContestReportTarget } from "@/types/contests";

const REASONS: ContestReportReason[] = ["spam", "offensive", "stolen_photo", "fake_votes", "other"];

/** A complaint about an entry or a comment (report_contest_content). */
export function ContestReportDialog({
  target,
  onClose,
}: {
  target: { type: ContestReportTarget; id: string } | null;
  onClose: () => void;
}) {
  const lang = useLang();
  const t = useT().contests.report;
  const report = useReportContest();
  const [reason, setReason] = useState<ContestReportReason | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!target) return;
    setReason(null);
    setComment("");
    setError(null);
    setDone(false);
  }, [target]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!target) return;
    setError(null);
    if (!reason) return setError(t.reasonRequired);
    if (reason === "other" && !comment.trim()) return setError(t.commentRequired);
    try {
      await report.mutateAsync({ targetType: target.type, targetId: target.id, reason, comment });
      setDone(true);
    } catch (err) {
      setError(contestErrorMessage(err, lang));
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={(v) => !v && !report.isPending && onClose()}>
      <DialogContent className="max-w-[440px] rounded-[16px]">
        {done ? (
          <div className="flex flex-col items-center gap-4 py-4 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-success/12 text-success">
              <CircleCheck className="h-6 w-6" />
            </span>
            <DialogHeader className="items-center text-center">
              <DialogTitle className="text-[20px]">{t.thanks}</DialogTitle>
              <DialogDescription className="sr-only">{t.thanks}</DialogDescription>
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
              <DialogTitle className="text-[20px]">{t.title}</DialogTitle>
              <DialogDescription className="text-[15px]">{t.text}</DialogDescription>
            </DialogHeader>
            <div role="radiogroup" aria-label={t.title} className="flex flex-col gap-2">
              {REASONS.map((r) => (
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
                  {t.reasons[r]}
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-2">
              <span className="text-[15px] font-semibold text-foreground">{t.comment}</span>
              <textarea
                rows={3}
                maxLength={1000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className="w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
              />
            </label>
            {error ? <FormAlert>{error}</FormAlert> : null}
            <SubmitButton loading={report.isPending}>{t.submit}</SubmitButton>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
