import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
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
import ru from "@/i18n/ru";
import { adminErrorMessage, useDeleteTour, useRejectTour, useSetTourHidden } from "@/lib/admin";

const t = ru.admin;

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

/** Reject a tour waiting for moderation; the reason is shown to the organizer. */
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
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [tour]);

  return (
    <ReasonDialog
      open={!!tour}
      title={t.tour.rejectTitle}
      audience="organizer"
      reasons={t.tour.rejectReasons}
      pending={reject.isPending}
      error={error}
      onCancel={onClose}
      onSubmit={(reason) =>
        tour &&
        reject.mutate(
          { id: tour.id, reason },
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
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-destructive px-4 text-[14px] font-semibold text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 disabled:opacity-60"
          >
            {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.tours.deleteConfirm}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
