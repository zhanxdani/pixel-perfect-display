import { Link } from "@tanstack/react-router";
import { ChevronRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/*
 * The grouped lists of «Профиль» and «Настройки» on a phone (docs/app-shell.md):
 * a small caps title, one white card, rows with an icon, a label, an optional
 * value or count, and a chevron.
 */

export const settingsRow =
  "flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left text-[15px] font-medium text-foreground transition-colors duration-150 hover:bg-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

export function Group({
  title,
  label,
  children,
}: {
  /** The small caps title over the card; none — `label` names it for screen readers. */
  title?: string;
  label?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title ?? label} className="flex flex-col gap-2">
      {title ? (
        <h2 className="px-1 text-[12px] font-bold uppercase tracking-[0.06em] text-muted-foreground">
          {title}
        </h2>
      ) : null}
      <ul className="divide-y divide-border overflow-hidden rounded-[16px] border border-border bg-card">
        {children}
      </ul>
    </section>
  );
}

type RowProps = {
  to: string;
  params?: Record<string, string>;
  hash?: string;
  icon: LucideIcon | ((props: { className?: string }) => ReactNode);
  value?: string | undefined;
  count?: number;
  accent?: boolean;
  children: ReactNode;
};

/** A row that opens a page: icon, label, an optional value or count, the chevron. */
export function Row({
  to,
  params,
  hash,
  icon: Icon,
  value,
  count = 0,
  accent,
  children,
}: RowProps) {
  return (
    <li>
      {/* `to` is any page of the site; the typed union would list them all. */}
      <Link
        to={to as "/"}
        params={params as never}
        {...(hash ? { hash } : {})}
        className={settingsRow}
      >
        <Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden />
        <span className={cn("flex-1", accent && "font-bold text-primary")}>{children}</span>
        {value ? <span className="text-[14px] text-muted-foreground">{value}</span> : null}
        {count > 0 ? (
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-2 text-[12px] font-bold text-primary-foreground">
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}
