import { Loader2 } from "lucide-react";
import ru from "@/i18n/ru";
import { cn } from "@/lib/utils";

export function LoadingBlock({
  label = ru.common.loading,
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn("flex items-center gap-3 text-[15px] text-muted-foreground", className)}
    >
      <Loader2 className="h-4 w-4 animate-spin" />
      {label}
    </div>
  );
}

export function ErrorBlock({ onRetry }: { onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-[16px] border border-destructive/30 bg-destructive/5 p-6"
    >
      <p className="text-[15px] text-destructive">{ru.common.loadError}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-10 items-center rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
        >
          {ru.common.retry}
        </button>
      ) : null}
    </div>
  );
}
