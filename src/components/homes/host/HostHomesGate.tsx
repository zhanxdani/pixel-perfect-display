import { Link } from "@tanstack/react-router";
import { Tent } from "lucide-react";
import type { ReactNode } from "react";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import { useHomeHostState, type HostApplicationState } from "@/lib/homes";

/**
 * The host's pages of «Дом кочевника» (docs/nomad-homes.md, «Кабинет
 * хозяина»): the database decides whether the section is open for this
 * account (the flag nomad_homes); closed — one panel says so.
 */
export function HostHomesGate({
  children,
}: {
  children: (state: HostApplicationState) => ReactNode;
}) {
  const state = useHomeHostState();
  if (state.isError) return <ErrorBlock onRetry={() => void state.refetch()} />;
  if (!state.data) return <LoadingBlock />;
  if (!state.data.open) return <HomesClosed />;
  return <>{children(state.data)}</>;
}

export function HomesClosed() {
  const t = ru.hostHomes.closed;
  return (
    <div
      data-testid="homes-closed"
      className="flex flex-col items-start gap-4 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)] md:p-10"
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
        <Tent className="h-6 w-6" aria-hidden />
      </span>
      <div>
        <h2 className="h2-display text-foreground">{t.title}</h2>
        <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.text}</p>
      </div>
    </div>
  );
}

/**
 * A page only a host opens (a home's form and calendar): before the
 * application is approved — the way to it.
 */
export function HostOnly({ children }: { children: ReactNode }) {
  const t = ru.hostHomes.list;
  return (
    <HostHomesGate>
      {(state) =>
        state.is_host ? (
          children
        ) : (
          <div
            data-testid="homes-not-host"
            className="flex flex-col items-start gap-4 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)] md:p-10"
          >
            <h2 className="h2-display text-foreground">{t.notHostTitle}</h2>
            <p className="max-w-md text-[15px] text-muted-foreground">{t.notHostText}</p>
            <Link
              to="/organizer/homes/apply"
              className="inline-flex h-11 items-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
            >
              {t.apply}
            </Link>
          </div>
        )
      }
    </HostHomesGate>
  );
}
