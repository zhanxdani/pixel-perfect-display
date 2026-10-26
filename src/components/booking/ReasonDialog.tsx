import { Loader2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { FormAlert } from "@/components/auth/AuthForm";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useLang, useT } from "@/i18n";

const MAX = 500;

/**
 * Pick a reason from a list (or «Другое») plus optional details. Resolves to
 * "Причина" or "Причина: детали"; «Другое» requires details.
 */
export function ReasonDialog({
  open,
  title,
  audience = "tourist",
  description,
  reasons,
  pending,
  error,
  onCancel,
  onSubmit,
}: {
  open: boolean;
  title: string;
  /** Who will read the reason. */
  audience?: "tourist" | "organizer";
  /** Replaces «Причину увидит …». */
  description?: string;
  reasons: readonly string[];
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: (reason: string) => void;
}) {
  const dict = useT();
  const t = dict.booking.reasonDialog;
  const [choice, setChoice] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setChoice(null);
      setDetails("");
      setLocalError(null);
    }
  }, [open]);

  const options = [...reasons, t.other];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = details.trim();
    if (!choice) return setLocalError(t.choose);
    if (choice === t.other && !text) return setLocalError(t.detailsRequired);
    const reason = choice === t.other ? text : text ? `${choice}: ${text}` : choice;
    if (reason.length > MAX) return setLocalError(dict.booking.statusErrors.reason_too_long);
    setLocalError(null);
    onSubmit(reason);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !pending && onCancel()}>
      <DialogContent className="max-w-[460px] rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[20px]">{title}</DialogTitle>
          <DialogDescription className="text-[15px]">
            {description ??
              t.text.replace("{who}", audience === "tourist" ? t.whoTourist : t.whoOrganizer)}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          {localError || error ? <FormAlert>{localError ?? error}</FormAlert> : null}
          <fieldset>
            <legend className="mb-2 text-[15px] font-semibold text-foreground">{t.choose}</legend>
            <div role="radiogroup" className="flex flex-col gap-2">
              {options.map((o) => (
                <button
                  key={o}
                  type="button"
                  role="radio"
                  aria-checked={choice === o}
                  onClick={() => setChoice(o)}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-[12px] border px-4 py-2 text-left text-[15px] transition-colors duration-150",
                    choice === o
                      ? "border-primary bg-secondary font-semibold text-foreground"
                      : "border-border bg-card text-foreground hover:bg-secondary/50",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                      choice === o ? "border-primary" : "border-input",
                    )}
                  >
                    {choice === o ? <span className="h-2 w-2 rounded-full bg-primary" /> : null}
                  </span>
                  {o}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="flex flex-col gap-2">
            <span className="text-[15px] font-semibold text-foreground">{t.details}</span>
            <textarea
              rows={3}
              maxLength={MAX}
              value={details}
              placeholder={t.detailsPlaceholder}
              onChange={(e) => setDetails(e.target.value)}
              className="w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            />
          </label>
          <DialogFooter className="gap-2 sm:gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={pending}
              className="inline-flex h-11 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
            >
              {t.back}
            </button>
            <button
              type="submit"
              disabled={pending}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-destructive px-5 text-[15px] font-semibold text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 disabled:opacity-60"
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {t.submit}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
