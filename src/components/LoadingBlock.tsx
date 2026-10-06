import { Loader2 } from "lucide-react";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

export function LoadingBlock({ label, className }: { label?: string; className?: string }) {
  const t = useT();
  return (
    <div
      role="status"
      className={cn("flex items-center gap-3 text-[15px] text-muted-foreground", className)}
    >
      <Loader2 className="h-4 w-4 animate-spin" />
      {label ?? t.common.loading}
    </div>
  );
}

export function ErrorBlock({ onRetry }: { onRetry?: () => void }) {
  const t = useT();
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-[16px] border border-destructive/30 bg-destructive/5 p-6"
    >
      <p className="text-[15px] text-destructive">{t.common.loadError}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-10 items-center rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
        >
          {t.common.retry}
        </button>
      ) : null}
    </div>
  );
}
