import { Loader2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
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
import { Switch } from "@/components/ui/switch";
import staffTexts from "@/i18n/staffTexts";
import { contestErrorMessage } from "@/lib/contests";
import { cn } from "@/lib/utils";
import type { ContestEntryStatus, ContestStatus } from "@/types/contests";

/* Building blocks of the contest screens in the admin panel: the dense admin
   style (AdminUi, HeroEditor) — 14px fields, cards, small badges. */

const t = staffTexts.admin.contests;

export const inputClass =
  "h-11 lg:h-10 w-full rounded-[10px] border border-input bg-card px-3 text-[14px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive disabled:opacity-60";
export const textareaClass =
  "w-full resize-y rounded-[10px] border border-input bg-card px-3 py-2 text-[14px] leading-relaxed text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive";
const buttonBase =
  "inline-flex h-11 lg:h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] px-3 text-[14px] font-semibold transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50";
export const button = {
  primary: cn(buttonBase, "bg-primary text-primary-foreground hover:bg-primary/90"),
  outline: cn(buttonBase, "border border-border bg-card text-foreground hover:bg-secondary"),
  destructive: cn(buttonBase, "bg-destructive text-destructive-foreground hover:bg-destructive/90"),
  success: cn(buttonBase, "bg-success text-primary-foreground hover:bg-success/90"),
  ghost: cn(buttonBase, "text-muted-foreground hover:bg-secondary hover:text-foreground"),
};

export function Card({
  title,
  hint,
  actions,
  className,
  children,
}: {
  title?: string | undefined;
  hint?: string | undefined;
  actions?: ReactNode;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "flex flex-col gap-4 rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] md:p-5",
        className,
      )}
    >
      {title || hint || actions ? (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            {title ? <h2 className="text-[18px] font-bold text-foreground">{title}</h2> : null}
            {hint ? <p className="mt-1 text-[14px] text-muted-foreground">{hint}</p> : null}
          </div>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Label, the control, then the error or the help text. */
export function Field({
  id,
  label,
  hint,
  error,
  counter,
  children,
}: {
  id: string;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  counter?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-semibold text-foreground">
          {label}
        </label>
        {counter ? (
          <span className="text-[12px] tabular-nums text-muted-foreground">{counter}</span>
        ) : null}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-[13px] text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[13px] text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** A setting that is on or off, with its help text. */
export function SwitchField({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-[12px] border border-border px-4 py-3">
      <div className="min-w-0">
        <label htmlFor={id} className="text-[14px] font-semibold text-foreground">
          {label}
        </label>
        {hint ? (
          <p id={`${id}-hint`} className="mt-0.5 text-[13px] text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="mt-0.5 shrink-0"
      />
    </div>
  );
}

/* ---------------- Badges ---------------- */

const badge =
  "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-semibold";

const contestStyles: Record<ContestStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  announced: "bg-secondary text-primary",
  accepting: "bg-success/12 text-success",
  voting: "bg-primary text-primary-foreground",
  judging: "bg-warning/15 text-warning",
  finished: "bg-info/12 text-info",
  cancelled: "bg-destructive/10 text-destructive",
};

export function ContestStatusTag({ status }: { status: ContestStatus }) {
  return <span className={cn(badge, contestStyles[status])}>{t.statuses[status]}</span>;
}

const entryStyles: Record<ContestEntryStatus, string> = {
  pending: "bg-warning/15 text-warning",
  approved: "bg-success/12 text-success",
  rejected: "bg-destructive/10 text-destructive",
  disqualified: "bg-destructive/10 text-destructive",
  withdrawn: "bg-muted text-muted-foreground",
};

export function EntryStatusTag({ status }: { status: ContestEntryStatus }) {
  return <span className={cn(badge, entryStyles[status])}>{t.entryStatuses[status]}</span>;
}

/* ---------------- Actions ---------------- */

/** Runs an admin action: a toast on success, the database's message on errors (then undefined). */
export async function withToast<T>(
  run: Promise<T>,
  success: string | ((result: T) => string),
): Promise<T | undefined> {
  try {
    const result = await run;
    toast.success(typeof success === "function" ? success(result) : success);
    return result;
  } catch (e) {
    toast.error(contestErrorMessage(e, "ru"));
    return undefined;
  }
}

/**
 * A confirmation: title, text, optional extra content (e.g. the podium) and
 * an optional required reason. Errors stay in the dialog.
 */
export function ConfirmDialog({
  open,
  title,
  text,
  confirmLabel,
  tone = "primary",
  reasonLabel,
  reasonDefault = "",
  children,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  text: string;
  confirmLabel: string;
  tone?: "primary" | "destructive";
  /** Ask for a reason (required). */
  reasonLabel?: string;
  reasonDefault?: string;
  children?: ReactNode;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<unknown>;
}) {
  const [reason, setReason] = useState(reasonDefault);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason(reasonDefault);
      setError(null);
      setPending(false);
    }
  }, [open, reasonDefault]);

  const confirm = async () => {
    if (reasonLabel && !reason.trim()) return setError(t.actions.reasonRequired);
    setError(null);
    setPending(true);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (e) {
      setError(contestErrorMessage(e, "ru"));
    } finally {
      setPending(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(v) => !v && !pending && onClose()}>
      <AlertDialogContent className="max-w-[480px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">{title}</AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">{text}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        {reasonLabel ? (
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold text-foreground">{reasonLabel}</span>
            <textarea
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={textareaClass}
            />
          </label>
        ) : null}
        {error ? <FormAlert>{error}</FormAlert> : null}
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel
            disabled={pending}
            className="h-10 rounded-[10px] px-4 text-[14px] font-semibold"
          >
            {t.actions.back}
          </AlertDialogCancel>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={pending}
            className={tone === "destructive" ? button.destructive : button.primary}
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {confirmLabel}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
