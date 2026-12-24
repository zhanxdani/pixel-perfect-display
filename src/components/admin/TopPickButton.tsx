import { Flame, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { DateField } from "@/components/admin/AdminUi";
import { FormAlert } from "@/components/auth/AuthForm";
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
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import { dayOf, endOfDay, useSetTourTopPick, useStaffFeatured } from "@/lib/featuredAdmin";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.featured;

/**
 * «Топ-выбор» on a tour's admin page (docs/top-picks.md): on or off, with an
 * optional last day. Admins and moderators; the state comes from
 * staff_featured(), the same list /admin/featured shows.
 */
export function TopPickButton({
  tourId,
  published,
  className,
}: {
  tourId: string;
  published: boolean;
  className?: string;
}) {
  const featured = useStaffFeatured();
  const save = useSetTourTopPick();
  const pinned = featured.data?.top_tours.find((x) => x.id === tourId) ?? null;
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const start = () => {
    setDay(dayOf(pinned?.top_pick_until ?? null));
    setError(null);
    setOpen(true);
  };
  const submit = (on: boolean) =>
    save.mutate(
      { id: tourId, on, until: on ? endOfDay(day) : null },
      {
        onSuccess: () => {
          setOpen(false);
          toast.success(on ? t.saved : t.removed);
        },
        onError: (e) => setError(errorText(e) || ru.auth.errors.generic),
      },
    );

  return (
    <>
      <button
        type="button"
        onClick={start}
        disabled={featured.isPending}
        aria-pressed={!!pinned}
        className={cn(
          className,
          pinned
            ? "border border-[#F97316] bg-[#FFF1E6] text-[#9A3412] hover:bg-[#FFE4CF]"
            : "border border-border bg-card text-foreground hover:bg-secondary",
        )}
      >
        <Flame className={cn("h-4 w-4", pinned && "text-[#F97316]")} />
        {pinned ? t.tourButtonOn : t.tourButton}
      </button>
      <AlertDialog open={open} onOpenChange={(o) => !save.isPending && setOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.tourDialogTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.tourDialogText}</AlertDialogDescription>
          </AlertDialogHeader>
          <DateField
            label={t.tourUntil}
            value={day}
            onChange={setDay}
            min={dayOf(new Date().toISOString())}
          />
          {!published ? (
            <p className="text-[13px] text-muted-foreground">{t.tourNotPublished}</p>
          ) : null}
          {error ? <FormAlert>{error}</FormAlert> : null}
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel disabled={save.isPending}>{t.tourBack}</AlertDialogCancel>
            {pinned ? (
              <button
                type="button"
                onClick={() => submit(false)}
                disabled={save.isPending}
                className="inline-flex h-11 lg:h-10 items-center justify-center gap-2 rounded-[10px] border border-border px-4 text-[14px] font-semibold text-destructive transition-colors duration-150 hover:bg-destructive/5 disabled:opacity-60"
              >
                {t.tourRemove}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => submit(true)}
              disabled={save.isPending}
              className="inline-flex h-11 lg:h-10 items-center justify-center gap-2 rounded-[10px] bg-[#F97316] px-4 text-[14px] font-bold text-[#16191C] transition-colors duration-150 hover:bg-[#EA6A0A] disabled:opacity-60"
            >
              {save.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Flame className="h-4 w-4" />
              )}
              {pinned ? t.tourUpdate : t.tourSave}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
