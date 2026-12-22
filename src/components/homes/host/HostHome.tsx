import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import { useHostHome, type HostHome as Home } from "@/lib/homes";
import { errorCode } from "@/lib/errors";

/** Loads one of the host's homes (host_home) for its form or calendar. */
export function HostHome({ id, children }: { id: string; children: (home: Home) => ReactNode }) {
  const home = useHostHome(id);
  if (home.isError) {
    if (errorCode(home.error) === "homes_not_found") {
      return (
        <div className="flex flex-col items-start gap-3 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)]">
          <h1 className="h2-display text-foreground">{ru.hostHomes.form.notFound}</h1>
          <Link
            to="/organizer/homes"
            className="text-[15px] font-semibold text-primary hover:underline"
          >
            {ru.hostHomes.form.back}
          </Link>
        </div>
      );
    }
    return <ErrorBlock onRetry={() => void home.refetch()} />;
  }
  if (!home.data) return <LoadingBlock />;
  return <>{children(home.data)}</>;
}
