import { Loader2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { FormAlert } from "@/components/auth/AuthForm";
import { ReasonDialog } from "@/components/booking/ReasonDialog";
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { adminErrorMessage, useDeleteTour, useRejectTour, useSetTourHidden } from "@/lib/admin";
import { REJECTION_CODES, type RejectionCode } from "@/lib/tourRejection";
import { cn } from "@/lib/utils";

const t = staffTexts.admin;
/** The note's limit: admin_reject_tour's (500). */
const MAX_NOTE = 500;

type TourRef = { id: string; title: string } | null;

/** Hide a published tour; the reason is shown to the organizer. */
export function HideTourDialog({
  tour,
  onClose,
  onDone,
}: {
  tour: TourRef;
  onClose: () => void;
  onDone?: () => void;
}) {
  const hide = useSetTourHidden();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [tour]);

  return (
    <ReasonDialog
      open={!!tour}
      title={t.tours.hideTitle}
      audience="organizer"
      reasons={t.tours.hideReasons}
      pending={hide.isPending}
      error={error}
      onCancel={onClose}
      onSubmit={(reason) =>
        tour &&
        hide.mutate(
          { id: tour.id, hidden: true, reason },
          {
            onSuccess: () => {
              onClose();
              onDone?.();
            },
            onError: (e) => setError(adminErrorMessage(e)),
          },
        )
      }
    />
  );
}

/**
 * Reject a tour waiting for moderation (docs/moderators.md, «Причины отказа»):
 * one or more reasons from the list and an optional note («Другое» needs one).
 * The organizer sees the reasons with hints in the tour's form and gets a
 * Telegram message and an email.
 */
export function RejectTourDialog({
  tour,
  onClose,
  onDone,
}: {
  tour: TourRef;
  onClose: () => void;
  onDone?: () => void;
}) {
  const reject = useRejectTour();
  const d = t.tour.rejectDialog;
  const reasons = ru.tourEditor.rejection.reasons;
  const [codes, setCodes] = useState<RejectionCode[]>([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (tour) {
      setCodes([]);
      setNote("");
      setError(null);
    }
  }, [tour]);

  const toggle = (code: RejectionCode) =>
    setCodes((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!tour) return;
    const text = note.trim();
    if (codes.length === 0) return setError(d.codesRequired);
    if (codes.includes("other") && !text) return setError(d.otherRequired);
    if (text.length > MAX_NOTE) return setError(d.tooLong);
    setError(null);
    reject.mutate(
      { id: tour.id, codes: REJECTION_CODES.filter((c) => codes.includes(c)), reason: text },
      {
        onSuccess: () => {
          onClose();
          onDone?.();
        },
        onError: (err) => setError(adminErrorMessage(err)),
      },
    );
  };

  return (
    <Dialog open={!!tour} onOpenChange={(v) => !v && !reject.isPending && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-[520px] overflow-y-auto rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[20px]">{t.tour.rejectTitle}</DialogTitle>
          <DialogDescription className="text-[15px]">{d.text}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4" data-testid="reject-tour-form">
          {error ? <FormAlert>{error}</FormAlert> : null}
          <fieldset>
            <legend className="mb-2 text-[15px] font-semibold text-foreground">{d.choose}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {REJECTION_CODES.map((code) => {
                const on = codes.includes(code);
                return (
                  <label
                    key={code}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-center gap-3 rounded-[12px] border px-3 py-2 text-[14px] leading-snug transition-colors duration-150",
                      on
                        ? "border-primary bg-secondary font-semibold text-foreground"
                        : "border-border bg-card text-foreground hover:bg-secondary/50",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggle(code)}
                      className="h-4 w-4 shrink-0 accent-primary"
                    />
                    {reasons[code].title}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <label className="flex flex-col gap-2">
            <span className="text-[15px] font-semibold text-foreground">{d.note}</span>
            <span className="text-[13px] text-muted-foreground">{d.noteHint}</span>
            <textarea
              rows={3}
              maxLength={MAX_NOTE}
              value={note}
              placeholder={d.notePlaceholder}
              onChange={(e) => setNote(e.target.value)}
              className="w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            />
          </label>
          <DialogFooter className="gap-2 sm:gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={reject.isPending}
              className="inline-flex h-11 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
            >
              {d.back}
            </button>
            <button
              type="submit"
              disabled={reject.isPending}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-destructive px-5 text-[15px] font-semibold text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 disabled:opacity-60"
            >
              {reject.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {d.submit}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteTourDialog({
  tour: open,
  onClose,
  onDone,
}: {
  tour: TourRef;
  onClose: () => void;
  onDone?: () => void;
}) {
  const remove = useDeleteTour();
  const [error, setError] = useState<string | null>(null);
  // Keep the title while the dialog animates closed.
  const [last, setLast] = useState(open);
  useEffect(() => {
    if (open) {
      setLast(open);
      setError(null);
    }
  }, [open]);
  const tour = open ?? last;

  const confirm = () => {
    if (!tour) return;
    setError(null);
    remove.mutate(tour.id, {
      onSuccess: () => {
        onClose();
        onDone?.();
      },
      onError: (e) => setError(adminErrorMessage(e)),
    });
  };

  return (
    <AlertDialog open={!!open} onOpenChange={(v) => !v && !remove.isPending && onClose()}>
      <AlertDialogContent className="max-w-[440px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">{t.tours.deleteTitle}</AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">
            {t.tours.deleteText.replace("{title}", tour?.title ?? "")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? <FormAlert>{error}</FormAlert> : null}
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel
            disabled={remove.isPending}
            className="h-10 rounded-[10px] px-4 text-[14px] font-semibold"
          >
            {t.tours.cancel}
          </AlertDialogCancel>
          <button
            type="button"
            onClick={confirm}
            disabled={remove.isPending}
            className="inline-flex h-11 lg:h-10 items-center justify-center gap-2 rounded-[10px] bg-destructive px-4 text-[14px] font-semibold text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 disabled:opacity-60"
          >
            {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.tours.deleteConfirm}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Publishing a tour another moderator is checking (docs/moderators.md, «Кто
 * проверяет тур»): allowed, after this question.
 */
export function PublishClaimedTourDialog({
  claimedBy: open,
  onClose,
  onConfirm,
}: {
  claimedBy: string | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  // Keep the name while the dialog animates closed.
  const [last, setLast] = useState(open);
  useEffect(() => {
    if (open) setLast(open);
  }, [open]);
  const name = open ?? last ?? "";

  return (
    <AlertDialog open={!!open} onOpenChange={(v) => !v && onClose()}>
      <AlertDialogContent className="max-w-[440px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">
            {t.tour.publishClaimedTitle.replace("{name}", name)}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">
            {t.tour.publishClaimedText.replace("{name}", name)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel className="h-10 rounded-[10px] px-4 text-[14px] font-semibold">
            {t.tour.cancel}
          </AlertDialogCancel>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex h-11 lg:h-10 items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
          >
            {t.tour.publishClaimedConfirm}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
