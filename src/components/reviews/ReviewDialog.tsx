import { toast } from "sonner";
import { CircleCheck, ImageOff } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { FormAlert, SubmitButton } from "@/components/auth/AuthForm";
import { StarRatingInput } from "@/components/reviews/StarRatingInput";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  REVIEW_MAX,
  REVIEW_MIN,
  reviewErrorMessage,
  useCreateReview,
  useUpdateReview,
} from "@/lib/reviews";
import { cn } from "@/lib/utils";
import { useLang, useT } from "@/i18n";

type Target =
  | { mode: "create"; bookingId: string }
  | { mode: "edit"; reviewId: string; rating: number; text: string };

export function ReviewDialog({
  open,
  onOpenChange,
  target,
  tour,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: Target;
  tour: { title: string; cover_url: string | null } | null;
}) {
  const lang = useLang();
  const t = useT().reviews;
  const create = useCreateReview();
  const update = useUpdateReview();
  const initialRating = target.mode === "edit" ? target.rating : 0;
  const initialText = target.mode === "edit" ? target.text : "";
  const [rating, setRating] = useState(initialRating);
  const [text, setText] = useState(initialText);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRating(initialRating);
    setText(initialText);
    setError(null);
    setTouched(false);
    setDone(false);
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const length = text.trim().length;
  const textOk = length >= REVIEW_MIN && length <= REVIEW_MAX;
  const pending = create.isPending || update.isPending;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setError(null);
    if (!rating) return setError(t.ratingRequired);
    if (!textOk)
      return setError(
        t.textRange.replace("{min}", String(REVIEW_MIN)).replace("{max}", String(REVIEW_MAX)),
      );
    try {
      if (target.mode === "create") {
        await create.mutateAsync({ bookingId: target.bookingId, rating, text: text.trim() });
      } else {
        await update.mutateAsync({ reviewId: target.reviewId, rating, text: text.trim() });
      }
      setDone(true);
    } catch (err) {
      setError(reviewErrorMessage(err, lang));
      toast.error(reviewErrorMessage(err, lang));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !pending && onOpenChange(v)}>
      <DialogContent className="max-h-[92vh] max-w-[520px] overflow-y-auto rounded-[16px]">
        {done ? (
          <div className="flex flex-col items-center gap-4 py-6 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-success/12 text-success">
              <CircleCheck className="h-7 w-7" />
            </span>
            <DialogHeader className="items-center space-y-2 text-center">
              <DialogTitle className="text-[22px]">
                {target.mode === "create" ? t.thanks : t.saved}
              </DialogTitle>
              {target.mode === "create" ? (
                <DialogDescription className="text-[15px]">{t.thanksText}</DialogDescription>
              ) : null}
            </DialogHeader>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="mt-2 inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
            >
              {t.close}
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            <DialogHeader className="text-left">
              <DialogTitle className="text-[20px]">
                {target.mode === "create" ? t.dialogTitle : t.editTitle}
              </DialogTitle>
              <DialogDescription className="sr-only">{tour?.title}</DialogDescription>
            </DialogHeader>

            {tour ? (
              <div className="flex items-center gap-3 rounded-[12px] bg-secondary p-3">
                <div className="h-14 w-20 shrink-0 overflow-hidden rounded-[10px] bg-muted">
                  {tour.cover_url ? (
                    <img
                      src={tour.cover_url}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-muted-foreground">
                      <ImageOff className="h-5 w-5" />
                    </div>
                  )}
                </div>
                <p className="text-[15px] font-semibold text-foreground">{tour.title}</p>
              </div>
            ) : null}

            <StarRatingInput
              value={rating}
              onChange={(v) => {
                setRating(v);
                setError(null);
              }}
              invalid={touched && !rating}
            />

            <label className="flex flex-col gap-2">
              <span className="text-[15px] font-semibold text-foreground">{t.text}</span>
              <textarea
                rows={6}
                maxLength={REVIEW_MAX}
                value={text}
                placeholder={t.textPlaceholder}
                onChange={(e) => {
                  setText(e.target.value);
                  setError(null);
                }}
                aria-invalid={touched && !textOk && !!error}
                className="w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive"
              />
              <span className="flex justify-between text-[13px]">
                <span className="text-muted-foreground">
                  {t.textRange
                    .replace("{min}", String(REVIEW_MIN))
                    .replace("{max}", String(REVIEW_MAX))}
                </span>
                <span
                  className={cn(
                    length > 0 && !textOk ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {length} / {REVIEW_MAX}
                </span>
              </span>
            </label>

            {error ? <FormAlert>{error}</FormAlert> : null}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                disabled={pending}
                className="inline-flex h-12 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
              >
                {t.cancel}
              </button>
              <SubmitButton loading={pending} className="sm:w-auto sm:px-6">
                {target.mode === "create" ? t.submit : t.save}
              </SubmitButton>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
